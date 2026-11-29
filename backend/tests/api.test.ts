/**
 * API integration tests. They run the real Express app against the database configured in the environment
 * (use a disposable database, e.g. DB_NAME=arborgis_test) and clean up everything they create.
 *
 *   npm test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { config, parseDatabaseUrl, parseOrigins } from '../src/config/env.js';
import { ALL_PERMISSIONS, STAFF_ROLES, can, roleChange, type Permission } from '../../shared/permissions.js';
import type { AdminUser, KeyResult } from '../../shared/types.js';
import { maybeOne, pool, query } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/security.js';

const RUN = Date.now().toString(36);
const PASSWORD = 'Integration-Test-Pass-2026';
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
const userIds: number[] = [];
const layerIds: number[] = [];

class Client {
  private cookie = '';
  async request(method: string, path: string, body?: unknown, form?: FormData) {
    const headers: Record<string, string> = { Origin: 'http://localhost:5173' };
    if (this.cookie) headers.Cookie = this.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const [pair] = c.split(';');
      if (pair?.startsWith('arborgis_sid=')) this.cookie = pair.endsWith('=') ? '' : pair;
    }
    const type = res.headers.get('content-type') ?? '';
    const data: unknown = type.includes('application/json') ? await res.json() : await res.text();
    return { status: res.status, data: data as Record<string, any>, headers: res.headers };
  }
  get = (p: string) => this.request('GET', p);
  post = (p: string, b?: unknown) => this.request('POST', p, b ?? {});
  patch = (p: string, b: unknown) => this.request('PATCH', p, b);
  put = (p: string, b: unknown) => this.request('PUT', p, b);
  del = (p: string, b?: unknown) => this.request('DELETE', p, b);
  form = (p: string, f: FormData, method: 'POST' | 'PUT' = 'POST') => this.request(method, p, undefined, f);
}

let userSeq = 0;
async function makeUser(role: string): Promise<{ client: Client; id: number; email: string }> {
  const email = `${role}-${RUN}-${++userSeq}@test.arborgis.local`;
  const row = await maybeOne<{ id: number }>(
    `INSERT INTO users (email, password_hash, full_name, role, privacy_consent_at) VALUES ($1, $2, $3, $4, now()) RETURNING id`,
    [email, await hashPassword(PASSWORD), `Test ${role}`, role],
  );
  userIds.push(row!.id);
  const client = new Client();
  const login = await client.post('/api/auth/login', { email, password: PASSWORD });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  return { client, id: row!.id, email };
}

/** Administrators publish (or unpublish) content through the shared status endpoint. */
async function setStatus(resource: string, id: number, status: 'draft' | 'published' | 'unpublished' = 'published') {
  const res = await admin.client.patch(`/api/${resource}/${id}/status`, { status });
  assert.equal(res.status, 200, JSON.stringify(res.data));
}

async function testImage(): Promise<Blob> {
  const buf = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 40, g: 120, b: 60 } } })
    .jpeg()
    .toBuffer();
  return new Blob([new Uint8Array(buf)], { type: 'image/jpeg' });
}

let contributor: Awaited<ReturnType<typeof makeUser>>;
let monitor: Awaited<ReturnType<typeof makeUser>>;
let expert: Awaited<ReturnType<typeof makeUser>>;
let admin: Awaited<ReturnType<typeof makeUser>>;
const anon = new Client();
let narraId = 0;
let yakalId = 0;

before(async () => {
  server = createApp().listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  contributor = await makeUser('contributor');
  monitor = await makeUser('monitor');
  expert = await makeUser('expert');
  admin = await makeUser('admin');
  narraId = (await maybeOne<{ id: number }>(`SELECT id FROM species WHERE scientific_name = 'Pterocarpus indicus'`))!.id;
  yakalId = (await maybeOne<{ id: number }>(`SELECT id FROM species WHERE scientific_name = 'Shorea astylosa'`))!.id;
});

after(async () => {
  await query('DELETE FROM trees WHERE created_by = ANY($1)', [userIds]);
  await query('DELETE FROM incidents WHERE reporter_id = ANY($1)', [userIds]);
  await query('DELETE FROM events WHERE organizer_id = ANY($1)', [userIds]);
  await query('DELETE FROM planting_sites WHERE created_by = ANY($1)', [userIds]);
  await query('DELETE FROM articles WHERE author_id = ANY($1)', [userIds]);
  await query('DELETE FROM map_layers WHERE id = ANY($1)', [layerIds]);
  await query(`DELETE FROM species WHERE scientific_name LIKE 'Testus %'`);
  await query('DELETE FROM users WHERE id = ANY($1)', [userIds]);
  await new Promise<void>((r) => server.close(() => r()));
  await pool.end();
});

describe('system & auth', () => {
  test('health and config', async () => {
    const health = await anon.get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.database, 'ok');
    const cfg = await anon.get('/api/config');
    assert.equal(typeof cfg.data.photoIdEnabled, 'boolean');
  });

  test('register validates input and signs in', async () => {
    const bad = await anon.post('/api/auth/register', { fullName: 'X', email: 'nope', password: 'short', consent: false });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.error.fields.email && bad.data.error.fields.password && bad.data.error.fields.consent);
    const c = new Client();
    const email = `new-${RUN}@test.arborgis.local`;
    const ok = await c.post('/api/auth/register', { fullName: 'New Person', email, password: 'Bamboo-forest-2026', consent: true });
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
    userIds.push(ok.data.user.id);
    assert.equal(ok.data.user.role, 'contributor');
    const me = await c.get('/api/auth/me');
    assert.equal(me.data.user.email, email);
    const dup = await new Client().post('/api/auth/register', { fullName: 'Again', email, password: 'Bamboo-forest-2026', consent: true });
    assert.equal(dup.status, 409);
  });

  test('login rejects bad credentials and logout ends the session', async () => {
    const c = new Client();
    const wrong = await c.post('/api/auth/login', { email: contributor.email, password: 'wrong-password' });
    assert.equal(wrong.status, 401);
    const ok = await c.post('/api/auth/login', { email: contributor.email, password: PASSWORD });
    assert.equal(ok.status, 200);
    assert.equal((await c.post('/api/auth/logout')).status, 204);
    assert.equal((await c.get('/api/auth/me')).data.user, null);
  });

  test('CSRF: state-changing requests from foreign origins are blocked', async () => {
    const res = await fetch(`${base}/api/account`, {
      method: 'PATCH',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Hacker' }),
    });
    assert.equal(res.status, 403);
  });

  test('role-based access control', async () => {
    assert.equal((await anon.get('/api/users')).status, 401);
    assert.equal((await contributor.client.get('/api/users')).status, 403);
    assert.equal((await admin.client.get('/api/users')).status, 200);
    assert.equal((await contributor.client.get('/api/audit')).status, 403);
    const promote = await admin.client.patch(`/api/users/${contributor.id}`, { role: 'admin' });
    assert.equal(promote.status, 200);
    const demote = await admin.client.patch(`/api/users/${contributor.id}`, { role: 'contributor' });
    assert.equal(demote.data.user.role, 'contributor');
    const self = await admin.client.patch(`/api/users/${admin.id}`, { isActive: false });
    assert.equal(self.status, 409);
  });

  test('profile update and password change', async () => {
    const upd = await contributor.client.patch('/api/account', { fullName: 'Test Contributor', organization: 'QA' });
    assert.equal(upd.data.user.organization, 'QA');
    const wrong = await contributor.client.post('/api/account/password', { currentPassword: 'nope', newPassword: 'Another-strong-pass-1' });
    assert.equal(wrong.status, 400);
  });
});

