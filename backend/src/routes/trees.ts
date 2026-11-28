import { Router, type Request } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import {
  HEALTH_STATES,
  RAPID_CONDITION_LABELS,
  TREE_ORIGINS,
  TREE_STATUSES,
  type HealthState,
  type TreePublication,
} from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import { abovegroundBiomassKg, CARBON_FRACTION, CO2_PER_CARBON } from '../../../shared/ecology.js';
import {
  adoptSchema,
  exportQuerySchema,
  idParam,
  importOptionsSchema,
  latitude,
  longitude,
  measurementInputSchema,
  nearbyQuerySchema,
  observationDate,
  photoMetaSchema,
  rapidAssessmentSchema,
  treeCreateSchema,
  treeFilterSchema,
  treeListQuerySchema,
  treePublicationSchema,
  treeUpdateSchema,
  verifySchema,
} from '../../../shared/schemas.js';
import type {
  AdoptionDTO,
  CarbonEstimate,
  ImportReport,
  MapPoint,
  MeasurementDTO,
  NearbyTree,
  SessionUser,
  TreeDetail,
  TreeSummary,
} from '../../../shared/types.js';
import { DEFAULT_WOOD_DENSITY } from '../../../shared/constants.js';
import { maybeOne, one, pool, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { parseCsv, textOf, toCsv, xmlEscape } from '../utils/csv.js';
import { badRequest, conflict, currentUser, forbidden, notFound, parseJsonField, requireAuth, requirePermission } from '../utils/http.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import {
  PHOTO_JSON,
  dataFileUpload,
  insertPhotos,
  photoKeysFor,
  photoUpload,
  removeStoredImages,
  withStoredImages,
} from '../services/photos.js';
import {
  PUBLIC_TREE_SQL,
  Params,
  TREE_FROM,
  locationExpr,
  seesExactLocations,
  treeFromLite,
  treeSummaryColumns,
  treeVisibility,
  treeWhere,
} from '../services/tree-queries.js';

export const treesRouter = Router();
const MAX_POINTS = 30_000;

// ── Helpers ──────────────────────────────────────────────────────────────────
interface TreeAccessRow {
  id: number;
  code: string;
  createdBy: number | null;
  verification: string;
  speciesId: number | null;
  status: string;
  masked: boolean;
  isPublic: boolean;
  publication: TreePublication;
  adoptedByViewer: boolean;
}

/**
 * Loads a tree the viewer may see: public records for everyone; any record for staff and for its recorder; and a
 * record that was taken off the public map for the people who adopted it while it was public.
 */
async function loadAccess(id: number, viewer: SessionUser | undefined, db: pg.Pool | pg.PoolClient = pool, lock = false) {
  const loc = locationExpr(viewer);
  const row = await maybeOne<TreeAccessRow>(
    `SELECT t.id, t.code, t.created_by AS "createdBy", t.verification, t.species_id AS "speciesId", t.status,
            ${loc.masked} AS masked, coalesce(${PUBLIC_TREE_SQL}, false) AS "isPublic", t.publication,
            EXISTS (SELECT 1 FROM tree_adoptions a WHERE a.tree_id = t.id AND a.user_id = $2) AS "adoptedByViewer"
       FROM trees t LEFT JOIN species s ON s.id = t.species_id
      WHERE t.id = $1 ${lock ? 'FOR UPDATE OF t' : ''}`,
    [id, viewer?.id ?? null],
    db,
  );
  if (!row) throw notFound('Tree');
  const followsUnpublished = row.adoptedByViewer && row.publication === 'unpublished' && row.verification === 'verified';
  if (!row.isPublic && !can(viewer?.role, 'records.view_all') && row.createdBy !== viewer?.id && !followsUnpublished) throw notFound('Tree');
  return row;
}

/** Contributors may only pick published species; staff may also use species that are still being prepared. */
async function speciesSelectable(speciesId: number, staff: boolean, db: pg.Pool | pg.PoolClient = pool): Promise<boolean> {
  return !!(await maybeOne(`SELECT 1 FROM species WHERE id = $1 AND (status = 'published' OR $2::boolean)`, [speciesId, staff], db));
}

async function isAdopter(treeId: number, userId: number | undefined): Promise<boolean> {
  if (!userId) return false;
  return !!(await maybeOne('SELECT 1 FROM tree_adoptions WHERE tree_id = $1 AND user_id = $2', [treeId, userId]));
}

function permissions(viewer: SessionUser | undefined, tree: TreeAccessRow, adopted: boolean) {
  const role = viewer?.role;
  const owner = !!viewer && tree.createdBy === viewer.id;
  const pendingOwn = owner && tree.verification === 'pending';
  return {
    canEdit: can(role, 'records.edit_all') || pendingOwn,
    canDelete: can(role, 'records.delete') || pendingOwn,
    canVerify: can(role, 'records.verify'),
    canPublish: can(role, 'records.publish'),
    canMeasure: !!viewer && (can(role, 'records.edit_all') || owner || adopted) && tree.status !== 'removed',
    canSeeExact: can(role, 'locations.sensitive') || owner || !tree.masked,
  };
}

function carbonFrom(measurements: MeasurementDTO[], woodDensity: number | null): CarbonEstimate | null {
  const m = measurements.find((x) => x.dbhCm != null && x.dbhCm > 0);
  if (!m || m.dbhCm == null) return null;
  const { agbKg, method } = abovegroundBiomassKg(m.dbhCm, m.heightM, woodDensity);
  const carbonKg = agbKg * CARBON_FRACTION;
  return {
    method,
    observedOn: m.observedOn,
    dbhCm: m.dbhCm,
    heightM: m.heightM,
    woodDensity: woodDensity ?? DEFAULT_WOOD_DENSITY,
    woodDensityIsDefault: woodDensity == null,
    agbKg: Math.round(agbKg * 10) / 10,
    carbonKg: Math.round(carbonKg * 10) / 10,
    co2eKg: Math.round(carbonKg * CO2_PER_CARBON * 10) / 10,
  };
}

