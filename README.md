# ArborGIS

**A web-based geographic information system for Philippine tree species identification, mapping, monitoring and conservation.**

ArborGIS has two interfaces on one backend and one PostgreSQL database:

- **Public Portal** – the website everyone can visit without an account: tree map, species catalog, identification key,
  conservation guides, news and announcements, events and statistics. It shows **published information only**.
  Registered contributors also record trees, report incidents, join events and follow their own contributions here.
- **Admin Panel** (`/admin`) – the management interface for staff: dashboard, review queue, tree records, monitoring,
  incidents, content (species, articles and announcements, events, planting sites, map layers), reports, users,
  audit log and settings. Content moves from **Draft** to **Published** (and **Unpublished**) under an administrator's control.

It works on phones in the field – including without signal – and on desktops in the office.

---

## Features

| Area | What you can do |
| --- | --- |
| **Identification** | Multi-access identification key (leaf, bark, sap, flower, fruit, trunk, habitat) that shows how many species each choice leaves, greys out choices no remaining species has, and lists species with missing information apart from confirmed matches; species profiles with local names, look-alike comparison, expert verification queue, optional photo identification (Pl@ntNet). |
| **Mapping (GIS)** | Interactive map with clustering, street / satellite / terrain base maps, filters shared by URL, place search, GPS "locate me", imported GIS layers (GeoJSON), planting-site outlines, hotspot grid, totals-by-area (choropleth), polygon and radius **area analysis** (richness, Shannon, Simpson, evenness, carbon). |
| **Monitoring** | Tree records with printable **QR tags**, repeat measurements (DBH, height, crown, condition, phenology, threats) with photos, growth charts, monitoring-due lists, **planting sites** with batches and survival counts, **post-typhoon rapid assessment**, incident reporting with a status workflow and anonymous reporting. |
| **Conservation** | DENR & IUCN status, **location masking** for sensitive species, threatened-species hotspots, a **native-species planting recommender**, seed calendar with mother trees, heritage-tree registry, above-ground **carbon** estimates (Chave 2014 / Brown 1997), planting **events** with registration, attendance and certificates, tree **adoption**, news, guides and announcements with **cover pictures** (with photo credit and source link). |
| **Publishing** | Species, articles and announcements, events, planting sites and map layers are **Draft → Published → Unpublished**. Only administrators publish; drafts and unpublished items never reach the Public Portal (enforced by the API). |
| **Insights** | Admin dashboard (work waiting, publishing status, recent activity), public statistics with trends and breakdowns (each chart has a table view), six printable / CSV reports, exports to CSV, GeoJSON, KML and **Darwin Core** (GBIF), CSV/GeoJSON bulk import. |
| **Platform** | Accounts and roles, **profile photos** (circle crop), a **custom system logo** (Admin Panel → Settings → Branding), notifications, audit log, light & dark themes, subtle motion (scroll reveal, list and dialog transitions; reduced automatically for people who prefer less motion), responsive from 360 px phones to desktops, installable **offline-capable PWA** with an upload queue, Data Privacy Act (RA 10173) notice, consent, data export and self-service account deletion. |

## Tech stack

- **Database:** PostgreSQL 13+ (developed on 18), administered with **pgAdmin 4**. Uses only the bundled `pg_trgm` extension.
- **Backend** (`backend/`): Node.js 22.22+ · Express 5 · TypeScript · `pg` (parameterised SQL) · Zod · Helmet · sharp
- **Frontend** (`frontend/`): React 19 · Vite 8 · TypeScript · Tailwind CSS 4 · TanStack Query · React Router · Leaflet
- **Shared** (`shared/`): one set of Zod schemas, constants and types used by both – every form is validated in the
  browser and every request again on the server.

The frontend and the backend are separate npm workspaces that build and deploy independently (see
[docs/deployment.md](docs/deployment.md)).

---

## Getting started

> **New to PostgreSQL or pgAdmin?** Follow the step-by-step [PostgreSQL setup guide](docs/postgresql-setup.md) –
> installation, pgAdmin 4, the `backend/.env` file, troubleshooting and password recovery.

### Quick start on Windows – one double-click

