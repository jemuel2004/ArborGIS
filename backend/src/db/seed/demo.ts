/**
 * Optional demonstration data (clearly labelled "[Demo]"). Lets you explore the map, dashboards and reports
 * before real field data exists. Remove it with `npm run db:demo:clear`.
 */
import type pg from 'pg';
import type { Role } from '../../../../shared/constants.js';
import { generatePassword, hashPassword } from '../../utils/security.js';
import { maybeOne, query, tx } from '../pool.js';

type Log = (msg: string) => void;
type DemoKey = 'monitor' | 'expert' | 'ana' | 'paolo';

export const DEMO_DOMAIN = 'demo.arborgis.local';
const DEMO_USERS: { key: DemoKey; email: string; name: string; role: Role; org: string }[] = [
  { key: 'monitor', email: `maria.santos@${DEMO_DOMAIN}`, name: 'Maria Santos', role: 'monitor', org: 'LGU Environment Office (demo)' },
  { key: 'expert', email: `jose.reyes@${DEMO_DOMAIN}`, name: 'Jose Reyes', role: 'expert', org: 'University herbarium (demo)' },
  { key: 'ana', email: `ana.cruz@${DEMO_DOMAIN}`, name: 'Ana Cruz', role: 'contributor', org: 'Student volunteer (demo)' },
  { key: 'paolo', email: `paolo.garcia@${DEMO_DOMAIN}`, name: 'Paolo Garcia', role: 'contributor', org: 'Mangrove volunteers (demo)' },
];

