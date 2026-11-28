/** SQL building blocks shared by every endpoint that reads trees (map, registry, exports, analysis). */
import { can } from '../../../shared/permissions.js';
import type { TreeFilters } from '../../../shared/schemas.js';
import type { SessionUser } from '../../../shared/types.js';
import { forbidden, likePattern } from '../utils/http.js';
import { PHOTO_JSON } from './photos.js';

/** Collects positional parameters while a query is being assembled. */
export class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

type Viewer = SessionUser | null | undefined;

/** Staff see exact coordinates of every tree; everyone else sees sensitive species generalised. */
export const seesExactLocations = (viewer: Viewer): boolean => can(viewer?.role, 'locations.sensitive');

/**
 * Coordinate expressions the viewer is allowed to see. Requires aliases `t` (trees) and `s` (species).
 * Sensitive species are snapped to a 0.05° grid unless the viewer is staff or recorded the tree.
 */
export function locationExpr(viewer: Viewer): { lat: string; lng: string; masked: string } {
  if (seesExactLocations(viewer)) return { lat: 't.latitude', lng: 't.longitude', masked: 'false' };
  const own = viewer ? `coalesce(t.created_by = ${Math.trunc(Number(viewer.id))}, false)` : 'false';
  const masked = `(coalesce(s.mask_locations, false) AND NOT ${own})`;
  return {
    lat: `(CASE WHEN ${masked} THEN mask_coord(t.latitude) ELSE t.latitude END)`,
    lng: `(CASE WHEN ${masked} THEN mask_coord(t.longitude) ELSE t.longitude END)`,
    masked,
  };
}

/**
 * The record's own part of being public: verified by an expert and not unpublished by an administrator. For
 * subqueries that already know the species is published (e.g. counts on a species page). `a` is the trees alias.
 */
export const PUBLIC_TREE_ROW = (a = 't') => `(${a}.verification = 'verified' AND ${a}.publication = 'published')`;

/**
 * A record the public may see: verified by an expert, published, and of a published species. Requires aliases t
 * and s. This one rule decides what the Public Portal shows on the map, in lists, exports, statistics and analyses.
 */
export const PUBLIC_TREE_SQL = `(${PUBLIC_TREE_ROW()} AND s.status = 'published')`;
/** The same rule for queries that do not join species. */
export const PUBLIC_TREE_SQL_NO_JOIN = `(${PUBLIC_TREE_ROW()} AND EXISTS (SELECT 1 FROM species vs WHERE vs.id = t.species_id AND vs.status = 'published'))`;

/**
 * Which records a viewer may see (aliases t and s). Public scope: published records plus the viewer's own.
 * Manage scope (staff, Admin Panel): every record except rejected ones unless `verification` asks for them.
 */
export function treeVisibility(f: Pick<Partial<TreeFilters>, 'scope' | 'verification'>, viewer: Viewer, p: Params): string {
  const own = () => (viewer ? `t.created_by = ${p.add(viewer.id)}` : null);
  if (f.scope === 'manage') {
    if (!can(viewer?.role, 'records.view_all')) throw forbidden('The management view of tree records is limited to staff.');
    return f.verification ? `t.verification = ${p.add(f.verification)}` : `t.verification <> 'rejected'`;
  }
  if (f.verification === 'verified') return PUBLIC_TREE_SQL;
  if (f.verification) {
    // Records that are not public yet: only their recorder sees them here (staff use the manage scope).
    const mine = own();
    return mine ? `(t.verification = ${p.add(f.verification)} AND ${mine})` : 'false';
  }
  const mine = own();
  return mine ? `(${PUBLIC_TREE_SQL} OR ${mine})` : PUBLIC_TREE_SQL;
}