describe('species & identification', () => {
  test('search is typo tolerant', async () => {
    const res = await anon.get('/api/species?q=nara');
    assert.equal(res.status, 200);
    assert.ok(res.data.items.some((s: { commonName: string }) => s.commonName === 'Narra'));
  });

  test('species detail with traits and look-alikes', async () => {
    const res = await anon.get(`/api/species/${narraId}`);
    assert.equal(res.data.species.scientificName, 'Pterocarpus indicus');
    assert.deepEqual(res.data.species.traits.exudate, ['red_sap']);
    assert.ok(res.data.species.lookalikes.length >= 1);
  });

  test('identification key ranks narra first for its characters', async () => {
    const res = await anon.post('/api/identify/key', {
      answers: { leaf_type: ['pinnate'], exudate: ['red_sap'], flower_color: ['yellow'], fruit_type: ['winged'] },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.candidates[0].species.commonName, 'Narra');
    assert.equal(res.data.candidates[0].matched, 4);
  });

  test('identification key: known matches, possible matches and near misses stay apart, and every choice shows what it leaves', async () => {
    // A published species ArborGIS has no identification features for yet.
    const created = await admin.client.post('/api/species', {
      scientificName: 'Testus incognitus',
      commonName: 'Undescribed test tree',
      familyName: 'Testaceae',
      origin: 'native',
      traits: {},
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const blankId = created.data.species.id as number;
    await setStatus('species', blankId);
    const key = async (answers: Record<string, string[]>) => {
      const res = await anon.post('/api/identify/key', { answers });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      return res.data as KeyResult;
    };

    const first = await key({ exudate: ['red_sap'] });
    const names = first.candidates.map((c) => c.species.commonName);
    const narra = first.candidates.find((c) => c.species.commonName === 'Narra')!;
    const blank = first.candidates.find((c) => c.species.id === blankId)!;
    assert.deepEqual([narra.matched, narra.unknown, narra.conflicts], [1, 0, 0]);
    assert.deepEqual(blank.unknownTraits, ['exudate'], 'missing information is unknown – never a match');
    assert.equal(blank.matched, 0);
    assert.ok(names.indexOf('Narra') < names.indexOf('Undescribed test tree'), 'known matches come before possible ones');
    assert.equal(first.matching, first.candidates.filter((c) => c.conflicts === 0 && c.unknown === 0).length);
    assert.ok(first.possible >= 1);
    assert.equal(first.optionCounts.exudate.red_sap, first.matching, 'the chosen option counts exactly the matches');
    assert.ok(first.optionCounts.exudate.white_latex! > 0, 'other options of an answered character still count');

    // Each number is exactly how many matches choosing that option leaves; 0 means none.
    for (const [value, n] of Object.entries(first.optionCounts.leaf_type)) {
      const next = await key({ exudate: ['red_sap'], leaf_type: [value] });
      assert.equal(next.matching, n, `leaf type "${value}" said ${n}`);
    }

    // From three answers, one difference is allowed: such species are near misses, with what they have instead.
    const near = await key({ leaf_type: ['pinnate'], exudate: ['red_sap'], flower_color: ['white'] });
    const narraNear = near.candidates.find((c) => c.species.commonName === 'Narra')!;
    assert.deepEqual(narraNear.conflictTraits, ['flower_color']);
    assert.deepEqual(narraNear.conflictValues.flower_color, ['yellow']);
    assert.ok(near.candidates.every((c, i, all) => i === 0 || !(all[i - 1]!.conflicts > 0 && c.conflicts === 0)), 'near misses come last');
    assert.equal((await key({ leaf_type: ['pinnate'], flower_color: ['white'] })).candidates.some((c) => c.species.commonName === 'Narra'), false);

    // Unpublished species are not counted.
    await setStatus('species', blankId, 'unpublished');
    const after = await key({ exudate: ['red_sap'] });
    assert.ok(!after.candidates.some((c) => c.species.id === blankId));
    assert.equal(after.totalSpecies, first.totalSpecies - 1);
  });

  test('photo identification maps Pl@ntNet results onto the catalog (upstream stubbed)', async () => {
    const photoForm = async (organs?: string[]) => {
      const f = new FormData();
      f.append('photos', await testImage(), 'leaf.jpg');
      if (organs) f.append('data', JSON.stringify({ organs }));
      return f;
    };
    // The key comes from .env on a configured machine – control it here so this test never spends the real quota.
    const settings = config as { plantnetApiKey: string };
    const configuredKey = settings.plantnetApiKey;
    settings.plantnetApiKey = '';
    const realFetch = globalThis.fetch;
    try {
      const notConfigured = await contributor.client.form('/api/identify/photo', await photoForm());
      assert.equal(notConfigured.status, 503);
      assert.equal((await anon.form('/api/identify/photo', await photoForm())).status, 401);
    } finally {
      settings.plantnetApiKey = configuredKey;
    }

    // Only requests to the Pl@ntNet host are intercepted; everything else (including this test's own client) is real.
    const seen: { url?: URL; organs?: string[]; types?: string[] } = {};
    let upstreamStatus = 200;
    settings.plantnetApiKey = 'test-key';
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname !== 'my-api.plantnet.org') return realFetch(input, init);
      const body = init?.body as FormData;
      seen.url = url;
      seen.organs = body.getAll('organs').map(String);
      seen.types = body.getAll('images').map((b) => (b as Blob).type);
      if (upstreamStatus !== 200) return new Response('{"message":"internal upstream detail"}', { status: upstreamStatus });
      return Response.json({
        results: [
          { score: 0.8312, species: { scientificNameWithoutAuthor: 'Pterocarpus indicus', commonNames: ['Narra'], family: { scientificNameWithoutAuthor: 'Fabaceae' } } },
          { score: 0.04, species: { scientificNameWithoutAuthor: 'Plantus imaginarius' } },
        ],
        remainingIdentificationRequests: 499,
      });
    };
    try {
      const res = await contributor.client.form('/api/identify/photo', await photoForm(['leaf']));
      assert.equal(res.status, 200, JSON.stringify(res.data));
      assert.equal(seen.url?.searchParams.get('api-key'), 'test-key');
      assert.deepEqual(seen.organs, ['leaf']);
      assert.deepEqual(seen.types, ['image/jpeg'], 'photos are re-encoded before leaving the server');
      assert.equal(res.data.remaining, 499);
      assert.equal(res.data.suggestions.length, 2);
      assert.deepEqual([res.data.suggestions[0].score, res.data.suggestions[0].family, res.data.suggestions[0].species?.id], [0.831, 'Fabaceae', narraId]);
      assert.equal(res.data.suggestions[1].species, null, 'species outside the catalog are listed without a profile');

      const badOrgan = await contributor.client.form('/api/identify/photo', await photoForm(['root']));
      assert.equal(badOrgan.status, 400);

      upstreamStatus = 429;
      const quota = await contributor.client.form('/api/identify/photo', await photoForm());
      assert.equal(quota.status, 503);
      assert.equal(quota.data.error.code, 'QUOTA');
      upstreamStatus = 500;
      const failed = await contributor.client.form('/api/identify/photo', await photoForm());
      assert.equal(failed.status, 502);
      assert.ok(!JSON.stringify(failed.data).includes('internal upstream detail'), 'upstream details are not passed on');
    } finally {
      globalThis.fetch = realFetch;
      settings.plantnetApiKey = configuredKey;
    }
  });

  test('experts can create and edit species; contributors cannot', async () => {
    const body = {
      scientificName: 'Testus arboreus',
      commonName: 'Test tree',
      familyName: 'Testaceae',
      origin: 'native',
      traits: { leaf_type: ['simple'], habitat: ['urban'] },
      localNames: [{ name: 'Puno', language: 'Tagalog' }],
    };
    assert.equal((await contributor.client.post('/api/species', body)).status, 403);
    const created = await expert.client.post('/api/species', body);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.species.id as number;
    const bad = await expert.client.put(`/api/species/${id}`, { ...body, traits: { leaf_type: ['invalid'] } });
    assert.equal(bad.status, 400);
    const edited = await expert.client.put(`/api/species/${id}`, { ...body, denrStatus: 'VU', maskLocations: true });
    assert.equal(edited.data.species.isThreatened, true);
    const dup = await expert.client.post('/api/species', body);
    assert.equal(dup.status, 409);
  });

  test('saving a species keeps the notes on its look-alikes', async () => {
    const id = (await maybeOne<{ id: number }>(`SELECT id FROM species WHERE scientific_name = 'Samanea saman'`))!.id;
    const s = (await admin.client.get(`/api/species/${id}`)).data.species;
    type Look = { id: number; scientificName: string; note: string | null };
    const noteOf = (list: Look[]) => list.find((l) => l.scientificName === 'Falcataria falcata')?.note;
    const note = noteOf(s.lookalikes);
    assert.ok(note, 'the seed has a note for this pair');
    const body = {
      scientificName: s.scientificName,
      authority: s.authority,
      commonName: s.commonName,
      familyName: s.family,
      origin: s.origin,
      iucnStatus: s.iucnStatus,
      denrStatus: s.denrStatus,
      maskLocations: s.maskLocations,
      description: s.description,
      identificationNotes: s.identificationNotes,
      habitatNotes: s.habitatNotes,
      uses: s.uses,
      propagation: s.propagation,
      elevationMinM: s.elevationMinM,
      elevationMaxM: s.elevationMaxM,
      maxHeightM: s.maxHeightM,
      woodDensity: s.woodDensity,
      floweringMonths: s.floweringMonths,
      fruitingMonths: s.fruitingMonths,
      dataSources: s.dataSources,
      localNames: s.localNameList,
      traits: s.traits,
      lookalikeIds: (s.lookalikes as Look[]).map((l) => l.id),
    };
    const saved = await admin.client.put(`/api/species/${id}`, body);
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    assert.equal(noteOf(saved.data.species.lookalikes), note);
  });
});

describe('trees, monitoring & privacy', () => {
  let treeId = 0;
  let yakalTreeId = 0;

  test('contributor records a tree with photo and measurement (idempotent)', async () => {
    const clientId = crypto.randomUUID();
    const form = new FormData();
    form.append(
      'data',
      JSON.stringify({
        speciesId: narraId,
        latitude: 14.6541,
        longitude: 121.0712,
        locationSource: 'gps',
        accuracyM: 5,
        origin: 'planted',
        measurement: { observedOn: '2026-01-15', dbhCm: 32.5, heightM: 14, health: 'healthy', phenology: ['flowering'] },
        photoParts: ['leaf'],
        clientId,
      }),
    );
    form.append('photos', await testImage(), 'leaf.jpg');
    const res = await contributor.client.form('/api/trees', form);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    treeId = res.data.id;
    assert.match(res.data.code, /^ARB-\d{6}$/);

    const again = new FormData();
    again.append('data', JSON.stringify({ speciesId: narraId, latitude: 14.6541, longitude: 121.0712, clientId }));
    const retry = await contributor.client.form('/api/trees', again);
    assert.equal(retry.status, 200);
    assert.equal(retry.data.duplicate, true);
    assert.equal(retry.data.id, treeId);

    const detail = await contributor.client.get(`/api/trees/${treeId}`);
    assert.equal(detail.data.tree.photos.length, 1);
    assert.equal(detail.data.tree.measurements.length, 1);
    assert.equal(detail.data.tree.carbon.method, 'chave2014');
    assert.ok(detail.data.tree.carbon.co2eKg > 0);
    assert.equal(detail.data.tree.permissions.canEdit, true);
  });

  test('rejects coordinates outside the Philippines', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ speciesId: narraId, latitude: 35.68, longitude: 139.76 }));
    const res = await contributor.client.form('/api/trees', form);
    assert.equal(res.status, 400);
  });

  test('non-images are rejected', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ speciesId: narraId, latitude: 14.6, longitude: 121.0 }));
    form.append('photos', new Blob(['not an image'], { type: 'image/jpeg' }), 'fake.jpg');
    const res = await contributor.client.form('/api/trees', form);
    assert.equal(res.status, 400);
  });

  test('sensitive species locations are generalised for the public', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ speciesId: yakalId, latitude: 14.1234, longitude: 121.2345, locality: 'Secret creek' }));
    const res = await contributor.client.form('/api/trees', form);
    assert.equal(res.status, 201);
    yakalTreeId = res.data.id;
    // Records become public only after an expert verifies them.
    assert.equal((await anon.get(`/api/trees/${yakalTreeId}`)).status, 404);
    assert.equal((await expert.client.post(`/api/trees/${yakalTreeId}/verify`, { decision: 'verified' })).status, 200);
    const pub = await anon.get(`/api/trees/${yakalTreeId}`);
    assert.equal(pub.data.tree.masked, true);
    assert.equal(pub.data.tree.latitude, 14.125);
    assert.equal(pub.data.tree.longitude, 121.225);
    assert.equal(pub.data.tree.locality, null);
    const own = await contributor.client.get(`/api/trees/${yakalTreeId}`);
    assert.equal(own.data.tree.latitude, 14.1234);
    const staff = await monitor.client.get(`/api/trees/${yakalTreeId}`);
    assert.equal(staff.data.tree.locality, 'Secret creek');
    const points = await anon.get(`/api/trees/points?speciesId=${yakalId}`);
    const p = (points.data.points as number[][]).find((x) => x[0] === yakalTreeId)!;
    assert.deepEqual([p[1], p[2]], [14.125, 121.225]);
    const nearby = await anon.get('/api/trees/nearby?lat=14.1234&lng=121.2345&radius=50');
    assert.ok(!nearby.data.items.some((t: { id: number }) => t.id === yakalTreeId));
  });

  test('duplicate check finds nearby trees', async () => {
    const res = await contributor.client.get(`/api/trees/nearby?lat=14.6541&lng=121.0712&radius=20&speciesId=${narraId}`);
    assert.ok(res.data.items.some((t: { id: number }) => t.id === treeId));
  });

  test('expert verification notifies the recorder and locks owner edits', async () => {
    assert.equal((await contributor.client.post(`/api/trees/${treeId}/verify`, { decision: 'verified' })).status, 403);
    const rejectNoNote = await expert.client.post(`/api/trees/${treeId}/verify`, { decision: 'rejected' });
    assert.equal(rejectNoNote.status, 400);
    const ok = await expert.client.post(`/api/trees/${treeId}/verify`, { decision: 'verified' });
    assert.equal(ok.data.tree.verification, 'verified');
    const notes = await contributor.client.get('/api/notifications');
    assert.ok(notes.data.items.some((n: { kind: string }) => n.kind === 'tree.verified'));
    const edit = await contributor.client.patch(`/api/trees/${treeId}`, { notes: 'changed' });
    assert.equal(edit.status, 403);
  });

  test('measurements, adoption and rapid assessment', async () => {
    const other = await makeUser('contributor');
    const denied = new FormData();
    denied.append('data', JSON.stringify({ observedOn: '2026-02-01', health: 'healthy' }));
    assert.equal((await other.client.form(`/api/trees/${treeId}/measurements`, denied)).status, 403);
    assert.equal((await other.client.post(`/api/trees/${treeId}/adopt`, { nickname: 'Lolo' })).status, 201);
    const m = new FormData();
    m.append('data', JSON.stringify({ observedOn: '2026-02-01', dbhCm: 33, heightM: 14.5, health: 'stressed', threats: ['pests'] }));
    assert.equal((await other.client.form(`/api/trees/${treeId}/measurements`, m)).status, 201);
    const future = new FormData();
    future.append('data', JSON.stringify({ observedOn: '2099-01-01', health: 'healthy' }));
    assert.equal((await other.client.form(`/api/trees/${treeId}/measurements`, future)).status, 400);
    const ancient = new FormData();
    ancient.append('data', JSON.stringify({ observedOn: '1850-01-01', health: 'healthy' }));
    const ancientRes = await other.client.form(`/api/trees/${treeId}/measurements`, ancient);
    assert.equal(ancientRes.status, 400);
    assert.ok(ancientRes.data.error.fields?.observedOn, 'caught by validation, not by the database constraint');
    const assess = await monitor.client.post(`/api/trees/${treeId}/assess`, { condition: 'fallen', label: 'Typhoon Test', observedOn: '2026-02-02' });
    assert.equal(assess.status, 201);
    assert.equal(assess.data.tree.status, 'fallen');
  });

  test('registry list, filters and exports', async () => {
    const list = await monitor.client.get(`/api/trees?speciesId=${narraId}&pageSize=5`);
    assert.equal(list.status, 200);
    assert.ok(list.data.total >= 1);
    for (const format of ['csv', 'geojson', 'kml', 'dwc']) {
      const res = await anon.get(`/api/trees/export?format=${format}&speciesId=${yakalId}`);
      assert.equal(res.status, 200, format);
      assert.ok(!String(res.data).includes('14.1234'), `${format} must not leak exact coordinates`);
    }
  });

  test('CSV import: dry run, all-or-nothing, then commit', async () => {
    const form = (csv: string, options?: object) => {
      const f = new FormData();
      f.append('file', new Blob([csv], { type: 'text/csv' }), 'trees.csv');
      if (options) f.append('data', JSON.stringify(options));
      return f;
    };
    const locality = `Import test ${RUN}`;
    const header = 'latitude,longitude,scientific_name,dbh_cm,height_m,health,observed_on,locality\n';
    const mixed =
      `${header}14.65,121.07,Pterocarpus indicus,20,10,healthy,2026-01-10,${locality}\n` +
      `14.66,121.08,Unknownus nonexistus,,,,,${locality}\n` +
      `14.67,121.09,Narra,,,,2999-01-01,${locality}\n`;
    const dry = await monitor.client.form('/api/trees/import', form(mixed, { dryRun: true }));
    assert.equal(dry.status, 200);
    assert.equal(dry.data.validRows, 1);
    assert.deepEqual(dry.data.errors.map((e: { row: number }) => e.row), [3, 4]);
    assert.equal((await contributor.client.form('/api/trees/import', form(mixed))).status, 403);

    // A file with any invalid row is only reported – never partially imported.
    const rejected = await monitor.client.form('/api/trees/import', form(mixed, { dryRun: false }));
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.created, 0);

    // Scientific and common names both resolve; markVerified is ignored for monitors.
    const clean = `${header}14.65,121.07,Pterocarpus indicus,20,10,healthy,2026-01-10,${locality}\n14.651,121.071,narra,,,,,${locality}\n`;
    const committed = await monitor.client.form('/api/trees/import', form(clean, { dryRun: false, markVerified: true }));
    assert.equal(committed.status, 201, JSON.stringify(committed.data));
    assert.equal(committed.data.created, 2);
    const rows = await query(
      `SELECT t.species_id, t.verification, t.location_source, m.dbh_cm, m.observed_on
         FROM trees t LEFT JOIN tree_measurements m ON m.tree_id = t.id
        WHERE t.locality = $1 ORDER BY t.id`,
      [locality],
    );
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.species_id === narraId && r.location_source === 'import' && r.verification === 'pending'));
    assert.deepEqual([rows[0]!.dbh_cm, rows[0]!.observed_on], [20, '2026-01-10']);
    assert.equal(rows[1]!.dbh_cm, null, 'a row without measurements creates no measurement');
    assert.ok(await maybeOne(`SELECT 1 FROM audit_logs WHERE action = 'tree.import' AND actor_id = $1`, [monitor.id]));

    // Experts can mark imported records as verified.
    const expertLocality = `Expert import ${RUN}`;
    const verified = await expert.client.form(
      '/api/trees/import',
      form(`latitude,longitude,species,locality\n14.652,121.072,Narra,${expertLocality}\n`, { dryRun: false, markVerified: true }),
    );
    assert.equal(verified.status, 201, JSON.stringify(verified.data));
    const vr = await maybeOne(`SELECT verification, verified_by FROM trees WHERE locality = $1`, [expertLocality]);
    assert.deepEqual([vr?.verification, vr?.verified_by], ['verified', expert.id]);
  });
});

