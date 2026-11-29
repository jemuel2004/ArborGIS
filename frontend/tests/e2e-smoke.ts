/**
 * Browser smoke test for the Public Portal and the Admin Panel.
 *
 *  - Every public page as a visitor, at desktop, tablet and phone sizes in light and dark themes. Fails on console
 *    errors (including CSP and CORS violations), failed requests to the web app or the API, horizontal overflow,
 *    and any link into the Admin Panel.
 *  - Access: a visitor opening /admin is asked to log in; a contributor (registered by the test, deleted at the
 *    end) stays on the portal, can open their own account pages, and is refused by /admin and the admin API; an
 *    administrator lands on the dashboard.
 *  - Every Admin Panel module and account page, as the administrator.
 *  - Publishing: a new species is a draft that visitors cannot see; after Publish it is public, edits show up
 *    publicly, and after Unpublish it is gone again.
 *  - Logging out of the Admin Panel returns to the public home page.
 *
 * Uses the locally installed Microsoft Edge (or Chrome) through playwright-core – no browser download needed.
 *
 *   E2E_BASE_URL=http://localhost:5173 E2E_EMAIL=<admin> E2E_PASSWORD=<password> npm run test:e2e
 *
 * Options: E2E_API_URL (API on another origin, e.g. http://localhost:3100), E2E_VIEWPORTS=desktop,mobile,
 * E2E_THEMES=light, E2E_SCREENSHOTS=home,map, E2E_SKIP_OFFLINE=1, E2E_CHANNEL=chrome.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

const BASE = (process.env.E2E_BASE_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const API = (process.env.E2E_API_URL ?? BASE).replace(/\/$/, '');
const EMAIL = process.env.E2E_EMAIL ?? '';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
const OUT = path.resolve(process.env.E2E_OUT ?? 'tests/.artifacts');
const SHOTS = new Set(
  (process.env.E2E_SCREENSHOTS ?? 'home,map,species-detail,news,statistics,admin-dashboard,admin-species,admin-tree-detail,admin-map,contribute').split(','),
);

const ALL_VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 820, height: 1180 },
  mobile: { width: 390, height: 844 },
} as const;
type ViewportName = keyof typeof ALL_VIEWPORTS;
type Theme = 'light' | 'dark';
const VIEWPORTS = (process.env.E2E_VIEWPORTS ?? 'desktop,tablet,mobile').split(',').filter((v): v is ViewportName => v in ALL_VIEWPORTS);
const THEMES = (process.env.E2E_THEMES ?? 'light,dark').split(',').filter((t): t is Theme => t === 'light' || t === 'dark');

interface Problem {
  page: string;
  viewport: string;
  theme: string;
  kind: string;
  detail: string;
}
const problems: Problem[] = [];

// ── API helpers ──────────────────────────────────────────────────────────────
/** A request without cookies – what any visitor gets. */
async function visitorGet<T>(p: string): Promise<{ status: number; body: T | null }> {
  const res = await fetch(`${API}${p}`, { headers: { Accept: 'application/json' } });
  return { status: res.status, body: res.ok ? ((await res.json()) as T) : null };
}
async function publicData<T>(p: string): Promise<T> {
  const { status, body } = await visitorGet<T>(p);
  if (!body) throw new Error(`GET ${p} → ${status}`);
  return body;
}

/** An API call made by the page itself (its session cookie, CORS and CSP apply – exactly like the app). */
async function call<T>(page: Page, method: string, p: string, data?: unknown): Promise<{ status: number; body: T | null }> {
  return (await page.evaluate(
    async ({ url, method, data }) => {
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: data === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const text = await res.text();
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      return { status: res.status, body };
    },
    { url: `${API}${p}`, method, data },
  )) as { status: number; body: T | null };
}

// ── Browser helpers ──────────────────────────────────────────────────────────
async function newContext(browser: Browser, viewport: ViewportName, theme: Theme, serviceWorkers: 'allow' | 'block' = 'block'): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: ALL_VIEWPORTS[viewport], colorScheme: theme, serviceWorkers });
  await ctx.addInitScript((t) => {
    try {
      localStorage.setItem('arborgis-theme', t);
    } catch {
      /* ignore */
    }
  }, theme);
  return ctx;
}

