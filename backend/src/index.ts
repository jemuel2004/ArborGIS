import { createApp } from './app.js';
import { config } from './config/env.js';
import { migrationStatus } from './db/migrate.js';
import { describeConnectionError, pool } from './db/pool.js';
import { purgeExpiredSessions } from './services/session.js';
import { prepareStorage } from './services/storage.js';

async function start(): Promise<void> {
  const fail = (message: string) => process.stderr.write(`\n✖ ${message}\n\n`, () => process.exit(1));
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    return void fail(describeConnectionError(err));
  }

  const migrations = await migrationStatus();
  const pending = migrations.filter((m) => !m.applied).length;
  if (pending === migrations.length) return void fail('The database has no ArborGIS tables yet. Run: npm run db:setup');
  if (pending > 0) console.warn(`⚠ ${pending} database migration(s) pending – run: npm run db:migrate`);

  try {
    await prepareStorage();
  } catch (err) {
    return void fail((err as Error).message);
  }
  const app = createApp();
  const server = app.listen(config.port, () => {
    const photos = config.uploadStorage === 'database' ? 'photos in the database' : `photos in ${config.uploadDir}`;
    console.info(`ArborGIS API listening on port ${config.port} (${config.env}, ${photos})`);
  });

  const purge = setInterval(() => void purgeExpiredSessions().catch(() => undefined), 60 * 60 * 1000);
  purge.unref();

  const shutdown = (signal: string) => {
    console.info(`${signal} received – shutting down…`);
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void start();
