# Deploying ArborGIS

The recommended setup uses three free services. The repository already contains their configuration:

| Part | Service | Configured by |
| --- | --- | --- |
| Website (Public Portal + Admin Panel, `frontend/`) | **Vercel** | [`vercel.json`](../vercel.json) |
| API (`backend/`) | **Render** | [`render.yaml`](../render.yaml), [`.node-version`](../.node-version) |
| Database (PostgreSQL), **photos included** | **Neon** | the API's migrations |

```
  Visitors ──► Vercel  https://arborgis.vercel.app        the website
                 │  /api/*  and  /uploads/*  are forwarded (rewrites in vercel.json)
                 ▼
               Render  https://arborgis-api.onrender.com   the API ──► Neon  PostgreSQL + photos
```

Why it is built this way:

- **The browser only talks to Vercel.** Vercel forwards `/api` and `/uploads` to Render, so the login cookie
  belongs to the website's own address and works in every browser. If the browser called `onrender.com` directly,
  Safari and Firefox would block that "third-party" cookie and signing in would fail there.
- **Photos are stored in the database.** Render's free plan wipes its disk on every restart and deploy, so the
  API keeps uploaded photos in Neon (`UPLOAD_STORAGE=database`). Vercel's CDN caches them, so they load quickly.
- **No secrets in the website.** The database connection and the Pl@ntNet key exist only in Render's settings.