/** Records console errors/warnings, page errors and failed requests to the app or the API. */
function watch(page: Page, label: () => Omit<Problem, 'kind' | 'detail'>, expectFailure: (url: string) => boolean = () => false) {
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      const text = msg.text();
      // Map tiles from third-party servers can occasionally fail; they are not app errors. The service worker
      // is deliberately blocked in most contexts so every run sees fresh assets.
      if (/basemaps\.cartocdn|openstreetmap|opentopomap|arcgisonline/.test(text)) return;
      if (text.includes('Service Worker registration blocked by Playwright')) return;
      // The browser logs every non-2xx response; requests the test expects to fail are checked explicitly.
      if (/Failed to load resource: the server responded with a status of (401|403|404)/.test(text) && expectFailure(msg.location().url)) return;
      problems.push({ ...label(), kind: `console.${msg.type()}`, detail: text.slice(0, 400) });
    }
  });
  page.on('pageerror', (err) => problems.push({ ...label(), kind: 'pageerror', detail: err.message.slice(0, 400) }));
  page.on('response', (res) => {
    const url = res.url();
    if ((url.startsWith(BASE) || url.startsWith(API)) && res.status() >= 400 && !expectFailure(url)) {
      problems.push({ ...label(), kind: `http ${res.status()} ${res.request().method()}`, detail: url.replace(API, '').replace(BASE, '') });
    }
  });
}

async function visit(page: Page, route: string, name: string, viewport: ViewportName, theme: Theme, opts: { visitor?: boolean } = {}) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  // Horizontal overflow inside the scroll container breaks phone layouts.
  const overflow = await page.evaluate(() => {
    const main = document.getElementById('main') ?? document.documentElement;
    return main.scrollWidth - main.clientWidth;
  });
  if (overflow > 2) problems.push({ page: name, viewport, theme, kind: 'overflow', detail: `${overflow}px horizontal overflow` });
  // The Public Portal never links into the Admin Panel for visitors.
  if (opts.visitor) {
    const adminLinks = await page.locator('a[href^="/admin"]').count();
    if (adminLinks) problems.push({ page: name, viewport, theme, kind: 'admin-link', detail: `${adminLinks} link(s) into the Admin Panel` });
  }
  if (SHOTS.has(name)) await page.screenshot({ path: path.join(OUT, `${viewport}-${theme}-${name}.png`), fullPage: false });
}

