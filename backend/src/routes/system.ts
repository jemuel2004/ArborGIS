/** Small cross-cutting endpoints: health, public config, notifications, audit log and geo lookups. */
import { Router } from 'express';
import { z } from 'zod';
import { auditQuerySchema, elevationQuerySchema, geocodeQuerySchema } from '../../../shared/schemas.js';
import type { AuditEntry, NotificationDTO, PublicConfig, SystemStatus } from '../../../shared/types.js';
import { config } from '../config/env.js';
import { migrationStatus, pendingMigrationCount } from '../db/migrate.js';
import { one, pool, query, tx } from '../db/pool.js';
import { externalLimiter, uploadLimiter } from '../middleware/rate-limit.js';
import { AUDIT_ENTRY_SQL, audit } from '../services/audit.js';
import { cropFrom, removeUpload, singleImageUpload, storeSquareImage } from '../services/photos.js';
import { getLogoKey, logoUrl, setLogoKey } from '../services/settings.js';
import { Params } from '../services/tree-queries.js';
import { HttpError, badRequest, currentUser, requireAuth, requirePermission } from '../utils/http.js';

export const systemRouter = Router();

/**
 * Liveness for the hosting platform's health checks (Render calls it every few seconds). It does not touch the
 * database, so a database that scales to zero when idle (Neon) is not kept awake by the checks.
 */
systemRouter.get('/health/live', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok' });
});