async function loadMeasurements(treeId: number, hideNotes: boolean): Promise<MeasurementDTO[]> {
  return query<MeasurementDTO>(
    `SELECT m.id, m.observed_on AS "observedOn", m.dbh_cm AS "dbhCm", m.height_m AS "heightM",
            m.crown_width_m AS "crownWidthM", m.health, m.phenology, m.threats,
            ${hideNotes ? 'NULL' : 'm.notes'} AS notes, m.assessment_label AS "assessmentLabel", m.created_at AS "createdAt",
            CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS "recordedBy",
            coalesce((SELECT json_agg(${PHOTO_JSON('p')} ORDER BY p.id) FROM photos p WHERE p.measurement_id = m.id), '[]') AS photos
       FROM tree_measurements m LEFT JOIN users u ON u.id = m.recorded_by
      WHERE m.tree_id = $1
      ORDER BY m.observed_on DESC, m.id DESC`,
    [treeId],
  );
}

export async function loadTreeDetail(id: number, viewer: SessionUser | undefined): Promise<TreeDetail> {
  const access = await loadAccess(id, viewer);
  const loc = locationExpr(viewer);
  const row = await one<TreeDetail & { woodDensity: number | null; adoptionCount: number; myAdoption: { nickname: string | null } | null }>(
    `SELECT ${treeSummaryColumns(viewer)},
            CASE WHEN ${loc.masked} THEN NULL ELSE t.accuracy_m END AS "accuracyM",
            CASE WHEN ${loc.masked} THEN NULL ELSE t.elevation_m END AS "elevationM",
            t.location_source AS "locationSource",
            CASE WHEN ${loc.masked} THEN NULL ELSE t.locality END AS locality,
            t.planted_on AS "plantedOn",
            CASE WHEN ${loc.masked} THEN NULL ELSE t.notes END AS notes,
            t.id_method AS "idMethod", t.verified_at AS "verifiedAt", t.verification_note AS "verificationNote",
            t.updated_at AS "updatedAt", s.wood_density AS "woodDensity",
            CASE WHEN vu.id IS NULL THEN NULL ELSE json_build_object('id', vu.id, 'fullName', vu.full_name) END AS "verifiedBy",
            t.unpublished_at AS "unpublishedAt", t.unpublish_reason AS "unpublishReason",
            CASE WHEN uu.id IS NULL THEN NULL ELSE json_build_object('id', uu.id, 'fullName', uu.full_name) END AS "unpublishedBy",
            CASE WHEN s.id IS NULL THEN NULL ELSE json_build_object('origin', s.origin, 'iucnStatus', s.iucn_status,
              'denrStatus', s.denr_status, 'family', (SELECT name FROM families WHERE id = s.family_id)) END AS "speciesDetail",
            coalesce((SELECT json_agg(${PHOTO_JSON('p')} ORDER BY p.id DESC) FROM photos p WHERE p.tree_id = t.id), '[]') AS photos,
            (SELECT count(*)::int FROM tree_adoptions a WHERE a.tree_id = t.id) AS "adoptionCount",
            (SELECT json_build_object('nickname', a.nickname) FROM tree_adoptions a WHERE a.tree_id = t.id AND a.user_id = $2) AS "myAdoption"
       ${TREE_FROM}
       LEFT JOIN users vu ON vu.id = t.verified_by
       LEFT JOIN users uu ON uu.id = t.unpublished_by
      WHERE t.id = $1`,
    [id, viewer?.id ?? null],
  );
  const measurements = await loadMeasurements(id, access.masked);
  const adopted = row.myAdoption !== null;
  const { woodDensity, adoptionCount, myAdoption, ...rest } = row;
  // Why a record was taken off the public map is for staff and for the person who recorded it.
  const seesWhy = can(viewer?.role, 'records.view_all') || (!!viewer && access.createdBy === viewer.id);
  return {
    ...rest,
    unpublishReason: seesWhy ? rest.unpublishReason : null,
    unpublishedBy: seesWhy ? rest.unpublishedBy : null,
    measurements,
    carbon: carbonFrom(measurements, woodDensity),
    adoption: { count: adoptionCount, adoptedByMe: adopted, nickname: myAdoption?.nickname ?? null },
    permissions: permissions(viewer, access, adopted),
  };
}

async function loadSummary(id: number, viewer: SessionUser | undefined): Promise<TreeSummary> {
  return one<TreeSummary>(`SELECT ${treeSummaryColumns(viewer)} ${TREE_FROM} WHERE t.id = $1`, [id]);
}

function bodyData(req: Request): unknown {
  return parseJsonField((req.body as { data?: unknown } | undefined)?.data);
}

// ── Map points, list, lookup ─────────────────────────────────────────────────
treesRouter.get('/points', async (req, res) => {
  const filters = treeFilterSchema.parse(req.query);
  const p = new Params();
  const { sql, needsLatest } = treeWhere(filters, req.user, p);
  const loc = locationExpr(req.user);
  const result = await pool.query<MapPoint>({
    text: `SELECT t.id, round(${loc.lat}::numeric, 6)::float8, round(${loc.lng}::numeric, 6)::float8,
                  CASE WHEN t.species_id IS NULL THEN 2 WHEN s.is_threatened THEN 1 ELSE 0 END,
                  ((${loc.masked})::int + (t.verification = 'pending')::int * 2 + (t.status <> 'alive')::int * 4
                    + t.is_heritage::int * 8 + t.is_mother_tree::int * 16 + (t.publication = 'unpublished')::int * 32),
                  coalesce(t.species_id, 0)
             ${treeFromLite(needsLatest)} ${sql}
            ORDER BY t.id LIMIT ${MAX_POINTS + 1}`,
    values: p.values,
    rowMode: 'array',
  });
  const truncated = result.rows.length > MAX_POINTS;
  const points = truncated ? result.rows.slice(0, MAX_POINTS) : result.rows;
  res.json({ points, truncated, total: points.length });
});