async function login(page: Page, email: string, password: string, next?: string) {
  await page.goto(`${BASE}/login${next ? `?next=${encodeURIComponent(next)}` : ''}`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
}

const pathOf = (page: Page) => new URL(page.url()).pathname;
const randomWord = (n: number) => Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

// ── Test ─────────────────────────────────────────────────────────────────────
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // Published content every visitor can open.
  const tree = (await publicData<{ items: { id: number }[] }>('/api/trees?pageSize=1&status=active')).items[0];
  const species = (await publicData<{ items: { id: number }[] }>('/api/species?pageSize=2&sort=records')).items;
  const site = (await publicData<{ items: { id: number }[] }>('/api/sites')).items[0];
  const event =
    (await publicData<{ items: { id: number }[] }>('/api/events?scope=past')).items[0] ?? (await publicData<{ items: { id: number }[] }>('/api/events')).items[0];
  const article = (await publicData<{ items: { slug: string }[] }>('/api/articles')).items[0];

  const publicPages: [string, string][] = [
    ['home', '/'],
    ['map', '/map'],
    ['species', '/species'],
    ['species-detail', `/species/${species[0]?.id ?? 1}`],
    ['compare', `/species/compare?a=${species[0]?.id ?? 1}&b=${species[1]?.id ?? 2}`],
    ['identify', '/identify'],
    ['tree-detail', `/trees/${tree?.id ?? 1}`],
    ['sites', '/sites'],
    ...(site ? ([['site-detail', `/sites/${site.id}`]] as [string, string][]) : []),
    ['conservation', '/conservation'],
    ['recommend', '/conservation?tab=recommend'],
    ['calendar', '/conservation?tab=calendar'],
    ['registry', '/conservation?tab=registry'],
    ['events', '/events'],
    ...(event ? ([['event-detail', `/events/${event.id}`]] as [string, string][]) : []),
    ['news', '/news'],
    ['announcements', '/news?category=announcement'],
    ['article', `/news/${article?.slug ?? 'how-to-measure-a-tree'}`],
    ['statistics', '/statistics'],
    ['about', '/about'],
    ['privacy', '/privacy'],
    ['login', '/login'],
    ['register', '/register'],
    ['not-found', '/this-page-does-not-exist'],
  ];
  const accountPages: [string, string][] = [
    ['account', '/account'],
    ['account-security', '/account?tab=security'],
    ['account-privacy', '/account?tab=privacy'],
    ['account-offline', '/account?tab=offline'],
    ['account-records', '/account/records'],
    ['account-reports', '/account/reports'],
    ['contribute', '/contribute'],
    ['report', '/report'],
  ];
  let adminPages: [string, string][] | null = null;

  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true });
  try {
    for (const viewport of VIEWPORTS) {
      for (const theme of THEMES) {
        // Visitor: the whole Public Portal.
        const vctx = await newContext(browser, viewport, theme);
        const vpage = await vctx.newPage();
        let current = '';
        watch(vpage, () => ({ page: current, viewport, theme }));
        for (const [name, route] of publicPages) {
          current = name;
          await visit(vpage, route, name, viewport, theme, { visitor: true });
        }
        await vctx.close();

        // Administrator: every Admin Panel module and the account pages.
        if (EMAIL && PASSWORD) {
          const actx = await newContext(browser, viewport, theme);
          const apage = await actx.newPage();
          watch(apage, () => ({ page: current, viewport, theme }));
          current = 'admin-login';
          await login(apage, EMAIL, PASSWORD);
          if (pathOf(apage) !== '/admin') problems.push({ page: current, viewport, theme, kind: 'assertion', detail: `admin landed on ${pathOf(apage)}, not /admin` });
          adminPages ??= await loadAdminPages(apage, { tree: tree?.id, species: species[0]?.id, site: site?.id, event: event?.id, article: article?.slug });
          for (const [name, route] of [...adminPages, ...accountPages]) {
            current = name;
            await visit(apage, route, name, viewport, theme);
          }
          await actx.close();
        }
        console.info(`✓ ${viewport} / ${theme}`);
      }
    }

    await accessChecks(browser);
    if (EMAIL && PASSWORD) await publishingChecks(browser);
    await interactionChecks(browser);
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(OUT, 'problems.json'), JSON.stringify(problems, null, 2));
  if (problems.length) {
    console.error(`\n✖ ${problems.length} problem(s):`);
    for (const p of problems.slice(0, 80)) console.error(`  [${p.viewport}/${p.theme}] ${p.page} – ${p.kind}: ${p.detail}`);
    process.exitCode = 1;
  } else {
    console.info('\n✔ No console errors, failed requests, overflow, admin links or broken flows.');
  }
}