describe('sites, incidents, events & content', () => {
  test('planting site with batches and survival checks', async () => {
    const ring = [
      [121.07, 14.65],
      [121.071, 14.65],
      [121.071, 14.651],
      [121.07, 14.651],
      [121.07, 14.65],
    ];
    const site = await monitor.client.post('/api/sites', { name: `Test site ${RUN}`, program: 'school', boundary: ring, monitoringIntervalDays: 60 });
    assert.equal(site.status, 201, JSON.stringify(site.data));
    assert.ok(site.data.site.areaHa > 1 && site.data.site.areaHa < 1.4);
    const id = site.data.site.id as number;
    const batch = await monitor.client.post(`/api/sites/${id}/batches`, { speciesId: narraId, quantity: 100, plantedOn: '2025-06-25' });
    const batchId = batch.data.site.batches[0].id as number;
    const tooMany = await monitor.client.post(`/api/batches/${batchId}/checks`, { checkedOn: '2025-09-25', aliveCount: 120 });
    assert.equal(tooMany.status, 400);
    const check = await monitor.client.post(`/api/batches/${batchId}/checks`, { checkedOn: '2025-09-25', aliveCount: 85 });
    assert.equal(check.data.site.survivalRate, 0.85);
    const dupDay = await monitor.client.post(`/api/batches/${batchId}/checks`, { checkedOn: '2025-09-25', aliveCount: 80 });
    assert.equal(dupDay.status, 409);
    assert.equal((await contributor.client.post('/api/sites', { name: 'Nope', program: 'other', centerLat: 14, centerLng: 121 })).status, 403);
  });

  test('incident lifecycle with anonymous reporter', async () => {
    const f = new FormData();
    f.append('data', JSON.stringify({ type: 'illegal_cutting', severity: 'high', description: 'Fresh stumps near the river bank.', latitude: 14.2, longitude: 121.3, hideIdentity: true }));
    const created = await contributor.client.form('/api/incidents', f);
    assert.equal(created.status, 201);
    const id = created.data.id as number;
    const asMonitor = await monitor.client.get(`/api/incidents/${id}`);
    assert.equal(asMonitor.data.incident.reporter, null);
    const asAdmin = await admin.client.get(`/api/incidents/${id}`);
    assert.equal(asAdmin.data.incident.reporter.id, contributor.id);
    assert.equal((await expert.client.patch(`/api/incidents/${id}`, { status: 'verified' })).status, 403);
    const upd = await monitor.client.patch(`/api/incidents/${id}`, { status: 'resolved', note: 'Handled by CENRO', assignedTo: monitor.id });
    assert.equal(upd.data.incident.status, 'resolved');
    assert.ok(upd.data.incident.resolvedAt);
    const otherUser = await makeUser('contributor');
    assert.equal((await otherUser.client.get(`/api/incidents/${id}`)).status, 404);

    // Lists: the reporter sees their own reports (My incident reports); staff without the right to see anonymous
    // reporters still get the full list, with the reporter hidden.
    const mine = await contributor.client.get('/api/incidents?mine=true&page=1&pageSize=20');
    assert.equal(mine.status, 200, 'a contributor can list their own reports');
    assert.ok((mine.data.items as { id: number }[]).some((i) => i.id === id));
    assert.ok(mine.data.total >= 1);
    const staffList = await monitor.client.get('/api/incidents?pageSize=50');
    assert.equal(staffList.status, 200, 'a field monitor can list incidents');
    const listed = (staffList.data.items as { id: number; reporter: unknown }[]).find((i) => i.id === id);
    assert.ok(listed, 'the report is in the staff list');
    assert.equal(listed.reporter, null, 'an anonymous reporter stays hidden in the list');
    assert.equal((await expert.client.get('/api/incidents?status=open')).status, 200);
    assert.deepEqual((await otherUser.client.get('/api/incidents')).data.items, [], 'others see none of these reports');
  });

  test('event registration respects capacity', async () => {
    const start = new Date(Date.now() + 7 * 86_400_000);
    const end = new Date(start.getTime() + 3 * 3_600_000);
    const ev = await monitor.client.post('/api/events', {
      title: `Planting ${RUN}`,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      locationName: 'Test park',
      capacity: 1,
    });
    assert.equal(ev.status, 201, JSON.stringify(ev.data));
    const id = ev.data.event.id as number;
    assert.equal(ev.data.event.status, 'draft');
    assert.equal((await contributor.client.post(`/api/events/${id}/register`)).status, 404, 'drafts are not open for registration');
    await setStatus('events', id);
    assert.equal((await contributor.client.post(`/api/events/${id}/register`)).status, 201);
    const full = await expert.client.post(`/api/events/${id}/register`);
    assert.equal(full.status, 409);
    const cert = await contributor.client.get(`/api/events/${id}/certificate`);
    assert.equal(cert.status, 403);
  });

  test('articles and announcements: drafts stay hidden until an administrator publishes them', async () => {
    const created = await expert.client.post('/api/articles', {
      title: `The DENR’s draft announcement ${RUN}`,
      summary: 'A test summary for the announcement.',
      body: 'This is the body of the draft announcement with enough words.',
      category: 'announcement',
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.status, 'draft');
    const slug = created.data.slug as string;
    assert.match(slug, /^the-denrs-draft-announcement-/, 'an apostrophe joins its word in the address');
    const id = created.data.id as number;
    const publicList = async () => ((await anon.get('/api/articles?category=announcement')).data.items as { id: number }[]).map((a) => a.id);
    assert.equal((await anon.get(`/api/articles/${slug}`)).status, 404);
    assert.ok(!(await publicList()).includes(id));
    assert.equal((await expert.client.get(`/api/articles/${slug}`)).status, 200, 'editors can preview drafts');
    assert.equal((await anon.get('/api/articles?status=draft')).status, 403);
    assert.equal((await expert.client.patch(`/api/articles/${id}/status`, { status: 'published' })).status, 403);
    await setStatus('articles', id);
    assert.equal((await anon.get(`/api/articles/${slug}`)).data.article.status, 'published');
    assert.ok((await publicList()).includes(id));
    const edit = { title: `The DENR’s draft announcement ${RUN}`, summary: 'Changed summary text here.', body: 'Changed body of the announcement with enough words.', category: 'announcement' };
    assert.equal((await expert.client.put(`/api/articles/${id}`, edit)).status, 403, 'published content changes need an administrator');
    assert.equal((await admin.client.put(`/api/articles/${id}`, edit)).status, 200);
    assert.equal((await anon.get(`/api/articles/${slug}`)).data.article.summary, 'Changed summary text here.', 'edits show on the public site');
    await setStatus('articles', id, 'unpublished');
    assert.equal((await anon.get(`/api/articles/${slug}`)).status, 404);
    assert.equal((await expert.client.del(`/api/articles/${id}`)).status, 204, 'unpublished articles can be removed by editors');
  });

  test('articles carry a cover picture with its credit; replacing or removing it deletes the old files', async () => {
    const coverForm = (data: Record<string, unknown>, image?: Blob) => {
      const f = new FormData();
      f.append('data', JSON.stringify(data));
      if (image) f.append('cover', image, 'cover.jpg');
      return f;
    };
    const article = {
      title: `Cover story ${RUN}`,
      summary: 'A test article with a cover picture.',
      body: 'This is the body of the article with a cover picture and enough words.',
      category: 'news',
      coverAlt: 'A plain green test picture',
      coverCredit: 'Photo: Test Photographer, CC BY-SA 4.0',
      coverSourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
    };
    const created = await expert.client.form('/api/articles', coverForm(article, await testImage()));
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const { id, slug } = created.data as { id: number; slug: string };
    const read = async () => (await expert.client.get(`/api/articles/${slug}`)).data.article.cover as Record<string, any> | null;
    const first = (await read())!;
    assert.match(first.url, /^\/uploads\/[0-9a-f-]{36}\.webp$/);
    assert.match(first.thumbUrl, /^\/uploads\/[0-9a-f-]{36}-thumb\.webp$/);
    assert.deepEqual(
      [first.width, first.height, first.alt, first.credit, first.sourceUrl],
      [640, 480, article.coverAlt, article.coverCredit, article.coverSourceUrl],
    );
    assert.equal((await fetch(`${base}${first.url}`)).status, 200);
    const listed = ((await expert.client.get('/api/articles?status=draft')).data.items as { id: number; cover: { thumbUrl: string } }[]).find((a) => a.id === id);
    assert.equal(listed?.cover.thumbUrl, first.thumbUrl, 'the news cards get the small copy');

    // Saving without a new picture keeps it and updates what is said about it.
    const kept = await expert.client.put(`/api/articles/${id}`, { ...article, coverCredit: 'Photo: Someone Else, CC0' });
    assert.equal(kept.status, 200, JSON.stringify(kept.data));
    assert.equal((await read())!.url, first.url);
    assert.equal((await read())!.credit, 'Photo: Someone Else, CC0');

    // A new picture replaces the old one, whose files are deleted.
    const replaced = await expert.client.form(`/api/articles/${id}`, coverForm(article, await testImage()), 'PUT');
    assert.equal(replaced.status, 200, JSON.stringify(replaced.data));
    const second = (await read())!;
    assert.notEqual(second.url, first.url);
    assert.equal((await fetch(`${base}${first.url}`)).status, 404, 'the replaced picture is deleted');
    assert.equal((await fetch(`${base}${first.thumbUrl}`)).status, 404, 'with its small copy');

    // Only real pictures, only web links, only editors.
    const fake = await expert.client.form(`/api/articles/${id}`, coverForm(article, new Blob(['not an image'], { type: 'image/png' })), 'PUT');
    assert.equal(fake.status, 400);
    assert.equal((await read())!.url, second.url, 'a failed upload leaves the article as it was');
    const badLink = await expert.client.put(`/api/articles/${id}`, { ...article, coverSourceUrl: 'javascript:alert(1)' });
    assert.equal(badLink.status, 400);
    assert.ok(badLink.data.error.fields.coverSourceUrl, 'the source link is checked');
    assert.equal((await contributor.client.form('/api/articles', coverForm(article, await testImage()))).status, 403);
    assert.equal((await anon.form('/api/articles', coverForm(article, await testImage()))).status, 401);

    // Removing the picture removes what was said about it, too.
    const removed = await expert.client.put(`/api/articles/${id}`, { ...article, removeCover: true });
    assert.equal(removed.status, 200, JSON.stringify(removed.data));
    assert.equal(await read(), null);
    assert.equal((await fetch(`${base}${second.url}`)).status, 404);
    const details = await maybeOne('SELECT cover_alt, cover_credit, cover_source_url FROM articles WHERE id = $1', [id]);
    assert.deepEqual(details, { cover_alt: null, cover_credit: null, cover_source_url: null });

    // Deleting an article deletes its picture.
    assert.equal((await expert.client.form(`/api/articles/${id}`, coverForm(article, await testImage()), 'PUT')).status, 200);
    const third = (await read())!;
    assert.equal((await expert.client.del(`/api/articles/${id}`)).status, 204);
    assert.equal((await fetch(`${base}${third.url}`)).status, 404, 'a deleted article leaves no files behind');
    assert.equal((await fetch(`${base}${third.thumbUrl}`)).status, 404);
  });

  test('GeoJSON layer import and choropleth', async () => {
    const fc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Test zone' },
          geometry: { type: 'Polygon', coordinates: [[[121.0, 14.6], [121.1, 14.6], [121.1, 14.7], [121.0, 14.7], [121.0, 14.6]]] },
        },
      ],
    };
    const f = new FormData();
    f.append('file', new Blob([JSON.stringify(fc)], { type: 'application/geo+json' }), 'zone.geojson');
    f.append('data', JSON.stringify({ name: `Zones ${RUN}`, category: 'boundary', color: '#2a78d6' }));
    const res = await admin.client.form('/api/layers', f);
    assert.equal(res.status, 201, JSON.stringify(res.data));
    layerIds.push(res.data.layer.id);
    assert.equal(res.data.layer.status, 'draft');
    const layerId = res.data.layer.id as number;
    assert.ok(!((await anon.get('/api/layers')).data.items as { id: number }[]).some((l) => l.id === layerId));
    assert.equal((await anon.get(`/api/layers/${layerId}/features`)).status, 404);
    assert.equal((await anon.get(`/api/analysis/choropleth?layerId=${layerId}`)).status, 404);
    await setStatus('layers', layerId);
    assert.ok(((await anon.get('/api/layers')).data.items as { id: number }[]).some((l) => l.id === layerId));
    const ch = await anon.get(`/api/analysis/choropleth?layerId=${res.data.layer.id}&metric=trees`);
    assert.equal(ch.status, 200);
    assert.ok(ch.data.values[0].value >= 1);
    const projected = new FormData();
    projected.append('file', new Blob([JSON.stringify({ type: 'Point', coordinates: [500000, 1600000] })]), 'utm.geojson');
    projected.append('data', JSON.stringify({ name: `UTM ${RUN}`, category: 'other', color: '#2a78d6' }));
    assert.equal((await admin.client.form('/api/layers', projected)).status, 400);
  });
});