/** WHERE clause for the shared tree filters. Uses aliases t, s and (when `needsLatest`) lm. */
export function treeWhere(f: Partial<TreeFilters>, viewer: Viewer, p: Params): { sql: string; needsLatest: boolean } {
  const w: string[] = [];
  let needsLatest = false;

  if (f.status === 'active') w.push(`t.status = 'alive'`);
  else if (f.status) w.push(`t.status = ${p.add(f.status)}`);

  w.push(treeVisibility(f, viewer, p));
  // Combined with the visibility above, unpublished records reach visitors and contributors only when they are their own.
  if (f.publication) w.push(`t.publication = ${p.add(f.publication)}`);

  if (f.ids?.length) w.push(`t.id = ANY(${p.add(f.ids)}::int[])`);
  if (f.speciesId) w.push(`t.species_id = ${p.add(f.speciesId)}`);
  if (f.familyId) w.push(`s.family_id = ${p.add(f.familyId)}`);
  if (f.siteId) w.push(`t.site_id = ${p.add(f.siteId)}`);
  if (f.origin) w.push(`t.origin = ${p.add(f.origin)}`);
  if (f.speciesOrigin) w.push(`s.origin = ${p.add(f.speciesOrigin)}`);
  if (f.threatened !== undefined) w.push(`coalesce(s.is_threatened, false) = ${p.add(f.threatened)}`);
  if (f.heritage !== undefined) w.push(`t.is_heritage = ${p.add(f.heritage)}`);
  if (f.mother !== undefined) w.push(`t.is_mother_tree = ${p.add(f.mother)}`);
  if (f.health) {
    w.push(`lm.health = ${p.add(f.health)}`);
    needsLatest = true;
  }
  if (f.from) w.push(`t.created_at >= ${p.add(f.from)}::date`);
  if (f.to) w.push(`t.created_at < (${p.add(f.to)}::date + 1)`);
  if (f.mine) w.push(viewer ? `t.created_by = ${p.add(viewer.id)}` : 'false');
  if (f.adopted) {
    w.push(
      viewer
        ? `EXISTS (SELECT 1 FROM tree_adoptions ta WHERE ta.tree_id = t.id AND ta.user_id = ${p.add(viewer.id)})`
        : 'false',
    );
  }
  if (f.q) {
    const like = p.add(likePattern(f.q));
    const locality = can(viewer?.role, 'records.view_all') ? ` OR t.locality ILIKE ${like}` : '';
    w.push(
      `(t.code ILIKE ${like} OR s.common_name ILIKE ${like} OR s.scientific_name ILIKE ${like} OR t.suggested_name ILIKE ${like}${locality})`,
    );
  }
  return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', needsLatest };
}

/** Columns of a TreeSummary (requires TREE_FROM). */
export function treeSummaryColumns(viewer: Viewer): string {
  const loc = locationExpr(viewer);
  return `
    t.id, t.code, t.suggested_name AS "suggestedName",
    round(${loc.lat}::numeric, 6)::float8 AS latitude,
    round(${loc.lng}::numeric, 6)::float8 AS longitude,
    ${loc.masked} AS masked,
    t.status, t.verification, t.publication, coalesce(${PUBLIC_TREE_SQL}, false) AS "isPublic", t.origin,
    t.is_heritage AS "isHeritage", t.is_mother_tree AS "isMotherTree", t.created_at AS "createdAt",
    CASE WHEN s.id IS NULL THEN NULL ELSE json_build_object('id', s.id, 'commonName', s.common_name,
      'scientificName', s.scientific_name, 'isThreatened', s.is_threatened) END AS species,
    CASE WHEN ps.id IS NULL THEN NULL ELSE json_build_object('id', ps.id, 'name', ps.name) END AS site,
    CASE WHEN lm.id IS NULL THEN NULL ELSE json_build_object('observedOn', lm.observed_on, 'dbhCm', lm.dbh_cm,
      'heightM', lm.height_m, 'health', lm.health) END AS "latestMeasurement",
    (SELECT ${PHOTO_JSON('p')} FROM photos p WHERE p.tree_id = t.id
      ORDER BY (p.part = 'whole') DESC, p.id LIMIT 1) AS "coverPhoto",
    (SELECT ${PHOTO_JSON('sp')} FROM photos sp WHERE sp.species_id = t.species_id
      ORDER BY (sp.part = 'whole') DESC, sp.id LIMIT 1) AS "speciesPhoto",
    CASE WHEN ru.id IS NULL THEN NULL ELSE json_build_object('id', ru.id, 'fullName', ru.full_name) END AS "recordedBy",
    (current_date - lm.observed_on) AS "daysSinceMeasured"`;
}

export const TREE_FROM = `
  FROM trees t
  LEFT JOIN species s ON s.id = t.species_id
  LEFT JOIN planting_sites ps ON ps.id = t.site_id
  LEFT JOIN users ru ON ru.id = t.created_by
  LEFT JOIN LATERAL (
    SELECT m.id, m.observed_on, m.dbh_cm, m.height_m, m.health
      FROM tree_measurements m
     WHERE m.tree_id = t.id
     ORDER BY m.observed_on DESC, m.id DESC
     LIMIT 1) lm ON true`;

/** Minimal FROM for queries that only need species attributes (and optionally the latest measurement). */
export const treeFromLite = (withLatest: boolean) => `
  FROM trees t
  LEFT JOIN species s ON s.id = t.species_id
  ${
    withLatest
      ? `LEFT JOIN LATERAL (SELECT m.health FROM tree_measurements m WHERE m.tree_id = t.id
           ORDER BY m.observed_on DESC, m.id DESC LIMIT 1) lm ON true`
      : ''
  }`;