/** Admin Panel routes, using records only staff can see (e.g. a tree awaiting review). */
async function loadAdminPages(
  page: Page,
  fallback: { tree?: number; species?: number; site?: number; event?: number; article?: string },
): Promise<[string, string][]> {
  const pending = (await call<{ items: { id: number }[] }>(page, 'GET', '/api/trees?scope=manage&verification=pending&pageSize=1')).body?.items[0]?.id;
  const incident = (await call<{ items: { id: number }[] }>(page, 'GET', '/api/incidents?pageSize=1')).body?.items[0]?.id;
  const tree = pending ?? fallback.tree ?? 1;
  const species = fallback.species ?? 1;
  // Detail pages only for records that exist: a database without planting sites or events skips them.
  const { site, event } = fallback;
  return [
    ['admin-dashboard', '/admin'],
    ['admin-review', '/admin/review'],
    ['admin-trees', '/admin/trees'],
    ['admin-tree-new', '/admin/trees/new'],
    ['admin-tree-detail', `/admin/trees/${tree}`],
    ['admin-tree-edit', `/admin/trees/${tree}/edit`],
    ['admin-monitoring', '/admin/monitoring'],
    ['admin-incidents', '/admin/incidents'],
    ['admin-incident-new', '/admin/incidents/new'],
    ...(incident ? ([['admin-incident-detail', `/admin/incidents/${incident}`]] as [string, string][]) : []),
    ['admin-species', '/admin/species'],
    ['admin-species-drafts', '/admin/species?status=draft'],
    ['admin-species-new', '/admin/species/new'],
    ['admin-species-detail', `/admin/species/${species}`],
    ['admin-species-edit', `/admin/species/${species}/edit`],
    ['admin-articles', '/admin/articles'],
    ['admin-article-new', '/admin/articles/new?category=announcement'],
    ['admin-article-edit', `/admin/articles/${fallback.article ?? 'how-to-measure-a-tree'}/edit`],
    ['admin-events', '/admin/events'],
    ['admin-event-new', '/admin/events/new'],
    ...(event
      ? ([
          ['admin-event-detail', `/admin/events/${event}`],
          ['admin-event-edit', `/admin/events/${event}/edit`],
        ] as [string, string][])
      : []),
    ['admin-sites', '/admin/sites'],
    ['admin-site-new', '/admin/sites/new'],
    ...(site
      ? ([
          ['admin-site-detail', `/admin/sites/${site}`],
          ['admin-site-edit', `/admin/sites/${site}/edit`],
        ] as [string, string][])
      : []),
    ['admin-layers', '/admin/layers'],
    ['admin-map', '/admin/map'],
    ['admin-reports', '/admin/reports'],
    ['admin-users', '/admin/users'],
    ['admin-audit', '/admin/audit'],
    ['admin-settings', '/admin/settings'],
    ['admin-settings-security', '/admin/settings?section=security'],
    ['admin-settings-branding', '/admin/settings?section=branding'],
    ['admin-settings-system', '/admin/settings?section=system'],
  ];
}

