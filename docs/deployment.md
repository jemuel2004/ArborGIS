# Deploying ArborGIS

ArborGIS has two parts that you deploy separately, plus the database:

```
  Visitors & staff ──► frontend/  (static website: Public Portal + Admin Panel)
                            │  fetch /api/…, images /uploads/…   (VITE_API_URL)
                            ▼
                       backend/   (Express API, Node.js) ──► PostgreSQL
                            └── uploads folder (photos) on a persistent disk
```

- **frontend** – a static site (HTML, JS, CSS). It can be hosted on Netlify, Vercel, Cloudflare Pages, any web server,
  or a CDN. It contains no secrets: the only setting it needs is the API address, `VITE_API_URL`.
- **backend** – a Node.js server. It holds every secret (database password, Pl@ntNet key) in its own environment
  variables and decides what each user may see and do. It needs a disk that survives restarts for uploaded photos.
- **PostgreSQL 13+** – any managed or self-hosted server.

Both parts are built from the same repository (npm workspaces). Run commands from the repository root.

---

## 1. Choose how the two parts reach each other

Sign-in uses a session cookie set by the API. Browsers only send that cookie if the layout allows it, so decide first:

| Layout | Example | Settings | Works in all browsers? |
| --- | --- | --- | --- |
| **A. Subdomains of one domain** (recommended) | `arborgis.example.ph` + `api.arborgis.example.ph` | `VITE_API_URL=https://api.arborgis.example.ph`, `CORS_ORIGINS=https://arborgis.example.ph`, `COOKIE_SAMESITE=lax` | Yes |
| **B. One address with a proxy** | `arborgis.example.ph` forwards `/api/*` and `/uploads/*` to the API | `VITE_API_URL` empty, `CORS_ORIGINS=https://arborgis.example.ph`, `COOKIE_SAMESITE=lax` | Yes |
| **C. Two unrelated domains** | `arborgis.vercel.app` + `arborgis-api.onrender.com` | as A, but `COOKIE_SAMESITE=none` (HTTPS required) | **No** – Safari and Firefox block these "third-party" cookies, so signing in fails there. Use only for testing, or add a custom domain (layout A). |

In every layout, visitors can browse the Public Portal without signing in; only signing in depends on the cookie.

---

## 2. Database

1. Create a PostgreSQL database (for example on Render, Neon, Supabase, or your own server). Note the host, port,
   database name, user and password. Managed services usually require `DB_SSL=true`.
2. The first time, create the tables, the starter species catalog and the first administrator from your computer
   (set the `DB_*` and `SEED_ADMIN_*` values of the new database in `backend/.env` or in the terminal):

   ```powershell
   npm ci
   npm run db:migrate
   npm run db:seed
   ```

   With an empty `SEED_ADMIN_PASSWORD`, a strong password is generated and printed **once** – store it safely.
   After that, every deployment applies new migrations automatically (see the pre-deploy command below).

See [postgresql-setup.md](postgresql-setup.md) for local PostgreSQL and pgAdmin 4.

---

## 3. Backend (API)

**Requirements:** Node.js 22.22 or newer, network access to PostgreSQL, and a persistent disk for photos.

| Step | Command (from the repository root) |
| --- | --- |
| Install | `npm ci` |
| Build | `npm run build -w backend` (creates `backend/dist`) |
| Apply migrations (each deploy, before start) | `npm run db:migrate:prod -w backend` |
| Start | `npm start -w backend` |
| Health check | `GET /api/health` → `{"status":"ok","database":"ok",…}` |

### Environment variables

Set these in the hosting dashboard (or in `backend/.env` on your own server). Template: [`backend/.env.example`](../backend/.env.example).

| Variable | Production value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Production mode, including HTTPS-only session cookies. |
| `PORT` | given by the host | Most platforms set it automatically. |
| `CORS_ORIGINS` | `https://arborgis.example.ph` | The frontend's exact address(es), comma-separated, no trailing slash. Only these sites may use the API with a session. |
| `TRUST_PROXY` | `true` | When the API runs behind the platform's HTTPS load balancer or your reverse proxy. |
| `COOKIE_SAMESITE` | `lax` (layouts A and B), `none` (layout C) | `none` needs HTTPS. |
| `COOKIE_SECURE` | leave empty | HTTPS-only cookies are on automatically in production. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | your database | Never put these in the frontend. |
| `DB_SSL` | `true` for most managed databases | |
| `UPLOAD_DIR` | path on the persistent disk, e.g. `/var/data/uploads` | Relative paths are inside `backend/`. |
| `PLANTNET_API_KEY` | optional | Enables photo identification. Stays on the server. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | only when seeding | Used by `db:seed` / `db:admin-password`. |

### Example: Render (Web Service)

- **Root directory:** repository root
- **Build command:** `npm ci && npm run build -w backend`
- **Pre-deploy command:** `npm run db:migrate:prod -w backend`
- **Start command:** `npm start -w backend`
- **Health check path:** `/api/health`
- **Disk:** add a persistent disk (for example mounted at `/var/data`) and set `UPLOAD_DIR=/var/data/uploads`.
- **Environment:** the variables above, with `TRUST_PROXY=true`.

