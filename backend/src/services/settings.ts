/** System-wide settings stored in app_settings (currently the custom logo). */
import { maybeOne, query, type Db } from '../db/pool.js';

const LOGO = 'branding.logo';
let logoCache: { key: string | null } | null = null;

/** File key of the custom logo, or null for the built-in one (cached; refreshed on change). */
export async function getLogoKey(): Promise<string | null> {
  if (logoCache) return logoCache.key;
  const row = await maybeOne<{ value: { key?: unknown } }>('SELECT value FROM app_settings WHERE key = $1', [LOGO]);
  const key = typeof row?.value.key === 'string' ? row.value.key : null;
  logoCache = { key };
  return key;
}

/** Sets (or clears, with null) the custom logo and returns the previous file key. Run inside a transaction. */
export async function setLogoKey(db: Db, key: string | null, userId: number): Promise<string | null> {
  const old = await maybeOne<{ value: { key?: unknown } }>('SELECT value FROM app_settings WHERE key = $1 FOR UPDATE', [LOGO], db);
  if (key) {
    await query(
      `INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [LOGO, JSON.stringify({ key }), userId],
      db,
    );
  } else {
    await query('DELETE FROM app_settings WHERE key = $1', [LOGO], db);
  }
  logoCache = null;
  return typeof old?.value.key === 'string' ? old.value.key : null;
}

export const logoUrl = (key: string | null): string | null => (key ? `/uploads/${key}` : null);
