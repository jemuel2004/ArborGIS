import { Router } from 'express';
import { z } from 'zod';
import { SITE_PROGRAM_LABELS, type PublishStatus } from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import { diversityIndices } from '../../../shared/ecology.js';
import { closeRing, ringAreaHa, ringCentroid, type Ring } from '../../../shared/geo.js';
import { batchInputSchema, contentStatusParam, idParam, siteInputSchema, survivalCheckSchema } from '../../../shared/schemas.js';
import type { BatchDTO, SessionUser, SiteDetail, SiteSummary } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { assertEditable, canView, statusFilter, statusHandler } from '../services/publishing.js';
import { Params } from '../services/tree-queries.js';
import { badRequest, currentUser, notFound, requirePermission } from '../utils/http.js';

export const sitesRouter = Router();

/** Parses PostgreSQL polygon output "((x1,y1),(x2,y2),…)" into a closed GeoJSON ring. */
export function parsePolygon(text: string | null): Ring | null {
  if (!text) return null;
  const points = [...text.matchAll(/\(\s*(-?[\d.eE+-]+)\s*,\s*(-?[\d.eE+-]+)\s*\)/g)].map(
    (m) => [Number(m[1]), Number(m[2])] as [number, number],
  );
  return points.length >= 3 ? closeRing(points) : null;
}

export const polygonLiteral = (ring: Ring): string => {
  const pts = ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1] ? ring.slice(0, -1) : ring;
  return `(${pts.map(([lng, lat]) => `(${lng},${lat})`).join(',')})`;
};

export const SITE_SUMMARY_SQL = `
  SELECT ps.id, ps.name, ps.program, ps.managing_org AS "managingOrg", ps.established_on AS "establishedOn",
         ps.center_lat AS "centerLat", ps.center_lng AS "centerLng", ps.area_ha AS "areaHa",
         ps.monitoring_interval_days AS "monitoringIntervalDays", ps.status, ps.published_at AS "publishedAt",
         coalesce(agg.planted, 0) AS planted, agg.alive,
         CASE WHEN agg.checked_planted > 0 THEN round(agg.alive::numeric / agg.checked_planted, 4)::float8 END AS "survivalRate",
         coalesce(agg.species_count, 0) AS "speciesCount", agg.last_checked AS "lastCheckedOn",
         (SELECT count(*)::int FROM trees t WHERE t.site_id = ps.id) AS "taggedTrees"
    FROM planting_sites ps
    LEFT JOIN LATERAL (
      SELECT sum(b.quantity)::int AS planted,
             sum(l.alive_count)::int AS alive,
             (sum(b.quantity) FILTER (WHERE l.batch_id IS NOT NULL))::int AS checked_planted,
             count(DISTINCT b.species_id)::int AS species_count,
             max(l.checked_on) AS last_checked
        FROM planting_batches b
        LEFT JOIN LATERAL (
          SELECT c.batch_id, c.alive_count, c.checked_on FROM survival_checks c
           WHERE c.batch_id = b.id ORDER BY c.checked_on DESC, c.id DESC LIMIT 1) l ON true
       WHERE b.site_id = ps.id) agg ON true`;

const listScopeSchema = z.object({ status: contentStatusParam });

sitesRouter.get('/', async (req, res) => {
  const { status } = listScopeSchema.parse(req.query);
  const p = new Params();
  const items = await query<SiteSummary>(
    `${SITE_SUMMARY_SQL} WHERE ${statusFilter('ps.status', 'sites', req.user, status, p)} ORDER BY ps.name`,
    p.values,
  );
  res.json({ items });
});

/** Outlines (or centres) of published planting sites for the map overlay (`status=all` for site managers). */
sitesRouter.get('/shapes', async (req, res) => {
  const { status } = listScopeSchema.parse(req.query);
  const p = new Params();
  const rows = await query<{ id: number; name: string; centerLat: number; centerLng: number; boundary: string | null }>(
    `SELECT id, name, center_lat AS "centerLat", center_lng AS "centerLng", boundary::text AS boundary
       FROM planting_sites WHERE ${statusFilter('status', 'sites', req.user, status, p)} ORDER BY name`,
    p.values,
  );
  res.json({ items: rows.map((r) => ({ ...r, boundary: parsePolygon(r.boundary) })) });
});