### Example: your own server (VPS, Windows or Linux)

Build as above, keep the process running with a service manager (systemd, PM2, NSSM on Windows), and put a reverse
proxy with HTTPS in front of it (Caddy, Nginx, IIS). With layout B, the same proxy also serves `frontend/dist`:

```
# Caddyfile – layout B on one server
arborgis.example.ph {
    handle /api/* {
        reverse_proxy localhost:3000
    }
    handle /uploads/* {
        reverse_proxy localhost:3000
    }
    handle {
        root * /srv/arborgis/frontend/dist
        try_files {path} /index.html
        file_server
        header Content-Security-Policy "frame-ancestors 'none'"
        header X-Frame-Options DENY
    }
}
```

---

## 4. Frontend (Public Portal + Admin Panel)

| Step | Command (from the repository root) |
| --- | --- |
| Install | `npm ci` |
| Build | `npm run build -w frontend` (creates `frontend/dist`) |
| Output to publish | `frontend/dist` |

**Build setting:** `VITE_API_URL` – the API address for layouts A and C (for example `https://api.arborgis.example.ph`);
empty for layout B. It is read **at build time**, so rebuild after changing it. Template:
[`frontend/.env.example`](../frontend/.env.example). Everything in the frontend build is public – never add passwords
or API keys to it.

The build also:

- writes a **Content-Security-Policy** `<meta>` tag into `index.html` that allows the API address,
- configures the offline service worker for the API address,
- copies `_redirects` (single-page-app routing) and `_headers` (security headers, caching) for Netlify and
  Cloudflare Pages; [`frontend/vercel.json`](../frontend/vercel.json) does the same on Vercel.

On any other host, configure the equivalent yourself: serve `index.html` for every path that is not a file, and send
`Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` (a meta tag cannot block framing).

### Netlify

- **Base directory:** repository root · **Build command:** `npm run build -w frontend` · **Publish directory:** `frontend/dist`
- **Environment:** `VITE_API_URL=https://api.arborgis.example.ph`
- Layout B instead: leave `VITE_API_URL` empty and add proxy rules at the **top** of `frontend/public/_redirects`:

  ```
  /api/*      https://arborgis-api.onrender.com/api/:splat      200
  /uploads/*  https://arborgis-api.onrender.com/uploads/:splat  200
  ```

### Vercel

- **Root directory:** `frontend`. The build reads `../shared`, so keep the project setting "Include files outside the
  root directory in the Build Step" enabled (the default).
- **Framework:** Vite · settings come from `frontend/vercel.json`.
- **Environment:** `VITE_API_URL=https://api.arborgis.example.ph`
- Layout B instead: leave `VITE_API_URL` empty and add, before the existing rewrite in `vercel.json`:

  ```json
  { "source": "/api/:path*", "destination": "https://arborgis-api.onrender.com/api/:path*" },
  { "source": "/uploads/:path*", "destination": "https://arborgis-api.onrender.com/uploads/:path*" }
  ```

### Cloudflare Pages

- **Build command:** `npm run build -w frontend` · **Build output directory:** `frontend/dist`
- **Environment:** `VITE_API_URL=https://api.arborgis.example.ph` (`_headers` and `_redirects` are applied automatically).

> With a proxy (layout B), the API sees the proxy's address instead of the visitor's, so its per-address rate limits
> are shared by everyone behind that proxy. Layout A avoids this.

---

## 5. Check the deployment

1. `https://api.arborgis.example.ph/api/health` shows `"status":"ok"` and `"database":"ok"`.
2. Open the site: the home page shows numbers, species and announcements; the browser console shows no errors.
3. Sign in as an administrator: you land on the **Admin Panel** (`/admin`). Publish something and open it on the
   public site in a private window.
4. Optional – run the automated browser check from your computer against the live site:

   ```powershell
   $env:E2E_BASE_URL = 'https://arborgis.example.ph'
   $env:E2E_API_URL  = 'https://api.arborgis.example.ph'   # omit for layout B
   $env:E2E_EMAIL = '<administrator email>'; $env:E2E_PASSWORD = '<password>'
   npm run test:e2e
   ```

   It registers and then deletes a temporary contributor account, and creates and deletes a temporary species.

## 6. Updating

1. Deploy the **backend** first – its pre-deploy step applies new database migrations.
2. Then deploy the **frontend**. Open browser tabs show "A new version of ArborGIS is available" with a **Reload** button.

## Security checklist

- HTTPS everywhere; `NODE_ENV=production`; `TRUST_PROXY=true` behind a proxy or load balancer.
- `CORS_ORIGINS` lists only your frontend address(es).
- Secrets (database, Pl@ntNet) exist only in the backend's environment – never in `frontend/.env*` or the repository.
- Back up the database and the uploads disk regularly.
- Change the first administrator's password after the first sign-in (**My account → Security**).
