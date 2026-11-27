import pg from 'pg';
import { config } from '../config/env.js';

// Return BIGINT (counts, audit ids) and NUMERIC as JS numbers – all values used here fit safely.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
// Keep DATE as 'YYYY-MM-DD' strings so calendar dates never shift with the server time zone.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export function poolConfig(database = config.db.database): pg.PoolConfig {
  return {
    host: config.db.host,
    port: config.db.port,
    database,
    user: config.db.user,
    password: config.db.password || undefined,
    ssl: config.db.ssl ? { rejectUnauthorized: false } : undefined,
    max: config.db.poolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
    statement_timeout: 30_000,
    application_name: 'arborgis',
    // Calendar logic (today, "recorded on" dates, monitoring due dates) follows Philippine time.
    options: '-c TimeZone=Asia/Manila',
  };
}

export const pool = new pg.Pool(poolConfig());
pool.on('error', (err) => console.error('[db] idle client error:', err.message));

export type Db = pg.Pool | pg.PoolClient;
export type Row = pg.QueryResultRow;

export async function query<T extends Row = Row>(text: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  const result = await db.query<T>(text, params);
  return result.rows;
}

export async function maybeOne<T extends Row = Row>(text: string, params: unknown[] = [], db: Db = pool): Promise<T | null> {
  const rows = await query<T>(text, params, db);
  return rows[0] ?? null;
}

export async function one<T extends Row = Row>(text: string, params: unknown[] = [], db: Db = pool): Promise<T> {
  const row = await maybeOne<T>(text, params, db);
  if (!row) throw new Error('Expected a row but the query returned none');
  return row;
}

/** Runs `fn` inside a transaction; rolls back on any error. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Translates low-level connection failures into actionable messages. */
export function describeConnectionError(err: unknown): string {
  const e = err as { code?: string; message?: string };
  const target = `${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}`;
  switch (e.code) {
    case 'ECONNREFUSED':
      return `Cannot reach PostgreSQL at ${config.db.host}:${config.db.port}. Is the PostgreSQL service running?`;
    case '28P01':
      return `PostgreSQL rejected the password for "${config.db.user}". Set DB_PASSWORD in backend/.env to the password you use in pgAdmin.`;
    case '3D000':
      return `Database "${config.db.database}" does not exist yet. Run: npm run db:setup`;
    case '28000':
      return /role .+ does not exist/.test(e.message ?? '')
        ? `The PostgreSQL user "${config.db.user}" does not exist. Check DB_USER in backend/.env (normally postgres).`
        : `PostgreSQL refused the connection for ${target} (check pg_hba.conf and DB_USER).`;
    default:
      if (e.message?.includes('SASL') || e.message?.includes('password')) {
        return `PostgreSQL requires a password for "${config.db.user}". Set DB_PASSWORD in backend/.env.`;
      }
      return `Database error for ${target}: ${e.message ?? String(err)}`;
  }
}