treesRouter.get('/', async (req, res) => {
  const q = treeListQuerySchema.parse(req.query);
  const p = new Params();
  const { sql, needsLatest } = treeWhere(q, req.user, p);
  const order = {
    recent: 't.created_at DESC, t.id DESC',
    oldest: 't.created_at ASC, t.id',
    code: 't.code',
    species: 's.common_name NULLS LAST, t.code',
    due: 'lm.observed_on ASC NULLS FIRST, t.id',
  }[q.sort];
  const total = await one<{ n: number }>(`SELECT count(*)::int AS n ${treeFromLite(needsLatest)} ${sql}`, p.values);
  const items = await query<TreeSummary>(
    `SELECT ${treeSummaryColumns(req.user)} ${TREE_FROM} ${sql}
      ORDER BY ${order} LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  res.json({ items, total: total.n, page: q.page, pageSize: q.pageSize });
});

treesRouter.get('/nearby', async (req, res) => {
  const q = nearbyQuerySchema.parse(req.query);
  const dLat = q.radius / 111_320;
  const dLng = q.radius / (111_320 * Math.cos((q.lat * Math.PI) / 180));
  const p = new Params();
  const lat = p.add(q.lat);
  const lng = p.add(q.lng);
  const where = [
    `point(t.longitude, t.latitude) <@ box(point(${p.add(q.lng - dLng)}, ${p.add(q.lat - dLat)}), point(${p.add(q.lng + dLng)}, ${p.add(q.lat + dLat)}))`,
    // Staff check against every record; others against what they may see (public records and their own).
    treeVisibility({ scope: can(req.user?.role, 'records.view_all') ? 'manage' : 'public' }, req.user, p),
    `t.status <> 'removed'`,
  ];
  if (!seesExactLocations(req.user)) {
    where.push(`NOT (coalesce(s.mask_locations, false) AND t.created_by IS DISTINCT FROM ${p.add(req.user?.id ?? null)}::int)`);
  }
  if (q.speciesId) where.push(`t.species_id = ${p.add(q.speciesId)}`);
  const items = await query<NearbyTree>(
    `SELECT * FROM (
       SELECT t.id, t.code, t.status, round(haversine_m(${lat}, ${lng}, t.latitude, t.longitude)::numeric, 1)::float8 AS "distanceM",
              CASE WHEN s.id IS NULL THEN NULL ELSE json_build_object('id', s.id, 'commonName', s.common_name,
                'scientificName', s.scientific_name, 'isThreatened', s.is_threatened) END AS species
         FROM trees t LEFT JOIN species s ON s.id = t.species_id
        WHERE ${where.join(' AND ')}) x
      WHERE "distanceM" <= ${p.add(q.radius)}
      ORDER BY "distanceM" LIMIT 10`,
    p.values,
  );
  res.json({ items });
});

treesRouter.get('/adoptions', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const rows = await query<TreeSummary & { nickname: string | null; adoptedAt: string }>(
    `SELECT ${treeSummaryColumns(user)}, a.nickname, a.adopted_at AS "adoptedAt"
       ${TREE_FROM} JOIN tree_adoptions a ON a.tree_id = t.id AND a.user_id = $1
      ORDER BY a.adopted_at DESC`,
    [user.id],
  );
  const items: AdoptionDTO[] = rows.map(({ nickname, adoptedAt, ...tree }) => ({ tree, nickname, adoptedAt }));
  res.json({ items });
});

treesRouter.get('/code/:code', async (req, res) => {
  const code = z.string().trim().toUpperCase().regex(/^ARB-\d{6}$/).parse(req.params.code);
  const row = await maybeOne<{ id: number }>('SELECT id FROM trees WHERE code = $1', [code]);
  if (!row) throw notFound('Tree');
  await loadAccess(row.id, req.user);
  res.json({ id: row.id });
});

// ── Export ───────────────────────────────────────────────────────────────────
interface ExportRow {
  code: string;
  commonName: string | null;
  scientificName: string | null;
  family: string | null;
  latitude: number;
  longitude: number;
  masked: boolean;
  accuracyM: number | null;
  locality: string | null;
  status: string;
  verification: string;
  origin: string;
  isHeritage: boolean;
  isMotherTree: boolean;
  observedOn: string | null;
  dbhCm: number | null;
  heightM: number | null;
  health: string | null;
  recordedOn: string;
}

treesRouter.get('/export', async (req, res) => {
  const q = exportQuerySchema.parse(req.query);
  const p = new Params();
  const { sql } = treeWhere(q, req.user, p);
  const loc = locationExpr(req.user);
  const rows = await query<ExportRow>(
    `SELECT t.code, s.common_name AS "commonName", s.scientific_name AS "scientificName", f.name AS family,
            round(${loc.lat}::numeric, 6)::float8 AS latitude, round(${loc.lng}::numeric, 6)::float8 AS longitude,
            ${loc.masked} AS masked,
            CASE WHEN ${loc.masked} THEN NULL ELSE t.accuracy_m END AS "accuracyM",
            CASE WHEN ${loc.masked} THEN NULL ELSE t.locality END AS locality,
            t.status, t.verification, t.origin, t.is_heritage AS "isHeritage", t.is_mother_tree AS "isMotherTree",
            lm.observed_on AS "observedOn", lm.dbh_cm AS "dbhCm", lm.height_m AS "heightM", lm.health,
            to_char(t.created_at, 'YYYY-MM-DD') AS "recordedOn"
       ${TREE_FROM}
       LEFT JOIN families f ON f.id = s.family_id
       ${sql}
      ORDER BY t.code LIMIT 100000`,
    p.values,
  );
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const send = (body: string, type: string, ext: string) => {
    res.setHeader('Content-Type', `${type}; charset=utf-8`);
    res.setHeader('Content-Disposition', `attachment; filename="arborgis-trees-${stamp}.${ext}"`);
    res.send(body);
  };

  if (q.format === 'csv') {
    const columns = [
      ['code', 'Tree code'],
      ['commonName', 'Common name'],
      ['scientificName', 'Scientific name'],
      ['family', 'Family'],
      ['latitude', 'Latitude'],
      ['longitude', 'Longitude'],
      ['masked', 'Location generalised'],
      ['accuracyM', 'GPS accuracy (m)'],
      ['locality', 'Locality'],
      ['status', 'Status'],
      ['verification', 'Verification'],
      ['origin', 'Origin'],
      ['isHeritage', 'Heritage tree'],
      ['isMotherTree', 'Mother tree'],
      ['observedOn', 'Last measured'],
      ['dbhCm', 'DBH (cm)'],
      ['heightM', 'Height (m)'],
      ['health', 'Health'],
      ['recordedOn', 'Recorded on'],
    ].map(([key, label]) => ({ key: key!, label: label! }));
    return send(toCsv(columns, rows as unknown as Record<string, unknown>[]), 'text/csv', 'csv');
  }
  if (q.format === 'geojson') {
    const fc = {
      type: 'FeatureCollection',
      features: rows.map(({ latitude: lat, longitude: lng, ...props }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lng, lat] },
        properties: props,
      })),
    };
    return send(JSON.stringify(fc), 'application/geo+json', 'geojson');
  }
  if (q.format === 'kml') {
    const placemarks = rows
      .map(
        (r) => `    <Placemark>
      <name>${xmlEscape(`${r.code} – ${r.commonName ?? 'Unidentified'}`)}</name>
      <description>${xmlEscape(
        [r.scientificName, `Status: ${r.status}`, r.dbhCm ? `DBH ${r.dbhCm} cm` : null, r.masked ? 'Location generalised' : null]
          .filter(Boolean)
          .join(' · '),
      )}</description>
      <Point><coordinates>${r.longitude},${r.latitude},0</coordinates></Point>
    </Placemark>`,
      )
      .join('\n');
    return send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <name>ArborGIS trees</name>\n${placemarks}\n  </Document>\n</kml>\n`,
      'application/vnd.google-earth.kml+xml',
      'kml',
    );
  }
  // Darwin Core occurrence records (identified trees only).
  const dwc = rows
    .filter((r) => r.scientificName)
    .map((r) => ({
      occurrenceID: `urn:arborgis:tree:${r.code}`,
      basisOfRecord: 'HumanObservation',
      eventDate: r.observedOn ?? r.recordedOn,
      scientificName: r.scientificName,
      vernacularName: r.commonName,
      family: r.family,
      kingdom: 'Plantae',
      taxonRank: 'species',
      decimalLatitude: r.latitude,
      decimalLongitude: r.longitude,
      geodeticDatum: 'WGS84',
      coordinateUncertaintyInMeters: r.masked ? 3900 : (r.accuracyM ?? ''),
      country: 'Philippines',
      countryCode: 'PH',
      locality: r.locality ?? '',
      occurrenceStatus: r.status === 'removed' ? 'absent' : 'present',
      degreeOfEstablishment: r.origin === 'planted' ? 'cultivated' : '',
      identificationVerificationStatus: r.verification === 'verified' ? 'verified by expert' : 'unverified',
      informationWithheld: r.masked ? 'Exact coordinates withheld for a sensitive species' : '',
      dataGeneralizations: r.masked ? 'Coordinates generalised to a 0.05-degree grid' : '',
    }));
  const keys = Object.keys(dwc[0] ?? { occurrenceID: '' });
  return send(toCsv(keys.map((k) => ({ key: k, label: k })), dwc), 'text/csv', 'dwc.csv');
});

