/**
 * Database command line:
 *   create      create the database (if missing)
 *   migrate     apply pending SQL migrations from database/migrations
 *   seed        add the starter species catalog, articles and first administrator  [--demo adds demo data]
 *   setup       create + migrate + seed                                             [--demo adds demo data]
 *   status      show connection details, migrations and row counts
 *   demo:clear  remove the demo data set
 *   admin-password  set a new password for the administrator (recovery when it is lost)
 *   copy-to-cloud   copy this database and its photos to CLOUD_DATABASE_URL (e.g. Neon)   [--replace]
 */
import { config } from '../config/env.js';
import { copyToCloud } from './copy-to-cloud.js';
import { createDatabase, migrate, migrationStatus } from './migrate.js';
import { describeConnectionError, pool, query } from './pool.js';
import { clearDemo, seedDemo } from './seed/demo.js';
import { resetAdminPassword, seedReference } from './seed/reference.js';

const log = (msg: string) => console.info(msg);
const [command = 'help', ...flags] = process.argv.slice(2);
const withDemo = flags.includes('--demo');

async function status(): Promise<void> {
  log(`Database: ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.database}`);
  const version = await query<{ v: string }>('SELECT version() AS v');
  log(`Server:   ${version[0]?.v.split(',')[0] ?? 'unknown'}`);
  log('Migrations:');
  for (const m of await migrationStatus()) log(`  ${m.applied ? '✔' : '·'} ${m.version}${m.appliedAt ? `  (${m.appliedAt})` : '  pending'}`);
  const tables = ['users', 'species', 'trees', 'tree_measurements', 'planting_sites', 'incidents', 'events', 'articles', 'map_layers'];
  log('Rows:');
  for (const t of tables) {
    const exists = await query<{ ok: boolean }>('SELECT to_regclass($1) IS NOT NULL AS ok', [`public.${t}`]);
    if (!exists[0]?.ok) continue;
    const rows = await query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`);
    log(`  ${t.padEnd(20)} ${rows[0]?.n ?? 0}`);
  }
}

async function main(): Promise<void> {
  switch (command) {
    case 'create':
      await createDatabase(log);
      break;
    case 'migrate': {
      log('Applying migrations…');
      const applied = await migrate(log);
      log(applied.length ? `Done – ${applied.length} migration(s) applied.` : 'Database is up to date.');
      break;
    }
    case 'seed':
      log('Seeding reference data…');
      await seedReference(log);
      if (withDemo) {
        log('Seeding demo data…');
        await seedDemo(log);
      }
      break;
    case 'setup':
      log(`Setting up ${config.db.database} on ${config.db.host}:${config.db.port}…`);
      await createDatabase(log);
      log('Applying migrations…');
      await migrate(log);
      log('Seeding reference data…');
      await seedReference(log);
      if (withDemo) {
        log('Seeding demo data…');
        await seedDemo(log);
      }
      log('\nAll set. Start the app with: npm run dev');
      break;
    case 'status':
      await status();
      break;
    case 'demo:clear':
      await clearDemo(log);
      break;
    case 'admin-password':
      log('Resetting the administrator password…');
      await resetAdminPassword(log);
      break;
    case 'copy-to-cloud':
      log('Copying ArborGIS to the cloud database…');
      await copyToCloud(log, { replace: flags.includes('--replace') });
      break;
    default:
      log('Usage: tsx src/db/cli.ts <create|migrate|seed|setup|status|demo:clear|admin-password|copy-to-cloud> [--demo] [--replace]');
      process.exitCode = command === 'help' ? 0 : 1;
  }
}

try {
  await main();
  await pool.end();
} catch (err) {
  const { code, message = '' } = err as { code?: string; message?: string };
  // pg reports some connection failures without a code (missing password, connect timeout).
  const connectionProblem = !!code || /\bSASL\b|client password must be|Connection terminated|timeout expired/i.test(message);
  // Exit as soon as the message is written: a connection that failed authentication can otherwise stay
  // half-open (keeping Node alive) until the server's authentication timeout.
  process.stderr.write(`\n✖ ${connectionProblem ? describeConnectionError(err) : message}\n\n`, () => process.exit(1));
}
