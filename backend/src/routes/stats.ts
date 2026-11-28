import { Router } from 'express';
import {
  CONTENT_TYPES,
  DENR_LABELS,
  HEALTH_LABELS,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  IUCN_LABELS,
  REPORT_LABELS,
  ROLES,
  SPECIES_ORIGIN_LABELS,
  THREAT_LABELS,
  type ContentType,
  type HealthState,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
  type Role,
  type SpeciesOrigin,
  type Threat,
} from '../../../shared/constants.js';
import { can, canEditContent } from '../../../shared/permissions.js';
import { CARBON_FRACTION, CO2_PER_CARBON, diversityIndices } from '../../../shared/ecology.js';
import { reportQuerySchema, statsQuerySchema } from '../../../shared/schemas.js';
import type {
  AdminSummary,
  AuditEntry,
  DashboardStats,
  MonitoringOverview,
  MySummary,
  ReportResult,
  SiteSummary,
  SpeciesRef,
  TreeSummary,
} from '../../../shared/types.js';
import { one, query } from '../db/pool.js';
import { AUDIT_ENTRY_SQL } from '../services/audit.js';
import { PROFILE_GAPS } from '../services/species-profile.js';
import { PUBLIC_TREE_SQL_NO_JOIN, TREE_FROM, treeSummaryColumns } from '../services/tree-queries.js';
import { toCsv } from '../utils/csv.js';
import { badRequest, currentUser, requireAuth, requirePermission } from '../utils/http.js';
import { SITE_SUMMARY_SQL } from './sites.js';

export const statsRouter = Router();

/** Records in staff statistics: everything except rejected and removed trees. */
const STAFF_TREES = `t.verification <> 'rejected' AND t.status <> 'removed'`;
/** Records in public statistics: verified records of published species (the Public Portal rule). */
const PUBLIC_TREES = `${PUBLIC_TREE_SQL_NO_JOIN} AND t.status <> 'removed'`;
const LATEST_DBH = `LEFT JOIN LATERAL (SELECT m.dbh_cm, m.height_m FROM tree_measurements m
                     WHERE m.tree_id = t.id AND m.dbh_cm IS NOT NULL ORDER BY m.observed_on DESC, m.id DESC LIMIT 1) ld ON true`;

/**
 * Dashboard statistics. `public` counts only what visitors may see (verified records, published sites) and leaves
 * out internal numbers (review backlog, incidents); `staff` covers every active record.
 */