// ── Import (staff) ───────────────────────────────────────────────────────────
const importRow = z.object({
  latitude,
  longitude,
  species: z.string().trim().min(2, 'Species is required').max(120),
  dbhCm: z.number().positive().max(1500).nullable(),
  heightM: z.number().positive().max(100).nullable(),
  health: z.enum(HEALTH_STATES).nullable(),
  observedOn: observationDate.nullable(),
  origin: z.enum(TREE_ORIGINS),
  status: z.enum(TREE_STATUSES),
  locality: z.string().trim().max(200).nullable(),
  notes: z.string().trim().max(2000).nullable(),
});
type ImportRow = z.infer<typeof importRow>;

const HEADER_ALIASES: Record<string, keyof ImportRow> = {
  lat: 'latitude',
  latitude: 'latitude',
  y: 'latitude',
  decimallatitude: 'latitude',
  lng: 'longitude',
  lon: 'longitude',
  long: 'longitude',
  longitude: 'longitude',
  x: 'longitude',
  decimallongitude: 'longitude',
  species: 'species',
  scientificname: 'species',
  scientific_name: 'species',
  commonname: 'species',
  common_name: 'species',
  dbh: 'dbhCm',
  dbh_cm: 'dbhCm',
  dbhcm: 'dbhCm',
  height: 'heightM',
  height_m: 'heightM',
  heightm: 'heightM',
  health: 'health',
  condition: 'health',
  date: 'observedOn',
  observed_on: 'observedOn',
  observedon: 'observedOn',
  eventdate: 'observedOn',
  origin: 'origin',
  status: 'status',
  locality: 'locality',
  location: 'locality',
  notes: 'notes',
  remarks: 'notes',
};

