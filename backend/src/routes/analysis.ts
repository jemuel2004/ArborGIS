import { Router } from 'express';
import {
  HABITAT_LABELS,
  MONTH_NAMES,
  SPECIES_ORIGIN_LABELS,
  type HotspotMetric,
  type SpeciesOrigin,
} from '../../../shared/constants.js';
import { CARBON_FRACTION, CO2_PER_CARBON, diversityIndices } from '../../../shared/ecology.js';
import { ringAreaM2, ringBbox } from '../../../shared/geo.js';
import { z } from 'zod';
import type { PublishStatus } from '../../../shared/constants.js';
import { areaAnalysisSchema, choroplethQuerySchema, hotspotQuerySchema, qp, recommendQuerySchema } from '../../../shared/schemas.js';
import type { AreaAnalysis, ChoroplethValue, HotspotCell, Recommendation, RecommendationResponse, SpeciesRef, SessionUser } from '../../../shared/types.js';
import { maybeOne, one, query } from '../db/pool.js';
import { SPECIES_THUMB_SQL } from '../services/photos.js';
import { canView } from '../services/publishing.js';
import { PUBLIC_TREE_ROW, PUBLIC_TREE_SQL_NO_JOIN, Params, locationExpr, treeVisibility } from '../services/tree-queries.js';
import { notFound } from '../utils/http.js';
import { speciesSummaries } from './species.js';

export const analysisRouter = Router();
const MARGIN = 0.06; // prefilter margin (degrees) so generalised locations near the edge are still considered

/** `?scope=manage` lets staff analyse every record from the Admin Panel; otherwise analyses use public records. */
const scopeSchema = z.object({ scope: qp(z.enum(['public', 'manage']).default('public')) });

/** CTE of active trees the viewer may see, with the coordinates they are allowed to use. */
function visibleTreesCte(viewer: SessionUser | undefined, scope: 'public' | 'manage', p: Params, extraWhere = ''): string {
  const loc = locationExpr(viewer);
  return `vt AS (
    SELECT t.id, t.species_id, t.status, coalesce(s.is_threatened, false) AS threatened, s.wood_density,
           ${loc.lat} AS lat, ${loc.lng} AS lng
      FROM trees t LEFT JOIN species s ON s.id = t.species_id
     WHERE ${treeVisibility({ scope }, viewer, p)} AND t.status <> 'removed' ${extraWhere})`;
}

const pointInFeatureSql = (pt: string, featureAlias: string) => `
  EXISTS (SELECT 1 FROM layer_feature_rings r
           WHERE r.feature_id = ${featureAlias}.id AND NOT r.is_hole
             AND r.bbox @> box(${pt}, ${pt}) AND r.ring @> ${pt}
             AND NOT EXISTS (SELECT 1 FROM layer_feature_rings h
                              WHERE h.feature_id = ${featureAlias}.id AND h.part = r.part AND h.is_hole
                                AND h.bbox @> box(${pt}, ${pt}) AND h.ring @> ${pt}))`;