describe('analysis, dashboard & reports', () => {
  test('area analysis computes diversity and carbon', async () => {
    const res = await anon.post('/api/analysis/area', { kind: 'circle', center: [121.0685, 14.6538], radiusM: 2000 });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(res.data.trees > 0);
    assert.ok(res.data.diversity.richness > 0);
  });

  test('hotspots, recommendations and calendar', async () => {
    const hot = await anon.get('/api/analysis/hotspots?cell=0.1&metric=trees');
    assert.ok(hot.data.cells.length > 0);
    const bad = await anon.get('/api/analysis/hotspots?cell=0.01');
    assert.equal(bad.status, 400);
    const rec = await anon.get('/api/analysis/recommend?lat=14.14&lng=121.22&habitat=lowland_forest&elevationM=300');
    assert.equal(rec.status, 200);
    assert.ok(rec.data.recommendations.length > 0);
    assert.ok(rec.data.recommendations.every((r: { species: { origin: string } }) => ['native', 'endemic'].includes(r.species.origin)));
    const cal = await anon.get('/api/analysis/calendar');
    assert.equal(cal.data.months.length, 12);
  });

  test('public statistics, staff overview, admin summary and monitoring', async () => {
    const pub = await anon.get('/api/stats/public');
    assert.equal(pub.status, 200);
    assert.ok(pub.data.totals.trees > 0);
    assert.equal(pub.data.monthly.length, 12);
    assert.equal(pub.data.totals.pendingReview, null, 'internal numbers are not public');
    assert.equal(pub.data.totals.openIncidents, null);
    assert.deepEqual(pub.data.incidents, []);
    assert.equal((await anon.get('/api/stats/overview')).status, 401);
    assert.equal((await contributor.client.get('/api/stats/overview')).status, 403);
    const staff = await monitor.client.get('/api/stats/overview');
    assert.equal(staff.status, 200);
    assert.equal(typeof staff.data.totals.pendingReview, 'number');
    assert.ok(staff.data.totals.trees >= pub.data.totals.trees);

    assert.equal((await contributor.client.get('/api/stats/admin')).status, 403);
    const forAdmin = await admin.client.get('/api/stats/admin');
    assert.equal(forAdmin.status, 200);
    assert.ok(forAdmin.data.users.total > 0 && Array.isArray(forAdmin.data.recentActivity));
    assert.deepEqual(forAdmin.data.content.map((c: { type: string }) => c.type), ['species', 'articles', 'events', 'sites', 'layers']);
    assert.equal(typeof forAdmin.data.overview.publicTrees, 'number');
    assert.equal(typeof forAdmin.data.profiles.incomplete, 'number');
    const forExpert = await expert.client.get('/api/stats/admin');
    assert.equal(typeof forExpert.data.review.pending, 'number');
    assert.deepEqual(forExpert.data.content.map((c: { type: string }) => c.type), ['species', 'articles', 'events']);
    assert.equal(forExpert.data.users, null, 'user statistics are for administrators');
    assert.equal(forExpert.data.recentActivity, null);
    const forMonitor = await monitor.client.get('/api/stats/admin');
    assert.equal(forMonitor.data.review, null);
    assert.equal(typeof forMonitor.data.monitoring.due, 'number');
    assert.equal(forMonitor.data.profiles, null, 'species profiles are for species editors');

    // Own summary (My contributions): signed-in only, and only the person's own numbers.
    assert.equal((await anon.get('/api/stats/me')).status, 401);
    const mine = await contributor.client.get('/api/stats/me');
    assert.equal(mine.status, 200);
    const own = await contributor.client.get('/api/trees?mine=true&pageSize=1');
    assert.equal(mine.data.records.total, own.data.total);
    assert.equal(typeof mine.data.adoptions, 'number');

    // Profiles to finish: a working list for species editors that matches the dashboard; ignored for visitors.
    const everyPublic = await anon.get('/api/species?pageSize=1');
    assert.equal((await anon.get('/api/species?incomplete=true&pageSize=1')).data.total, everyPublic.data.total);
    const todo = await expert.client.get('/api/species?incomplete=true&status=all&pageSize=1');
    assert.equal(todo.data.total, forExpert.data.profiles.incomplete);

    assert.equal((await anon.get('/api/stats/monitoring')).status, 401);
    const mon = await monitor.client.get('/api/stats/monitoring');
    assert.equal(mon.status, 200);
  });

  test('every report type renders as JSON and CSV', async () => {
    for (const type of ['species_inventory', 'threatened_species', 'monitoring_summary', 'survival', 'incidents', 'carbon']) {
      const json = await monitor.client.get(`/api/stats/reports?type=${type}`);
      assert.equal(json.status, 200, `${type}: ${JSON.stringify(json.data)}`);
      assert.ok(Array.isArray(json.data.rows));
      const csv = await monitor.client.get(`/api/stats/reports?type=${type}&format=csv`);
      assert.equal(csv.status, 200);
      assert.match(csv.headers.get('content-disposition') ?? '', /attachment/);
    }
    assert.equal((await contributor.client.get('/api/stats/reports?type=carbon')).status, 403);
  });

  test('audit log records changes', async () => {
    const res = await admin.client.get('/api/audit?entity=tree');
    assert.ok(res.data.items.length > 0);
  });
});