function normaliseRecord(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const target = HEADER_ALIASES[key.trim().toLowerCase().replace(/[\s-]+/g, '_')] ?? HEADER_ALIASES[key.trim().toLowerCase().replace(/[\s_-]+/g, '')];
    if (target && out[target] === undefined) out[target] = value;
  }
  const num = (v: unknown) => (v === '' || v == null ? null : Number(v));
  const str = (v: unknown) => {
    const s = textOf(v).trim();
    return s === '' ? null : s;
  };
  return {
    latitude: num(out.latitude),
    longitude: num(out.longitude),
    species: str(out.species) ?? '',
    dbhCm: num(out.dbhCm),
    heightM: num(out.heightM),
    health: str(out.health)?.toLowerCase() ?? null,
    observedOn: str(out.observedOn)?.slice(0, 10) ?? null,
    origin: str(out.origin)?.toLowerCase() ?? 'unknown',
    status: str(out.status)?.toLowerCase() ?? 'alive',
    locality: str(out.locality),
    notes: str(out.notes),
  };
}

function readImportFile(file: Express.Multer.File): Record<string, unknown>[] {
  const text = file.buffer.toString('utf8');
  const name = file.originalname.toLowerCase();
  if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
    const rows = parseCsv(text);
    const header = rows.shift();
    if (!header) throw badRequest('The CSV file is empty.');
    return rows.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i] ?? ''])));
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw badRequest('Upload a .csv file or a GeoJSON file with Point features.');
  }
  const fc = z
    .object({
      type: z.literal('FeatureCollection'),
      features: z.array(
        z.object({
          geometry: z.object({ type: z.literal('Point'), coordinates: z.tuple([z.number(), z.number()]).rest(z.number()) }),
          properties: z.record(z.string(), z.unknown()).nullable().optional(),
        }),
      ),
    })
    .safeParse(json);
  if (!fc.success) throw badRequest('GeoJSON must be a FeatureCollection of Point features.');
  return fc.data.features.map((f) => ({
    ...(f.properties ?? {}),
    longitude: f.geometry.coordinates[0],
    latitude: f.geometry.coordinates[1],
  }));
}

treesRouter.post('/import', requirePermission('records.import'), uploadLimiter, dataFileUpload(5), async (req, res) => {
  const user = currentUser(req);
  const options = importOptionsSchema.parse(parseJsonField((req.body as { data?: unknown } | undefined)?.data ?? '{}'));
  if (!req.file) throw badRequest('Choose a CSV or GeoJSON file to import.');
  const records = readImportFile(req.file);
  if (records.length === 0) throw badRequest('The file contains no rows.');
  if (records.length > 5000) throw badRequest('Import at most 5,000 trees per file.');

  const speciesRows = await query<{ id: number; key: string }>(
    `SELECT id, lower(scientific_name) AS key FROM species UNION ALL SELECT id, lower(common_name) FROM species`,
  );
  const speciesByName = new Map(speciesRows.map((r) => [r.key, r.id]));
  const errors: ImportReport['errors'] = [];
  const valid: (ImportRow & { speciesId: number })[] = [];
  records.forEach((record, i) => {
    const rowNo = i + 2;
    const parsed = importRow.safeParse(normaliseRecord(record));
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      errors.push({ row: rowNo, message: `${issue.path.join('.') || 'row'}: ${issue.message}` });
      return;
    }
    const speciesId = speciesByName.get(parsed.data.species.toLowerCase());
    if (!speciesId) {
      errors.push({ row: rowNo, message: `Unknown species "${parsed.data.species}" – add it to the catalog first.` });
      return;
    }
    valid.push({ ...parsed.data, speciesId });
  });

  const report: ImportReport = { dryRun: options.dryRun, totalRows: records.length, validRows: valid.length, created: 0, errors: errors.slice(0, 200) };
  if (options.dryRun || errors.length > 0) return void res.json(report);

  const verified = options.markVerified && can(user.role, 'records.verify');
  report.created = await tx(async (client) => {
    for (const r of valid) {
      const tree = await one<{ id: number }>(
        `INSERT INTO trees (species_id, latitude, longitude, location_source, locality, origin, status, verification, id_method,
                            notes, created_by, verified_by, verified_at)
         VALUES ($1, $2, $3, 'import', $4, $5, $6, $7, 'import', $8, $9, $10, $11) RETURNING id`,
        [r.speciesId, r.latitude, r.longitude, r.locality, r.origin, r.status, verified ? 'verified' : 'pending', r.notes, user.id, verified ? user.id : null, verified ? new Date() : null],
        client,
      );
      if (r.dbhCm != null || r.heightM != null || r.health) {
        await query(
          `INSERT INTO tree_measurements (tree_id, observed_on, dbh_cm, height_m, health, recorded_by)
           VALUES ($1, coalesce($2::date, current_date), $3, $4, $5, $6)`,
          [tree.id, r.observedOn, r.dbhCm, r.heightM, r.health ?? (r.status === 'dead' ? 'dead' : 'healthy'), user.id],
          client,
        );
      }
    }
    await audit(client, req, {
      action: 'tree.import',
      entity: 'tree',
      summary: `Imported ${valid.length} trees from ${req.file!.originalname}`,
      meta: { verified },
    });
    return valid.length;
  });
  res.status(201).json(report);
});

// ── Single tree ──────────────────────────────────────────────────────────────
treesRouter.get('/:id', async (req, res) => {
  const tree = await loadTreeDetail(idParam.parse(req.params.id), req.user);
  res.json({ tree });
});