analysisRouter.post('/area', async (req, res) => {
  const input = areaAnalysisSchema.parse(req.body);
  const { scope } = scopeSchema.parse(req.query);
  const p = new Params();
  let bbox: [number, number, number, number];
  let shape: string;
  let areaM2: number;
  if (input.kind === 'polygon') {
    bbox = ringBbox(input.ring);
    const literal = `(${input.ring.map(([lng, lat]) => `(${lng},${lat})`).join(',')})`;
    shape = `point(vt.lng, vt.lat) <@ ${p.add(literal)}::polygon`;
    areaM2 = ringAreaM2(input.ring);
  } else {
    const [lng, lat] = input.center;
    const dLat = input.radiusM / 111_320;
    const dLng = input.radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
    bbox = [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
    shape = `haversine_m(${p.add(lat)}, ${p.add(lng)}, vt.lat, vt.lng) <= ${p.add(input.radiusM)}`;
    areaM2 = Math.PI * input.radiusM ** 2;
  }
  const prefilter = `AND point(t.longitude, t.latitude) <@ box(point(${p.add(bbox[0] - MARGIN)}, ${p.add(bbox[1] - MARGIN)}), point(${p.add(bbox[2] + MARGIN)}, ${p.add(bbox[3] + MARGIN)}))`;
  const row = await one<{
    trees: number;
    alive: number;
    threatened: number;
    unidentified: number;
    speciesCounts: { speciesId: number; count: number }[];
    agbKg: number;
    measured: number;
    ids: number[];
  }>(
    `WITH ${visibleTreesCte(req.user, scope, p, prefilter)},
          area AS (SELECT * FROM vt WHERE ${shape})
     SELECT (SELECT count(*)::int FROM area) AS trees,
            (SELECT count(*)::int FROM area WHERE status = 'alive') AS alive,
            (SELECT count(*)::int FROM area WHERE threatened AND status = 'alive') AS threatened,
            (SELECT count(*)::int FROM area WHERE species_id IS NULL) AS unidentified,
            (SELECT coalesce(json_agg(json_build_object('speciesId', species_id, 'count', n) ORDER BY n DESC), '[]')
               FROM (SELECT species_id, count(*)::int AS n FROM area WHERE species_id IS NOT NULL AND status = 'alive' GROUP BY species_id) x) AS "speciesCounts",
            (SELECT coalesce(sum(agb_kg(lm.dbh_cm, lm.height_m, a.wood_density)), 0)::float8
               FROM area a JOIN LATERAL (SELECT m.dbh_cm, m.height_m FROM tree_measurements m
                                         WHERE m.tree_id = a.id AND m.dbh_cm IS NOT NULL
                                         ORDER BY m.observed_on DESC, m.id DESC LIMIT 1) lm ON true
              WHERE a.status = 'alive') AS "agbKg",
            (SELECT count(*)::int FROM area a WHERE a.status = 'alive'
                AND EXISTS (SELECT 1 FROM tree_measurements m WHERE m.tree_id = a.id AND m.dbh_cm IS NOT NULL)) AS measured,
            (SELECT coalesce(array_agg(id), '{}') FROM (SELECT id FROM area LIMIT 5000) z) AS ids`,
    p.values,
  );
  const summaries = await speciesSummaries(row.speciesCounts.slice(0, 10).map((s) => s.speciesId));
  const carbonKg = row.agbKg * CARBON_FRACTION;
  const result: AreaAnalysis = {
    areaM2: Math.round(areaM2),
    trees: row.trees,
    alive: row.alive,
    threatenedTrees: row.threatened,
    diversity: diversityIndices(row.speciesCounts.map((s) => s.count)),
    carbon: {
      agbKg: Math.round(row.agbKg),
      carbonKg: Math.round(carbonKg),
      co2eKg: Math.round(carbonKg * CO2_PER_CARBON),
      treesMeasured: row.measured,
    },
    topSpecies: row.speciesCounts.slice(0, 10).flatMap((s) => {
      const sp = summaries.get(s.speciesId);
      return sp
        ? [{ species: { id: sp.id, commonName: sp.commonName, scientificName: sp.scientificName, isThreatened: sp.isThreatened }, count: s.count }]
        : [];
    }),
    unidentified: row.unidentified,
    treeIds: row.ids,
  };
  res.json(result);
});

analysisRouter.get('/hotspots', async (req, res) => {
  const { cell, metric } = hotspotQuerySchema.parse(req.query);
  const { scope } = scopeSchema.parse(req.query);
  const p = new Params();
  const cellParam = p.add(cell);
  // Cell sizes are multiples of the 0.05° masking grid, so aggregating true positions reveals nothing finer.
  const rows = await query<{ gy: number; gx: number; trees: number; species: number; tt: number; ts: number }>(
    `SELECT floor(t.latitude / ${cellParam})::int AS gy, floor(t.longitude / ${cellParam})::int AS gx,
            count(*)::int AS trees, count(DISTINCT t.species_id)::int AS species,
            (count(*) FILTER (WHERE s.is_threatened))::int AS tt,
            (count(DISTINCT t.species_id) FILTER (WHERE s.is_threatened))::int AS ts
       FROM trees t LEFT JOIN species s ON s.id = t.species_id
      WHERE ${treeVisibility({ scope }, req.user, p)} AND t.status = 'alive'
      GROUP BY 1, 2`,
    p.values,
  );
  const pick: Record<HotspotMetric, (r: (typeof rows)[number]) => number> = {
    trees: (r) => r.trees,
    species: (r) => r.species,
    threatened_trees: (r) => r.tt,
    threatened_species: (r) => r.ts,
  };
  const cells: HotspotCell[] = rows
    .map((r) => ({
      lat: Math.round(r.gy * cell * 1e6) / 1e6,
      lng: Math.round(r.gx * cell * 1e6) / 1e6,
      size: cell,
      value: pick[metric](r),
      trees: r.trees,
      species: r.species,
      threatenedTrees: r.tt,
      threatenedSpecies: r.ts,
    }))
    .filter((c) => c.value > 0)
    .sort((a, b) => b.value - a.value);
  res.json({ cells, metric, cell });
});

analysisRouter.get('/choropleth', async (req, res) => {
  const { layerId, metric } = choroplethQuerySchema.parse(req.query);
  const { scope } = scopeSchema.parse(req.query);
  const layer = await maybeOne<{ status: PublishStatus; name: string }>('SELECT status, name FROM map_layers WHERE id = $1', [layerId]);
  if (!layer || !canView(layer.status, 'layers', req.user)) throw notFound('Map layer');
  const p = new Params();
  const layerParam = p.add(layerId);
  const pt = 'point(vt.lng, vt.lat)';
  const counts = await query<{ featureId: number; trees: number; species: number; threatened: number }>(
    `WITH ${visibleTreesCte(req.user, scope, p, "AND t.status = 'alive'")}
     SELECT x.feature_id AS "featureId", count(*)::int AS trees, count(DISTINCT vt.species_id)::int AS species,
            (count(*) FILTER (WHERE vt.threatened))::int AS threatened
       FROM vt
       CROSS JOIN LATERAL (
         SELECT f.id AS feature_id FROM layer_features f
          WHERE f.layer_id = ${layerParam} AND f.bbox @> box(${pt}, ${pt}) AND ${pointInFeatureSql(pt, 'f')}
          LIMIT 1) x
      GROUP BY x.feature_id`,
    p.values,
  );
  const features = await query<{ id: number; name: string | null }>('SELECT id, name FROM layer_features WHERE layer_id = $1', [layerId]);
  const byId = new Map(counts.map((c) => [c.featureId, c]));
  const values: ChoroplethValue[] = features.map((f) => {
    const c = byId.get(f.id);
    return { featureId: f.id, name: f.name, value: c ? (metric === 'trees' ? c.trees : metric === 'species' ? c.species : c.threatened) : 0 };
  });
  res.json({ values, metric, layer: layer.name });
});

/** Boundary features (from "boundary" layers) that contain a point. */
export async function areasAt(lat: number, lng: number): Promise<{ name: string | null; layer: string }[]> {
  const pt = `point($2, $1)`;
  return query<{ name: string | null; layer: string }>(
    `SELECT f.name, l.name AS layer
       FROM layer_features f JOIN map_layers l ON l.id = f.layer_id
      WHERE l.category IN ('boundary', 'protected_area') AND l.status = 'published'
        AND f.bbox @> box(${pt}, ${pt}) AND ${pointInFeatureSql(pt, 'f')}
      ORDER BY l.category, l.name LIMIT 10`,
    [lat, lng],
  );
}

analysisRouter.get('/recommend', async (req, res) => {
  const q = recommendQuerySchema.parse(req.query);
  const radiusM = q.radiusKm * 1000;
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.cos((q.lat * Math.PI) / 180));
  const p = new Params();
  const lat = p.add(q.lat);
  const lng = p.add(q.lng);
  const prefilter = `AND point(t.longitude, t.latitude) <@ box(point(${p.add(q.lng - dLng - MARGIN)}, ${p.add(q.lat - dLat - MARGIN)}), point(${p.add(q.lng + dLng + MARGIN)}, ${p.add(q.lat + dLat + MARGIN)}))`;
  const nearby = await query<{ speciesId: number; n: number }>(
    `WITH ${visibleTreesCte(req.user, 'public', p, `AND ${PUBLIC_TREE_ROW('t')} ${prefilter}`)}
     SELECT species_id AS "speciesId", count(*)::int AS n FROM vt
      WHERE species_id IS NOT NULL AND haversine_m(${lat}, ${lng}, vt.lat, vt.lng) <= ${p.add(radiusM)}
      GROUP BY species_id`,
    p.values,
  );
  const nearbyBySpecies = new Map(nearby.map((n) => [n.speciesId, n.n]));
  const species = await query<{
    id: number;
    origin: SpeciesOrigin;
    commonName: string;
    scientificName: string;
    isThreatened: boolean;
    elevationMinM: number | null;
    elevationMaxM: number | null;
    habitats: string[] | null;
    thumbUrl: string | null;
  }>(
    `SELECT s.id, s.origin, s.common_name AS "commonName", s.scientific_name AS "scientificName", s.is_threatened AS "isThreatened",
            s.elevation_min_m AS "elevationMinM", s.elevation_max_m AS "elevationMaxM", ${SPECIES_THUMB_SQL('s')} AS "thumbUrl",
            (SELECT array_agg(value) FROM species_traits st WHERE st.species_id = s.id AND st.trait = 'habitat') AS habitats
       FROM species s WHERE s.status = 'published'`,
  );

  const scored: { id: number; score: number; reasons: string[]; nearby: number }[] = [];
  for (const s of species) {
    if (s.origin !== 'native' && s.origin !== 'endemic') continue;
    const habitats = new Set(s.habitats ?? []);
    const reasons: string[] = [];
    let score = 10;
    if (q.habitat) {
      const mangroveOnly = habitats.size > 0 && [...habitats].every((h) => h === 'mangrove');
      if ((q.habitat === 'mangrove') !== habitats.has('mangrove') && (q.habitat === 'mangrove' || mangroveOnly)) continue;
      if (habitats.has(q.habitat)) {
        score += 35;
        reasons.push(`Grows in ${HABITAT_LABELS[q.habitat].toLowerCase()}`);
      } else if (habitats.size > 0) {
        score -= 30;
      }
    }
    if (q.elevationM != null && s.elevationMinM != null && s.elevationMaxM != null) {
      if (q.elevationM >= s.elevationMinM && q.elevationM <= s.elevationMaxM) {
        score += 25;
        reasons.push(`Suited to ${s.elevationMinM.toLocaleString()}–${s.elevationMaxM.toLocaleString()} m elevation`);
      } else {
        const gap = q.elevationM < s.elevationMinM ? s.elevationMinM - q.elevationM : q.elevationM - s.elevationMaxM;
        if (gap > 300) continue;
        score += gap <= 100 ? 0 : -20;
        reasons.push(`Near the edge of its elevation range (${s.elevationMinM}–${s.elevationMaxM} m)`);
      }
    }
    const n = nearbyBySpecies.get(s.id) ?? 0;
    if (n > 0) {
      score += Math.min(25, 8 + 6 * Math.log2(n + 1));
      reasons.push(`${n} verified tree${n === 1 ? '' : 's'} recorded within ${q.radiusKm} km`);
    }
    if (s.isThreatened) {
      score += 10;
      reasons.push('Threatened – planting supports its recovery');
    }
    if (s.origin === 'endemic') {
      score += 5;
      reasons.push('Found only in the Philippines');
    } else reasons.push(`${SPECIES_ORIGIN_LABELS[s.origin]} to the Philippines`);
    if (score > 15) scored.push({ id: s.id, score: Math.round(score), reasons, nearby: n });
  }
  scored.sort((a, b) => b.score - a.score || b.nearby - a.nearby);
  const top = scored.slice(0, 12);
  const summaries = await speciesSummaries(top.map((t) => t.id));
  const recommendations: Recommendation[] = top.flatMap((t) => {
    const sp = summaries.get(t.id);
    return sp ? [{ species: sp, score: t.score, reasons: t.reasons, nearbyRecords: t.nearby }] : [];
  });
  const avoid = species
    .filter((s) => (s.origin === 'introduced' || s.origin === 'invasive') && (nearbyBySpecies.get(s.id) ?? 0) > 0)
    .map((s) => ({
      species: { id: s.id, commonName: s.commonName, scientificName: s.scientificName, isThreatened: s.isThreatened, thumbUrl: s.thumbUrl } satisfies SpeciesRef & {
        thumbUrl: string | null;
      },
      origin: s.origin,
      nearbyRecords: nearbyBySpecies.get(s.id) ?? 0,
    }))
    .sort((a, b) => b.nearbyRecords - a.nearbyRecords)
    .slice(0, 6);
  const body: RecommendationResponse = { recommendations, avoid, area: await areasAt(q.lat, q.lng) };
  res.json(body);
});