async function loadSiteDetail(id: number, viewer: SessionUser | undefined): Promise<SiteDetail> {
  const summary = await maybeOne<SiteSummary>(`${SITE_SUMMARY_SQL} WHERE ps.id = $1`, [id]);
  if (!summary || !canView(summary.status, 'sites', viewer)) throw notFound('Planting site');
  const canManage = can(viewer?.role, 'sites.edit');
  // On public pages only published species are named.
  const speciesVisible = canManage || can(viewer?.role, 'panel.access') ? 'true' : `s.status = 'published'`;
  const extra = await one<{ description: string | null; boundary: string | null; createdBy: SiteDetail['createdBy'] }>(
    `SELECT ps.description, ps.boundary::text AS boundary,
            CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS "createdBy"
       FROM planting_sites ps LEFT JOIN users u ON u.id = ps.created_by WHERE ps.id = $1`,
    [id],
  );
  const batches = await query<BatchDTO>(
    `SELECT b.id, b.quantity, b.planted_on AS "plantedOn", b.notes,
            json_build_object('id', s.id, 'commonName', s.common_name, 'scientificName', s.scientific_name,
                              'isThreatened', s.is_threatened) AS species,
            CASE WHEN e.id IS NULL THEN NULL ELSE json_build_object('id', e.id, 'title', e.title) END AS event,
            coalesce((SELECT json_agg(json_build_object('id', c.id, 'checkedOn', c.checked_on, 'aliveCount', c.alive_count,
                        'notes', c.notes, 'recordedBy', CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END)
                        ORDER BY c.checked_on DESC, c.id DESC)
                        FROM survival_checks c LEFT JOIN users u ON u.id = c.recorded_by WHERE c.batch_id = b.id), '[]') AS checks,
            (SELECT c.alive_count FROM survival_checks c WHERE c.batch_id = b.id ORDER BY c.checked_on DESC, c.id DESC LIMIT 1) AS "latestAlive"
       FROM planting_batches b
       JOIN species s ON s.id = b.species_id
       LEFT JOIN events e ON e.id = b.event_id
      WHERE b.site_id = $1 AND ${speciesVisible}
      ORDER BY b.planted_on DESC, b.id DESC`,
    [id],
  );
  for (const b of batches) b.survivalRate = b.latestAlive == null ? null : Math.round((b.latestAlive / b.quantity) * 10_000) / 10_000;

  // Diversity of what is (or was last known to be) growing at the site.
  const bySpecies = new Map<number, number>();
  for (const b of batches) bySpecies.set(b.species.id, (bySpecies.get(b.species.id) ?? 0) + (b.latestAlive ?? b.quantity));
  const trend = await query<{ checkedOn: string; rate: number }>(
    `SELECT c.checked_on AS "checkedOn", round(sum(c.alive_count)::numeric / sum(b.quantity), 4)::float8 AS rate
       FROM survival_checks c JOIN planting_batches b ON b.id = c.batch_id
      WHERE b.site_id = $1 GROUP BY c.checked_on ORDER BY c.checked_on`,
    [id],
  );
  return {
    ...summary,
    description: extra.description,
    boundary: parsePolygon(extra.boundary),
    createdBy: extra.createdBy,
    batches,
    diversity: diversityIndices([...bySpecies.values()]),
    survivalTrend: trend,
    canManage,
  };
}

sitesRouter.get('/:id', async (req, res) => {
  const site = await loadSiteDetail(idParam.parse(req.params.id), req.user);
  res.json({ site });
});

sitesRouter.patch('/:id/status', requirePermission('content.publish'), statusHandler('sites'));

function geometryFields(input: ReturnType<typeof siteInputSchema.parse>) {
  if (input.boundary) {
    const [lng, lat] = ringCentroid(input.boundary);
    return {
      boundary: polygonLiteral(input.boundary),
      areaHa: Math.max(0.01, Math.round(ringAreaHa(input.boundary) * 100) / 100),
      centerLat: input.centerLat ?? lat,
      centerLng: input.centerLng ?? lng,
    };
  }
  return { boundary: null, areaHa: null, centerLat: input.centerLat!, centerLng: input.centerLng! };
}

