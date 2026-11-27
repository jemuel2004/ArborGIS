import { Router } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import type { KeyTrait } from '../../../shared/constants.js';
import { identifyKeySchema } from '../../../shared/schemas.js';
import type { KeyCandidate, PhotoIdSuggestion } from '../../../shared/types.js';
import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { HttpError, badRequest, parseJsonField, requireAuth } from '../utils/http.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { photoUpload } from '../services/photos.js';
import { getTraitIndex } from '../services/trait-index.js';
import { speciesSummaries } from './species.js';

export const identifyRouter = Router();

/**
 * Multi-access key: species that contradict none of the answers come first, ranked by how many answered
 * characters they match. With three or more answers, near misses (one contradiction) are also listed.
 */
identifyRouter.post('/key', async (req, res) => {
  const { answers } = identifyKeySchema.parse(req.body ?? {});
  const answered = (Object.entries(answers) as [KeyTrait, string[] | undefined][]).filter(
    (entry): entry is [KeyTrait, string[]] => Array.isArray(entry[1]) && entry[1].length > 0,
  );
  const index = await getTraitIndex();
  const allowedConflicts = answered.length >= 3 ? 1 : 0;

  interface Scored {
    speciesId: number;
    matched: number;
    unknown: number;
    conflicts: number;
    matchedTraits: KeyTrait[];
    conflictTraits: KeyTrait[];
  }
  const scored: Scored[] = [];
  for (const [speciesId, traits] of index) {
    let matched = 0;
    let unknown = 0;
    const matchedTraits: KeyTrait[] = [];
    const conflictTraits: KeyTrait[] = [];
    for (const [trait, values] of answered) {
      const have = traits.get(trait);
      if (!have || have.size === 0) unknown++;
      else if (values.some((v) => have.has(v))) {
        matched++;
        matchedTraits.push(trait);
      } else conflictTraits.push(trait);
    }
    if (conflictTraits.length > allowedConflicts) continue;
    scored.push({ speciesId, matched, unknown, conflicts: conflictTraits.length, matchedTraits, conflictTraits });
  }

  const summaries = await speciesSummaries(scored.map((s) => s.speciesId));
  const candidates: KeyCandidate[] = scored
    .flatMap((s) => {
      const species = summaries.get(s.speciesId);
      if (!species) return [];
      return [
        {
          species,
          matched: s.matched,
          answered: answered.length,
          unknown: s.unknown,
          conflicts: s.conflicts,
          score: answered.length ? s.matched / answered.length : 0,
          matchedTraits: s.matchedTraits,
          conflictTraits: s.conflictTraits,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.conflicts - b.conflicts ||
        b.matched - a.matched ||
        a.unknown - b.unknown ||
        a.species.commonName.localeCompare(b.species.commonName),
    )
    .slice(0, 60);

  res.json({ candidates, totalSpecies: index.size, answered: answered.length });
});

const plantnetResponse = z.object({
  results: z
    .array(
      z.object({
        score: z.number(),
        species: z.object({
          scientificNameWithoutAuthor: z.string(),
          commonNames: z.array(z.string()).optional(),
          family: z.object({ scientificNameWithoutAuthor: z.string() }).partial().optional(),
        }),
      }),
    )
    .default([]),
  remainingIdentificationRequests: z.number().optional(),
});

const ORGANS = ['auto', 'leaf', 'flower', 'fruit', 'bark'] as const;

/** Photo identification through the Pl@ntNet API (enabled when PLANTNET_API_KEY is set). */
identifyRouter.post('/photo', requireAuth, uploadLimiter, photoUpload, async (req, res) => {
  if (!config.plantnetApiKey) {
    throw new HttpError(503, 'Photo identification is not configured on this server.', 'NOT_CONFIGURED');
  }
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw badRequest('Add at least one photo of a leaf, flower, fruit or bark.');
  const body = req.body as { data?: unknown } | undefined;
  const { organs } = z
    .object({ organs: z.array(z.enum(ORGANS)).max(5).default([]) })
    .parse(parseJsonField(body?.data ?? '{}'));

  const form = new FormData();
  for (const [i, file] of files.slice(0, 5).entries()) {
    // Re-encode first: strips EXIF (including GPS) before the image leaves this server.
    const jpeg = await sharp(file.buffer, { failOn: 'error' })
      .rotate()
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer()
      .catch(() => {
        throw badRequest('One of the files is not a readable image.');
      });
    form.append('images', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), `photo-${i + 1}.jpg`);
    form.append('organs', organs[i] ?? 'auto');
  }

  const url = new URL('https://my-api.plantnet.org/v2/identify/all');
  url.search = new URLSearchParams({
    'api-key': config.plantnetApiKey,
    lang: 'en',
    'nb-results': '8',
    'include-related-images': 'false',
  }).toString();
  const response = await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(25_000) }).catch(() => null);
  if (!response) throw new HttpError(502, 'Could not reach the photo identification service.', 'UPSTREAM');
  if (response.status === 404) {
    return void res.json({ suggestions: [], remaining: null, message: 'No match found. Try a sharper photo of a single leaf, flower or fruit.' });
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(502, 'The photo identification service rejected the configured API key.', 'UPSTREAM_AUTH');
  }
  if (response.status === 429) {
    throw new HttpError(503, 'The daily photo identification quota is used up. Use the identification key instead.', 'QUOTA');
  }
  if (!response.ok) throw new HttpError(502, 'The photo identification service returned an error.', 'UPSTREAM');

  const parsed = plantnetResponse.safeParse(await response.json());
  if (!parsed.success) throw new HttpError(502, 'Unexpected response from the photo identification service.', 'UPSTREAM');
  const results = parsed.data.results;
  const names = results.map((r) => r.species.scientificNameWithoutAuthor.toLowerCase());
  const matches = await query<{ id: number; sci: string }>(
    'SELECT id, lower(scientific_name) AS sci FROM species WHERE lower(scientific_name) = ANY($1)',
    [names],
  );
  const bySci = new Map(matches.map((m) => [m.sci, m.id]));
  const summaries = await speciesSummaries(matches.map((m) => m.id));
  const suggestions: PhotoIdSuggestion[] = results.map((r) => {
    const sid = bySci.get(r.species.scientificNameWithoutAuthor.toLowerCase());
    return {
      scientificName: r.species.scientificNameWithoutAuthor,
      commonNames: r.species.commonNames ?? [],
      family: r.species.family?.scientificNameWithoutAuthor ?? null,
      score: Math.round(r.score * 1000) / 1000,
      species: sid ? (summaries.get(sid) ?? null) : null,
    };
  });
  res.json({ suggestions, remaining: parsed.data.remainingIdentificationRequests ?? null });
});