describe('publishing workflow & public visibility', () => {
  test('species: drafts stay off every public view until an administrator publishes them', async () => {
    const body = {
      scientificName: 'Testus publicus',
      commonName: `Publish test ${RUN}`,
      familyName: 'Testaceae',
      origin: 'endemic',
      traits: { leaf_type: ['needle'], bark: ['flaky'] },
    };
    const created = await expert.client.post('/api/species', body);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.species.id as number;
    assert.equal(created.data.species.status, 'draft', 'new content starts as a draft');
    const inPublicList = async () =>
      ((await anon.get(`/api/species?q=${encodeURIComponent('Testus publicus')}`)).data.items as { id: number }[]).some((s) => s.id === id);
    const inOptions = async () => ((await anon.get('/api/species/options')).data.items as { id: number }[]).some((s) => s.id === id);
    const inKey = async () =>
      ((await anon.post('/api/identify/key', { answers: { leaf_type: ['needle'], bark: ['flaky'] } })).data.candidates as { species: { id: number } }[]).some(
        (c) => c.species.id === id,
      );

    assert.equal((await anon.get(`/api/species/${id}`)).status, 404);
    assert.equal(await inPublicList(), false);
    assert.equal(await inOptions(), false);
    assert.equal(await inKey(), false);
    assert.equal((await anon.get('/api/species?status=draft')).status, 403);
    assert.equal((await contributor.client.get('/api/species?status=all')).status, 403);
    const drafts = await expert.client.get('/api/species?status=draft&pageSize=100');
    assert.ok(drafts.data.items.some((s: { id: number }) => s.id === id));
    assert.equal((await expert.client.get(`/api/species/${id}`)).status, 200, 'editors can preview drafts');

    // Only administrators decide what becomes public.
    assert.equal((await anon.patch(`/api/species/${id}/status`, { status: 'published' })).status, 401);
    for (const who of [contributor, monitor, expert]) {
      assert.equal((await who.client.patch(`/api/species/${id}/status`, { status: 'published' })).status, 403);
    }
    assert.equal((await admin.client.patch(`/api/species/${id}/status`, { status: 'live' })).status, 400);
    await setStatus('species', id);
    assert.equal((await anon.get(`/api/species/${id}`)).data.species.status, 'published');
    assert.equal(await inPublicList(), true);
    assert.equal(await inOptions(), true);
    assert.equal(await inKey(), true, 'the identification key picks up newly published species');
    const notes = await expert.client.get('/api/notifications');
    assert.ok(notes.data.items.some((n: { kind: string }) => n.kind === 'content.published'), 'the author is notified');
    assert.ok(await maybeOne(`SELECT 1 FROM audit_logs WHERE action = 'species.publish' AND entity_id = $1`, [String(id)]));

    // Published content can only be changed by an administrator, and changes show publicly right away.
    assert.equal((await expert.client.put(`/api/species/${id}`, { ...body, description: 'Edited by an expert' })).status, 403);
    assert.equal((await admin.client.put(`/api/species/${id}`, { ...body, description: 'Edited by an administrator' })).status, 200);
    assert.equal((await anon.get(`/api/species/${id}`)).data.species.description, 'Edited by an administrator');

    await setStatus('species', id, 'unpublished');
    assert.equal((await anon.get(`/api/species/${id}`)).status, 404);
    assert.equal(await inPublicList(), false);
    assert.equal(await inKey(), false);
    const record = new FormData();
    record.append('data', JSON.stringify({ speciesId: id, latitude: 14.6, longitude: 121.0 }));
    assert.equal((await contributor.client.form('/api/trees', record)).status, 400, 'contributors only pick published species');
  });

  test('planting sites and events: drafts stay off the public portal', async () => {
    const siteBody = { name: `Draft site ${RUN}`, program: 'community', centerLat: 14.5, centerLng: 121.0 };
    const site = await monitor.client.post('/api/sites', siteBody);
    assert.equal(site.status, 201, JSON.stringify(site.data));
    const siteId = site.data.site.id as number;
    const publicSites = async () => ((await anon.get('/api/sites')).data.items as { id: number }[]).map((s) => s.id);
    const publicShapes = async () => ((await anon.get('/api/sites/shapes')).data.items as { id: number }[]).map((s) => s.id);
    assert.ok(!(await publicSites()).includes(siteId));
    assert.ok(!(await publicShapes()).includes(siteId));
    assert.equal((await anon.get(`/api/sites/${siteId}`)).status, 404);
    assert.equal((await monitor.client.put(`/api/sites/${siteId}`, { ...siteBody, description: 'Still a draft' })).status, 200);
    await setStatus('sites', siteId);
    assert.ok((await publicSites()).includes(siteId));
    assert.ok((await publicShapes()).includes(siteId));
    assert.equal((await monitor.client.put(`/api/sites/${siteId}`, siteBody)).status, 403, 'published sites are edited by administrators');

    const start = new Date(Date.now() + 5 * 86_400_000);
    const ev = await expert.client.post('/api/events', {
      title: `Draft event ${RUN}`,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 3_600_000).toISOString(),
      locationName: 'Test grounds',
    });
    const eventId = ev.data.event.id as number;
    const upcoming = async () => ((await anon.get('/api/events')).data.items as { id: number }[]).map((e) => e.id);
    assert.ok(!(await upcoming()).includes(eventId));
    assert.equal((await anon.get(`/api/events/${eventId}`)).status, 404);
    assert.equal((await expert.client.get(`/api/events/${eventId}`)).status, 200, 'the organizer can preview');
    await setStatus('events', eventId);
    assert.ok((await upcoming()).includes(eventId));
  });

  test('tree records: only verified records of published species are public', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ speciesId: narraId, latitude: 14.6555, longitude: 121.0655, locality: `Pending ${RUN}` }));
    const created = await contributor.client.form('/api/trees', form);
    const id = created.data.id as number;
    const publicPoints = async () => ((await anon.get(`/api/trees/points?speciesId=${narraId}`)).data.points as number[][]).map((p) => p[0]);
    assert.equal((await anon.get(`/api/trees/${id}`)).status, 404, 'records awaiting review are not public');
    assert.ok(!(await publicPoints()).includes(id));
    const publicList = await anon.get(`/api/trees?speciesId=${narraId}&pageSize=100`);
    assert.ok(!(publicList.data.items as { id: number }[]).some((t) => t.id === id));
    assert.ok((publicList.data.items as { verification: string }[]).every((t) => t.verification === 'verified'));
    assert.equal((await contributor.client.get(`/api/trees/${id}`)).status, 200, 'the recorder sees their own record');
    const mine = await contributor.client.get('/api/trees?mine=true&verification=pending&pageSize=100');
    assert.ok(mine.data.items.some((t: { id: number }) => t.id === id));
    assert.equal((await contributor.client.get('/api/trees?scope=manage')).status, 403, 'the management view is for staff');
    const queue = await expert.client.get('/api/trees?scope=manage&verification=pending&pageSize=100');
    assert.ok(queue.data.items.some((t: { id: number }) => t.id === id));
    await expert.client.post(`/api/trees/${id}/verify`, { decision: 'verified' });
    assert.equal((await anon.get(`/api/trees/${id}`)).status, 200);
    assert.ok((await publicPoints()).includes(id));
  });

  test('tree records: administrators take a record off the public map and publish it again', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ speciesId: narraId, latitude: 14.6566, longitude: 121.0666, locality: `Hidden ${RUN}` }));
    const created = await contributor.client.form('/api/trees', form);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.id as number;
    assert.equal((await expert.client.post(`/api/trees/${id}/verify`, { decision: 'verified' })).status, 200);
    // A follower who adopted it while it was public keeps access later.
    const follower = await makeUser('contributor');
    assert.equal((await follower.client.post(`/api/trees/${id}/adopt`, {})).status, 201);

    const publicIds = async (path: string) => ((await anon.get(path)).data.items as { id: number }[]).map((t) => t.id);
    const pointIds = async () => ((await anon.get(`/api/trees/points?speciesId=${narraId}`)).data.points as number[][]).map((p) => p[0]);
    const publicCount = async () => (await anon.get('/api/stats/public')).data.totals.trees as number;
    const speciesCount = async () => (await anon.get(`/api/species/${narraId}`)).data.species.treeCount as number;
    const before = { total: await publicCount(), species: await speciesCount() };
    const detail = (await anon.get(`/api/trees/${id}`)).data.tree;
    assert.deepEqual([detail.publication, detail.isPublic], ['published', true]);

    // Only administrators may change it; the reason is checked.
    for (const who of [expert, monitor, contributor]) {
      assert.equal((await who.client.patch(`/api/trees/${id}/publication`, { publication: 'unpublished' })).status, 403);
    }
    assert.equal((await anon.patch(`/api/trees/${id}/publication`, { publication: 'unpublished' })).status, 401);
    assert.equal((await admin.client.patch(`/api/trees/${id}/publication`, { publication: 'hidden' })).status, 400);
    assert.equal((await admin.client.patch(`/api/trees/${id}/publication`, { publication: 'unpublished', reason: 'x'.repeat(301) })).status, 400);

    const reason = 'On private property – the owner asked not to show it';
    const off = await admin.client.patch(`/api/trees/${id}/publication`, { publication: 'unpublished', reason });
    assert.equal(off.status, 200, JSON.stringify(off.data));
    assert.deepEqual([off.data.tree.publication, off.data.tree.isPublic, off.data.tree.verification], ['unpublished', false, 'verified'], 'it stays verified');
    assert.equal(off.data.tree.unpublishReason, reason);
    assert.equal(off.data.tree.unpublishedBy.id, admin.id);

    // Gone from everything public …
    assert.equal((await anon.get(`/api/trees/${id}`)).status, 404);
    assert.equal((await anon.get(`/api/trees/code/${created.data.code as string}`)).status, 404, 'the QR tag no longer opens it');
    assert.ok(!(await publicIds(`/api/trees?speciesId=${narraId}&pageSize=100`)).includes(id));
    assert.ok(!(await pointIds()).includes(id));
    assert.equal(await publicCount(), before.total - 1, 'public statistics leave it out');
    assert.equal(await speciesCount(), before.species - 1, 'the species page leaves it out');
    // … but staff, the recorder and the follower still see it – only staff and the recorder learn why.
    const staffView = await monitor.client.get(`/api/trees?scope=manage&publication=unpublished&pageSize=100`);
    assert.ok((staffView.data.items as { id: number }[]).some((t) => t.id === id), 'staff can list unpublished records');
    const own = await contributor.client.get(`/api/trees/${id}`);
    assert.deepEqual([own.status, own.data.tree.unpublishReason], [200, reason]);
    assert.deepEqual(own.data.tree.permissions.canPublish, false);
    const followed = await follower.client.get(`/api/trees/${id}`);
    assert.deepEqual([followed.status, followed.data.tree.unpublishReason, followed.data.tree.unpublishedBy], [200, null, null]);
    const mine = await contributor.client.get('/api/trees?mine=true&publication=unpublished&pageSize=100');
    assert.ok((mine.data.items as { id: number }[]).some((t) => t.id === id));
    assert.ok((await contributor.client.get('/api/stats/me')).data.records.unpublished >= 1);
    assert.ok(await maybeOne(`SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'tree.unpublished' AND body = $2`, [contributor.id, reason]), 'the recorder is told why');
    assert.ok(await maybeOne(`SELECT 1 FROM audit_logs WHERE action = 'tree.unpublish' AND entity_id = $1`, [String(id)]), 'it is audited');

    // Publishing it again brings it back everywhere and clears the reason.
    const on = await admin.client.patch(`/api/trees/${id}/publication`, { publication: 'published' });
    assert.equal(on.status, 200);
    assert.deepEqual([on.data.tree.publication, on.data.tree.isPublic, on.data.tree.unpublishReason, on.data.tree.unpublishedAt], ['published', true, null, null]);
    assert.equal((await anon.get(`/api/trees/${id}`)).status, 200);
    assert.ok((await pointIds()).includes(id));
    assert.equal(await publicCount(), before.total);
    assert.equal((await admin.client.patch(`/api/trees/${id}/publication`, { publication: 'published' })).status, 200, 'publishing twice is harmless');
  });

  test('CORS, photo headers and an API-only server', async () => {
    const allowed = config.allowedOrigins[0]!;
    const preflight = await fetch(`${base}/api/auth/login`, {
      method: 'OPTIONS',
      headers: { Origin: allowed, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), allowed);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /PATCH/);
    const foreign = await fetch(`${base}/api/species`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(foreign.headers.get('access-control-allow-origin'), null, 'unknown origins get no CORS access');
    const foreignPreflight = await fetch(`${base}/api/auth/login`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(foreignPreflight.headers.get('access-control-allow-origin'), null);

    const photo = await maybeOne<{ key: string }>('SELECT file_key AS key FROM photos ORDER BY id DESC LIMIT 1');
    const image = await fetch(`${base}/uploads/${photo!.key}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/webp');
    assert.match(image.headers.get('cache-control') ?? '', /immutable/, 'browsers and a CDN may keep a photo for good');
    assert.equal(image.headers.get('cross-origin-resource-policy'), 'cross-origin', 'photos can be shown by a frontend on another origin');
    const missing = await fetch(`${base}/uploads/missing-photo.webp`);
    assert.equal(missing.status, 404);
    assert.doesNotMatch(missing.headers.get('cache-control') ?? '', /immutable/, 'a missing photo is not cached for good');
    const escape = await fetch(`${base}/uploads/..%2F.env`);
    assert.ok([403, 404].includes(escape.status), `a path out of the uploads is refused (got ${escape.status})`);

    const live = await fetch(`${base}/api/health/live`);
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: 'ok' }, 'the platform health check needs no database');

    const page = await fetch(`${base}/map`);
    assert.equal(page.status, 404, 'the API serves no web pages');
    assert.match(page.headers.get('content-type') ?? '', /json/);
    const root = (await (await fetch(`${base}/`)).json()) as { name: string };
    assert.equal(root.name, 'ArborGIS API');
  });

  test('administrators see the system status', async () => {
    assert.equal((await expert.client.get('/api/system')).status, 403);
    const res = await admin.client.get('/api/system');
    assert.equal(res.status, 200);
    assert.equal(res.data.database.ok, true);
    assert.ok(res.data.migrations.length >= 5 && res.data.migrations.every((m: { applied: boolean }) => m.applied));
  });
});

describe('account lifecycle & clean-up paths', () => {
  test('certificates are issued to attendees of finished events', async () => {
    const start = new Date(Date.now() - 10 * 86_400_000);
    const ev = await monitor.client.post('/api/events', {
      title: `Past planting ${RUN}`,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 4 * 3_600_000).toISOString(),
      locationName: 'Test plaza',
    });
    const id = ev.data.event.id as number;
    await setStatus('events', id);
    assert.equal((await contributor.client.post(`/api/events/${id}/register`)).status, 409);
    await query('INSERT INTO event_registrations (event_id, user_id) VALUES ($1, $2)', [id, contributor.id]);
    assert.equal((await contributor.client.get(`/api/events/${id}/certificate`)).status, 403);
    const mark = await monitor.client.patch(`/api/events/${id}/registrations/${contributor.id}`, { attended: true });
    assert.equal(mark.status, 200);
    const cert = await contributor.client.get(`/api/events/${id}/certificate`);
    assert.equal(cert.status, 200);
    assert.match(cert.data.certificate.certificateNo, /^ARB-EVT-/);
  });

  test('cancelling an upcoming event notifies registrants', async () => {
    const start = new Date(Date.now() + 3 * 86_400_000);
    const ev = await monitor.client.post('/api/events', {
      title: `Cancelled ${RUN}`,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 3_600_000).toISOString(),
      locationName: 'Test hall',
    });
    const id = ev.data.event.id as number;
    await setStatus('events', id);
    assert.equal((await contributor.client.post(`/api/events/${id}/register`)).status, 201);
    const cancelled = await monitor.client.post(`/api/events/${id}/cancel`);
    assert.equal(cancelled.data.event.isCancelled, true);
    const notes = await contributor.client.get('/api/notifications');
    assert.ok(notes.data.items.some((n: { kind: string }) => n.kind === 'event.cancelled'));
    assert.equal((await contributor.client.post('/api/notifications/read', {})).status, 204);
    assert.equal((await contributor.client.get('/api/notifications')).data.unread, 0);
  });

  test('photo and species deletion', async () => {
    const form = new FormData();
    form.append('data', JSON.stringify({ speciesId: narraId, latitude: 14.61, longitude: 121.01, photoParts: ['bark'] }));
    form.append('photos', await testImage(), 'bark.jpg');
    const created = await contributor.client.form('/api/trees', form);
    const detail = await contributor.client.get(`/api/trees/${created.data.id}`);
    const photoId = detail.data.tree.photos[0].id as number;
    assert.equal((await new Client().del(`/api/photos/${photoId}`)).status, 401);
    assert.equal((await contributor.client.del(`/api/photos/${photoId}`)).status, 204);
    assert.equal((await contributor.client.del(`/api/trees/${created.data.id}`)).status, 204);
    const sp = await maybeOne<{ id: number }>(`SELECT id FROM species WHERE scientific_name = 'Testus arboreus'`);
    assert.equal((await expert.client.del(`/api/species/${sp!.id}`)).status, 403);
    assert.equal((await admin.client.del(`/api/species/${sp!.id}`)).status, 204);
    assert.equal((await admin.client.del(`/api/species/${narraId}`)).status, 409);
  });

  test('administrator password reset and account deletion', async () => {
    const user = await makeUser('contributor');
    const reset = await admin.client.post(`/api/users/${user.id}/reset-password`);
    assert.equal(reset.status, 200);
    assert.equal((await user.client.get('/api/auth/me')).data.user, null, 'old sessions are revoked');
    const relog = new Client();
    assert.equal((await relog.post('/api/auth/login', { email: user.email, password: reset.data.temporaryPassword })).status, 200);
    assert.equal((await relog.del('/api/account', { password: 'wrong' })).status, 400);
    assert.equal((await relog.del('/api/account', { password: reset.data.temporaryPassword })).status, 204);
    const after = await new Client().post('/api/auth/login', { email: user.email, password: reset.data.temporaryPassword });
    assert.equal(after.status, 401);
  });
});

describe('profile photos & branding', () => {
  const imageForm = async () => {
    const form = new FormData();
    form.append('image', await testImage(), 'photo.jpg');
    return form;
  };

  test('everyone can set, replace and remove their own profile photo', async () => {
    const first = await contributor.client.form('/api/account/avatar', await imageForm());
    assert.equal(first.status, 200, JSON.stringify(first.data));
    const url = first.data.user.avatarUrl as string;
    assert.match(url, /^\/uploads\/[0-9a-f-]{36}\.webp$/);
    const file = await fetch(`${base}${url}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/webp');
    const meta = await sharp(Buffer.from(await file.arrayBuffer())).metadata();
    assert.equal(meta.width, 480, 'the largest centred square of a 640 × 480 photo, not enlarged');
    assert.equal(meta.height, 480, 'stored as a square');
    assert.equal((await contributor.client.get('/api/auth/me')).data.user.avatarUrl, url, 'the session shows the photo');

    const second = await contributor.client.form('/api/account/avatar', await imageForm());
    assert.notEqual(second.data.user.avatarUrl, url);
    assert.equal((await fetch(`${base}${url}`)).status, 404, 'the replaced photo is deleted');

    const bad = new FormData();
    bad.append('image', new Blob(['not an image'], { type: 'image/png' }), 'fake.png');
    assert.equal((await contributor.client.form('/api/account/avatar', bad)).status, 400);
    assert.equal((await anon.form('/api/account/avatar', await imageForm())).status, 401);

    // The image lives where UPLOAD_STORAGE says – and only there.
    const key = (second.data.user.avatarUrl as string).replace('/uploads/', '');
    const inDatabase = async () => (await maybeOne('SELECT 1 FROM stored_files WHERE key = $1', [key])) !== null;
    const onDisk = () => fs.existsSync(path.join(config.uploadDir, key));
    assert.equal(await inDatabase(), config.uploadStorage === 'database');
    assert.equal(onDisk(), config.uploadStorage === 'disk');

    const removed = await contributor.client.del('/api/account/avatar');
    assert.equal(removed.status, 200);
    assert.equal(removed.data.user.avatarUrl, null);
    assert.equal((await fetch(`${base}${second.data.user.avatarUrl as string}`)).status, 404);
    assert.equal(await inDatabase(), false, 'a removed photo is deleted from the database');
    assert.equal(onDisk(), false, 'and from the uploads folder');
  });

  /** Red left half, blue right half. With orientation 6 the photo is shown rotated (red on top, blue below). */
  const twoTone = async (width: number, height: number, orientation?: number) => {
    let img = sharp({ create: { width, height, channels: 3, background: { r: 220, g: 20, b: 20 } } }).composite([
      { input: { create: { width: width / 2, height, channels: 3, background: { r: 20, g: 20, b: 220 } } }, left: width / 2, top: 0 },
    ]);
    img = sharp(await img.png().toBuffer()).jpeg({ quality: 95 });
    if (orientation) img = img.withMetadata({ orientation });
    return new Blob([new Uint8Array(await img.toBuffer())], { type: 'image/jpeg' });
  };
  const colourOf = async (url: string) => {
    const stats = await sharp(Buffer.from(await (await fetch(`${base}${url}`)).arrayBuffer())).stats();
    return { r: stats.channels[0]!.mean, b: stats.channels[2]!.mean };
  };
  const upload = async (blob: Blob, crop?: unknown) => {
    const form = new FormData();
    if (crop !== undefined) form.append('crop', typeof crop === 'string' ? crop : JSON.stringify(crop));
    form.append('image', blob, 'photo.jpg');
    return contributor.client.form('/api/account/avatar', form);
  };

  test('the server cuts exactly the square chosen in the cropper, from the original', async () => {
    const res = await upload(await twoTone(1200, 800), { x: 700, y: 200, size: 400 });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const url = res.data.user.avatarUrl as string;
    const meta = await sharp(Buffer.from(await (await fetch(`${base}${url}`)).arrayBuffer())).metadata();
    assert.equal(meta.width, 400);
    assert.equal(meta.height, 400);
    const c = await colourOf(url);
    assert.ok(c.b > 180 && c.r < 60, `expected the blue half, got ${JSON.stringify(c)}`);

    // A crop that runs past the edge is pulled back inside the picture instead of failing.
    const edge = await upload(await twoTone(1200, 800), { x: 1100, y: 700, size: 500 });
    assert.equal(edge.status, 200);
    const edgeMeta = await sharp(Buffer.from(await (await fetch(`${base}${edge.data.user.avatarUrl as string}`)).arrayBuffer())).metadata();
    assert.equal(edgeMeta.width, 500);

    assert.equal((await upload(await twoTone(1200, 800), 'not json')).status, 400);
    assert.equal((await upload(await twoTone(1200, 800), { x: -5, y: 0, size: 10 })).status, 400);
  });

  test('phone photos are cropped the way the browser shows them (EXIF orientation)', async () => {
    // Stored 800 × 400 with orientation 6 → shown 400 × 800, red on top and blue at the bottom.
    const res = await upload(await twoTone(800, 400, 6), { x: 0, y: 400, size: 400 });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    const c = await colourOf(res.data.user.avatarUrl as string);
    assert.ok(c.b > 180 && c.r < 60, `expected the bottom (blue) square, got ${JSON.stringify(c)}`);
    assert.equal((await contributor.client.del('/api/account/avatar')).status, 200);
  });

  test('only administrators change the system logo; everyone sees it', async () => {
    assert.equal((await contributor.client.form('/api/branding/logo', await imageForm())).status, 403);
    assert.equal((await expert.client.form('/api/branding/logo', await imageForm())).status, 403);
    // A transparent PNG logo keeps its transparency.
    const png = await sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: { create: { width: 300, height: 300, channels: 4, background: { r: 24, g: 121, b: 78, alpha: 1 } } }, left: 150, top: 150 }])
      .png()
      .toBuffer();
    const logoForm = new FormData();
    logoForm.append('crop', JSON.stringify({ x: 0, y: 0, size: 600 }));
    logoForm.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'logo.png');
    const set = await admin.client.form('/api/branding/logo', logoForm);
    assert.equal(set.status, 200, JSON.stringify(set.data));
    const cfg = await anon.get('/api/config');
    assert.equal(cfg.data.logoUrl, set.data.logoUrl);
    assert.equal(typeof cfg.data.maxUploadMb, 'number');
    const logoFile = await fetch(`${base}${set.data.logoUrl as string}`);
    assert.equal(logoFile.status, 200);
    const logoMeta = await sharp(Buffer.from(await logoFile.arrayBuffer())).metadata();
    assert.equal(logoMeta.hasAlpha, true, 'transparency is kept');
    assert.equal(logoMeta.width, 600);
    const reset = await admin.client.del('/api/branding/logo');
    assert.equal(reset.status, 200);
    assert.equal((await anon.get('/api/config')).data.logoUrl, null);
    assert.equal((await fetch(`${base}${set.data.logoUrl as string}`)).status, 404, 'the old logo file is deleted');
  });
});
describe('deployment configuration', () => {
  test("a Neon connection string is read, and its pooled address replaced by the direct one", () => {
    const neon = parseDatabaseUrl(
      'postgresql://neondb_owner:p%40ss%3Aword@ep-cool-river-a1b2c3d4-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
    );
    assert.deepEqual(neon, {
      host: 'ep-cool-river-a1b2c3d4.ap-southeast-1.aws.neon.tech',
      port: 5432,
      database: 'neondb',
      user: 'neondb_owner',
      password: 'p@ss:word',
      ssl: 'verify',
      switchedFromPooler: true,
    });
    const plain = parseDatabaseUrl('postgres://app@db.example.org:6543/arborgis');
    assert.deepEqual([plain.host, plain.port, plain.database, plain.password, plain.ssl, plain.switchedFromPooler], ['db.example.org', 6543, 'arborgis', '', undefined, false]);
    assert.equal(parseDatabaseUrl('postgresql://u:p@my-pooler.example.org/db').host, 'my-pooler.example.org', 'only Neon addresses are changed');
    assert.equal(parseDatabaseUrl('postgresql://u:p@localhost/db?sslmode=disable').ssl, 'off');
    assert.equal(parseDatabaseUrl('postgresql://u:p@localhost/db?sslmode=no-verify').ssl, 'no-verify');
    assert.throws(() => parseDatabaseUrl('mysql://u:p@localhost/db'), /postgresql:\/\//);
    // Copied from a dashboard as a psql command or an .env line, with quotes.
    for (const pasted of [`psql 'postgresql://u:p@ep-x-1.aws.neon.tech/neondb?sslmode=require'`, `DATABASE_URL="postgresql://u:p@ep-x-1.aws.neon.tech/neondb?sslmode=require"`]) {
      assert.equal(parseDatabaseUrl(pasted).host, 'ep-x-1.aws.neon.tech', pasted);
    }
    assert.throws(
      () => parseDatabaseUrl('postgresql://u:top-secret@localhost/bad-name'),
      (err: Error) => /letters, digits and underscores/.test(err.message) && !err.message.includes('top-secret'),
      'errors never repeat the password',
    );
  });

  test('website addresses (CORS_ORIGINS) are tidied, and a wrong entry never stops the API', () => {
    const warnings: string[] = [];
    const parse = (raw: string) => parseOrigins(raw, (m) => warnings.push(m));
    assert.deepEqual(parse('https://arborgis.vercel.app'), ['https://arborgis.vercel.app']);
    assert.deepEqual(parse(' https://arborgis.vercel.app/ , http://localhost:5173 '), ['https://arborgis.vercel.app', 'http://localhost:5173']);
    assert.deepEqual(parse('arborgis.vercel.app'), ['https://arborgis.vercel.app'], 'https:// is added');
    assert.deepEqual(parse('"https://arborgis.vercel.app" https://www.arborgis.ph'), ['https://arborgis.vercel.app', 'https://www.arborgis.ph'], 'quotes and spaces');
    assert.equal(warnings.length, 0);
    assert.deepEqual(parse('https://arborgis.vercel.app/login'), ['https://arborgis.vercel.app'], 'a page address counts as its site');
    assert.equal(warnings.length, 1);
    assert.deepEqual(parse('postgresql://neondb_owner:top-secret@ep-x.aws.neon.tech/neondb'), [], 'not a web address: skipped');
    assert.ok(warnings.every((w) => !w.includes('top-secret')), 'warnings never repeat a skipped entry');
  });
});

describe('roles & permissions', () => {
  /**
   * One request per permission. Roles that have it get past the permission check (any answer except 401/403 – a
   * missing record or an incomplete form is fine); everyone else is refused. The expectation comes from the table in
   * shared/permissions.ts, so the server and the table can never drift apart unnoticed.
   */
  const MISSING = 2_147_483_000;
  const CHECKS: { permission: Permission; method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; body?: unknown }[] = [
    { permission: 'panel.access', method: 'GET', path: '/api/users/staff' },
    { permission: 'reports.view', method: 'GET', path: '/api/stats/overview' },
    { permission: 'reports.view', method: 'GET', path: '/api/stats/admin' },
    { permission: 'monitoring.view', method: 'GET', path: '/api/stats/monitoring' },
    { permission: 'records.view_all', method: 'GET', path: '/api/trees?scope=manage&pageSize=1' },
    { permission: 'records.verify', method: 'POST', path: `/api/trees/${MISSING}/verify`, body: { decision: 'verified' } },
    { permission: 'records.publish', method: 'PATCH', path: `/api/trees/${MISSING}/publication`, body: { publication: 'unpublished' } },
    { permission: 'records.import', method: 'POST', path: '/api/trees/import', body: {} },
    { permission: 'records.assess', method: 'POST', path: `/api/trees/${MISSING}/assess`, body: {} },
    { permission: 'incidents.view', method: 'GET', path: '/api/incidents/points' },
    { permission: 'incidents.manage', method: 'PATCH', path: `/api/incidents/${MISSING}`, body: { status: 'resolved' } },
    { permission: 'records.delete', method: 'DELETE', path: `/api/incidents/${MISSING}` },
    { permission: 'species.edit', method: 'GET', path: '/api/species?status=draft' },
    { permission: 'articles.edit', method: 'GET', path: '/api/articles?status=draft' },
    { permission: 'events.edit', method: 'GET', path: '/api/events?status=draft' },
    { permission: 'sites.edit', method: 'GET', path: '/api/sites?status=draft' },
    { permission: 'layers.edit', method: 'GET', path: '/api/layers?status=draft' },
    { permission: 'content.publish', method: 'PATCH', path: `/api/species/${MISSING}/status`, body: { status: 'published' } },
    { permission: 'content.delete', method: 'DELETE', path: `/api/species/${MISSING}` },
    { permission: 'users.manage', method: 'GET', path: '/api/users?pageSize=1' },
    { permission: 'audit.view', method: 'GET', path: '/api/audit' },
    { permission: 'settings.manage', method: 'GET', path: '/api/system' },
  ];

  test('every role gets exactly the access in the permission table', async () => {
    const actors = [
      { name: 'visitor', role: null, client: anon },
      { name: 'contributor', role: 'contributor', client: contributor.client },
      { name: 'monitor', role: 'monitor', client: monitor.client },
      { name: 'expert', role: 'expert', client: expert.client },
      { name: 'admin', role: 'admin', client: admin.client },
    ] as const;
    const wrong: string[] = [];
    for (const check of CHECKS) {
      for (const actor of actors) {
        const res = await actor.client.request(check.method, check.path, check.body);
        const refused = res.status === 401 || res.status === 403;
        if (can(actor.role, check.permission) === refused) wrong.push(`${actor.name} ${check.method} ${check.path} (${check.permission}) → HTTP ${res.status}`);
      }
    }
    assert.deepEqual(wrong, []);
  });

  test('the table: administrators have everything, contributors take part, each role changes predictably', () => {
    assert.ok(ALL_PERMISSIONS.every((p) => can('admin', p)));
    assert.deepEqual(ALL_PERMISSIONS.filter((p) => can('contributor', p)), ['records.create', 'incidents.report', 'events.join']);
    assert.deepEqual([...STAFF_ROLES].sort(), ['admin', 'expert', 'monitor']);
    assert.equal(can(null, 'records.create'), false, 'visitors have no permissions');
    const { gains, loses } = roleChange('monitor', 'expert');
    assert.ok(gains.includes('records.verify') && gains.includes('species.edit'));
    assert.ok(loses.includes('sites.edit') && loses.includes('incidents.manage'));
  });

  test('administrators add staff with a temporary password; the first sign-in sets their own password and consent', async () => {
    const email = `added-${RUN}@test.arborgis.local`;
    assert.equal((await expert.client.post('/api/users', { fullName: 'Added Expert', email, role: 'expert' })).status, 403, 'only users.manage may add accounts');
    const created = await admin.client.post('/api/users', { fullName: 'Added Expert', email, role: 'expert', organization: '' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const added = created.data.user as AdminUser;
    userIds.push(added.id);
    assert.deepEqual([added.role, added.mustChangePassword, added.needsConsent], ['expert', true, true]);
    const temporary = created.data.temporaryPassword as string;
    assert.equal((await admin.client.post('/api/users', { fullName: 'Again', email, role: 'monitor' })).status, 409, 'one account per email');
    assert.ok(await maybeOne(`SELECT 1 FROM audit_logs WHERE action = 'user.create' AND entity_id = $1`, [String(added.id)]), 'adding an account is audited');

    // First sign-in: nothing but the setup step until the temporary password is replaced.
    const person = new Client();
    const login = await person.post('/api/auth/login', { email, password: temporary });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.mustChangePassword, true);
    const blocked = await person.get('/api/trees?scope=manage&pageSize=1');
    assert.deepEqual([blocked.status, blocked.data.error?.code], [403, 'ACCOUNT_SETUP_REQUIRED']);
    assert.equal((await person.get('/api/auth/me')).data.user?.email, email, 'the setup screen can still load the account');
    const newPassword = 'Narra-trees-planted-2026';
    assert.equal((await person.post('/api/account/password', { currentPassword: temporary, newPassword })).status, 400, 'their own privacy consent is required');
    const done = await person.post('/api/account/password', { currentPassword: temporary, newPassword, consent: true });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.deepEqual([done.data.user.mustChangePassword, done.data.user.needsConsent], [false, false]);
    assert.equal((await person.get('/api/trees?scope=manage&pageSize=1')).status, 200, 'the expert role works once set up');

    // A reset brings the setup step back and signs the person out; "sign out everywhere" ends every session.
    const reset = await admin.client.post(`/api/users/${added.id}/reset-password`);
    assert.equal(reset.data.user.mustChangePassword, true);
    assert.equal(reset.data.user.needsConsent, false, 'consent given once is kept');
    assert.equal((await person.get('/api/auth/me')).data.user, null, 'a reset signs the person out');
    const again = new Client();
    assert.equal((await again.post('/api/auth/login', { email, password: reset.data.temporaryPassword })).status, 200);
    assert.equal((await again.get('/api/species?pageSize=1')).status, 403, 'blocked again until the new password is chosen');
    const out = await admin.client.post(`/api/users/${added.id}/sign-out`);
    assert.equal(out.status, 200);
    assert.ok((out.data.revoked as number) >= 1);
    assert.equal((await again.get('/api/auth/me')).data.user, null, 'signed out everywhere');
    assert.equal((await admin.client.post(`/api/users/${admin.id}/sign-out`)).status, 409, 'not for your own account');
  });

  test('role changes are protected, applied at once, notified and audited', async () => {
    const target = await makeUser('contributor');
    assert.equal((await admin.client.patch(`/api/users/${admin.id}`, { role: 'expert' })).status, 409, 'nobody changes their own role');
    assert.equal((await monitor.client.patch(`/api/users/${target.id}`, { role: 'admin' })).status, 403, 'only users.manage changes roles');
    assert.equal((await target.client.get('/api/stats/monitoring')).status, 403);
    const promoted = await admin.client.patch(`/api/users/${target.id}`, { role: 'monitor' });
    assert.equal(promoted.data.user.role, 'monitor');
    assert.equal((await target.client.get('/api/stats/monitoring')).status, 200, 'the new role applies to the very next request');
    const note = await maybeOne<{ link: string }>(`SELECT link FROM notifications WHERE user_id = $1 AND kind = 'user.role' ORDER BY id DESC LIMIT 1`, [target.id]);
    assert.equal(note?.link, '/account?tab=access');
    assert.ok(await maybeOne(`SELECT 1 FROM audit_logs WHERE action = 'user.role' AND entity_id = $1`, [String(target.id)]), 'role changes are audited');
    const list = await admin.client.get('/api/users?role=monitor&pageSize=100');
    assert.ok((list.data.items as AdminUser[]).some((u) => u.id === target.id));
    assert.equal(typeof list.data.summary.byRole.monitor, 'number');
    assert.ok(list.data.summary.total >= list.data.summary.active);
  });
});

describe('editing accounts', () => {
  test('administrators edit anyone’s details; the person is told when their sign-in email changes', async () => {
    const person = await makeUser('contributor');
    const newEmail = `renamed-${RUN}@test.arborgis.local`;
    assert.equal((await monitor.client.patch(`/api/users/${person.id}`, { fullName: 'Nope' })).status, 403, 'only users.manage edits other accounts');
    const res = await admin.client.patch(`/api/users/${person.id}`, { fullName: 'Renamed Person', email: newEmail.toUpperCase(), organization: 'Barangay office' });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.deepEqual([res.data.user.fullName, res.data.user.email, res.data.user.organization], ['Renamed Person', newEmail, 'Barangay office']);
    assert.equal((await new Client().post('/api/auth/login', { email: person.email, password: PASSWORD })).status, 401, 'the old email no longer signs in');
    assert.equal((await new Client().post('/api/auth/login', { email: newEmail, password: PASSWORD })).status, 200, 'the new one does');
    assert.ok(await maybeOne(`SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'user.email'`, [person.id]), 'they are notified');
    assert.equal((await admin.client.patch(`/api/users/${person.id}`, { email: monitor.email })).status, 409, 'emails stay unique');
    const cleared = await admin.client.patch(`/api/users/${person.id}`, { organization: '' });
    assert.equal(cleared.data.user.organization, null);
    assert.equal(cleared.data.user.fullName, 'Renamed Person', 'fields that are not sent stay as they are');
  });

  test('everyone changes their own email with their password – administrators included', async () => {
    const own = await makeUser('admin');
    const newEmail = `self-${RUN}@test.arborgis.local`;
    assert.equal((await own.client.patch(`/api/users/${own.id}`, { email: newEmail })).status, 409, 'not through user management');
    const profile = { fullName: 'Test admin', organization: null };
    assert.equal((await own.client.patch('/api/account', { ...profile, email: newEmail })).status, 400, 'the password is required');
    assert.equal((await own.client.patch('/api/account', { ...profile, email: newEmail, currentPassword: 'wrong-password' })).status, 400);
    const done = await own.client.patch('/api/account', { ...profile, email: newEmail, currentPassword: PASSWORD });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.equal(done.data.user.email, newEmail);
    assert.equal((await own.client.get('/api/auth/me')).data.user.email, newEmail, 'the session continues');
    assert.equal((await new Client().post('/api/auth/login', { email: newEmail, password: PASSWORD })).status, 200);
    assert.equal((await own.client.patch('/api/account', { fullName: 'Renamed Admin', organization: null })).status, 200, 'the name needs no password');
  });

  test('administrators set a password they choose, optionally to be replaced at sign-in', async () => {
    const person = await makeUser('monitor');
    const chosen = 'Mangrove-planting-day-2026';
    assert.equal((await expert.client.post(`/api/users/${person.id}/password`, { password: chosen })).status, 403);
    assert.equal((await admin.client.post(`/api/users/${person.id}/password`, { password: 'short' })).status, 400, 'the password rules apply');
    const kept = await admin.client.post(`/api/users/${person.id}/password`, { password: chosen, mustChange: false });
    assert.equal(kept.status, 200, JSON.stringify(kept.data));
    assert.equal(kept.data.user.mustChangePassword, false);
    assert.equal((await person.client.get('/api/auth/me')).data.user, null, 'the old sessions end');
    const c = new Client();
    assert.equal((await c.post('/api/auth/login', { email: person.email, password: chosen })).status, 200);
    assert.equal((await c.get('/api/stats/monitoring')).status, 200, 'usable at once');
    const temp = await admin.client.post(`/api/users/${person.id}/password`, { password: chosen });
    assert.equal(temp.data.user.mustChangePassword, true, 'by default they must choose their own');
    const d = new Client();
    assert.equal((await d.post('/api/auth/login', { email: person.email, password: chosen })).status, 200);
    assert.equal((await d.get('/api/stats/monitoring')).status, 403, 'until they do');
    assert.equal((await admin.client.post(`/api/users/${admin.id}/password`, { password: chosen })).status, 409, 'not for your own account');
  });
});
