import type pg from 'pg';
import { config } from '../../config/env.js';
import { generatePassword, hashPassword } from '../../utils/security.js';
import { revokeUserSessions } from '../../services/session.js';
import { maybeOne, query, tx } from '../pool.js';
import { SEED_ARTICLES } from './articles-data.js';
import { SEED_LOOKALIKES, SEED_SOURCES, SEED_SPECIES } from './species-data.js';

type Log = (msg: string) => void;

async function familyId(client: pg.PoolClient, name: string): Promise<number> {
  const row = await maybeOne<{ id: number }>(
    `INSERT INTO families (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [name],
    client,
  );
  return row!.id;
}

/** Inserts the starter species catalog. Existing species (matched by scientific name) are left untouched. */
export async function seedSpecies(log: Log = console.info): Promise<number> {
  return tx(async (client) => {
    let created = 0;
    const ids = new Map<string, number>();
    for (const sp of SEED_SPECIES) {
      const fam = await familyId(client, sp.family);
      const row = await maybeOne<{ id: number }>(
        `INSERT INTO species (scientific_name, authority, common_name, family_id, origin, iucn_status, denr_status,
                              mask_locations, description, identification_notes, habitat_notes, uses, propagation,
                              elevation_min_m, elevation_max_m, max_height_m, wood_density, flowering_months,
                              fruiting_months, data_sources, status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, 'published', now())
         ON CONFLICT (scientific_name) DO NOTHING
         RETURNING id`,
        [
          sp.scientificName,
          sp.authority,
          sp.commonName,
          fam,
          sp.origin,
          sp.iucn ?? null,
          sp.denr ?? null,
          sp.mask ?? false,
          sp.description,
          sp.identification,
          sp.habitat,
          sp.uses,
          sp.propagation ?? null,
          sp.elevation?.[0] ?? null,
          sp.elevation?.[1] ?? null,
          sp.maxHeightM ?? null,
          sp.woodDensity ?? null,
          sp.flowering ?? [],
          sp.fruiting ?? [],
          SEED_SOURCES,
        ],
        client,
      );
      if (!row) continue;
      created++;
      ids.set(sp.scientificName, row.id);
      for (const [name, language] of sp.localNames) {
        await query(
          'INSERT INTO species_local_names (species_id, name, language) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [row.id, name, language],
          client,
        );
      }
      for (const [trait, values] of Object.entries(sp.traits)) {
        for (const value of values ?? []) {
          await query(
            'INSERT INTO species_traits (species_id, trait, value) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
            [row.id, trait, value],
            client,
          );
        }
      }
    }
    for (const [a, b, note] of SEED_LOOKALIKES) {
      await query(
        `INSERT INTO species_lookalikes (species_a, species_b, note)
         SELECT least(x.id, y.id), greatest(x.id, y.id), $3
           FROM species x, species y
          WHERE x.scientific_name = $1 AND y.scientific_name = $2
         ON CONFLICT DO NOTHING`,
        [a, b, note],
        client,
      );
    }
    log(`  → species catalog: ${created} added (${SEED_SPECIES.length - created} already present)`);
    return created;
  });
}

export async function seedArticles(authorId: number | null, log: Log = console.info): Promise<number> {
  let created = 0;
  for (const a of SEED_ARTICLES) {
    const row = await maybeOne<{ id: number }>(
      `INSERT INTO articles (slug, title, summary, body, category, status, published_at, author_id)
       VALUES ($1, $2, $3, $4, $5, 'published', now(), $6)
       ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [a.slug, a.title, a.summary, a.body, a.category, authorId],
    );
    if (row) created++;
  }
  log(`  → articles: ${created} added`);
  return created;
}

/** Creates the first administrator when none exists. Returns its id. */
export async function ensureAdmin(log: Log = console.info): Promise<number> {
  const existing = await maybeOne<{ id: number }>(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`);
  if (existing) {
    log('  → administrator account already exists');
    return existing.id;
  }
  const email = config.seed.email.trim().toLowerCase();
  const generated = !config.seed.password;
  const password = config.seed.password || generatePassword(16);
  if (password.length < 10) throw new Error('SEED_ADMIN_PASSWORD must be at least 10 characters long.');
  const row = await maybeOne<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name, role, privacy_consent_at)
     VALUES ($1, $2, $3, 'admin', now())
     ON CONFLICT (email) DO UPDATE SET role = 'admin', is_active = true
     RETURNING id`,
    [email, await hashPassword(password), config.seed.name],
  );
  log(`  → administrator created: ${email}`);
  if (generated) {
    log(`    generated password: ${password}`);
    log('    (shown only once – sign in and change it under My account → Security)');
  }
  return row!.id;
}

/**
 * Recovery for a lost administrator password: sets a new one for SEED_ADMIN_EMAIL (or the first administrator),
 * re-activates the account and signs it out everywhere. Uses SEED_ADMIN_PASSWORD when set, otherwise generates one.
 */
export async function resetAdminPassword(log: Log = console.info): Promise<void> {
  const email = config.seed.email.trim().toLowerCase();
  const admin =
    (await maybeOne<{ id: number; email: string }>(`SELECT id, email FROM users WHERE email = $1 AND role = 'admin'`, [email])) ??
    (await maybeOne<{ id: number; email: string }>(`SELECT id, email FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`));
  if (!admin) throw new Error('There is no administrator yet. Run: npm run db:seed');
  const generated = !config.seed.password;
  const password = config.seed.password || generatePassword(16);
  if (password.length < 10) throw new Error('SEED_ADMIN_PASSWORD must be at least 10 characters long.');
  const hash = await hashPassword(password);
  await tx(async (client) => {
    await query('UPDATE users SET password_hash = $2, is_active = true WHERE id = $1', [admin.id, hash], client);
    await revokeUserSessions(admin.id, undefined, client);
    await query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, summary) VALUES (NULL, 'user.password_reset', 'user', $1, $2)`,
      [String(admin.id), `Administrator password reset from the command line for ${admin.email}`],
      client,
    );
  });
  log(`  → new password set for ${admin.email}`);
  log(generated ? `    password: ${password}` : '    password: the SEED_ADMIN_PASSWORD value from backend/.env');
  log('    (shown only once – the account was signed out everywhere; change the password after signing in)');
}

export async function seedReference(log: Log = console.info): Promise<void> {
  const adminId = await ensureAdmin(log);
  await seedSpecies(log);
  await seedArticles(adminId, log);
}