/** Flowering / fruiting calendar of native species with their mother trees. */
analysisRouter.get('/calendar', async (_req, res) => {
  const items = await query<{
    id: number;
    commonName: string;
    scientificName: string;
    isThreatened: boolean;
    origin: SpeciesOrigin;
    floweringMonths: number[];
    fruitingMonths: number[];
    motherTrees: number;
    thumbUrl: string | null;
  }>(
    `SELECT s.id, s.common_name AS "commonName", s.scientific_name AS "scientificName", s.is_threatened AS "isThreatened",
            s.origin, s.flowering_months AS "floweringMonths", s.fruiting_months AS "fruitingMonths", ${SPECIES_THUMB_SQL('s')} AS "thumbUrl",
            (SELECT count(*)::int FROM trees t WHERE t.species_id = s.id AND t.is_mother_tree AND t.status = 'alive'
                AND ${PUBLIC_TREE_ROW('t')}) AS "motherTrees"
       FROM species s
      WHERE s.origin IN ('native', 'endemic') AND s.status = 'published'
      ORDER BY s.common_name`,
  );
  // Months where at least one mother tree was observed fruiting adds field evidence to the reference data.
  const observed = await query<{ speciesId: number; month: number }>(
    `SELECT DISTINCT t.species_id AS "speciesId", extract(month FROM m.observed_on)::int AS month
       FROM tree_measurements m JOIN trees t ON t.id = m.tree_id
      WHERE 'fruiting' = ANY(m.phenology) AND ${PUBLIC_TREE_SQL_NO_JOIN}`,
  );
  const observedBy = new Map<number, number[]>();
  for (const o of observed) observedBy.set(o.speciesId, [...(observedBy.get(o.speciesId) ?? []), o.month]);
  res.json({
    months: MONTH_NAMES,
    items: items.map((i) => ({ ...i, observedFruitingMonths: (observedBy.get(i.id) ?? []).sort((a, b) => a - b) })),
  });
});