With [Node.js](https://nodejs.org) (LTS) and PostgreSQL installed, double-click **`Start ArborGIS.bat`** in the project
folder. It runs the backend (API) and the frontend (web app) together in one window and opens http://localhost:5173 as
soon as both answer. On the way it:

- installs the packages on the first run, and again after the project's dependencies change;
- creates `backend/.env` when it is missing and asks for your PostgreSQL password (hidden while you type);
- sets up the database on the first run – the administrator password is printed **once**, copy it – and applies new
  migrations after an update;
- explains what to do when something is wrong: PostgreSQL not reachable (it offers to start a stopped PostgreSQL
  service), a wrong password, or a port used by another program.

**To stop ArborGIS**, close that window – or double-click **`Stop ArborGIS.bat`**, which stops ArborGIS however it was
started and never touches other programs. Starting it while it already runs just opens the browser.

```powershell
& ".\Start ArborGIS.bat" -WebPort 5174   # options: -WebPort, -ApiPort, -NoBrowser, -CheckOnly (prepare only, don't start)
```

The steps below do the same by hand (on any operating system).

### 1. Install

```powershell
npm install
```

### 2. Connect to your PostgreSQL server

Create `backend/.env` from the template and set the password you use for the `postgres` user in pgAdmin:

```powershell
Copy-Item backend\.env.example backend\.env
```

```ini
DB_HOST=localhost
DB_PORT=5432
DB_NAME=arborgis
DB_USER=postgres
DB_PASSWORD=your-postgres-password
```

`.env` files are ignored by Git – never commit real passwords. The frontend needs no `.env` for local development.

### 3. Create and fill the database

```powershell
npm run db:setup              # create the "arborgis" database, apply migrations, add species, articles and an admin
npm run db:setup -- --demo    # …and add clearly labelled demo data (trees, sites, events, incidents)
```

The first administrator is `SEED_ADMIN_EMAIL` (default `admin@arborgis.local`). If `SEED_ADMIN_PASSWORD` is empty, a strong
password is generated and **printed once** – log in and change it under *My account → Security*.
The demo option prints four demo accounts (monitor, expert, two contributors). Remove all demo data later with
`npm run db:demo:clear`.

### 4. Run

```powershell
npm run dev
```

- **http://localhost:5173** – the Public Portal. The API runs on port 3000 behind Vite's proxy.
- **http://localhost:5173/admin** – the Admin Panel. Staff accounts land here after signing in.

---

## Publishing and visibility

| Content | Public Portal shows | Managed in the Admin Panel by |
| --- | --- | --- |
| Species | Published species only (catalog, profiles, identification key, recommender, map filters) | Expert validators (drafts), administrators (publish) |
| Articles & announcements | Published items (announcements also on the home page) | Expert validators (drafts), administrators (publish) |
| Events | Published events; registration only for published events | Field monitors and experts (drafts), administrators (publish) |
| Planting sites | Published sites | Field monitors (drafts), administrators (publish) |
| Map layers | Published layers | Administrators |
| Tree records | Records **verified** by an expert, **published**, of a published species (plus each contributor's own records, to them) | Review queue (experts), tree records (all staff); administrators **unpublish** a record (with a reason the recorder sees) and publish it again |
| Incidents | Never public (reporters see their own reports) | Field monitors (experts can read them) |
| Statistics | Counts from public records only | Full figures on the Admin Dashboard and in reports |

- Everything new starts as **Draft**. Only an **administrator** can **Publish** or **Unpublish**, and a published item
  can only be changed by an administrator – nothing reaches the public site without their approval.
- Edits to a published item are visible on the Public Portal immediately.
- A verified tree record is published automatically. An administrator can take it off the public map – a tree on
  private land, or one at risk of cutting or vandalism – without changing its verification; staff, its recorder and
  its adopters still see it, marked **Unpublished**.
- These rules are enforced by the API on every request (list, detail, search, map, statistics, exports and
  analyses), not only by hiding buttons.

## Roles and permissions

Access is role-based. Each person has one role, and each role is a fixed set of named **permissions** – 28 of them,
from "Record trees" to "Publish and unpublish content" and "Add staff, change roles…". The single table lives in
[`shared/permissions.ts`](shared/permissions.ts) and is used everywhere: the API enforces it on every request
(`requirePermission`), the Admin Panel shows only the modules a role may use, and administrators can read the whole
table under **Admin Panel → Users & roles → Roles & permissions**. An automated test checks every role against it.

| Role | Public Portal | Admin Panel |
| --- | --- | --- |
| Visitor | Browse published content | – (asked to log in) |
| Contributor | Record trees, add measurements to own/adopted trees, report incidents, join events, adopt trees, export own records | No access |
| Field monitor | Same as contributor | Dashboard, tree records, monitoring, incidents, events, planting sites, map, reports, settings |
| Expert validator | Same as contributor | Dashboard, review queue, tree records, incidents (read), species, articles & announcements, events, map, reports, settings |
| Administrator | Same as contributor | Everything, including publishing, map layers, users & roles, audit log |

**Managing people** (Admin Panel → Users & roles, administrators):

- **Add staff member** – creates the account with a temporary password, shown once. At the first login the person
  must choose their own password and accept the privacy notice themselves; until then the API refuses everything else.
- **Edit details** – name, login email and organisation; when the email changes, the person is notified.
- **Change role** – shows exactly what the person gains and loses before you confirm; they are notified, and the new
  role applies to their very next request.
- **Change password** – generate a temporary password (recommended), or type one you agreed on, optionally asking them
  to choose their own at the next login. Either way their old password stops working and every session ends.
- **Log out everywhere**, **Deactivate / Reactivate**.
- Everyone, administrators included, changes their own name, organisation and **login email** under
  **My account / Settings → Profile** (a new email asks for the current password) and their password under **Password**.
- Safeguards: nobody changes their own role or deactivates themselves, there is always at least one active
  administrator, and every change is recorded in the audit log.

People who register themselves start as contributors. Everyone sees their own role and permissions under
**My account → Role & access** (staff: **Settings → Role & access**).

---

## Managing the database with pgAdmin 4

1. In pgAdmin, open your local server (`localhost:5432`) → **Databases → arborgis → Schemas → public → Tables**.
2. Right-click a table → **View/Edit Data** to browse records, or open **Tools → Query Tool** to run SQL.
3. The schema lives in plain SQL files in [`backend/database/migrations`](backend/database/migrations) – open them in the
   Query Tool to read every table, constraint, index, trigger and view with comments. Applied migrations are listed in
   `schema_migrations`.
4. Useful objects: `trees`, `tree_measurements`, `species`, `planting_sites`, `planting_batches`, `survival_checks`,
   `incidents`, `articles`, `events`, `audit_logs`, `app_settings` (e.g. the custom logo), and the view
   `tree_latest_measurements`. Publishable tables have `status`, `published_at` and `published_by` columns.
5. **Backups:** right-click the `arborgis` database → **Backup…** (format *Custom*). Restore with **Restore…**.
   Back up the `backend/uploads/` folder too – it holds the photos.

> Change the schema only through a **new** migration file (`backend/database/migrations/007_….sql`) and
> `npm run db:migrate`. The migrator refuses to run if an applied migration file was edited.

## Scripts

Run from the repository root.

| Command | Purpose |
| --- | --- |
| `Start ArborGIS.bat` / `Stop ArborGIS.bat` | Windows: double-click to prepare and start both parts / to stop them ([Quick start](#quick-start-on-windows--one-double-click)) |
| `npm run dev` | API (auto-reload, port 3000) + web app with hot reload on http://localhost:5173 |
| `npm run build` | Build both: `backend/dist` (API) and `frontend/dist` (static site) |
| `npm run build -w backend` / `npm run build -w frontend` | Build one part on its own |
| `npm start` | Run the built API (`backend/dist`) |
| `npm run preview -w frontend` | Serve the built site on http://localhost:4173 |
| `npm run typecheck` | TypeScript checks for backend, frontend, shared code and tests |
| `npm run lint` | ESLint (type-aware, React Compiler rules) |
| `npm test` | API integration tests (use a separate database – see below) |
| `npm run test:e2e` | Browser test of both interfaces with your installed Microsoft Edge |
| `npm run db:setup` / `db:create` / `db:migrate` / `db:seed` / `db:status` / `db:demo:clear` | Database tasks |
| `npm run db:admin-password` | Set a new password for the ArborGIS administrator (when it is lost) |

## Configuration

| Part | File | Holds |
| --- | --- | --- |
| Backend | `backend/.env` (template [`backend/.env.example`](backend/.env.example)) | Database connection, CORS allow-list, cookie settings, upload folder, Pl@ntNet key – **all secrets** |
| Frontend | `frontend/.env.production` or the host's build settings (template [`frontend/.env.example`](frontend/.env.example)) | Only `VITE_API_URL`, the public API address. Never put secrets here. |

---

## Security

- Passwords hashed with **scrypt** (OWASP parameters); constant-time login; rate-limited logins.
- Server-side **sessions** in PostgreSQL (only a SHA-256 hash is stored), HttpOnly cookies with configurable SameSite,
  `__Host-`/Secure in production, rotated on login, revoked on password change, reset or deactivation.
- **CORS** allow-list (`CORS_ORIGINS`) for a frontend on another address; **CSRF** protection by Origin checks against
  the same list.
- **Content-Security-Policy:** the API sends a deny-all policy; the static site carries a build-time policy that allows
  only itself, the API address and the map tile servers, plus `frame-ancestors 'none'` from the host.
- Every request validated with Zod; all SQL is **parameterised**; database constraints and triggers enforce integrity;
  multi-step changes run in **transactions** with an **audit log** entry.
- Role-based access control and publishing rules on every endpoint, enforced on the server.
- Uploaded images are decoded and re-encoded (metadata – including GPS – stripped) before storage.
- Locations of sensitive species are generalised to a ~5 km grid for the public in every response, export and analysis.
- Errors never expose SQL or stack traces (each response carries a request id for the server log).

## Spatial design

ArborGIS needs **no PostGIS installation**. Tree locations use WGS84 latitude/longitude with a GiST index on
`point(longitude, latitude)`; polygons (site boundaries, imported layer rings) use PostgreSQL's native `polygon` and `box`
types with GiST indexes. This supports viewport queries, radius search (haversine), point-in-polygon analysis,
choropleths and grid hotspots on a standard PostgreSQL install. Coordinates are restricted to the Philippine extent
(including the Kalayaan Island Group).

## Data notes

- The starter **species catalog** (26 species) is a reference to build on. Experts should verify every conservation status
  against the current DENR administrative order and the IUCN Red List before official use.
- **Boundaries** (regions, provinces, municipalities, barangays, protected areas) are not bundled: export them from official
  sources (PSA / NAMRIA / DENR-BMB) as GeoJSON in EPSG:4326 – e.g. with QGIS – and import them under
  **Admin Panel → Map layers**, then publish them. Boundary layers enable *totals by area* on the map and area names in
  the planting recommender.
- **Base maps:** OpenStreetMap, Esri World Imagery and OpenTopoMap tiles are used with attribution. They are fine for
  moderate use; for heavy traffic use a commercial or self-hosted tile service and respect each provider's usage policy.
- **Photo identification** is optional: set `PLANTNET_API_KEY` in `backend/.env` (free key at https://my.plantnet.org).
  Without it, the photo tab is hidden and the identification key is used. The free plan allows 500 identifications per
  day for the whole server. The API tests never call the real service.
- Place search uses OpenStreetMap Nominatim and elevation uses Open-Meteo, both proxied and cached by the server.

## Testing

```powershell
# API integration tests – against a separate database
$env:DB_NAME = 'arborgis_test'; npm run db:setup; npm test

# Browser test – start the app first (npm run dev), then:
$env:E2E_BASE_URL = 'http://localhost:5173'; $env:E2E_EMAIL = 'admin@arborgis.local'; $env:E2E_PASSWORD = '…'
npm run test:e2e
```

The browser test opens every Public Portal page as a visitor and every Admin Panel page as the administrator, at
desktop, tablet and phone sizes in light and dark themes. It fails on console errors (including CSP and CORS
violations), failed requests, horizontal overflow or Admin Panel links on public pages, and it checks the access rules
(visitor, contributor – including the contributor's own account pages – and administrator), the publish → public →
unpublish flow, profile photo and logo changes, signing out and the offline app shell. Detail pages of planting sites
and events are skipped when the database has none.
Set `E2E_API_URL` when the API runs on another address, as in production.

## Deployment

The repository is ready for a free three-part setup: the website on **Vercel** ([`vercel.json`](vercel.json)), the
API on **Render** ([`render.yaml`](render.yaml)) and the database – photos included – on **Neon**. Vercel forwards
`/api` and `/uploads` to Render, so login works in every browser, and `npm run db:copy-to-cloud` copies this
computer's data and photos to Neon. The step-by-step guide, the environment variables and other hosting options are
in **[docs/deployment.md](docs/deployment.md)**.

## Project structure

```
backend/                     Express API (deploy on a Node.js host)
  database/migrations/       SQL schema (one transaction per file)
  src/config/                environment settings
  src/db/                    connection pool, migrator, seeds, CLI
  src/middleware/            CORS and origin check, rate limits, error handler
  src/routes/                one router per module (species, trees, sites, events, articles, layers, stats …)
  src/services/              publishing rules, tree visibility, sessions, audit log, photos and their storage, trait index
  src/utils/                 HTTP errors, password hashing, CSV
  tests/                     API integration tests
frontend/                    React app (deploy as a static site)
  public/                    icons, _headers, _redirects
  src/app/                   entry point, router
  src/layouts/               PublicLayout, AdminLayout, guards, navigation
  src/pages/public|account|admin/   pages of each interface
  src/features/              feature screens shared by both interfaces (map, species, trees, sites, events …)
  src/components/            UI kit, charts, map components
  src/services/ hooks/ lib/  API client, queries, offline queue, helpers
  tests/                     browser test
shared/                      Zod schemas, constants, types, geodesy and ecology helpers used by both
docs/                        PostgreSQL setup, deployment
data/open-data/              real open data ready to import (GBIF tree observations, province boundaries) – see its README
scripts/                     start.ps1 / stop.ps1 behind "Start ArborGIS.bat" and "Stop ArborGIS.bat" (Windows)
vercel.json  render.yaml     hosting settings for the website (Vercel) and the API (Render)
.node-version                Node.js version for deployments (24)
```
