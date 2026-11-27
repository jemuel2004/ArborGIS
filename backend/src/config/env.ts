import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

/** Walks up from this file to the backend package (works from src and from the compiled dist folder). */
function findBackendRoot(start: string): string {
  let dir = start;
  for (;;) {
    const pkgPath = path.join(dir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { name?: string };
        if (pkg.name === '@arborgis/backend') return dir;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

/** The backend folder: holds `.env`, `database/migrations` and (by default) the `uploads` folder. */
export const BACKEND_ROOT = findBackendRoot(import.meta.dirname);

/** Loads `.env` without overriding variables that are already set in the environment. */
function loadDotEnv(): void {
  const file = path.join(BACKEND_ROOT, '.env');
  if (!fs.existsSync(file)) return;
  const parsed = parseEnv(fs.readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadDotEnv();

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const origins = z
  .string()
  .transform((v) => v.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean))
  .refine((list) => list.every((o) => /^https?:\/\/[^/\s]+$/.test(o)), 'List origins like https://arborgis.example.ph (no paths), comma-separated');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  /** Web addresses of the frontend that may call this API with the visitor's session (CORS + CSRF allow-list). */
  CORS_ORIGINS: origins.optional(),
  /** Older name of CORS_ORIGINS, still accepted. */
  APP_ORIGINS: origins.optional(),
  TRUST_PROXY: bool.default(false),
  COOKIE_SECURE: bool.optional(),
  /** `lax` when frontend and API share a site (same domain or subdomains); `none` when they are on different sites. */
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  DB_NAME: z
    .string()
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/, 'DB_NAME may only contain letters, digits and underscores')
    .default('arborgis'),
  DB_USER: z.string().min(1).default('postgres'),
  DB_PASSWORD: z.string().default(''),
  DB_SSL: bool.default(false),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(50).default(10),
  SEED_ADMIN_EMAIL: z.string().default('admin@arborgis.local'),
  SEED_ADMIN_NAME: z.string().default('ArborGIS Administrator'),
  SEED_ADMIN_PASSWORD: z.string().default(''),
  PLANTNET_API_KEY: z.string().default(''),
  GEOCODER_USER_AGENT: z.string().default('ArborGIS/1.0 (self-hosted tree mapping system)'),
});

// Treat empty values in .env as "not set" so defaults apply.
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ''));
const parsed = envSchema.safeParse(rawEnv);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  • ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`\nInvalid ArborGIS configuration (check backend/.env):\n${lines}\n`);
  process.exit(1);
}
const env = parsed.data;

const cookieSecure = env.COOKIE_SECURE ?? env.NODE_ENV === 'production';
if (env.COOKIE_SAMESITE === 'none' && !cookieSecure) {
  console.error('\nInvalid ArborGIS configuration: COOKIE_SAMESITE=none requires HTTPS cookies (COOKIE_SECURE=true).\n');
  process.exit(1);
}

export const config = {
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  /** Frontend origins allowed to call the API with credentials (CORS) and to send state-changing requests (CSRF). */
  allowedOrigins: env.CORS_ORIGINS ?? env.APP_ORIGINS ?? ['http://localhost:5173', 'http://localhost:4173'],
  trustProxy: env.TRUST_PROXY,
  /** Secure (HTTPS-only) session cookies; on by default in production. Browsers also accept them on http://localhost. */
  cookieSecure,
  cookieSameSite: env.COOKIE_SAMESITE,
  db: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    ssl: env.DB_SSL,
    poolMax: env.DB_POOL_MAX,
  },
  uploadDir: path.resolve(BACKEND_ROOT, env.UPLOAD_DIR),
  maxUploadBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
  maxUploadMb: env.MAX_UPLOAD_MB,
  seed: { email: env.SEED_ADMIN_EMAIL, name: env.SEED_ADMIN_NAME, password: env.SEED_ADMIN_PASSWORD },
  plantnetApiKey: env.PLANTNET_API_KEY,
  userAgent: env.GEOCODER_USER_AGENT,
  version: '1.0.0',
} as const;

export type AppConfig = typeof config;