treesRouter.post('/', requirePermission('records.create'), uploadLimiter, photoUpload, async (req, res) => {
  const user = currentUser(req);
  const input = treeCreateSchema.parse(bodyData(req));
  if (input.clientId) {
    const existing = await maybeOne<{ id: number; code: string }>(
      'SELECT id, code FROM trees WHERE client_ref = $1 AND created_by = $2',
      [input.clientId, user.id],
    );
    if (existing) return void res.status(200).json({ ...existing, duplicate: true });
  }
  const staff = can(user.role, 'records.edit_all');
  if (input.speciesId && !(await speciesSelectable(input.speciesId, staff))) {
    throw badRequest('The selected species does not exist.', { speciesId: ['Choose a species from the list'] });
  }
  if (input.siteId && !(await maybeOne('SELECT 1 FROM planting_sites WHERE id = $1', [input.siteId]))) {
    throw badRequest('The selected planting site does not exist.');
  }
  const selfVerified = can(user.role, 'records.verify') && input.speciesId != null;
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];

  const created = await withStoredImages(files, (images) =>
    tx(async (client) => {
      const tree = await one<{ id: number; code: string }>(
        `INSERT INTO trees (species_id, suggested_name, latitude, longitude, accuracy_m, elevation_m, location_source, locality,
                            origin, verification, id_method, is_heritage, is_mother_tree, site_id, planted_on, notes, client_ref,
                            created_by, verified_by, verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
         RETURNING id, code`,
        [
          input.speciesId,
          input.suggestedName,
          input.latitude,
          input.longitude,
          input.accuracyM,
          input.elevationM,
          input.locationSource,
          input.locality,
          input.origin,
          selfVerified ? 'verified' : 'pending',
          selfVerified && input.idMethod === 'manual' ? 'expert' : input.idMethod,
          staff && input.isHeritage,
          staff && input.isMotherTree,
          staff ? input.siteId : null,
          input.plantedOn,
          input.notes,
          input.clientId ?? null,
          user.id,
          selfVerified ? user.id : null,
          selfVerified ? new Date() : null,
        ],
        client,
      );
      let measurementId: number | null = null;
      if (input.measurement) {
        const m = input.measurement;
        const row = await one<{ id: number }>(
          `INSERT INTO tree_measurements (tree_id, observed_on, dbh_cm, height_m, crown_width_m, health, phenology, threats,
                                          notes, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [tree.id, m.observedOn, m.dbhCm, m.heightM, m.crownWidthM, m.health, m.phenology, m.threats, m.notes, user.id],
          client,
        );
        measurementId = row.id;
        if (m.health === 'dead') await query(`UPDATE trees SET status = 'dead' WHERE id = $1`, [tree.id], client);
      }
      await insertPhotos(client, images, { treeId: tree.id, measurementId }, input.photoParts, user.id);
      await audit(client, req, {
        action: 'tree.create',
        entity: 'tree',
        entityId: tree.id,
        summary: `Recorded tree ${tree.code}${images.length ? ` with ${images.length} photo(s)` : ''}`,
      });
      return tree;
    }),
  );
  res.status(201).json({ id: created.id, code: created.code, duplicate: false });
});

const UPDATE_COLUMNS: Record<string, string> = {
  speciesId: 'species_id',
  suggestedName: 'suggested_name',
  latitude: 'latitude',
  longitude: 'longitude',
  accuracyM: 'accuracy_m',
  elevationM: 'elevation_m',
  locationSource: 'location_source',
  locality: 'locality',
  origin: 'origin',
  plantedOn: 'planted_on',
  siteId: 'site_id',
  isHeritage: 'is_heritage',
  isMotherTree: 'is_mother_tree',
  notes: 'notes',
  status: 'status',
};
const STAFF_ONLY_FIELDS = new Set(['isHeritage', 'isMotherTree', 'siteId']);

treesRouter.patch('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = treeUpdateSchema.parse(req.body);
  const staff = can(user.role, 'records.edit_all');
  await tx(async (client) => {
    const tree = await loadAccess(id, user, client, true);
    const perms = permissions(user, tree, false);
    if (!perms.canEdit) throw forbidden('Only staff can edit a record after it has been reviewed.');
    const provided = Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined);
    if (!staff && provided.some((k) => STAFF_ONLY_FIELDS.has(k))) throw forbidden('Only staff can change heritage, mother-tree or site details.');
    if (input.speciesId && !(await speciesSelectable(input.speciesId, staff, client))) {
      throw badRequest('The selected species does not exist.');
    }
    if ((input.latitude === undefined) !== (input.longitude === undefined)) throw badRequest('Send latitude and longitude together.');
    const p = new Params();
    const sets = provided.filter((k) => k in UPDATE_COLUMNS).map((k) => `${UPDATE_COLUMNS[k]} = ${p.add((input as Record<string, unknown>)[k])}`);
    const speciesChanged = input.speciesId !== undefined && input.speciesId !== tree.speciesId;
    if (speciesChanged && tree.verification === 'verified' && !can(user.role, 'records.verify')) {
      sets.push(`verification = 'pending'`, 'verified_by = NULL', 'verified_at = NULL');
    }
    if (input.speciesId === null && tree.verification === 'verified') {
      sets.push(`verification = 'pending'`, 'verified_by = NULL', 'verified_at = NULL');
    }
    if (sets.length === 0) return;
    await query(`UPDATE trees SET ${sets.join(', ')} WHERE id = ${p.add(id)}`, p.values, client);
    await audit(client, req, { action: 'tree.update', entity: 'tree', entityId: id, summary: `Edited ${tree.code}: ${provided.join(', ')}` });
  });
  res.json({ tree: await loadTreeDetail(id, user) });
});

treesRouter.delete('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const files = await tx(async (client) => {
    const tree = await loadAccess(id, user, client, true);
    if (!permissions(user, tree, false).canDelete) throw forbidden('Only administrators can delete reviewed records.');
    const keys = await photoKeysFor(client, 'tree_id = $1', [id]);
    await query('DELETE FROM trees WHERE id = $1', [id], client);
    await audit(client, req, { action: 'tree.delete', entity: 'tree', entityId: id, summary: `Deleted tree ${tree.code}` });
    return keys;
  });
  await removeStoredImages(files);
  res.status(204).end();
});

treesRouter.post('/:id/verify', requirePermission('records.verify'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = verifySchema.parse(req.body);
  await tx(async (client) => {
    const tree = await loadAccess(id, user, client, true);
    const speciesId = input.speciesId ?? tree.speciesId;
    if (input.decision === 'verified' && !speciesId) {
      throw badRequest('Choose the correct species before verifying.', { speciesId: ['Required to verify'] });
    }
    if (input.speciesId && !(await maybeOne('SELECT 1 FROM species WHERE id = $1', [input.speciesId], client))) {
      throw badRequest('The selected species does not exist.');
    }
    await query(
      `UPDATE trees SET verification = $2, species_id = $3, verified_by = $4, verified_at = now(), verification_note = $5,
              id_method = CASE WHEN $3::int IS DISTINCT FROM species_id THEN 'expert' ELSE id_method END
        WHERE id = $1`,
      [id, input.decision, speciesId, user.id, input.note],
      client,
    );
    const species = speciesId
      ? await maybeOne<{ name: string }>('SELECT common_name AS name FROM species WHERE id = $1', [speciesId], client)
      : null;
    await notify(
      client,
      [tree.createdBy],
      input.decision === 'verified'
        ? { kind: 'tree.verified', title: `${tree.code} was verified`, body: species ? `Confirmed as ${species.name}.` : null, link: `/trees/${id}` }
        : { kind: 'tree.rejected', title: `${tree.code} needs another look`, body: input.note, link: `/trees/${id}` },
      user.id,
    );
    await audit(client, req, {
      action: `tree.${input.decision === 'verified' ? 'verify' : 'reject'}`,
      entity: 'tree',
      entityId: id,
      summary: `${input.decision === 'verified' ? 'Verified' : 'Rejected'} ${tree.code}${species ? ` as ${species.name}` : ''}`,
    });
  });
  res.json({ tree: await loadTreeDetail(id, user) });
});

/**
 * Publish a record on the public map, or take it off with a reason (administrators: `records.publish`). The
 * verification is not touched: an unpublished record stays verified, visible to staff, its recorder and its
 * adopters, and is public again as soon as it is published.
 */
treesRouter.patch('/:id/publication', requirePermission('records.publish'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = treePublicationSchema.parse(req.body);
  await tx(async (client) => {
    const tree = await loadAccess(id, user, client, true);
    if (tree.publication === input.publication) return;
    const unpublish = input.publication === 'unpublished';
    await query(
      `UPDATE trees SET publication = $2::text,
              unpublished_at = CASE WHEN $2::text = 'unpublished' THEN now() END,
              unpublished_by = CASE WHEN $2::text = 'unpublished' THEN $3::int END,
              unpublish_reason = CASE WHEN $2::text = 'unpublished' THEN $4::text END
        WHERE id = $1`,
      [id, input.publication, user.id, unpublish ? input.reason : null],
      client,
    );
    await audit(client, req, {
      action: unpublish ? 'tree.unpublish' : 'tree.publish',
      entity: 'tree',
      entityId: id,
      summary: unpublish
        ? `Took ${tree.code} off the public map${input.reason ? `: ${input.reason}` : ''}`
        : `Published ${tree.code} on the public map again`,
      meta: { from: tree.publication, to: input.publication },
    });
    await notify(
      client,
      [tree.createdBy],
      unpublish
        ? {
            kind: 'tree.unpublished',
            title: `${tree.code} was taken off the public map`,
            body: input.reason ?? 'It stays verified, and you can still open it from My contributions.',
            link: `/trees/${id}`,
          }
        : {
            kind: 'tree.published',
            title: `${tree.code} is published on the public map again`,
            body: tree.verification === 'verified' ? null : 'It appears on the map once an expert verifies it.',
            link: `/trees/${id}`,
          },
      user.id,
    );
  });
  res.json({ tree: await loadTreeDetail(id, user) });
});

// ── Measurements & photos ────────────────────────────────────────────────────
treesRouter.post('/:id/measurements', requireAuth, uploadLimiter, photoUpload, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = measurementInputSchema.parse(bodyData(req));
  const tree = await loadAccess(id, user);
  if (!permissions(user, tree, await isAdopter(id, user.id)).canMeasure) {
    throw forbidden('Only staff, the recorder or adopters can add measurements to this tree.');
  }
  if (input.clientId) {
    const existing = await maybeOne<{ id: number }>('SELECT id FROM tree_measurements WHERE client_ref = $1', [input.clientId]);
    if (existing) return void res.status(200).json({ id: existing.id, duplicate: true });
  }
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const measurementId = await withStoredImages(files, (images) =>
    tx(async (client) => {
      const row = await one<{ id: number }>(
        `INSERT INTO tree_measurements (tree_id, observed_on, dbh_cm, height_m, crown_width_m, health, phenology, threats,
                                        notes, client_ref, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [id, input.observedOn, input.dbhCm, input.heightM, input.crownWidthM, input.health, input.phenology, input.threats, input.notes, input.clientId ?? null, user.id],
        client,
      );
      if (input.health === 'dead') await query(`UPDATE trees SET status = 'dead' WHERE id = $1 AND status = 'alive'`, [id], client);
      await insertPhotos(client, images, { treeId: id, measurementId: row.id }, input.photoParts, user.id);
      const adopters = await query<{ userId: number }>('SELECT user_id AS "userId" FROM tree_adoptions WHERE tree_id = $1', [id], client);
      await notify(
        client,
        [...adopters.map((a) => a.userId), tree.createdBy],
        { kind: 'tree.measured', title: `New update on ${tree.code}`, body: `Condition: ${input.health}.`, link: `/trees/${id}` },
        user.id,
      );
      await audit(client, req, { action: 'measurement.create', entity: 'tree', entityId: id, summary: `Added a measurement to ${tree.code}` });
      return row.id;
    }),
  );
  res.status(201).json({ id: measurementId, duplicate: false });
});

treesRouter.post('/:id/photos', requireAuth, uploadLimiter, photoUpload, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const meta = photoMetaSchema.parse(parseJsonField((req.body as { data?: unknown } | undefined)?.data ?? '{}'));
  const tree = await loadAccess(id, user);
  if (!permissions(user, tree, await isAdopter(id, user.id)).canMeasure) throw forbidden();
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw badRequest('Choose at least one photo to upload.');
  await withStoredImages(files, (images) =>
    tx(async (client) => {
      await insertPhotos(client, images, { treeId: id }, meta.parts, user.id, meta);
      await audit(client, req, { action: 'photo.upload', entity: 'tree', entityId: id, summary: `Added ${images.length} photo(s) to ${tree.code}` });
    }),
  );
  res.status(201).json({ tree: await loadTreeDetail(id, user) });
});

