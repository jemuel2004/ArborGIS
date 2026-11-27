import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { type PublishStatus } from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import {
  contentStatusParam,
  idParam,
  photoMetaSchema,
  speciesInputSchema,
  speciesListQuerySchema,
  type SpeciesData,
} from '../../../shared/schemas.js';
import type { FamilyDTO, SessionUser, SpeciesDetail, SpeciesOption, SpeciesSummary } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { badRequest, currentUser, likePattern, notFound, parseJsonField, requirePermission } from '../utils/http.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { PHOTO_JSON, SPECIES_THUMB_SQL, insertPhotos, photoKeysFor, photoUpload, removeStoredImages, withStoredImages } from '../services/photos.js';
import { assertEditable, canView, statusFilter, statusHandler } from '../services/publishing.js';
import { INCOMPLETE_PROFILE_SQL } from '../services/species-profile.js';
import { invalidateTraitIndex } from '../services/trait-index.js';
import { Params } from '../services/tree-queries.js';

export const SPECIES_SUMMARY_COLUMNS = `
  s.id, s.scientific_name AS "scientificName", s.authority, s.common_name AS "commonName",
  f.name AS family, s.family_id AS "familyId", s.origin, s.iucn_status AS "iucnStatus", s.denr_status AS "denrStatus",
  s.is_threatened AS "isThreatened", s.mask_locations AS "maskLocations", s.status, s.published_at AS "publishedAt",
  coalesce((SELECT array_agg(n.name ORDER BY n.id) FROM species_local_names n WHERE n.species_id = s.id), '{}') AS "localNames",
  coalesce(
    (SELECT ${PHOTO_JSON('p')} FROM photos p WHERE p.species_id = s.id ORDER BY (p.part = 'whole') DESC, p.id LIMIT 1),
    (SELECT ${PHOTO_JSON('p')} FROM photos p JOIN trees pt ON pt.id = p.tree_id
      WHERE pt.species_id = s.id AND pt.verification = 'verified' ORDER BY (p.part = 'whole') DESC, p.id DESC LIMIT 1)
  ) AS "coverPhoto",
  (SELECT count(*)::int FROM trees ct WHERE ct.species_id = s.id AND ct.verification = 'verified') AS "treeCount"`;

export const SPECIES_FROM = 'FROM species s JOIN families f ON f.id = s.family_id';