/** Deterministic PRNG so the demo data set is reproducible. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Cluster {
  locality: string;
  center: [number, number];
  radiusM: number;
  count: number;
  elevation: [number, number];
  origin: 'planted' | 'natural';
  recorders: DemoKey[];
  species: [string | null, number][];
}

const CLUSTERS: Cluster[] = [
  {
    locality: 'UP Diliman campus, Quezon City',
    center: [14.6538, 121.0685],
    radiusM: 650,
    count: 70,
    elevation: [55, 75],
    origin: 'planted',
    recorders: ['ana', 'ana', 'paolo', 'monitor'],
    species: [
      ['Samanea saman', 18],
      ['Pterocarpus indicus', 14],
      ['Swietenia macrophylla', 9],
      ['Lagerstroemia speciosa', 8],
      ['Terminalia catappa', 6],
      ['Ficus benjamina', 5],
      ['Cananga odorata', 4],
      ['Diospyros blancoi', 4],
      ['Gmelina arborea', 3],
      ['Pongamia pinnata', 3],
      [null, 4],
    ],
  },
  {
    locality: 'Mt. Makiling Forest Reserve, Los Baños, Laguna',
    center: [14.14, 121.225],
    radiusM: 1100,
    count: 55,
    elevation: [150, 520],
    origin: 'natural',
    recorders: ['monitor', 'monitor', 'expert', 'ana'],
    species: [
      ['Dipterocarpus grandiflorus', 10],
      ['Pterocarpus indicus', 8],
      ['Dracontomelon dao', 7],
      ['Vitex parviflora', 6],
      ['Shorea astylosa', 5],
      ['Canarium ovatum', 4],
      ['Diospyros blancoi', 4],
      ['Ficus benjamina', 4],
      ['Intsia bijuga', 3],
      ['Agathis philippinensis', 3],
      [null, 4],
    ],
  },
  {
    locality: 'Man-made forest, Bilar, Bohol',
    center: [9.714, 124.105],
    radiusM: 800,
    count: 35,
    elevation: [200, 320],
    origin: 'planted',
    recorders: ['monitor', 'paolo'],
    species: [
      ['Swietenia macrophylla', 25],
      ['Gmelina arborea', 6],
      ['Pterocarpus indicus', 5],
      ['Vitex parviflora', 3],
      [null, 2],
    ],
  },
  {
    locality: 'Camp John Hay, Baguio City',
    center: [16.3966, 120.6131],
    radiusM: 850,
    count: 30,
    elevation: [1450, 1560],
    origin: 'natural',
    recorders: ['monitor', 'ana'],
    species: [
      ['Pinus kesiya', 30],
      ['Agathis philippinensis', 2],
      [null, 2],
    ],
  },
  {
    locality: 'Toril, Davao City',
    center: [7.035, 125.445],
    radiusM: 1000,
    count: 35,
    elevation: [650, 900],
    origin: 'natural',
    recorders: ['monitor', 'expert', 'paolo'],
    species: [
      ['Falcataria falcata', 10],
      ['Agathis philippinensis', 6],
      ['Dipterocarpus grandiflorus', 6],
      ['Pterocarpus indicus', 4],
      ['Dracontomelon dao', 4],
      ['Shorea astylosa', 3],
      [null, 3],
    ],
  },
  {
    locality: 'New Buswang, Kalibo, Aklan',
    center: [11.718, 122.383],
    radiusM: 450,
    count: 40,
    elevation: [0, 3],
    origin: 'natural',
    recorders: ['paolo', 'paolo', 'monitor'],
    species: [
      ['Rhizophora apiculata', 14],
      ['Avicennia marina', 10],
      ['Sonneratia alba', 9],
      ['Calophyllum inophyllum', 4],
      ['Casuarina equisetifolia', 4],
      ['Terminalia catappa', 3],
      ['Pongamia pinnata', 3],
      ['Intsia bijuga', 2],
    ],
  },
  {
    locality: 'Lobo, Batangas',
    center: [13.66, 121.22],
    radiusM: 600,
    count: 12,
    elevation: [20, 160],
    origin: 'natural',
    recorders: ['expert', 'monitor'],
    species: [
      ['Tectona philippinensis', 7],
      ['Vitex parviflora', 4],
      ['Terminalia catappa', 2],
    ],
  },
];

const DBH_RANGE: Record<string, [number, number]> = {
  'Ficus benjamina': [35, 150],
  'Samanea saman': [35, 130],
  'Dipterocarpus grandiflorus': [25, 110],
  'Shorea astylosa': [25, 95],
  'Agathis philippinensis': [20, 100],
  'Dracontomelon dao': [25, 100],
  'Pinus kesiya': [15, 60],
  'Rhizophora apiculata': [6, 28],
  'Avicennia marina': [6, 30],
  'Sonneratia alba': [8, 35],
  'Tectona philippinensis': [8, 28],
  'Casuarina equisetifolia': [12, 45],
};

const HEALTH_WEIGHTS: [string, number][] = [
  ['healthy', 80],
  ['stressed', 8],
  ['diseased', 4],
  ['damaged', 6],
  ['dead', 2],
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

export async function hasDemoData(): Promise<boolean> {
  const row = await maybeOne<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE email LIKE $1`, [`%@${DEMO_DOMAIN}`]);
  return (row?.n ?? 0) > 0;
}

export async function seedDemo(log: Log = console.info): Promise<void> {
  if (await hasDemoData()) {
    log('  → demo data already present (run `npm run db:demo:clear` to remove it first)');
    return;
  }
  const rand = mulberry32(20_250_625);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const weighted = <T>(items: readonly [T, number][]): T => {
    const total = items.reduce((s, [, w]) => s + w, 0);
    let r = rand() * total;
    for (const [item, w] of items) {
      r -= w;
      if (r <= 0) return item;
    }
    return items[items.length - 1]![0];
  };
  const between = (a: number, b: number) => a + rand() * (b - a);
  const intBetween = (a: number, b: number) => Math.floor(between(a, b + 1));
  const password = process.env.DEMO_PASSWORD || generatePassword(16);
  const passwordHash = await hashPassword(password);
  const today = new Date();

  await tx(async (client: pg.PoolClient) => {
    const users = new Map<DemoKey, number>();
    for (const u of DEMO_USERS) {
      const row = await maybeOne<{ id: number }>(
        `INSERT INTO users (email, password_hash, full_name, organization, role, privacy_consent_at, created_at)
         VALUES ($1, $2, $3, $4, $5, now(), now() - interval '730 days') RETURNING id`,
        [u.email, passwordHash, u.name, u.org, u.role],
        client,
      );
      users.set(u.key, row!.id);
    }
    const uid = (k: DemoKey) => users.get(k)!;

    const speciesRows = await query<{ id: number; scientific_name: string; max_height_m: number | null; mask: boolean; flowering: number[] }>(
      `SELECT id, scientific_name, max_height_m, mask_locations AS mask, flowering_months AS flowering FROM species`,
      [],
      client,
    );
    const species = new Map(speciesRows.map((s) => [s.scientific_name, s]));

    // ── Planting sites ─────────────────────────────────────────────────────
    const siteEstablished = addDays(today, -480);
    const mangroveEstablished = addDays(today, -420);
    const siteRows = [
      {
        name: 'Makiling Rainforestation Plot (demo)',
        program: 'school',
        org: 'UPLB student volunteers (demo)',
        established: siteEstablished,
        ring: [
          [121.2208, 14.1359],
          [121.2222, 14.1359],
          [121.2224, 14.1371],
          [121.2209, 14.1372],
          [121.2208, 14.1359],
        ],
        center: [14.13652, 121.22155],
        areaHa: 2.06,
        description: '[Demo] Native-species restoration plot planted on Arbor Day with mixed dipterocarps and fruit trees.',
      },
      {
        name: 'Kalibo Mangrove Rehabilitation Area (demo)',
        program: 'community',
        org: 'Barangay mangrove association (demo)',
        established: mangroveEstablished,
        ring: [
          [122.3842, 11.719],
          [122.3858, 11.7189],
          [122.386, 11.72],
          [122.3844, 11.7202],
          [122.3842, 11.719],
        ],
        center: [11.71952, 122.38510],
        areaHa: 2.18,
        description: '[Demo] Community-led replanting of former mangrove areas along the river mouth.',
      },
    ];
    const siteIds: number[] = [];
    for (const s of siteRows) {
      const polygon = `(${s.ring.map(([lng, lat]) => `(${lng},${lat})`).join(',')})`;
      const row = await maybeOne<{ id: number }>(
        `INSERT INTO planting_sites (name, description, program, managing_org, established_on, center_lat, center_lng,
                                     boundary, area_ha, monitoring_interval_days, created_by, created_at, status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::polygon, $9, 90, $10, $11, 'published', $11) RETURNING id`,
        [s.name, s.description, s.program, s.org, isoDay(s.established), s.center[0], s.center[1], polygon, s.areaHa, uid('monitor'), s.established],
        client,
      );
      siteIds.push(row!.id);
    }

    // ── Events ─────────────────────────────────────────────────────────────
    const at = (d: Date, hh: number, mm = 0) => `${isoDay(d)}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+08:00`;
    const eventDefs = [
      {
        title: 'Arbor Day Planting at Mt. Makiling (demo)',
        description: '[Demo] Volunteers planted 510 native seedlings at the rainforestation plot.',
        starts: at(siteEstablished, 7),
        ends: at(siteEstablished, 12),
        location: 'Makiling Rainforestation Plot, Los Baños, Laguna',
        lat: 14.13652,
        lng: 121.22155,
        site: siteIds[0],
        capacity: 80,
        organizer: uid('monitor'),
        participants: [uid('ana'), uid('paolo'), uid('expert')],
        attended: true,
      },
      {
        title: 'Tree Identification Walk – UP Diliman (demo)',
        description: '[Demo] Learn to identify common campus trees using leaves, bark and fruit. Bring a phone with ArborGIS installed.',
        starts: at(addDays(today, 13), 7),
        ends: at(addDays(today, 13), 10),
        location: 'UP Diliman Academic Oval, Quezon City',
        lat: 14.6545,
        lng: 121.0682,
        site: null,
        capacity: 30,
        organizer: uid('expert'),
        participants: [uid('ana')],
        attended: false,
      },
      {
        title: 'Mangrove Planting Day – Kalibo (demo)',
        description: '[Demo] Community planting of bakauan and pagatpat propagules. Wear clothes that can get muddy.',
        starts: at(addDays(today, 26), 6, 30),
        ends: at(addDays(today, 26), 11),
        location: 'Kalibo Mangrove Rehabilitation Area, Aklan',
        lat: 11.71952,
        lng: 122.3851,
        site: siteIds[1],
        capacity: 60,
        organizer: uid('monitor'),
        participants: [uid('paolo')],
        attended: false,
      },
    ];
    const eventIds: number[] = [];
    for (const e of eventDefs) {
      const row = await maybeOne<{ id: number }>(
        `INSERT INTO events (title, description, starts_at, ends_at, location_name, latitude, longitude, site_id, capacity, organizer_id,
                             status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'published', now()) RETURNING id`,
        [e.title, e.description, e.starts, e.ends, e.location, e.lat, e.lng, e.site, e.capacity, e.organizer],
        client,
      );
      eventIds.push(row!.id);
      for (const p of e.participants) {
        await query(
          `INSERT INTO event_registrations (event_id, user_id, registered_at, attended) VALUES ($1, $2, $3::timestamptz - interval '10 days', $4)`,
          [row!.id, p, e.starts, e.attended],
          client,
        );
      }
    }

    // ── Planting batches & survival checks ─────────────────────────────────
    const batchDefs: [number, string, number, number, Date, number[]][] = [
      [siteIds[0]!, 'Pterocarpus indicus', 150, eventIds[0]!, siteEstablished, [0.93, 0.87, 0.82]],
      [siteIds[0]!, 'Dipterocarpus grandiflorus', 120, eventIds[0]!, siteEstablished, [0.84, 0.72, 0.64]],
      [siteIds[0]!, 'Vitex parviflora', 100, eventIds[0]!, siteEstablished, [0.95, 0.9, 0.87]],
      [siteIds[0]!, 'Dracontomelon dao', 80, eventIds[0]!, siteEstablished, [0.9, 0.83, 0.78]],
      [siteIds[0]!, 'Canarium ovatum', 60, eventIds[0]!, siteEstablished, [0.92, 0.88, 0.83]],
      [siteIds[1]!, 'Rhizophora apiculata', 500, 0, mangroveEstablished, [0.8, 0.7, 0.63]],
      [siteIds[1]!, 'Sonneratia alba', 300, 0, mangroveEstablished, [0.74, 0.62, 0.55]],
      [siteIds[1]!, 'Avicennia marina', 300, 0, mangroveEstablished, [0.82, 0.74, 0.69]],
    ];
    for (const [siteId, sci, qty, eventId, planted, rates] of batchDefs) {
      const batch = await maybeOne<{ id: number }>(
        `INSERT INTO planting_batches (site_id, species_id, quantity, planted_on, event_id, notes, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, '[Demo] Nursery-raised seedlings', $6, $7) RETURNING id`,
        [siteId, species.get(sci)!.id, qty, isoDay(planted), eventId || null, uid('monitor'), planted],
        client,
      );
      for (const [i, rate] of rates.entries()) {
        const checked = addDays(planted, [92, 183, 365][i]!);
        if (checked > today) continue;
        await query(
          `INSERT INTO survival_checks (batch_id, checked_on, alive_count, notes, recorded_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [batch!.id, isoDay(checked), Math.round(qty * rate), i === 0 ? '[Demo] First survival count after planting' : null, uid('monitor'), checked],
          client,
        );
      }
    }

    // ── Trees & measurements ───────────────────────────────────────────────
    interface DemoTree {
      cluster: Cluster;
      sci: string | null;
      lat: number;
      lng: number;
      created: Date;
      recorder: DemoKey;
      siteId: number | null;
      plantedOn: string | null;
      young: boolean;
    }
    const trees: DemoTree[] = [];
    for (const cluster of CLUSTERS) {
      for (let i = 0; i < cluster.count; i++) {
        const r = cluster.radiusM * Math.sqrt(rand());
        const theta = rand() * 2 * Math.PI;
        const lat = cluster.center[0] + (r * Math.cos(theta)) / 111_320;
        const lng = cluster.center[1] + (r * Math.sin(theta)) / (111_320 * Math.cos((cluster.center[0] * Math.PI) / 180));
        trees.push({
          cluster,
          sci: weighted(cluster.species),
          lat,
          lng,
          created: addDays(today, -intBetween(12, 700)),
          recorder: pick(cluster.recorders),
          siteId: null,
          plantedOn: null,
          young: false,
        });
      }
    }
    // A few individually tagged seedlings inside the Makiling restoration plot.
    for (const sci of ['Pterocarpus indicus', 'Dipterocarpus grandiflorus', 'Vitex parviflora', 'Dracontomelon dao', 'Canarium ovatum', 'Pterocarpus indicus', 'Vitex parviflora', 'Dipterocarpus grandiflorus']) {
      trees.push({
        cluster: CLUSTERS[1]!,
        sci,
        lat: between(14.136, 14.1370),
        lng: between(121.2210, 121.2221),
        created: addDays(siteEstablished, 1),
        recorder: 'monitor',
        siteId: siteIds[0]!,
        plantedOn: isoDay(siteEstablished),
        young: true,
      });
    }
    trees.sort((a, b) => a.created.getTime() - b.created.getTime());

    const treeIdsByCluster = new Map<string, number[]>();
    let measurements = 0;
    for (const t of trees) {
      const sp = t.sci ? species.get(t.sci) : undefined;
      const unknown = !sp;
      const verificationRoll = rand();
      const verification = unknown ? 'pending' : verificationRoll < 0.74 ? 'verified' : verificationRoll < 0.95 || sp.mask ? 'pending' : 'rejected';
      const [dMin, dMax] = t.young ? [1.5, 4] : (t.sci && DBH_RANGE[t.sci]) || [12, 75];
      let dbh = Math.round(between(dMin, dMax) * 10) / 10;
      const hMax = (sp?.max_height_m ?? 25) * between(0.75, 1.02);
      const heightOf = (d: number) => Math.max(0.4, Math.round((1.3 + (hMax - 1.3) * (1 - Math.exp(-0.045 * d))) * 2) / 2);
      const health = weighted(HEALTH_WEIGHTS);
      const status = health === 'dead' ? (rand() < 0.5 ? 'dead' : 'fallen') : 'alive';
      const isMother = !unknown && !t.young && dbh > 45 && rand() < 0.22 && t.cluster.origin === 'natural';
      const isHeritage = !unknown && dbh > 105 && rand() < 0.6;
      const verifiedAt = addDays(t.created, intBetween(1, 9));
      const row = await maybeOne<{ id: number }>(
        `INSERT INTO trees (species_id, suggested_name, latitude, longitude, accuracy_m, elevation_m, location_source, locality,
                            origin, status, verification, id_method, is_heritage, is_mother_tree, site_id, planted_on, notes,
                            created_by, verified_by, verified_at, verification_note, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'gps', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $21)
         RETURNING id`,
        [
          sp?.id ?? null,
          unknown ? pick(['Unknown – possibly a fig (Ficus)?', 'Unknown hardwood', null]) : null,
          Math.round(t.lat * 1e6) / 1e6,
          Math.round(t.lng * 1e6) / 1e6,
          Math.round(between(3, 14)),
          Math.round(between(t.cluster.elevation[0], t.cluster.elevation[1])),
          t.cluster.locality,
          t.young ? 'planted' : t.cluster.origin,
          status,
          verification,
          unknown ? 'manual' : pick(['manual', 'manual', 'key', 'expert']),
          isHeritage,
          isMother,
          t.siteId,
          t.plantedOn,
          '[Demo] Sample record for testing and training.',
          uid(t.recorder),
          verification === 'pending' ? null : uid('expert'),
          verification === 'pending' ? null : verifiedAt,
          verification === 'rejected' ? 'Leaves in the photo do not match this species – please re-check and resubmit.' : null,
          t.created,
        ],
        client,
      );
      const treeId = row!.id;
      const list = treeIdsByCluster.get(t.cluster.locality) ?? [];
      list.push(treeId);
      treeIdsByCluster.set(t.cluster.locality, list);

      // Measurement history: first visit when recorded, then every 3–7 months.
      let visit = t.created;
      let first = true;
      while (visit < addDays(today, -3)) {
        const month = visit.getUTCMonth() + 1;
        const phenology: string[] = [];
        if (sp?.flowering.includes(month) && rand() < 0.7) phenology.push('flowering');
        else if (rand() < 0.08) phenology.push('fruiting');
        if (rand() < 0.05) phenology.push('flushing');
        const threats: string[] = [];
        if (health === 'damaged' && rand() < 0.7) threats.push(pick(['typhoon_damage', 'vandalism', 'encroachment']));
        if (health === 'diseased') threats.push(rand() < 0.5 ? 'pests' : 'disease');
        const visitHealth = first ? (health === 'dead' ? 'healthy' : health) : health;
        await query(
          `INSERT INTO tree_measurements (tree_id, observed_on, dbh_cm, height_m, crown_width_m, health, phenology, threats,
                                          notes, recorded_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            treeId,
            isoDay(visit),
            dbh,
            heightOf(dbh),
            Math.round(Math.max(0.5, dbh * between(0.12, 0.2)) * 10) / 10,
            visitHealth,
            phenology,
            threats,
            first ? '[Demo] Baseline measurement.' : null,
            uid(first ? t.recorder : pick(['monitor', 'monitor', 'ana', 'paolo'])),
            visit,
          ],
          client,
        );
        measurements++;
        first = false;
        const gap = intBetween(95, 210);
        const increment = (t.young ? between(1.2, 2.4) : t.cluster.origin === 'planted' ? between(0.6, 1.6) : between(0.3, 1.1)) * (gap / 365);
        dbh = Math.round((dbh + increment) * 10) / 10;
        visit = addDays(visit, gap);
        if (rand() < 0.18) break; // some trees have not been revisited yet
      }
    }

    // Post-typhoon rapid assessment on campus trees.
    const campus = treeIdsByCluster.get(CLUSTERS[0]!.locality) ?? [];
    const assessed = addDays(today, -58);
    const conditions: [string, string[], string | null][] = [
      ['healthy', [], null],
      ['healthy', [], null],
      ['damaged', ['typhoon_damage'], 'Broken branches in the lower crown.'],
      ['damaged', ['typhoon_damage'], 'Leaning about 20° towards the road – hazard.'],
      ['healthy', [], null],
      ['damaged', ['typhoon_damage'], 'Crown partly stripped of leaves.'],
    ];
    for (const [i, treeId] of campus.slice(0, 12).entries()) {
      const [health, threats, note] = conditions[i % conditions.length]!;
      const added = await query(
        `INSERT INTO tree_measurements (tree_id, observed_on, health, threats, notes, assessment_label, recorded_by, created_at)
         SELECT $1::int, $2::date, $3::text, $4::text[], $5::text, 'Typhoon assessment (demo)', $6::int, $7::timestamptz
          WHERE EXISTS (SELECT 1 FROM trees WHERE id = $1::int AND created_at < $7::timestamptz)
         RETURNING 1`,
        [treeId, isoDay(assessed), health, threats, note ? `[Demo] ${note}` : null, uid('monitor'), assessed],
        client,
      );
      measurements += added.length;
    }

    // ── Incidents ──────────────────────────────────────────────────────────
    const incidentDefs: [string, string, string, string, [number, number], number, DemoKey, DemoKey | null, [string, string][]][] = [
      ['illegal_cutting', 'high', 'submitted', '[Demo] Freshly cut stump of a large hardwood beside the trail; sawdust still present and no permit sign in sight.', [14.1432, 121.2311], 6, 'ana', null, []],
      ['kaingin', 'high', 'verified', '[Demo] Smoke and newly cleared patch on the forest edge above the access road; several young trees burned.', [7.0402, 125.4381], 19, 'paolo', 'monitor', [['verified', 'Confirmed during site visit. Barangay officials informed.']]],
      ['typhoon_damage', 'medium', 'resolved', '[Demo] Large acacia branch fell across the road near the Academic Oval after strong winds.', [14.6551, 121.0699], 57, 'ana', 'monitor', [['verified', 'Branch blocking one lane.'], ['in_progress', 'City engineering cleared the road.'], ['resolved', 'Remaining crown pruned safely by arborists.']]],
      ['pest_outbreak', 'medium', 'in_progress', '[Demo] Shoot borer damage on many young mahogany trees along the highway section.', [9.7166, 124.1102], 33, 'monitor', 'monitor', [['verified', 'Damage observed on about 40 trees.'], ['in_progress', 'Samples sent to the forestry lab for identification.']]],
      ['fire', 'critical', 'resolved', '[Demo] Grass fire spread into a young pine stand; extinguished by firefighters and volunteers.', [16.3922, 120.6177], 140, 'monitor', 'monitor', [['verified', 'About 0.5 ha affected.'], ['resolved', 'Area fenced for natural regeneration; replanting scheduled.']]],
      ['vandalism', 'low', 'submitted', '[Demo] Tarpaulin signs nailed to several narra trees along the oval.', [14.6528, 121.0663], 4, 'ana', null, []],
    ];
    for (const [type, severity, status, description, [lat, lng], daysAgo, reporter, assignee, updates] of incidentDefs) {
      const created = addDays(today, -daysAgo);
      const row = await maybeOne<{ id: number }>(
        `INSERT INTO incidents (type, severity, status, description, latitude, longitude, occurred_on, reporter_id, assigned_to,
                                resolved_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING id`,
        [type, severity, status, description, lat, lng, isoDay(created), uid(reporter), assignee ? uid(assignee) : null, status === 'resolved' ? addDays(created, 6) : null, created],
        client,
      );
      await query(
        `INSERT INTO incident_updates (incident_id, status, note, author_id, created_at) VALUES ($1, 'submitted', NULL, $2, $3)`,
        [row!.id, uid(reporter), created],
        client,
      );
      for (const [i, [st, note]] of updates.entries()) {
        await query(
          `INSERT INTO incident_updates (incident_id, status, note, author_id, created_at) VALUES ($1, $2, $3, $4, $5)`,
          [row!.id, st, `[Demo] ${note}`, uid('monitor'), addDays(created, i * 2 + 1)],
          client,
        );
      }
    }

    // ── Adoptions & notifications ──────────────────────────────────────────
    for (const treeId of campus.slice(2, 5)) {
      await query('INSERT INTO tree_adoptions (tree_id, user_id, nickname) VALUES ($1, $2, $3)', [treeId, uid('ana'), pick(['Lolo Narra', 'Shady', 'Big Green', null])], client);
    }
    const mangroves = treeIdsByCluster.get(CLUSTERS[5]!.locality) ?? [];
    for (const treeId of mangroves.slice(0, 2)) {
      await query('INSERT INTO tree_adoptions (tree_id, user_id) VALUES ($1, $2)', [treeId, uid('paolo')], client);
    }
    await query(
      `INSERT INTO notifications (user_id, kind, title, body, link, created_at) VALUES
         ($1, 'tree.verified', 'Your sighting was verified', '[Demo] An expert confirmed the species of one of your trees.', $2, now() - interval '3 days'),
         ($1, 'event.reminder', 'Upcoming event you joined', '[Demo] Tree Identification Walk – UP Diliman', $3, now() - interval '1 day')`,
      [uid('ana'), `/trees/${campus[0] ?? 1}`, `/events/${eventIds[1]}`],
      client,
    );
    await query(
      `INSERT INTO audit_logs (actor_id, action, entity, entity_id, summary) VALUES (NULL, 'seed.demo', 'system', NULL, $1)`,
      [`Demo data created: ${trees.length} trees, ${measurements} measurements`],
      client,
    );
    log(`  → demo data: ${trees.length} trees, ${measurements} measurements, 2 sites, 3 events, ${incidentDefs.length} incidents`);
  });

  log('  → demo accounts (all share one password):');
  for (const u of DEMO_USERS) log(`      ${u.role.padEnd(11)} ${u.email}`);
  log(`    password: ${password}${process.env.DEMO_PASSWORD ? ' (from DEMO_PASSWORD)' : '  (generated – shown only once)'}`);
}

export async function clearDemo(log: Log = console.info): Promise<void> {
  await tx(async (client) => {
    const ids = (await query<{ id: number }>(`SELECT id FROM users WHERE email LIKE $1`, [`%@${DEMO_DOMAIN}`], client)).map((r) => r.id);
    if (ids.length === 0) {
      log('  → no demo data found');
      return;
    }
    const counts = {
      trees: (await query(`DELETE FROM trees WHERE created_by = ANY($1) RETURNING id`, [ids], client)).length,
      incidents: (await query(`DELETE FROM incidents WHERE reporter_id = ANY($1) RETURNING id`, [ids], client)).length,
      events: (await query(`DELETE FROM events WHERE organizer_id = ANY($1) RETURNING id`, [ids], client)).length,
      sites: (await query(`DELETE FROM planting_sites WHERE created_by = ANY($1) RETURNING id`, [ids], client)).length,
    };
    await query(`DELETE FROM users WHERE id = ANY($1)`, [ids], client);
    await query(`INSERT INTO audit_logs (action, entity, summary) VALUES ('seed.demo_cleared', 'system', 'Demo data removed')`, [], client);
    log(`  → removed demo data: ${counts.trees} trees, ${counts.incidents} incidents, ${counts.events} events, ${counts.sites} sites, ${ids.length} users`);
  });
}