sitesRouter.post('/', requirePermission('sites.edit'), async (req, res) => {
  const user = currentUser(req);
  const input = siteInputSchema.parse(req.body);
  const geo = geometryFields(input);
  const id = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO planting_sites (name, description, program, managing_org, established_on, center_lat, center_lng,
                                   boundary, area_ha, monitoring_interval_days, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::polygon, $9, $10, $11) RETURNING id`,
      [input.name, input.description, input.program, input.managingOrg, input.establishedOn, geo.centerLat, geo.centerLng, geo.boundary, geo.areaHa, input.monitoringIntervalDays, user.id],
      client,
    );
    await audit(client, req, { action: 'site.create', entity: 'site', entityId: row.id, summary: `Created planting site ${input.name} (${SITE_PROGRAM_LABELS[input.program]})` });
    return row.id;
  });
  res.status(201).json({ site: await loadSiteDetail(id, req.user) });
});

sitesRouter.put('/:id', requirePermission('sites.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = siteInputSchema.parse(req.body);
  const geo = geometryFields(input);
  await tx(async (client) => {
    const current = await maybeOne<{ status: PublishStatus }>('SELECT status FROM planting_sites WHERE id = $1 FOR UPDATE', [id], client);
    if (!current) throw notFound('Planting site');
    assertEditable(current.status, user);
    const row = await maybeOne(
      `UPDATE planting_sites SET name = $2, description = $3, program = $4, managing_org = $5, established_on = $6,
              center_lat = $7, center_lng = $8, boundary = $9::polygon, area_ha = $10, monitoring_interval_days = $11
        WHERE id = $1 RETURNING id`,
      [id, input.name, input.description, input.program, input.managingOrg, input.establishedOn, geo.centerLat, geo.centerLng, geo.boundary, geo.areaHa, input.monitoringIntervalDays],
      client,
    );
    if (!row) throw notFound('Planting site');
    await audit(client, req, { action: 'site.update', entity: 'site', entityId: id, summary: `Updated planting site ${input.name}` });
  });
  res.json({ site: await loadSiteDetail(id, req.user) });
});

sitesRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const row = await maybeOne<{ name: string }>('DELETE FROM planting_sites WHERE id = $1 RETURNING name', [id], client);
    if (!row) throw notFound('Planting site');
    await audit(client, req, { action: 'site.delete', entity: 'site', entityId: id, summary: `Deleted planting site ${row.name}` });
  });
  res.status(204).end();
});

sitesRouter.post('/:id/batches', requirePermission('sites.edit'), async (req, res) => {
  const user = currentUser(req);
  const siteId = idParam.parse(req.params.id);
  const input = batchInputSchema.parse(req.body);
  await tx(async (client) => {
    const site = await maybeOne<{ name: string }>('SELECT name FROM planting_sites WHERE id = $1', [siteId], client);
    if (!site) throw notFound('Planting site');
    const species = await maybeOne<{ name: string }>('SELECT common_name AS name FROM species WHERE id = $1', [input.speciesId], client);
    if (!species) throw badRequest('The selected species does not exist.', { speciesId: ['Choose a species'] });
    if (input.eventId && !(await maybeOne('SELECT 1 FROM events WHERE id = $1', [input.eventId], client))) {
      throw badRequest('The selected event does not exist.');
    }
    await query(
      `INSERT INTO planting_batches (site_id, species_id, quantity, planted_on, event_id, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [siteId, input.speciesId, input.quantity, input.plantedOn, input.eventId, input.notes, user.id],
      client,
    );
    await audit(client, req, {
      action: 'batch.create',
      entity: 'site',
      entityId: siteId,
      summary: `Recorded ${input.quantity} ${species.name} planted at ${site.name}`,
    });
  });
  res.status(201).json({ site: await loadSiteDetail(siteId, req.user) });
});

export const batchesRouter = Router();

batchesRouter.delete('/:id', requirePermission('sites.edit'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const siteId = await tx(async (client) => {
    const row = await maybeOne<{ siteId: number }>('DELETE FROM planting_batches WHERE id = $1 RETURNING site_id AS "siteId"', [id], client);
    if (!row) throw notFound('Planting batch');
    await audit(client, req, { action: 'batch.delete', entity: 'site', entityId: row.siteId, summary: `Deleted planting batch #${id}` });
    return row.siteId;
  });
  res.json({ site: await loadSiteDetail(siteId, req.user) });
});

batchesRouter.post('/:id/checks', requirePermission('sites.edit'), async (req, res) => {
  const user = currentUser(req);
  const batchId = idParam.parse(req.params.id);
  const input = survivalCheckSchema.parse(req.body);
  const siteId = await tx(async (client) => {
    const batch = await maybeOne<{ siteId: number; quantity: number; plantedOn: string }>(
      'SELECT site_id AS "siteId", quantity, planted_on AS "plantedOn" FROM planting_batches WHERE id = $1',
      [batchId],
      client,
    );
    if (!batch) throw notFound('Planting batch');
    if (input.aliveCount > batch.quantity) {
      throw badRequest('Surviving seedlings cannot exceed the number planted.', { aliveCount: [`At most ${batch.quantity}`] });
    }
    if (input.checkedOn < batch.plantedOn) throw badRequest('A survival check cannot be before the planting date.', { checkedOn: ['Must be on or after the planting date'] });
    await query(
      `INSERT INTO survival_checks (batch_id, checked_on, alive_count, notes, recorded_by) VALUES ($1, $2, $3, $4, $5)`,
      [batchId, input.checkedOn, input.aliveCount, input.notes, user.id],
      client,
    );
    await audit(client, req, {
      action: 'survival.create',
      entity: 'site',
      entityId: batch.siteId,
      summary: `Survival check: ${input.aliveCount}/${batch.quantity} alive (batch #${batchId})`,
    });
    return batch.siteId;
  });
  res.status(201).json({ site: await loadSiteDetail(siteId, req.user) });
});

export const checksRouter = Router();

checksRouter.delete('/:id', requirePermission('sites.edit'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const siteId = await tx(async (client) => {
    const row = await maybeOne<{ siteId: number }>(
      `DELETE FROM survival_checks c USING planting_batches b WHERE c.id = $1 AND b.id = c.batch_id RETURNING b.site_id AS "siteId"`,
      [id],
      client,
    );
    if (!row) throw notFound('Survival check');
    await audit(client, req, { action: 'survival.delete', entity: 'site', entityId: row.siteId, summary: `Deleted survival check #${id}` });
    return row.siteId;
  });
  res.json({ site: await loadSiteDetail(siteId, req.user) });
});
