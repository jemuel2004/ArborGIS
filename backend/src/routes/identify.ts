import { Router } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import { KEY_TRAIT_IDS, KEY_TRAITS, type KeyTrait } from '../../../shared/constants.js';
import { identifyKeySchema } from '../../../shared/schemas.js';
import type { KeyCandidate, KeyResult, PhotoIdSuggestion } from '../../../shared/types.js';
import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { HttpError, badRequest, parseJsonField, requireAuth } from '../utils/http.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { photoUpload } from '../services/photos.js';
import { getTraitIndex } from '../services/trait-index.js';
import { speciesSummaries } from './species.js';

export const identifyRouter = Router();

/** Most species listed in one answer of the key (the counts always cover the whole catalog). */
const MAX_CANDIDATES = 200;

/**
 * Multi-access key. Within one character the chosen options are alternatives ("any of these"); across characters
 * every answer counts. Each species is compared answer by answer:
 *   – match: the species is known to have one of the chosen options;
 *   – differs: it is known to have only other options;
 *   – unknown: ArborGIS has no information on that character for it (never counted as a match).
 * Species that match every answer come first, then possible matches (nothing differs, something unknown), and –
 * from three answers on, when one answer may be mistaken – near misses with exactly one difference.
 * `optionCounts` tells, for every option, how many species would remain if it were chosen, so the page can show the
 * numbers and grey out options that no remaining species has.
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
    matchedTraits: KeyTrait[];
    unknownTraits: KeyTrait[];
    conflictTraits: KeyTrait[];
    conflictValues: Partial<Record<KeyTrait, string[]>>;
  }
  const optionCounts = Object.fromEntries(
    KEY_TRAIT_IDS.map((t) => [t, Object.fromEntries(Object.keys(KEY_TRAITS[t].options).map((v) => [v, 0]))]),
  ) as KeyResult['optionCounts'];
  const scored: Scored[] = [];
  for (const [speciesId, traits] of index) {
    const s: Scored = { speciesId, matchedTraits: [], unknownTraits: [], conflictTraits: [], conflictValues: {} };
    for (const [trait, values] of answered) {
      const have = traits.get(trait);
      if (!have || have.size === 0) s.unknownTraits.push(trait);
      else if (values.some((v) => have.has(v))) s.matchedTraits.push(trait);
      else {
        s.conflictTraits.push(trait);
        s.conflictValues[trait] = [...have];
      }
    }
    // Option counts: a species counts for an option of a character when it is known to fit every OTHER answer and
    // known to have that option – so the number on an option is exactly how many matches choosing it leaves.
    const misses = [...s.conflictTraits, ...s.unknownTraits];
    if (misses.length <= 1) {
      for (const trait of KEY_TRAIT_IDS) {
        if (misses.length === 1 && misses[0] !== trait) continue;
        const counts = optionCounts[trait];
        for (const v of traits.get(trait) ?? []) if (v in counts) counts[v]!++;
      }
    }
    if (s.conflictTraits.length <= allowedConflicts) scored.push(s);
  }

  // Matches, then possible matches, then near misses; within each, the most matching answers first.
  const group = (s: Scored) => (s.conflictTraits.length > 0 ? 2 : s.unknownTraits.length > 0 ? 1 : 0);
  const summaries = await speciesSummaries(scored.map((s) => s.speciesId));
  const candidates: KeyCandidate[] = scored
    .flatMap((s) => {
      const species = summaries.get(s.speciesId);
      return species ? [{ s, species }] : [];
    })
    .sort(
      (a, b) =>
        group(a.s) - group(b.s) ||
        b.s.matchedTraits.length - a.s.matchedTraits.length ||
        a.s.unknownTraits.length - b.s.unknownTraits.length ||
        a.species.commonName.localeCompare(b.species.commonName),
    )
    .map(({ s, species }) => ({
      species,
      matched: s.matchedTraits.length,
      answered: answered.length,
      unknown: s.unknownTraits.length,
      conflicts: s.conflictTraits.length,
      score: answered.length ? s.matchedTraits.length / answered.length : 0,
      matchedTraits: s.matchedTraits,
      conflictTraits: s.conflictTraits,
      unknownTraits: s.unknownTraits,
      conflictValues: s.conflictValues,
    }));

  const result: KeyResult = {
    candidates: candidates.slice(0, MAX_CANDIDATES),
    totalSpecies: index.size,
    answered: answered.length,
    matching: candidates.filter((c) => c.conflicts === 0 && c.unknown === 0).length,
    possible: candidates.filter((c) => c.conflicts === 0 && c.unknown > 0).length,
    optionCounts,
  };
  res.json(result);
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