Before you start, the code must be on GitHub (`main` branch), and you need free accounts on
[neon.com](https://neon.com), [render.com](https://render.com) and [vercel.com](https://vercel.com). The easiest way
to sign up for each is **Continue with GitHub**.

---

## Step 1 – Database on Neon

1. In Neon, click **New project**:
   - **Name:** `ArborGIS`
   - **Postgres version:** the same as this computer's (`npm run db:status` shows it, for example 18).
   - **Region:** *AWS Asia Pacific (Singapore)* – the closest to the Philippines, and the same region as the API.
2. Open **Connect**, turn **off** *Connection pooling*, and copy the connection string. It looks like
   `postgresql://neondb_owner:…@ep-….ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
   (If you copy the pooled one by mistake, ArborGIS switches to the direct address by itself.)
   Treat it like a password: it opens your database.
3. Fill the database. Choose one:

   **a. Copy everything from this computer** (recommended) – accounts, species, tree records, map layers, articles,
   events and every photo. On this computer, add the connection string to `backend/.env`:

   ```
   CLOUD_DATABASE_URL=postgresql://neondb_owner:…@ep-….aws.neon.tech/neondb?sslmode=require
   ```

   Then, from the repository root:

   ```powershell
   npm run db:copy-to-cloud
   ```

   It brings this computer's database up to date, copies it in one transaction (if anything fails, Neon is left
   unchanged), copies the photos, and compares the row counts. It refuses to overwrite a Neon database that already
   has tables; `npm run db:copy-to-cloud -- --replace` overwrites it (everything in Neon is lost). Everyone signs in
   with the same email and password as on this computer.

   **b. Start empty** – tables, the starter species catalog and a first administrator:

   ```powershell
   $env:DATABASE_URL = '<the connection string>'
   npm run db:migrate
   npm run db:seed
   Remove-Item Env:DATABASE_URL
   ```

   The administrator's password is printed **once** – store it safely.

## Step 2 – API on Render

1. In Render, click **New → Blueprint**, connect GitHub and choose the ArborGIS repository. Render reads
   `render.yaml` and shows one web service, **arborgis-api** (free plan, Singapore).
2. Fill in the values it asks for:

   | Setting | Value |
   | --- | --- |
   | `DATABASE_URL` | the Neon connection string from step 1 |
   | `CORS_ORIGINS` | the website's address, e.g. `https://arborgis.vercel.app` (fix it in step 4 if Vercel gives another one) |
   | `PLANTNET_API_KEY` | optional – your Pl@ntNet key for photo identification; leave empty to hide that feature |

   Everything else is already set in `render.yaml`: `NODE_ENV=production`, `UPLOAD_STORAGE=database`,
   `TRUST_PROXY=all` (requests arrive through Vercel), `COOKIE_SAMESITE=lax`, Node 24.
3. Click **Deploy Blueprint**. The first build takes a few minutes. Database migrations run at the end of every
   build (the free plan has no separate pre-deploy step).
4. Open `https://arborgis-api.onrender.com/api/health`. It should show `"status":"ok"` and `"database":"ok"`.

**Check the address.** The service's address is at the top of its page in Render. If it is not exactly
`https://arborgis-api.onrender.com` (Render adds letters when a name is taken), replace that address in the two
`/api` and `/uploads` rewrites of [`vercel.json`](../vercel.json), then commit and push.

## Step 3 – Website on Vercel

1. In Vercel, click **Add New → Project** and import the ArborGIS repository.
2. Leave every setting as it is – **Root Directory** stays `./`, and the build settings come from `vercel.json`.
   No environment variables are needed: `VITE_API_URL` stays empty because the API is reached through the
   website's own address.
3. Click **Deploy**. When it finishes, open the address Vercel shows (for example `https://arborgis.vercel.app`).
4. Open the project's **Settings → Build and Deployment → Node.js Version** and choose **24.x**, the version the
   API runs on Render (`.node-version`) and the one `engines` in `package.json` allows. With another version
   there, every build log starts with *"Warning: Due to "engines" … the Node.js Version defined in your Project
   Settings will not apply"* and the project shows **Node.js Version Override**.

Connect each repository to **one** Vercel project. A second project on the same repository builds every push again
and, without the right settings, fails – GitHub then marks the commit with a red ✗ even though the website is fine.
Delete such extra projects (**Settings → General → Delete Project**).

The build commands in `vercel.json` start with `unset npm_config_cache_dir …`: since October 2026 Vercel's build
machines set that variable, which npm does not know, and every `npm` command would print
*npm warn Unknown env config "cache-dir"*. Removing it changes nothing else.

## Step 4 – Connect the two

If the website's address differs from what you entered as `CORS_ORIGINS` in step 2, open the service in Render →
**Environment**, set `CORS_ORIGINS` to the exact address (no `/` at the end) and save; Render redeploys by itself.
To add your own domain later, add it in Vercel (**Settings → Domains**) and list it in `CORS_ORIGINS` too
(separate addresses with commas).

## Check the deployment

1. The home page shows numbers, species photos and the map. The browser console shows no errors.
2. Log in as an administrator: you land on the **Admin Panel** (`/admin`).
3. Add a photo to a record, then open the record in a private window: the photo shows.
4. Optional – the automated browser check, from this computer:

   ```powershell
   $env:E2E_BASE_URL = 'https://arborgis.vercel.app'
   $env:E2E_EMAIL = '<administrator email>'; $env:E2E_PASSWORD = '<password>'
   npm run test:e2e
   ```

   It registers and then deletes a temporary contributor account, and creates and deletes a temporary species.

## Updating

Push to `main` on GitHub. Vercel rebuilds the website; Render rebuilds the API (only when `backend/`, `shared/` or
the package files changed) and applies new database migrations during its build. Open browser tabs show
"A new version of ArborGIS is available" with a **Reload** button.

## What to expect from the free plans

- **The API sleeps.** Render stops a free service after 15 minutes without visitors; the next visit waits about a
  minute while it starts. The website shows "Waking up the server…" meanwhile and continues by itself. Vercel waits
  up to two minutes for the API, so the first requests do not fail.
- **The database sleeps too.** Neon pauses after 5 minutes without queries and wakes on the next one in about a
  second. Render's health checks use `/api/health/live`, which does not touch the database, so Neon can pause.
- **Limits** (Neon's free plan, November 2026): 1 GB of storage per project – ArborGIS uses about 45 MB including
  its photos – and 100 compute hours per month. Render's free plan has 750 instance hours per month.
- **Backups.** Neon keeps a short history for point-in-time restore. For your own copy, back up regularly, e.g. with
  pgAdmin 4 (register the Neon server with its host, user, password and SSL mode *require*) → **Backup**.

To leave the free plans later: on a paid Render plan you can attach a persistent disk and switch to
`UPLOAD_STORAGE=disk` with `UPLOAD_DIR=/var/data/uploads` (copy the photos first), and move the migration command
to Render's pre-deploy command.

---

## Reference: API environment variables

Set on Render (or in `backend/.env` on your own server). Template: [`backend/.env.example`](../backend/.env.example).

| Variable | Vercel + Render + Neon | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | HTTPS-only session cookies, no development defaults. |
| `PORT` | set by Render | |
| `DATABASE_URL` | Neon connection string | Replaces `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`. Its `sslmode` decides SSL. |
| `DB_SSL` | – | Without a connection string: `true` (certificate checked), `no-verify` (providers with their own certificates), `false`. |
| `UPLOAD_STORAGE` | `database` | `disk` keeps photos in `UPLOAD_DIR` – only on a disk that survives restarts. |
| `TRUST_PROXY` | `all` | `all` only behind a proxy that overwrites `X-Forwarded-For` (Vercel). With the API on its own address behind one load balancer: `true`. |
| `CORS_ORIGINS` | the website's address(es) | Comma-separated, no trailing slash. |
| `COOKIE_SAMESITE` | `lax` | `none` only if the browser calls the API on an unrelated domain (requires HTTPS; Safari blocks it). |
| `PLANTNET_API_KEY` | optional | Photo identification. Stays on the server. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | only for `db:seed` | |

The website needs no settings. `VITE_API_URL` (read at build time) is only for an API on its own address without a
proxy; the backend then has to list the website in `CORS_ORIGINS`.

## Other setups

**Your own domain for both parts** (for example `arborgis.example.ph` and `api.arborgis.example.ph`): build the
website with `VITE_API_URL=https://api.arborgis.example.ph`, remove the `/api` and `/uploads` rewrites from
`vercel.json`, and set `CORS_ORIGINS=https://arborgis.example.ph` and `TRUST_PROXY=true` on the API.

**Netlify or Cloudflare Pages** for the website: build command `npm run build -w frontend`, output `frontend/dist`.
`frontend/public/_headers` and `_redirects` are applied automatically. To forward the API like on Vercel, add at the
top of `_redirects`:

```
/api/*      https://arborgis-api.onrender.com/api/:splat      200
/uploads/*  https://arborgis-api.onrender.com/uploads/:splat  200
```

**Your own server** (VPS, Windows or Linux): `npm ci`, `npm run build`, `npm run db:migrate:prod -w backend`, then
keep `npm start -w backend` running with a service manager (systemd, PM2, NSSM). Put an HTTPS reverse proxy in front
that serves `frontend/dist` and forwards `/api` and `/uploads`, for example with Caddy:

```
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

There, set `TRUST_PROXY=true` and keep the photos on disk (`UPLOAD_STORAGE=disk`).

## Security checklist

- HTTPS everywhere and `NODE_ENV=production`.
- `CORS_ORIGINS` lists only your website's address(es).
- The database connection string and the Pl@ntNet key exist only in the API's environment (Render) and in your own
  `backend/.env` – never in `frontend/.env*` or in the repository. If one leaks, reset the password in Neon
  (**Roles → Reset password**) and update `DATABASE_URL`.
- Change the first administrator's password after the first login (**My account → Security**).
- Login is limited per address and per account, so passwords cannot be guessed quickly.