systemRouter.get('/health', async (_req, res) => {
  const started = Date.now();
  try {
    await pool.query('SELECT 1');
    const pending = await pendingMigrationCount();
    res.json({ status: pending ? 'degraded' : 'ok', database: 'ok', pendingMigrations: pending, latencyMs: Date.now() - started });
  } catch {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

systemRouter.get('/config', async (_req, res) => {
  const body: PublicConfig = {
    photoIdEnabled: Boolean(config.plantnetApiKey),
    version: config.version,
    logoUrl: logoUrl(await getLogoKey()),
    maxUploadMb: config.maxUploadMb,
  };
  res.setHeader('Cache-Control', 'no-cache');
  res.json(body);
});

// ── Branding (administrators – Admin Panel → Settings → Branding) ───────────
/** Replaces the system logo: the original image plus the chosen square, stored as a 640 px WebP (transparency kept). */
systemRouter.post('/branding/logo', requirePermission('settings.manage'), uploadLimiter, singleImageUpload, async (req, res) => {
  const user = currentUser(req);
  if (!req.file) throw badRequest('Choose an image to upload.');
  const key = await storeSquareImage(req.file.buffer, 640, cropFrom(req.body));
  const previous = await tx(async (client) => {
    const old = await setLogoKey(client, key, user.id);
    await audit(client, req, { action: 'branding.logo', entity: 'system', summary: 'Changed the system logo' });
    return old;
  }).catch(async (err: unknown) => {
    await removeUpload(key); // no orphaned file when the database update fails
    throw err;
  });
  await removeUpload(previous);
  res.json({ logoUrl: logoUrl(key) });
});

systemRouter.delete('/branding/logo', requirePermission('settings.manage'), async (req, res) => {
  const user = currentUser(req);
  const previous = await tx(async (client) => {
    const old = await setLogoKey(client, null, user.id);
    if (old) await audit(client, req, { action: 'branding.logo', entity: 'system', summary: 'Restored the default logo' });
    return old;
  });
  await removeUpload(previous);
  res.json({ logoUrl: null });
});

// ── Notifications ────────────────────────────────────────────────────────────
systemRouter.get('/notifications', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const items = await query<NotificationDTO>(
    `SELECT id, kind, title, body, link, read_at AS "readAt", created_at AS "createdAt"
       FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [user.id],
  );
  const unread = await one<{ n: number }>(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [user.id],
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ items, unread: unread.n });
});

systemRouter.post('/notifications/read', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(200).optional() }).parse(req.body ?? {});
  if (ids?.length) {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL', [user.id, ids]);
  } else {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
  }
  res.status(204).end();
});

// ── Audit log (administrators) ──────────────────────────────────────────────
systemRouter.get('/audit', requirePermission('audit.view'), async (req, res) => {
  const q = auditQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [];
  if (q.entity) where.push(`a.entity = ${p.add(q.entity)}`);
  if (q.action) where.push(`a.action ILIKE ${p.add(`${q.action.replace(/[\\%_]/g, '\\$&')}%`)}`);
  if (q.actorId) where.push(`a.actor_id = ${p.add(q.actorId)}`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs a ${whereSql}`, p.values);
  const items = await query<AuditEntry>(
    `${AUDIT_ENTRY_SQL}
       ${whereSql}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  const entities = await query<{ entity: string }>('SELECT DISTINCT entity FROM audit_logs ORDER BY entity');
  res.json({ items, total: total.n, page: q.page, pageSize: q.pageSize, entities: entities.map((e) => e.entity) });
});

// ── System status (administrators – Admin Panel → Settings) ─────────────────
systemRouter.get('/system', requirePermission('settings.manage'), async (_req, res) => {
  const started = Date.now();
  let server: string | null = null;
  let latencyMs: number | null = null;
  try {
    const row = await one<{ v: string }>('SELECT version() AS v');
    server = row.v.split(',')[0] ?? row.v;
    latencyMs = Date.now() - started;
  } catch {
    // reported as database.ok = false below
  }
  const body: SystemStatus = {
    version: config.version,
    environment: config.env,
    node: process.version,
    database: { ok: server !== null, server, name: config.db.database, latencyMs },
    migrations: server !== null ? await migrationStatus() : [],
    photoIdEnabled: Boolean(config.plantnetApiKey),
    maxUploadMb: config.maxUploadMb,
    allowedOrigins: config.allowedOrigins,
    cookie: { secure: config.cookieSecure, sameSite: config.cookieSameSite },
  };
  res.setHeader('Cache-Control', 'no-store');
  res.json(body);
});

// ── Geo lookups (proxied so the server can identify itself and cache results) ─
const cache = new Map<string, { at: number; value: unknown }>();
const CACHE_TTL = 24 * 60 * 60 * 1000;
function cached<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.at > CACHE_TTL) return undefined;
  return hit.value as T;
}
function remember(key: string, value: unknown): void {
  if (cache.size > 1000) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
}

// Nominatim's usage policy allows at most one request per second.
let nominatimQueue: Promise<unknown> = Promise.resolve();
let lastNominatim = 0;
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = nominatimQueue.then(async () => {
    const wait = Math.max(0, lastNominatim + 1100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastNominatim = Date.now();
    return fn();
  });
  nominatimQueue = run.catch(() => undefined);
  return run;
}

const nominatimResult = z.array(
  z.object({
    display_name: z.string(),
    lat: z.string(),
    lon: z.string(),
    type: z.string().optional(),
    boundingbox: z.array(z.string()).length(4).optional(),
  }),
);

systemRouter.get('/geo/search', externalLimiter, async (req, res) => {
  const { q } = geocodeQuerySchema.parse(req.query);
  const key = `s:${q.toLowerCase()}`;
  const hit = cached<unknown>(key);
  if (hit) return void res.json(hit);
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'ph', limit: '6' }).toString();
  const data = await throttled(async () => {
    const r = await fetch(url, {
      headers: { 'User-Agent': config.userAgent, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!r?.ok) throw new HttpError(502, 'Place search is unavailable right now. Try again later.', 'UPSTREAM');
    return nominatimResult.parse(await r.json());
  });
  const results = data.map((d) => {
    const bb = d.boundingbox?.map(Number);
    return {
      name: d.display_name,
      type: d.type ?? null,
      lat: Number(d.lat),
      lng: Number(d.lon),
      bbox: bb && bb.every(Number.isFinite) ? [bb[2], bb[0], bb[3], bb[1]] : null,
    };
  });
  const body = { results };
  remember(key, body);
  res.json(body);
});

systemRouter.get('/geo/elevation', externalLimiter, async (req, res) => {
  const { lat, lng } = elevationQuerySchema.parse(req.query);
  const key = `e:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = cached<unknown>(key);
  if (hit) return void res.json(hit);
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lng.toFixed(5)}`;
  const r = await fetch(url, { headers: { 'User-Agent': config.userAgent }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!r?.ok) throw new HttpError(502, 'Elevation lookup is unavailable right now. Enter it manually.', 'UPSTREAM');
  const parsed = z.object({ elevation: z.array(z.number()).min(1) }).safeParse(await r.json());
  if (!parsed.success) throw new HttpError(502, 'Elevation lookup returned no data.', 'UPSTREAM');
  const body = { elevationM: Math.max(0, Math.round(parsed.data.elevation[0]!)), source: 'Copernicus DEM (via Open-Meteo)' };
  remember(key, body);
  res.json(body);
});