async function overview(mode: 'public' | 'staff', from: string | undefined, to: string | undefined): Promise<DashboardStats> {
  const isPublic = mode === 'public';
  const ACTIVE = isPublic ? PUBLIC_TREES : STAFF_TREES;
  const measurementVisible = isPublic ? `AND EXISTS (SELECT 1 FROM trees t WHERE t.id = tm.tree_id AND ${PUBLIC_TREES})` : '';
  const siteVisible = isPublic ? `JOIN planting_sites vps ON vps.id = b.site_id AND vps.status = 'published'` : '';
  const periodWhere = `${from ? `AND t.created_at >= $1::date` : 'AND $1::date IS NULL'} ${to ? `AND t.created_at < ($2::date + 1)` : 'AND $2::date IS NULL'}`;
  const period = [from ?? null, to ?? null];

  const [totals, survival, monthly, topSpecies, origin, conservation, health, incidents] = await Promise.all([
    one<{
      trees: number;
      alive: number;
      species: number;
      threatenedSpecies: number;
      verified: number;
      pending: number;
      measurements: number;
      agbKg: number;
      openIncidents: number | null;
      contributors: number;
      recordedInPeriod: number;
    }>(
      `SELECT count(*)::int AS trees,
              (count(*) FILTER (WHERE t.status = 'alive'))::int AS alive,
              count(DISTINCT t.species_id)::int AS species,
              (count(DISTINCT t.species_id) FILTER (WHERE s.is_threatened))::int AS "threatenedSpecies",
              (count(*) FILTER (WHERE t.verification = 'verified'))::int AS verified,
              (count(*) FILTER (WHERE t.verification = 'pending'))::int AS pending,
              (SELECT count(*)::int FROM tree_measurements tm WHERE true ${measurementVisible}) AS measurements,
              coalesce(sum(agb_kg(ld.dbh_cm, ld.height_m, s.wood_density)) FILTER (WHERE t.status = 'alive'), 0)::float8 AS "agbKg",
              ${isPublic ? 'NULL::int' : `(SELECT count(*)::int FROM incidents WHERE status IN ('submitted', 'verified', 'in_progress'))`} AS "openIncidents",
              count(DISTINCT t.created_by)::int AS contributors,
              (SELECT count(*)::int FROM trees t WHERE ${ACTIVE} ${periodWhere}) AS "recordedInPeriod"
         FROM trees t LEFT JOIN species s ON s.id = t.species_id ${LATEST_DBH}
        WHERE ${ACTIVE}`,
      period,
    ),
    one<{ planted: number; alive: number | null; checkedPlanted: number | null }>(
      `SELECT coalesce(sum(b.quantity), 0)::int AS planted, sum(l.alive_count)::int AS alive,
              (sum(b.quantity) FILTER (WHERE l.alive_count IS NOT NULL))::int AS "checkedPlanted"
         FROM planting_batches b ${siteVisible}
         LEFT JOIN LATERAL (SELECT c.alive_count FROM survival_checks c WHERE c.batch_id = b.id
                             ORDER BY c.checked_on DESC, c.id DESC LIMIT 1) l ON true`,
    ),
    query<{ month: string; trees: number; measurements: number }>(
      `WITH bounds AS (
         SELECT date_trunc('month', coalesce($1::date, (current_date - interval '11 months')::date))::date AS start_month,
                date_trunc('month', coalesce($2::date, current_date))::date AS end_month),
       months AS (
         SELECT generate_series(start_month, greatest(start_month, least(end_month, start_month + interval '35 months')), interval '1 month')::date AS m
           FROM bounds)
       SELECT to_char(months.m, 'YYYY-MM') AS month,
              (SELECT count(*)::int FROM trees t WHERE ${ACTIVE} AND date_trunc('month', t.created_at)::date = months.m) AS trees,
              (SELECT count(*)::int FROM tree_measurements tm
                WHERE date_trunc('month', tm.observed_on)::date = months.m ${measurementVisible}) AS measurements
         FROM months ORDER BY months.m`,
      period,
    ),
    query<{ species: SpeciesRef; count: number }>(
      `SELECT json_build_object('id', s.id, 'commonName', s.common_name, 'scientificName', s.scientific_name, 'isThreatened', s.is_threatened) AS species,
              count(*)::int AS count
         FROM trees t JOIN species s ON s.id = t.species_id
        WHERE ${ACTIVE} AND t.status = 'alive'
        GROUP BY s.id ORDER BY count DESC, s.common_name LIMIT 10`,
    ),
    query<{ origin: SpeciesOrigin | 'unidentified'; count: number }>(
      `SELECT coalesce(s.origin, 'unidentified') AS origin, count(*)::int AS count
         FROM trees t LEFT JOIN species s ON s.id = t.species_id
        WHERE ${ACTIVE} AND t.status = 'alive' GROUP BY 1 ORDER BY count DESC`,
    ),
    query<{ status: string; count: number }>(
      `SELECT CASE
                WHEN s.id IS NULL THEN 'unidentified'
                WHEN 'CR' IN (s.denr_status, CASE WHEN s.origin IN ('endemic', 'native') THEN s.iucn_status END) THEN 'CR'
                WHEN 'EN' IN (s.denr_status, CASE WHEN s.origin IN ('endemic', 'native') THEN s.iucn_status END) THEN 'EN'
                WHEN 'VU' IN (s.denr_status, CASE WHEN s.origin IN ('endemic', 'native') THEN s.iucn_status END) THEN 'VU'
                WHEN s.denr_status = 'OTS' THEN 'OTS'
                ELSE 'not_threatened' END AS status,
              count(*)::int AS count
         FROM trees t LEFT JOIN species s ON s.id = t.species_id
        WHERE ${ACTIVE} AND t.status = 'alive' GROUP BY 1`,
    ),
    query<{ health: HealthState; count: number }>(
      `SELECT lm.health, count(*)::int AS count
         FROM trees t
         JOIN LATERAL (SELECT m.health FROM tree_measurements m WHERE m.tree_id = t.id ORDER BY m.observed_on DESC, m.id DESC LIMIT 1) lm ON true
        WHERE ${ACTIVE} GROUP BY 1 ORDER BY count DESC`,
    ),
    // Incident reports are internal: never part of the public statistics.
    isPublic
      ? Promise.resolve([] as { type: IncidentType; count: number }[])
      : query<{ type: IncidentType; count: number }>(
          `SELECT type, count(*)::int AS count FROM incidents i
            WHERE status <> 'rejected' ${from ? 'AND i.created_at >= $1::date' : 'AND $1::date IS NULL'} ${to ? 'AND i.created_at < ($2::date + 1)' : 'AND $2::date IS NULL'}
            GROUP BY type ORDER BY count DESC`,
          period,
        ),
  ]);

  const conservationOrder = ['CR', 'EN', 'VU', 'OTS', 'not_threatened', 'unidentified'];
  const conservationLabels: Record<string, string> = {
    CR: 'Critically Endangered',
    EN: 'Endangered',
    VU: 'Vulnerable',
    OTS: 'Other threatened',
    not_threatened: 'Not threatened',
    unidentified: 'Unidentified',
  };
  const allSpeciesCounts = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM trees t WHERE ${ACTIVE} AND t.status = 'alive' AND t.species_id IS NOT NULL GROUP BY t.species_id`,
  );
  const body: DashboardStats = {
    period: { from: from ?? null, to: to ?? null },
    totals: {
      trees: totals.trees,
      alive: totals.alive,
      species: totals.species,
      threatenedSpecies: totals.threatenedSpecies,
      verifiedShare: !isPublic && totals.verified + totals.pending > 0 ? totals.verified / (totals.verified + totals.pending) : null,
      pendingReview: isPublic ? null : totals.pending,
      measurements: totals.measurements,
      planted: survival.planted,
      survivalRate: survival.checkedPlanted ? (survival.alive ?? 0) / survival.checkedPlanted : null,
      co2eTonnes: Math.round(((totals.agbKg * CARBON_FRACTION * CO2_PER_CARBON) / 1000) * 10) / 10,
      openIncidents: totals.openIncidents,
      contributors: totals.contributors,
      recordedInPeriod: totals.recordedInPeriod,
    },
    monthly,
    topSpecies,
    origin,
    conservation: conservationOrder
      .map((status) => ({ status, label: conservationLabels[status]!, count: conservation.find((c) => c.status === status)?.count ?? 0 }))
      .filter((c) => c.count > 0),
    health,
    incidents,
    diversity: diversityIndices(allSpeciesCounts.map((r) => r.n)),
  };
  return body;
}

/** Statistics for the Public Portal – only published, verified information. */
statsRouter.get('/public', async (req, res) => {
  const { from, to } = statsQuerySchema.parse(req.query);
  if (from && to && from > to) throw badRequest('The start date must be before the end date.');
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json(await overview('public', from, to));
});

/** Full statistics for staff (Admin Panel). */
statsRouter.get('/overview', requirePermission('reports.view'), async (req, res) => {
  const { from, to } = statsQuerySchema.parse(req.query);
  if (from && to && from > to) throw badRequest('The start date must be before the end date.');
  res.setHeader('Cache-Control', 'private, max-age=30');
  res.json(await overview('staff', from, to));
});

// A tree is due when its last measurement is older than its site's interval (or 180 days). Uses TREE_FROM aliases.
const DUE_WHERE = `t.status = 'alive' AND t.verification <> 'rejected'
  AND (lm.observed_on IS NULL OR lm.observed_on < current_date - coalesce(ps.monitoring_interval_days, 180))`;
const monitoringCounts = () =>
  one<{ due: number; overdue: number }>(
    `SELECT count(*)::int AS due,
            (count(*) FILTER (WHERE lm.observed_on IS NULL OR lm.observed_on < current_date - coalesce(ps.monitoring_interval_days, 180) - 30))::int AS overdue
       ${TREE_FROM} WHERE ${DUE_WHERE}`,
  );

const CONTENT_TABLES: Record<ContentType, string> = {
  species: 'species',
  articles: 'articles',
  events: 'events',
  sites: 'planting_sites',
  layers: 'map_layers',
};

/** Admin Dashboard: work waiting for the signed-in staff member, limited to the modules their role manages. */
statsRouter.get('/admin', requirePermission('reports.view'), async (req, res) => {
  const role = currentUser(req).role;
  const gaps = PROFILE_GAPS('s');
  const [overviewCounts, review, content, profiles, incidents, monitoring, users, recentActivity] = await Promise.all([
    one<AdminSummary['overview']>(
      `SELECT (SELECT count(*)::int FROM trees t WHERE ${PUBLIC_TREES}) AS "publicTrees",
              (SELECT count(*)::int FROM species WHERE status = 'published') AS "publishedSpecies",
              (SELECT count(*)::int FROM trees WHERE created_at > now() - interval '30 days') AS "newRecordsLast30Days",
              (SELECT count(*)::int FROM tree_measurements WHERE created_at > now() - interval '30 days') AS "measurementsLast30Days",
              (SELECT count(*)::int FROM tree_measurements) AS "measurementsTotal"`,
    ),
    can(role, 'records.verify')
      ? one<{ pending: number; rejectedLast30Days: number }>(
          `SELECT (count(*) FILTER (WHERE verification = 'pending'))::int AS pending,
                  (count(*) FILTER (WHERE verification = 'rejected' AND verified_at > now() - interval '30 days'))::int AS "rejectedLast30Days"
             FROM trees`,
        )
      : null,
    Promise.all(
      CONTENT_TYPES.filter((type) => canEditContent(role, type)).map(async (type) => ({
        type,
        ...(await one<{ draft: number; unpublished: number; published: number }>(
          `SELECT (count(*) FILTER (WHERE status = 'draft'))::int AS draft,
                  (count(*) FILTER (WHERE status = 'unpublished'))::int AS unpublished,
                  (count(*) FILTER (WHERE status = 'published'))::int AS published
             FROM ${CONTENT_TABLES[type]}`,
        )),
      })),
    ),
    canEditContent(role, 'species')
      ? one<NonNullable<AdminSummary['profiles']>>(
          `SELECT (count(*) FILTER (WHERE ${gaps.description} OR ${gaps.traits} OR ${gaps.photo}))::int AS incomplete,
                  (count(*) FILTER (WHERE ${gaps.description}))::int AS "noDescription",
                  (count(*) FILTER (WHERE ${gaps.traits}))::int AS "noTraits",
                  (count(*) FILTER (WHERE ${gaps.photo}))::int AS "noPhoto"
             FROM species s`,
        )
      : null,
    can(role, 'incidents.manage')
      ? one<{ open: number; critical: number; submittedLast7Days: number }>(
          `SELECT (count(*) FILTER (WHERE status IN ('submitted', 'verified', 'in_progress')))::int AS open,
                  (count(*) FILTER (WHERE status IN ('submitted', 'verified', 'in_progress') AND severity = 'critical'))::int AS critical,
                  (count(*) FILTER (WHERE created_at > now() - interval '7 days'))::int AS "submittedLast7Days"
             FROM incidents`,
        )
      : null,
    can(role, 'monitoring.view') ? monitoringCounts() : null,
    can(role, 'users.manage')
      ? Promise.all([
          one<{ total: number; active: number; newLast30Days: number }>(
            `SELECT count(*)::int AS total, (count(*) FILTER (WHERE is_active))::int AS active,
                    (count(*) FILTER (WHERE created_at > now() - interval '30 days'))::int AS "newLast30Days"
               FROM users`,
          ),
          query<{ role: Role; n: number }>('SELECT role, count(*)::int AS n FROM users GROUP BY role'),
        ]).then(([totals, roles]) => ({
          ...totals,
          byRole: Object.fromEntries(ROLES.map((r) => [r, roles.find((x) => x.role === r)?.n ?? 0])) as Record<Role, number>,
        }))
      : null,
    can(role, 'audit.view') ? query<AuditEntry>(`${AUDIT_ENTRY_SQL} ORDER BY a.created_at DESC, a.id DESC LIMIT 8`) : null,
  ]);
  const body: AdminSummary = { overview: overviewCounts, review, content, profiles, incidents, monitoring, users, recentActivity };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

/** The signed-in person's own records, adopted trees, events and incident reports (My contributions). */
statsRouter.get('/me', requireAuth, async (req, res) => {
  const userId = currentUser(req).id;
  const body = await one<MySummary>(
    `SELECT json_build_object(
              'total', count(t.id),
              'pending', count(t.id) FILTER (WHERE t.verification = 'pending'),
              'verified', count(t.id) FILTER (WHERE t.verification = 'verified' AND t.publication = 'published'),
              'rejected', count(t.id) FILTER (WHERE t.verification = 'rejected'),
              'unpublished', count(t.id) FILTER (WHERE t.publication = 'unpublished')) AS records,
            (SELECT count(*)::int FROM tree_adoptions a WHERE a.user_id = $1) AS adoptions,
            (SELECT count(*)::int FROM event_registrations r JOIN events e ON e.id = r.event_id
              WHERE r.user_id = $1 AND e.ends_at > now() AND NOT e.is_cancelled) AS "upcomingEvents",
            (SELECT count(*)::int FROM incidents i WHERE i.reporter_id = $1 AND i.status IN ('submitted', 'verified', 'in_progress')) AS "openReports"
       FROM trees t WHERE t.created_by = $1`,
    [userId],
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(body);
});

statsRouter.get('/monitoring', requirePermission('monitoring.view'), async (req, res) => {
  const user = currentUser(req);
  const [due, counts, recent, sites] = await Promise.all([
    query<TreeSummary>(`SELECT ${treeSummaryColumns(user)} ${TREE_FROM} WHERE ${DUE_WHERE} ORDER BY lm.observed_on NULLS FIRST, t.id LIMIT 50`),
    monitoringCounts(),
    query<MonitoringOverview['recent'][number]>(
      `SELECT m.id, m.observed_on AS "observedOn", m.dbh_cm AS "dbhCm", m.height_m AS "heightM", m.crown_width_m AS "crownWidthM",
              m.health, m.phenology, m.threats, m.notes, m.assessment_label AS "assessmentLabel", m.created_at AS "createdAt", '[]'::json AS photos,
              CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS "recordedBy",
              json_build_object('id', t.id, 'code', t.code, 'species',
                CASE WHEN s.id IS NULL THEN NULL ELSE json_build_object('id', s.id, 'commonName', s.common_name,
                  'scientificName', s.scientific_name, 'isThreatened', s.is_threatened) END) AS tree
         FROM tree_measurements m JOIN trees t ON t.id = m.tree_id LEFT JOIN species s ON s.id = t.species_id
         LEFT JOIN users u ON u.id = m.recorded_by
        ORDER BY m.created_at DESC, m.id DESC LIMIT 15`,
    ),
    query<SiteSummary>(
      `SELECT * FROM (${SITE_SUMMARY_SQL}) x
        WHERE x.planted > 0 AND (x."lastCheckedOn" IS NULL OR x."lastCheckedOn" < current_date - x."monitoringIntervalDays")
        ORDER BY x."lastCheckedOn" NULLS FIRST`,
    ),
  ]);
  const body: MonitoringOverview = { due, dueCount: counts.due, overdueCount: counts.overdue, recent, sitesNeedingCheck: sites };
  res.json(body);
});

// ── Reports ──────────────────────────────────────────────────────────────────
statsRouter.get('/reports', requirePermission('reports.view'), async (req, res) => {
  const q = reportQuerySchema.parse(req.query);
  if (q.from && q.to && q.from > q.to) throw badRequest('The start date must be before the end date.');
  const from = q.from ?? null;
  const to = q.to ?? null;
  const fmtPct = (v: number | null) => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
  const n = (v: number) => v.toLocaleString('en-PH');
  let report: Omit<ReportResult, 'type' | 'title' | 'generatedAt' | 'period'>;

  switch (q.type) {
    case 'species_inventory': {
      const rows = await query<Record<string, string | number | null>>(
        `SELECT coalesce(s.common_name, 'Unidentified') AS "commonName", s.scientific_name AS "scientificName", f.name AS family,
                s.origin, s.iucn_status AS iucn, s.denr_status AS denr,
                count(t.id)::int AS trees, (count(t.id) FILTER (WHERE t.verification = 'verified'))::int AS verified,
                (count(t.id) FILTER (WHERE t.status = 'alive'))::int AS alive,
                (count(t.id) FILTER (WHERE t.is_mother_tree AND t.status = 'alive'))::int AS "motherTrees"
           FROM trees t LEFT JOIN species s ON s.id = t.species_id LEFT JOIN families f ON f.id = s.family_id
          WHERE ${STAFF_TREES} AND ($1::date IS NULL OR t.created_at >= $1::date) AND ($2::date IS NULL OR t.created_at < $2::date + 1)
          GROUP BY s.id, f.name ORDER BY trees DESC, "commonName"`,
        [from, to],
      );
      for (const r of rows) r.origin = r.origin ? SPECIES_ORIGIN_LABELS[r.origin as SpeciesOrigin] : '–';
      report = {
        columns: [
          { key: 'commonName', label: 'Common name' },
          { key: 'scientificName', label: 'Scientific name' },
          { key: 'family', label: 'Family' },
          { key: 'origin', label: 'Origin' },
          { key: 'iucn', label: 'IUCN' },
          { key: 'denr', label: 'DENR' },
          { key: 'trees', label: 'Trees', align: 'right' },
          { key: 'verified', label: 'Verified', align: 'right' },
          { key: 'alive', label: 'Alive', align: 'right' },
          { key: 'motherTrees', label: 'Mother trees', align: 'right' },
        ],
        rows,
        summary: [
          { label: 'Species recorded', value: n(rows.filter((r) => r.scientificName).length) },
          { label: 'Trees', value: n(rows.reduce((s, r) => s + Number(r.trees), 0)) },
          { label: 'Diversity (Shannon H′)', value: String(diversityIndices(rows.filter((r) => r.scientificName).map((r) => Number(r.alive))).shannon) },
        ],
      };
      break;
    }
    case 'threatened_species': {
      const rows = await query<Record<string, string | number | null>>(
        `SELECT s.common_name AS "commonName", s.scientific_name AS "scientificName", s.iucn_status AS iucn, s.denr_status AS denr,
                (SELECT count(*)::int FROM trees t WHERE t.species_id = s.id AND ${STAFF_TREES} AND t.status = 'alive') AS alive,
                (SELECT count(*)::int FROM trees t WHERE t.species_id = s.id AND ${STAFF_TREES} AND t.is_mother_tree AND t.status = 'alive') AS "motherTrees",
                (SELECT coalesce(sum(b.quantity), 0)::int FROM planting_batches b WHERE b.species_id = s.id) AS planted,
                (SELECT to_char(max(t.created_at), 'YYYY-MM-DD') FROM trees t WHERE t.species_id = s.id AND ${STAFF_TREES}) AS "lastRecorded"
           FROM species s WHERE s.is_threatened ORDER BY s.common_name`,
      );
      for (const r of rows) {
        r.iucn = r.iucn ? `${r.iucn} – ${IUCN_LABELS[r.iucn as keyof typeof IUCN_LABELS]}` : '–';
        r.denr = r.denr ? `${r.denr} – ${DENR_LABELS[r.denr as keyof typeof DENR_LABELS]}` : '–';
      }
      report = {
        columns: [
          { key: 'commonName', label: 'Common name' },
          { key: 'scientificName', label: 'Scientific name' },
          { key: 'denr', label: 'DENR status' },
          { key: 'iucn', label: 'IUCN status' },
          { key: 'alive', label: 'Living trees', align: 'right' },
          { key: 'motherTrees', label: 'Mother trees', align: 'right' },
          { key: 'planted', label: 'Seedlings planted', align: 'right' },
          { key: 'lastRecorded', label: 'Last recorded' },
        ],
        rows,
        summary: [
          { label: 'Threatened species in catalog', value: n(rows.length) },
          { label: 'Living threatened trees', value: n(rows.reduce((s, r) => s + Number(r.alive), 0)) },
        ],
      };
      break;
    }
    case 'monitoring_summary': {
      const rows = await query<Record<string, string | number | null> & { threats: string[] }>(
        `SELECT m.observed_on AS "observedOn", t.code, coalesce(s.common_name, 'Unidentified') AS species, m.dbh_cm AS "dbhCm",
                m.height_m AS "heightM", m.health, m.threats, coalesce(m.assessment_label, '') AS assessment, u.full_name AS "recordedBy"
           FROM tree_measurements m JOIN trees t ON t.id = m.tree_id LEFT JOIN species s ON s.id = t.species_id
           LEFT JOIN users u ON u.id = m.recorded_by
          WHERE ($1::date IS NULL OR m.observed_on >= $1::date) AND ($2::date IS NULL OR m.observed_on <= $2::date)
          ORDER BY m.observed_on DESC, t.code LIMIT 5000`,
        [from, to],
      );
      const threatCount = new Map<string, number>();
      const healthy = rows.filter((r) => r.health === 'healthy').length;
      for (const r of rows) for (const th of r.threats) threatCount.set(th, (threatCount.get(th) ?? 0) + 1);
      const topThreat = [...threatCount.entries()].sort((a, b) => b[1] - a[1])[0];
      report = {
        columns: [
          { key: 'observedOn', label: 'Date' },
          { key: 'code', label: 'Tree' },
          { key: 'species', label: 'Species' },
          { key: 'dbhCm', label: 'DBH (cm)', align: 'right' },
          { key: 'heightM', label: 'Height (m)', align: 'right' },
          { key: 'health', label: 'Health' },
          { key: 'threats', label: 'Threats' },
          { key: 'assessment', label: 'Assessment' },
          { key: 'recordedBy', label: 'Recorded by' },
        ],
        rows: rows.map(({ threats, ...r }) => ({
          ...r,
          health: HEALTH_LABELS[r.health as HealthState] ?? r.health,
          threats: threats.map((t) => THREAT_LABELS[t as Threat] ?? t).join(', '),
        })),
        summary: [
          { label: 'Measurements', value: n(rows.length) },
          { label: 'Trees measured', value: n(new Set(rows.map((r) => r.code)).size) },
          { label: 'Healthy', value: fmtPct(rows.length ? healthy / rows.length : null) },
          { label: 'Most frequent threat', value: topThreat ? `${THREAT_LABELS[topThreat[0] as Threat]} (${topThreat[1]})` : 'None recorded' },
        ],
      };
      break;
    }
    case 'survival': {
      const rows = await query<{ site: string; species: string; plantedOn: string; quantity: number; checkedOn: string | null; alive: number | null }>(
        `SELECT ps.name AS site, s.common_name AS species, b.planted_on AS "plantedOn", b.quantity, l.checked_on AS "checkedOn", l.alive_count AS alive
           FROM planting_batches b JOIN planting_sites ps ON ps.id = b.site_id JOIN species s ON s.id = b.species_id
           LEFT JOIN LATERAL (SELECT c.checked_on, c.alive_count FROM survival_checks c WHERE c.batch_id = b.id
                               ORDER BY c.checked_on DESC, c.id DESC LIMIT 1) l ON true
          WHERE ($1::int IS NULL OR b.site_id = $1) AND ($2::date IS NULL OR b.planted_on >= $2::date) AND ($3::date IS NULL OR b.planted_on <= $3::date)
          ORDER BY ps.name, b.planted_on, s.common_name`,
        [q.siteId ?? null, from, to],
      );
      const checked = rows.filter((r) => r.alive != null);
      const plantedChecked = checked.reduce((s, r) => s + r.quantity, 0);
      const alive = checked.reduce((s, r) => s + (r.alive ?? 0), 0);
      report = {
        columns: [
          { key: 'site', label: 'Site' },
          { key: 'species', label: 'Species' },
          { key: 'plantedOn', label: 'Planted' },
          { key: 'quantity', label: 'Planted (no.)', align: 'right' },
          { key: 'checkedOn', label: 'Last check' },
          { key: 'alive', label: 'Alive', align: 'right' },
          { key: 'survival', label: 'Survival', align: 'right' },
        ],
        rows: rows.map((r) => ({ ...r, survival: r.alive == null ? '–' : fmtPct(r.alive / r.quantity) })),
        summary: [
          { label: 'Seedlings planted', value: n(rows.reduce((s, r) => s + r.quantity, 0)) },
          { label: 'Overall survival (checked batches)', value: fmtPct(plantedChecked ? alive / plantedChecked : null) },
          { label: 'Batches without a survival check', value: n(rows.length - checked.length) },
        ],
      };
      break;
    }
    case 'incidents': {
      const rows = await query<{ createdAt: string; type: IncidentType; severity: IncidentSeverity; status: IncidentStatus; latitude: number; longitude: number; resolvedAt: string | null; id: number }>(
        `SELECT i.id, to_char(i.created_at, 'YYYY-MM-DD') AS "createdAt", i.type, i.severity, i.status, i.latitude, i.longitude,
                to_char(i.resolved_at, 'YYYY-MM-DD') AS "resolvedAt"
           FROM incidents i
          WHERE ($1::date IS NULL OR i.created_at >= $1::date) AND ($2::date IS NULL OR i.created_at < $2::date + 1)
          ORDER BY i.created_at DESC`,
        [from, to],
      );
      const open = rows.filter((r) => ['submitted', 'verified', 'in_progress'].includes(r.status)).length;
      report = {
        columns: [
          { key: 'id', label: 'No.' },
          { key: 'createdAt', label: 'Reported' },
          { key: 'type', label: 'Type' },
          { key: 'severity', label: 'Severity' },
          { key: 'status', label: 'Status' },
          { key: 'location', label: 'Location' },
          { key: 'resolvedAt', label: 'Resolved' },
        ],
        rows: rows.map((r) => ({
          id: r.id,
          createdAt: r.createdAt,
          type: INCIDENT_TYPE_LABELS[r.type],
          severity: INCIDENT_SEVERITY_LABELS[r.severity],
          status: INCIDENT_STATUS_LABELS[r.status],
          location: `${r.latitude.toFixed(5)}, ${r.longitude.toFixed(5)}`,
          resolvedAt: r.resolvedAt,
        })),
        summary: [
          { label: 'Incidents reported', value: n(rows.length) },
          { label: 'Still open', value: n(open) },
          { label: 'Resolved', value: n(rows.filter((r) => r.status === 'resolved').length) },
        ],
      };
      break;
    }
    case 'carbon': {
      const rows = await query<{ species: string; scientificName: string | null; trees: number; agbKg: number; woodDensity: number | null }>(
        `SELECT coalesce(s.common_name, 'Unidentified') AS species, s.scientific_name AS "scientificName", count(*)::int AS trees,
                coalesce(sum(agb_kg(ld.dbh_cm, ld.height_m, s.wood_density)), 0)::float8 AS "agbKg", s.wood_density AS "woodDensity"
           FROM trees t LEFT JOIN species s ON s.id = t.species_id ${LATEST_DBH}
          WHERE ${STAFF_TREES} AND t.status = 'alive' AND ld.dbh_cm IS NOT NULL
          GROUP BY s.id ORDER BY "agbKg" DESC`,
      );
      const total = rows.reduce((s, r) => s + r.agbKg, 0);
      const t = (kg: number) => Math.round((kg / 1000) * 100) / 100;
      report = {
        columns: [
          { key: 'species', label: 'Species' },
          { key: 'scientificName', label: 'Scientific name' },
          { key: 'trees', label: 'Measured trees', align: 'right' },
          { key: 'woodDensity', label: 'Wood density (g/cm³)', align: 'right' },
          { key: 'agbT', label: 'Biomass (t)', align: 'right' },
          { key: 'carbonT', label: 'Carbon (t C)', align: 'right' },
          { key: 'co2eT', label: 'CO₂e (t)', align: 'right' },
        ],
        rows: rows.map((r) => ({
          species: r.species,
          scientificName: r.scientificName,
          trees: r.trees,
          woodDensity: r.woodDensity ?? '0.57 (default)',
          agbT: t(r.agbKg),
          carbonT: t(r.agbKg * CARBON_FRACTION),
          co2eT: t(r.agbKg * CARBON_FRACTION * CO2_PER_CARBON),
        })),
        summary: [
          { label: 'Above-ground biomass', value: `${t(total).toLocaleString('en-PH')} t` },
          { label: 'Carbon stored', value: `${t(total * CARBON_FRACTION).toLocaleString('en-PH')} t C` },
          { label: 'CO₂ equivalent', value: `${t(total * CARBON_FRACTION * CO2_PER_CARBON).toLocaleString('en-PH')} t CO₂e` },
          { label: 'Method', value: 'Chave et al. 2014 (with height) or Brown 1997; carbon fraction 0.47' },
        ],
      };
      break;
    }
  }

  const result: ReportResult = {
    type: q.type,
    title: REPORT_LABELS[q.type],
    generatedAt: new Date().toISOString(),
    period: { from, to },
    ...report,
  };
  if (q.format === 'csv') {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="arborgis-${q.type.replace(/_/g, '-')}-${stamp}.csv"`);
    return void res.send(toCsv(result.columns, result.rows));
  }
  res.json(result);
});