/** Summaries of published species (used where other features link to the catalog, e.g. photo identification). */
export async function speciesSummaries(ids: number[]): Promise<Map<number, SpeciesSummary>> {
  if (ids.length === 0) return new Map();
  const rows = await query<SpeciesSummary>(
    `SELECT ${SPECIES_SUMMARY_COLUMNS} ${SPECIES_FROM} WHERE s.id = ANY($1) AND s.status = 'published'`,
    [ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

export const speciesRouter = Router();
const listScopeSchema = z.object({ status: contentStatusParam });

speciesRouter.get('/families', async (req, res) => {
  const { status } = listScopeSchema.parse(req.query);
  const p = new Params();
  const visible = statusFilter('s.status', 'species', req.user, status, p);
  const items = await query<FamilyDTO>(
    `SELECT f.id, f.name, count(s.id)::int AS "speciesCount"
       FROM families f JOIN species s ON s.family_id = f.id AND ${visible}
      GROUP BY f.id ORDER BY f.name`,
    p.values,
  );
  res.json({ items });
});

/** Compact list of species for pickers and filters (published only, unless staff ask for `status=all`). */
speciesRouter.get('/options', async (req, res) => {
  const { status } = listScopeSchema.parse(req.query);
  const p = new Params();
  const items = await query<SpeciesOption>(
    `SELECT s.id, s.common_name AS "commonName", s.scientific_name AS "scientificName", s.is_threatened AS "isThreatened", s.origin,
            ${SPECIES_THUMB_SQL('s')} AS "thumbUrl"
       FROM species s WHERE ${statusFilter('s.status', 'species', req.user, status, p)} ORDER BY s.common_name`,
    p.values,
  );
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.json({ items });
});

speciesRouter.get('/', async (req, res) => {
  const q = speciesListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [statusFilter('s.status', 'species', req.user, q.status, p)];
  let rank = '';
  if (q.q) {
    const like = p.add(likePattern(q.q));
    const raw = p.add(q.q);
    where.push(`(s.scientific_name ILIKE ${like} OR s.common_name ILIKE ${like} OR f.name ILIKE ${like}
      OR similarity(s.common_name, ${raw}) > 0.3 OR similarity(s.scientific_name, ${raw}) > 0.3
      OR EXISTS (SELECT 1 FROM species_local_names n WHERE n.species_id = s.id
                 AND (n.name ILIKE ${like} OR similarity(n.name, ${raw}) > 0.35)))`);
    rank = `greatest(similarity(s.common_name, ${raw}), similarity(s.scientific_name, ${raw}),
      coalesce((SELECT max(similarity(n.name, ${raw})) FROM species_local_names n WHERE n.species_id = s.id), 0)) DESC, `;
  }
  if (q.familyId) where.push(`s.family_id = ${p.add(q.familyId)}`);
  if (q.origin) where.push(`s.origin = ${p.add(q.origin)}`);
  if (q.threatened !== undefined) where.push(`s.is_threatened = ${p.add(q.threatened)}`);
  if (q.iucn) where.push(`s.iucn_status = ${p.add(q.iucn)}`);
  if (q.denr) where.push(`s.denr_status = ${p.add(q.denr)}`);
  if (q.habitat) {
    where.push(`EXISTS (SELECT 1 FROM species_traits st WHERE st.species_id = s.id AND st.trait = 'habitat' AND st.value = ${p.add(q.habitat)})`);
  }
  // Profiles to finish – a working list for species editors only; ignored for everyone else.
  if (q.incomplete && can(req.user?.role, 'species.edit')) where.push(INCOMPLETE_PROFILE_SQL('s'));
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = {
    name: 's.common_name',
    scientific: 's.scientific_name',
    records: '"treeCount" DESC, s.common_name',
    recent: 's.updated_at DESC',
  }[q.sort];
  const total = await one<{ n: number }>(`SELECT count(*)::int AS n ${SPECIES_FROM} ${whereSql}`, p.values);
  const items = await query<SpeciesSummary>(
    `SELECT ${SPECIES_SUMMARY_COLUMNS} ${SPECIES_FROM} ${whereSql}
      ORDER BY ${rank}${order} LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  res.json({ items, total: total.n, page: q.page, pageSize: q.pageSize });
});

export async function loadSpeciesDetail(id: number, viewer?: SessionUser): Promise<SpeciesDetail | null> {
  // Look-alikes may only point to species the viewer could open.
  const lookalikeVisible = can(viewer?.role, 'species.edit') ? 'true' : `o.status = 'published'`;
  return maybeOne<SpeciesDetail>(
    `SELECT ${SPECIES_SUMMARY_COLUMNS},
       s.description, s.identification_notes AS "identificationNotes", s.habitat_notes AS "habitatNotes", s.uses,
       s.propagation, s.elevation_min_m AS "elevationMinM", s.elevation_max_m AS "elevationMaxM",
       s.max_height_m AS "maxHeightM", s.wood_density AS "woodDensity",
       s.flowering_months AS "floweringMonths", s.fruiting_months AS "fruitingMonths",
       s.data_sources AS "dataSources", s.updated_at AS "updatedAt",
       coalesce((SELECT json_agg(json_build_object('name', n.name, 'language', n.language) ORDER BY n.id)
                   FROM species_local_names n WHERE n.species_id = s.id), '[]') AS "localNameList",
       coalesce((SELECT json_object_agg(x.trait, x.vals)
                   FROM (SELECT trait, array_agg(value ORDER BY value) AS vals
                           FROM species_traits WHERE species_id = s.id GROUP BY trait) x), '{}') AS traits,
       coalesce((SELECT json_agg(${PHOTO_JSON('p')} ORDER BY p.id) FROM photos p WHERE p.species_id = s.id), '[]') AS photos,
       coalesce((SELECT json_agg(x.photo) FROM (
                   SELECT ${PHOTO_JSON('p')} AS photo FROM photos p JOIN trees pt ON pt.id = p.tree_id
                    WHERE pt.species_id = s.id AND pt.verification = 'verified'
                    ORDER BY p.id DESC LIMIT 12) x), '[]') AS "fieldPhotos",
       coalesce((SELECT json_agg(json_build_object('id', o.id, 'commonName', o.common_name, 'scientificName', o.scientific_name,
                                                   'isThreatened', o.is_threatened, 'note', l.note,
                                                   'thumbUrl', ${SPECIES_THUMB_SQL('o')}) ORDER BY o.common_name)
                   FROM species_lookalikes l
                   JOIN species o ON o.id = CASE WHEN l.species_a = s.id THEN l.species_b ELSE l.species_a END
                  WHERE s.id IN (l.species_a, l.species_b) AND ${lookalikeVisible}), '[]') AS lookalikes,
       json_build_object(
         'trees', (SELECT count(*)::int FROM trees t WHERE t.species_id = s.id AND t.verification = 'verified'),
         'verified', (SELECT count(*)::int FROM trees t WHERE t.species_id = s.id AND t.verification = 'verified'),
         'motherTrees', (SELECT count(*)::int FROM trees t WHERE t.species_id = s.id AND t.is_mother_tree AND t.status = 'alive'
                           AND t.verification = 'verified'),
         'sites', (SELECT count(DISTINCT b.site_id)::int FROM planting_batches b JOIN planting_sites ps ON ps.id = b.site_id
                    WHERE b.species_id = s.id AND ps.status = 'published')) AS stats
     ${SPECIES_FROM} WHERE s.id = $1`,
    [id],
  );
}

speciesRouter.get('/:id', async (req, res) => {
  const species = await loadSpeciesDetail(idParam.parse(req.params.id), req.user);
  if (!species || !canView(species.status, 'species', req.user)) throw notFound('Species');
  res.json({ species });
});

/** Current publishing status (locked) – edits to published species need an administrator. */
async function lockSpecies(client: pg.PoolClient, id: number): Promise<{ status: PublishStatus }> {
  const row = await maybeOne<{ status: PublishStatus }>('SELECT status FROM species WHERE id = $1 FOR UPDATE', [id], client);
  if (!row) throw notFound('Species');
  return row;
}

async function saveSpecies(client: pg.PoolClient, data: SpeciesData, userId: number, id?: number): Promise<number> {
  const family = await one<{ id: number }>(
    `INSERT INTO families (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [data.familyName],
    client,
  );
  const values = [
    data.scientificName,
    data.authority,
    data.commonName,
    family.id,
    data.origin,
    data.iucnStatus,
    data.denrStatus,
    data.maskLocations,
    data.description,
    data.identificationNotes,
    data.habitatNotes,
    data.uses,
    data.propagation,
    data.elevationMinM,
    data.elevationMaxM,
    data.maxHeightM,
    data.woodDensity,
    data.floweringMonths,
    data.fruitingMonths,
    data.dataSources,
    userId,
  ];
  let speciesId: number;
  if (id) {
    const row = await maybeOne<{ id: number }>(
      `UPDATE species SET scientific_name = $1, authority = $2, common_name = $3, family_id = $4, origin = $5,
              iucn_status = $6, denr_status = $7, mask_locations = $8, description = $9, identification_notes = $10,
              habitat_notes = $11, uses = $12, propagation = $13, elevation_min_m = $14, elevation_max_m = $15,
              max_height_m = $16, wood_density = $17, flowering_months = $18, fruiting_months = $19, data_sources = $20,
              updated_by = $21
        WHERE id = $22 RETURNING id`,
      [...values, id],
      client,
    );
    if (!row) throw notFound('Species');
    speciesId = row.id;
  } else {
    const row = await one<{ id: number }>(
      `INSERT INTO species (scientific_name, authority, common_name, family_id, origin, iucn_status, denr_status,
                            mask_locations, description, identification_notes, habitat_notes, uses, propagation,
                            elevation_min_m, elevation_max_m, max_height_m, wood_density, flowering_months,
                            fruiting_months, data_sources, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $21)
       RETURNING id`,
      values,
      client,
    );
    speciesId = row.id;
  }

  await query('DELETE FROM species_local_names WHERE species_id = $1', [speciesId], client);
  for (const n of data.localNames) {
    await query(
      'INSERT INTO species_local_names (species_id, name, language) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [speciesId, n.name, n.language],
      client,
    );
  }
  await query('DELETE FROM species_traits WHERE species_id = $1', [speciesId], client);
  const traitRows = Object.entries(data.traits).flatMap(([trait, vals]) => [...new Set(vals ?? [])].map((v) => [trait, v]));
  if (traitRows.length) {
    await query(
      `INSERT INTO species_traits (species_id, trait, value)
       SELECT $1, t.trait, t.value FROM unnest($2::text[], $3::text[]) AS t(trait, value)`,
      [speciesId, traitRows.map((r) => r[0]), traitRows.map((r) => r[1])],
      client,
    );
  }
  // Remove only the pairs that were taken out, so the notes on pairs that stay ("how to tell them apart") are kept.
  const others = [...new Set(data.lookalikeIds)].filter((o) => o !== speciesId);
  await query(
    `DELETE FROM species_lookalikes
      WHERE (species_a = $1 OR species_b = $1)
        AND (CASE WHEN species_a = $1 THEN species_b ELSE species_a END) <> ALL($2::int[])`,
    [speciesId, others],
    client,
  );
  if (others.length) {
    await query(
      `INSERT INTO species_lookalikes (species_a, species_b)
       SELECT least($1::int, o), greatest($1::int, o) FROM unnest($2::int[]) AS o
        WHERE EXISTS (SELECT 1 FROM species WHERE id = o)
       ON CONFLICT DO NOTHING`,
      [speciesId, others],
      client,
    );
  }
  return speciesId;
}

speciesRouter.post('/', requirePermission('species.edit'), async (req, res) => {
  const user = currentUser(req);
  const data = speciesInputSchema.parse(req.body);
  const id = await tx(async (client) => {
    const newId = await saveSpecies(client, data, user.id);
    await audit(client, req, { action: 'species.create', entity: 'species', entityId: newId, summary: `Added ${data.commonName} (${data.scientificName})` });
    return newId;
  });
  invalidateTraitIndex();
  res.status(201).json({ species: await loadSpeciesDetail(id, user) });
});

speciesRouter.put('/:id', requirePermission('species.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const data = speciesInputSchema.parse(req.body);
  await tx(async (client) => {
    assertEditable((await lockSpecies(client, id)).status, user);
    await saveSpecies(client, data, user.id, id);
    await audit(client, req, { action: 'species.update', entity: 'species', entityId: id, summary: `Updated ${data.commonName} (${data.scientificName})` });
  });
  invalidateTraitIndex();
  res.json({ species: await loadSpeciesDetail(id, user) });
});

speciesRouter.patch('/:id/status', requirePermission('content.publish'), statusHandler('species'));

speciesRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const files = await tx(async (client) => {
    const sp = await maybeOne<{ name: string }>('SELECT common_name AS name FROM species WHERE id = $1 FOR UPDATE', [id], client);
    if (!sp) throw notFound('Species');
    const keys = await photoKeysFor(client, 'species_id = $1', [id]);
    await query('DELETE FROM species WHERE id = $1', [id], client);
    await audit(client, req, { action: 'species.delete', entity: 'species', entityId: id, summary: `Deleted ${sp.name}` });
    return keys;
  });
  await removeStoredImages(files);
  invalidateTraitIndex();
  res.status(204).end();
});

speciesRouter.post('/:id/photos', requirePermission('species.edit'), uploadLimiter, photoUpload, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const body = req.body as { data?: unknown } | undefined;
  const meta = photoMetaSchema.parse(parseJsonField(body?.data ?? '{}'));
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw badRequest('Choose at least one photo to upload.');
  await withStoredImages(files, (images) =>
    tx(async (client) => {
      assertEditable((await lockSpecies(client, id)).status, user);
      await insertPhotos(client, images, { speciesId: id }, meta.parts, user.id, meta);
      await audit(client, req, { action: 'photo.upload', entity: 'species', entityId: id, summary: `Uploaded ${images.length} reference photo(s)` });
    }),
  );
  res.status(201).json({ species: await loadSpeciesDetail(id, user) });
});