/** Visitors and contributors cannot use the Admin Panel; the API refuses them as well. */
async function accessChecks(browser: Browser) {
  let current = 'visitor-admin';
  const label = () => ({ page: current, viewport: 'desktop', theme: 'light' });
  const check = (ok: boolean, detail: string) => {
    if (!ok) problems.push({ ...label(), kind: 'assertion', detail });
  };

  const vctx = await newContext(browser, 'desktop', 'light');
  const vpage = await vctx.newPage();
  watch(vpage, label);
  await vpage.goto(`${BASE}/admin/species`, { waitUntil: 'domcontentloaded' });
  await vpage.waitForURL((u) => u.pathname === '/login', { timeout: 10_000 }).catch(() => undefined);
  check(pathOf(vpage) === '/login', `visitor at /admin/species was not sent to log in (${vpage.url()})`);
  check(new URL(vpage.url()).searchParams.get('next') === '/admin/species', 'login page does not return to the requested admin page');
  for (const p of ['/api/stats/admin', '/api/stats/overview', '/api/species?status=draft', '/api/trees?scope=manage', '/api/users']) {
    const { status } = await visitorGet(p);
    check(status === 401 || status === 403, `visitor got ${status} from ${p}`);
  }
  await vctx.close();

  // A contributor account made for this run (deleted at the end).
  current = 'contributor';
  const email = `e2e-${Date.now().toString(36)}-${randomWord(4)}@example.com`;
  const password = `Bark-${randomWord(6)}-${Math.floor(Math.random() * 1e6)}`;
  const forbidden = ['/api/stats/admin', '/api/species?status=draft', '/api/trees?scope=manage'];
  const cctx = await newContext(browser, 'desktop', 'light');
  const cpage = await cctx.newPage();
  // The test signs out through the API behind the app's back, so a notification poll may meet a 401 once.
  watch(cpage, label, (url) => forbidden.some((p) => url.endsWith(p)) || url.endsWith('/api/notifications'));
  await cpage.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const reg = await call(cpage, 'POST', '/api/auth/register', { fullName: 'E2E Contributor', email, password, consent: true });
  check(reg.status === 201 || reg.status === 200, `registration failed (${reg.status})`);
  await call(cpage, 'POST', '/api/auth/logout');
  try {
    await login(cpage, email, password);
    check(pathOf(cpage) === '/', `contributor landed on ${pathOf(cpage)} instead of the public home page`);
    check((await cpage.locator('a[href^="/admin"]').count()) === 0, 'contributor sees a link to the Admin Panel');
    // An admin page as "next" is ignored for contributors.
    await call(cpage, 'POST', '/api/auth/logout');
    await login(cpage, email, password, '/admin');
    check(pathOf(cpage) === '/', `contributor signing in with next=/admin landed on ${pathOf(cpage)}`);
    await cpage.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    check(await cpage.getByRole('heading', { name: 'The Admin Panel is for ArborGIS staff' }).isVisible(), 'contributor was not refused by /admin');
    for (const p of forbidden) {
      const { status } = await call(cpage, 'GET', p);
      check(status === 403, `contributor got ${status} from ${p}`);
    }
    // The contributor's own pages – these run queries the administrator's never do (e.g. "my reports only").
    for (const [name, route] of [
      ['contributor-account', '/account'],
      ['contributor-records', '/account/records'],
      ['contributor-reports', '/account/reports'],
      ['contributor-contribute', '/contribute'],
      ['contributor-report', '/report'],
    ] as const) {
      current = name;
      await cpage.goto(`${BASE}${route}`, { waitUntil: 'networkidle' });
      check((await cpage.getByText('Something went wrong').count()) === 0, `${route} shows an error`);
    }
  } finally {
    const del = await call(cpage, 'DELETE', '/api/account', { password });
    check(del.status === 204, `could not delete the test contributor (${del.status})`);
    await cctx.close();
  }
}