treesRouter.post('/:id/assess', requirePermission('records.assess'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = rapidAssessmentSchema.parse(req.body);
  const plan: Record<typeof input.condition, { health: HealthState; threats: string[]; status?: string }> = {
    no_damage: { health: 'healthy', threats: [] },
    damaged: { health: 'damaged', threats: ['typhoon_damage'] },
    hazard: { health: 'damaged', threats: ['typhoon_damage'] },
    fallen: { health: 'damaged', threats: ['typhoon_damage'], status: 'fallen' },
    dead: { health: 'dead', threats: ['typhoon_damage'], status: 'dead' },
  };
  const step = plan[input.condition];
  await tx(async (client) => {
    const tree = await loadAccess(id, user, client, true);
    const note = [RAPID_CONDITION_LABELS[input.condition], input.notes].filter(Boolean).join(' – ');
    await query(
      `INSERT INTO tree_measurements (tree_id, observed_on, health, threats, notes, assessment_label, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, input.observedOn, step.health, step.threats, note, input.label, user.id],
      client,
    );
    if (step.status) await query('UPDATE trees SET status = $2 WHERE id = $1', [id, step.status], client);
    await audit(client, req, {
      action: 'tree.assess',
      entity: 'tree',
      entityId: id,
      summary: `${input.label}: ${tree.code} – ${RAPID_CONDITION_LABELS[input.condition]}`,
    });
  });
  res.status(201).json({ tree: await loadSummary(id, user) });
});

treesRouter.post('/:id/adopt', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const { nickname } = adoptSchema.parse(req.body ?? {});
  const tree = await loadAccess(id, user);
  if (tree.status !== 'alive') throw conflict('Only living trees can be adopted.');
  await query(
    `INSERT INTO tree_adoptions (tree_id, user_id, nickname) VALUES ($1, $2, $3)
     ON CONFLICT (tree_id, user_id) DO UPDATE SET nickname = EXCLUDED.nickname`,
    [id, user.id, nickname],
  );
  await audit(pool, req, { action: 'tree.adopt', entity: 'tree', entityId: id, summary: `Adopted ${tree.code}` });
  res.status(201).json({ tree: await loadTreeDetail(id, user) });
});

treesRouter.delete('/:id/adopt', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await query('DELETE FROM tree_adoptions WHERE tree_id = $1 AND user_id = $2', [id, user.id]);
  res.json({ tree: await loadTreeDetail(id, user) });
});

// ── Routes on other resources owned by trees ────────────────────────────────
export const measurementsRouter = Router();

measurementsRouter.delete('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const files = await tx(async (client) => {
    const m = await maybeOne<{ recordedBy: number | null; treeId: number }>(
      'SELECT recorded_by AS "recordedBy", tree_id AS "treeId" FROM tree_measurements WHERE id = $1 FOR UPDATE',
      [id],
      client,
    );
    if (!m) throw notFound('Measurement');
    if (!can(user.role, 'records.delete') && m.recordedBy !== user.id) throw forbidden('Only the recorder or an administrator can delete a measurement.');
    const keys = await photoKeysFor(client, 'measurement_id = $1', [id]);
    await query('DELETE FROM tree_measurements WHERE id = $1', [id], client);
    await audit(client, req, { action: 'measurement.delete', entity: 'tree', entityId: m.treeId, summary: `Deleted measurement #${id}` });
    return keys;
  });
  await removeStoredImages(files);
  res.status(204).end();
});

export const photosRouter = Router();

photosRouter.delete('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const files = await tx(async (client) => {
    const photo = await maybeOne<{
      fileKey: string;
      thumbKey: string;
      uploadedBy: number | null;
      treeId: number | null;
      speciesId: number | null;
      incidentId: number | null;
      treeOwner: number | null;
      treeVerification: string | null;
    }>(
      `SELECT p.file_key AS "fileKey", p.thumb_key AS "thumbKey", p.uploaded_by AS "uploadedBy", p.tree_id AS "treeId",
              p.species_id AS "speciesId", p.incident_id AS "incidentId", t.created_by AS "treeOwner", t.verification AS "treeVerification"
         FROM photos p LEFT JOIN trees t ON t.id = p.tree_id
        WHERE p.id = $1 FOR UPDATE OF p`,
      [id],
      client,
    );
    if (!photo) throw notFound('Photo');
    const staff = can(user.role, 'records.edit_all');
    const allowed = photo.speciesId
      ? can(user.role, 'species.edit')
      : staff || photo.uploadedBy === user.id || (photo.treeOwner === user.id && photo.treeVerification === 'pending');
    if (!allowed) throw forbidden('You cannot delete this photo.');
    await query('DELETE FROM photos WHERE id = $1', [id], client);
    await audit(client, req, {
      action: 'photo.delete',
      entity: photo.speciesId ? 'species' : photo.incidentId ? 'incident' : 'tree',
      entityId: photo.speciesId ?? photo.incidentId ?? photo.treeId,
      summary: `Deleted photo #${id}`,
    });
    return [{ fileKey: photo.fileKey, thumbKey: photo.thumbKey }];
  });
  await removeStoredImages(files);
  res.status(204).end();
});