/** Draft → Publish → visible to visitors → edit shows publicly → Unpublish → hidden. Then log out. */
async function publishingChecks(browser: Browser) {
  let current = 'publishing';
  const label = () => ({ page: current, viewport: 'desktop', theme: 'light' });
  const check = (ok: boolean, detail: string) => {
    if (!ok) problems.push({ ...label(), kind: 'assertion', detail });
  };
  const ctx = await newContext(browser, 'desktop', 'light');
  const page = await ctx.newPage();
  watch(page, label);
  await login(page, EMAIL, PASSWORD);

  const commonName = `Smoke test tree ${randomWord(5)}`;
  const input = { scientificName: `Testia smoke${randomWord(6)}`, commonName, familyName: 'Fabaceae', origin: 'native' };
  const created = await call<{ species: { id: number; status: string } }>(page, 'POST', '/api/species', input);
  const id = created.body?.species.id;
  check(created.status === 201 && !!id, `could not create a species (${created.status})`);
  if (!id) return void (await ctx.close());
  const publicTotal = async () => (await publicData<{ total: number }>(`/api/species?q=${encodeURIComponent(commonName)}`)).total;
  try {
    check(created.body?.species.status === 'draft', `a new species starts as "${created.body?.species.status}", not draft`);
    check((await visitorGet(`/api/species/${id}`)).status === 404, 'a draft species is visible to visitors');
    check((await publicTotal()) === 0, 'a draft species is listed publicly');

    // A reference photo (drawn in the browser), to check that uploads work and photos load from the API's address.
    current = 'photo-upload';
    const uploaded = await page.evaluate(
      async ({ url }) => {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const g = canvas.getContext('2d');
        if (!g) return 0;
        g.fillStyle = '#2f855a';
        g.fillRect(0, 0, 320, 240);
        g.fillStyle = '#f6e05e';
        g.beginPath();
        g.arc(160, 120, 60, 0, Math.PI * 2);
        g.fill();
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        if (!blob) return 0;
        const form = new FormData();
        form.append('data', JSON.stringify({ parts: ['leaf'], credit: 'Smoke test' }));
        form.append('photos', blob, 'smoke.jpg');
        return (await fetch(url, { method: 'POST', body: form, credentials: 'include' })).status;
      },
      { url: `${API}/api/species/${id}/photos` },
    );
    check(uploaded === 201, `photo upload failed (${uploaded})`);

    current = 'publish';
    await page.goto(`${BASE}/admin/species/${id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Publish', exact: true }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
    await page.getByRole('button', { name: 'Unpublish', exact: true }).first().waitFor({ timeout: 10_000 });
    check((await visitorGet(`/api/species/${id}`)).status === 200, 'a published species is not visible to visitors');
    check((await publicTotal()) === 1, 'a published species is not listed publicly');
    const vctx = await newContext(browser, 'desktop', 'light');
    const vpage = await vctx.newPage();
    watch(vpage, label);
    await vpage.goto(`${BASE}/species/${id}`, { waitUntil: 'networkidle' });
    check(await vpage.getByRole('heading', { name: commonName }).first().isVisible(), 'the published species page does not show it');
    const manageControls =
      (await vpage.getByRole('button', { name: /^(Publish|Unpublish|Edit|Add photos)$/ }).count()) + (await vpage.getByRole('link', { name: /^Edit$/ }).count());
    check(manageControls === 0, 'management controls on the public species page');
    const photoLoaded = await vpage
      .waitForFunction(() => [...document.images].some((i) => i.src.includes('/uploads/') && i.complete && i.naturalWidth > 0), null, { timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    check(photoLoaded, 'the species photo did not load on the public page');
    const photoSrc = await vpage.evaluate(() => [...document.images].find((i) => i.src.includes('/uploads/'))?.src ?? '');
    check(photoSrc.startsWith(`${API}/uploads/`), `photo is not loaded from the API address (${photoSrc})`);
    await vpage.screenshot({ path: path.join(OUT, 'desktop-light-published-species.png') });

    current = 'edit-published';
    const description = `Updated by the smoke test ${randomWord(4)}`;
    const updated = await call(page, 'PUT', `/api/species/${id}`, { ...input, description });
    check(updated.status === 200, `administrator could not edit the published species (${updated.status})`);
    const after = await visitorGet<{ species: { description: string | null } }>(`/api/species/${id}`);
    check(after.body?.species.description === description, 'an edit to published content did not reach the public site');

    current = 'unpublish';
    await page.goto(`${BASE}/admin/species/${id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Unpublish', exact: true }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Unpublish', exact: true }).click();
    await page.getByRole('button', { name: 'Publish', exact: true }).first().waitFor({ timeout: 10_000 });
    check((await visitorGet(`/api/species/${id}`)).status === 404, 'an unpublished species is still visible to visitors');
    check((await publicTotal()) === 0, 'an unpublished species is still listed publicly');
    await vctx.close();
  } finally {
    const del = await call(page, 'DELETE', `/api/species/${id}`);
    check(del.status === 204, `could not delete the test species (${del.status})`);
  }

  // Profile photo through the real file picker and circle cropper; it must show up in the sidebar.
  current = 'profile-photo';
  await page.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
  const png = Buffer.from(
    await page.evaluate<string>(() => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 600;
      const g = c.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, 800, 600);
      grad.addColorStop(0, '#1f9461');
      grad.addColorStop(1, '#2a78d6');
      g.fillStyle = grad;
      g.fillRect(0, 0, 800, 600);
      return c.toDataURL('image/png').split(',')[1]!;
    }),
    'base64',
  );
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^(Upload|Change) photo$/ }).click();
  await (await chooser).setFiles({ name: 'me.png', mimeType: 'image/png', buffer: png });
  const crop = page.getByRole('dialog', { name: 'Profile photo' });
  // The picture must open in the cropper (this failed in development mode before).
  await crop.getByText(/Saved from the original|Low resolution/).waitFor({ timeout: 10_000 }).catch(() => check(false, 'the photo did not open in the cropper'));
  await crop.getByRole('slider', { name: 'Zoom' }).fill('1.5');
  await crop.getByRole('button', { name: 'Save photo' }).click();
  const shown = await page
    .locator('aside img[src*="/uploads/"]')
    .first()
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  check(shown, 'the new profile photo does not appear in the sidebar');
  await page.screenshot({ path: path.join(OUT, 'desktop-light-settings-photo.png') });
  // Remove it the way a person does, so the page itself forgets the picture.
  await page.getByRole('button', { name: 'Remove', exact: true }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  const photoGone = await page
    .locator('aside img[src*="/uploads/"]')
    .first()
    .waitFor({ state: 'detached', timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  check(photoGone, 'the profile photo is still shown after removing it');
  check((await call<{ user: { avatarUrl: string | null } }>(page, 'GET', '/api/auth/me')).body?.user.avatarUrl == null, 'the profile photo was not removed');

  // System logo: upload and crop in Branding; the header logo must change, then the default comes back.
  current = 'system-logo';
  await page.goto(`${BASE}/admin/settings?section=branding`, { waitUntil: 'networkidle' });
  const logoChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload logo' }).click();
  await (await logoChooser).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
  const logoCrop = page.getByRole('dialog', { name: 'System logo' });
  await logoCrop.getByText(/Saved from the original|Low resolution/).waitFor({ timeout: 10_000 }).catch(() => check(false, 'the logo image did not open in the cropper'));
  await logoCrop.getByRole('button', { name: 'Save logo' }).click();
  const logoShown = await page
    .locator('aside img[src*="/uploads/"]')
    .first()
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  check(logoShown, 'the uploaded logo does not appear in the sidebar');
  await page.screenshot({ path: path.join(OUT, 'desktop-light-settings-logo.png') });
  await page.getByRole('button', { name: 'Use default' }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use default' }).click();
  const defaultBack = await page
    .locator('aside img[src*="/uploads/"]')
    .first()
    .waitFor({ state: 'detached', timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  check(defaultBack, 'the uploaded logo is still shown after choosing the default');
  check((await call<{ logoUrl: string | null }>(page, 'GET', '/api/config')).body?.logoUrl === null, 'the default logo was not restored');

  current = 'logout';
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.locator('aside').getByRole('button', { name: 'Logout' }).click();
  await page.waitForURL((u) => u.pathname === '/', { timeout: 10_000 }).catch(() => undefined);
  check(pathOf(page) === '/', `logout went to ${pathOf(page)} instead of the public home page`);
  const signInShown = await page
    .getByRole('link', { name: 'Login' })
    .first()
    .waitFor({ timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  check(signInShown, 'the header does not offer "Login" after logging out');
  const me = await call<{ user: unknown }>(page, 'GET', '/api/auth/me');
  check(me.body?.user === null, 'the session is still active after signing out');
  await ctx.close();
}

async function interactionChecks(browser: Browser) {
  let current = 'interactions';
  const ctx = await newContext(browser, 'desktop', 'light');
  const page = await ctx.newPage();
  watch(page, () => ({ page: current, viewport: 'desktop', theme: 'light' }));
  const check = (ok: boolean, detail: string) => {
    if (!ok) problems.push({ page: current, viewport: 'desktop', theme: 'light', kind: 'assertion', detail });
  };

  current = 'theme-toggle';
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByRole('button', { name: /theme/i }).first().click();
  // The switch runs inside a view transition, so the attribute changes a frame later.
  const changed = await page
    .waitForFunction((b) => document.documentElement.dataset.theme !== b, before, { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  check(changed, `theme did not change (still ${before})`);
  check((await page.getByRole('button', { name: /system theme/i }).count()) === 0, 'a "system" theme option is still offered');

  current = 'identify-key';
  await page.goto(`${BASE}/identify`, { waitUntil: 'networkidle' });
  const heading = page.getByRole('heading', { level: 2 }).filter({ hasText: /species/ }).first();
  const all = await heading.textContent();
  await page.getByRole('button', { name: /Pinnately compound/ }).click();
  await page.getByRole('button', { name: 'Red sap' }).click();
  await page.waitForTimeout(800);
  const narrowed = await heading.textContent();
  check(all !== narrowed && /\d+ matching species/.test(narrowed ?? ''), `key did not narrow results (${all} → ${narrowed})`);
  check((await page.getByRole('link', { name: 'Narra', exact: true }).count()) > 0, 'Narra missing from key results');

  current = 'map';
  await page.goto(`${BASE}/map`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.tree-cluster, .tree-pin', { timeout: 15_000 }).catch(() => check(false, 'no tree markers rendered'));
  await page.getByRole('button', { name: 'Filters' }).click();
  check(await page.getByRole('heading', { name: 'Filter trees' }).isVisible(), 'filters panel did not open');
  check((await page.getByLabel('Review').count()) === 0, 'visitors see the review filter');
  await page.getByLabel('Conservation').selectOption('true');
  await page.waitForTimeout(800);
  check(page.url().includes('threatened=true'), 'filter not reflected in URL');
  await page.getByRole('button', { name: 'Layers' }).click();
  check(await page.getByRole('heading', { name: 'Layers' }).isVisible(), 'layers panel did not open');
  check((await page.getByText('Incident reports').count()) === 0, 'visitors are offered the incident overlay');
  await page.getByRole('button', { name: 'Legend' }).click();
  check(await page.getByText('Threatened species').first().isVisible(), 'legend did not open');
  await page.screenshot({ path: path.join(OUT, 'desktop-light-map-panel.png') });

  current = 'statistics-table';
  await page.goto(`${BASE}/statistics`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Show table' }).first().click();
  check((await page.locator('figure table').count()) > 0, 'chart table view did not render');

  current = 'mobile-nav';
  const mctx = await newContext(browser, 'mobile', 'dark');
  const mpage = await mctx.newPage();
  watch(mpage, () => ({ page: current, viewport: 'mobile', theme: 'dark' }));
  await mpage.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await mpage.getByRole('button', { name: 'Open menu' }).click();
  const drawer = mpage.getByRole('dialog', { name: 'Menu' });
  check(await drawer.isVisible(), 'mobile navigation drawer did not open');
  await mpage.waitForTimeout(400); // let the slide-in animation finish
  await mpage.screenshot({ path: path.join(OUT, 'mobile-dark-nav.png') });
  await drawer.getByRole('link', { name: 'Species' }).click();
  await mpage.waitForURL('**/species');
  await drawer.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined); // it slides out
  check(!(await drawer.isVisible()), 'drawer did not close after navigating');
  await mctx.close();
  await ctx.close();

  // Offline: the service worker serves the app shell and previously viewed reference data.
  if (process.env.E2E_SKIP_OFFLINE !== '1') {
    current = 'offline';
    const octx = await newContext(browser, 'mobile', 'light', 'allow');
    const opage = await octx.newPage();
    await opage.goto(`${BASE}/species`, { waitUntil: 'networkidle' });
    const registered = await opage.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      await navigator.serviceWorker.ready;
      return true;
    });
    check(registered, 'service worker did not register');
    await opage.reload({ waitUntil: 'networkidle' }); // page is now controlled and reference data cached
    // The first species listed online (the list is alphabetical, so it depends on the catalog).
    const firstSpecies = await publicData<{ items: { commonName: string }[] }>('/api/species');
    const expected = firstSpecies.items[0]?.commonName ?? 'Narra';
    await octx.setOffline(true);
    await opage.goto(`${BASE}/species`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    await opage.waitForTimeout(1500);
    check((await opage.locator('[data-app-shell]').count()) === 1, 'app shell did not load offline');
    check((await opage.getByRole('link', { name: expected }).count()) > 0, `cached species list not shown offline (${expected} missing)`);
    await opage.screenshot({ path: path.join(OUT, 'mobile-light-offline.png') });
    await octx.close();
  }
}

await main();
