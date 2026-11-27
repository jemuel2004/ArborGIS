# PostgreSQL setup guide for ArborGIS (Windows)

This guide takes you from a Windows computer without a database to a running ArborGIS whose data you can see in
pgAdmin 4. No database experience is needed. It takes about 20 minutes.

> Using macOS or Linux? The steps are the same, but the installer, the service and the folder paths differ.

**Contents**

1. [How the pieces fit](#how-the-pieces-fit)
2. [Before you start](#before-you-start)
3. [Step 1: Install PostgreSQL](#step-1-install-postgresql)
4. [Step 2: Check that the server is running](#step-2-check-that-the-server-is-running)
5. [Step 3: Connect pgAdmin 4 to the server](#step-3-connect-pgadmin-4-to-the-server)
6. [Step 4: Put the connection details in .env](#step-4-put-the-connection-details-in-env)
7. [Step 5: Create the ArborGIS database](#step-5-create-the-arborgis-database)
8. [Step 6: Look at the database in pgAdmin](#step-6-look-at-the-database-in-pgadmin)
9. [Step 7: Start ArborGIS](#step-7-start-arborgis)
10. [Everyday tasks](#everyday-tasks)
11. [Troubleshooting](#troubleshooting)
12. [Appendix A: Reset a forgotten postgres password](#appendix-a-reset-a-forgotten-postgres-password)
13. [Appendix B: Use a dedicated database account (production)](#appendix-b-use-a-dedicated-database-account-production)
14. [Appendix C: Recover the ArborGIS administrator password](#appendix-c-recover-the-arborgis-administrator-password)
15. [Where things are](#where-things-are)

---

## How the pieces fit

```
  Browser ──► ArborGIS (npm run dev) ─────────► PostgreSQL server ◄───────── pgAdmin 4
                    │                           Windows service              a window for looking
                    └─ reads backend/.env:      "postgresql-x64-18"          inside the database
                       DB_HOST, DB_PORT,        port 5432
                       DB_NAME, DB_USER,        holds the "arborgis" database
                       DB_PASSWORD
```

- **PostgreSQL** is the database server. It runs in the background as a Windows service and stores all ArborGIS data.
- **pgAdmin 4** is a tool for looking at and managing PostgreSQL. ArborGIS does not need pgAdmin to run.
- **ArborGIS** connects to PostgreSQL on its own, using the settings in the `backend/.env` file.
- pgAdmin and ArborGIS both sign in to PostgreSQL as the user **`postgres`** with the **same password**. Most setup
  problems come down to that password.

## Before you start

| You need | How to check |
| --- | --- |
| Windows 10 or 11 | – |
| Node.js 22.22 or newer | In a terminal: `node -v` |
| The ArborGIS project folder, with its packages installed | In the project folder: `npm install` |
| PostgreSQL 13 or newer with pgAdmin 4 (tested with PostgreSQL 18) | [Step 1](#step-1-install-postgresql) |

ArborGIS needs **no PostGIS** and no other database add-ons.

## Step 1: Install PostgreSQL

Skip this step if PostgreSQL is already installed (the Start menu has a *PostgreSQL 18* folder).

1. Go to <https://www.postgresql.org/download/windows/> and download the installer (by EDB) for the newest version.
2. Run it and keep the defaults, except:
   - **Select Components:** keep *PostgreSQL Server*, *pgAdmin 4* and *Command Line Tools*. *Stack Builder* is not needed.
   - **Password:** this is the password of the database superuser `postgres`. **Write it down** – you need it in
     pgAdmin and in `.env`.
   - **Port:** keep `5432`. If the installer suggests `5433` or another number, an older PostgreSQL is already
     installed – note the number and use it wherever this guide says `5432`.
   - **Locale:** keep *[Default locale]*.
3. On the last page, untick *Launch Stack Builder at exit* and click **Finish**.

## Step 2: Check that the server is running

1. Press **Win + R**, type `services.msc` and press **Enter**.
2. Find **postgresql-x64-18** (the number is your PostgreSQL version).
3. **Status** must be *Running* and **Startup type** *Automatic*. If it is not running, right-click it → **Start**.

The same check in a terminal:

```powershell
Get-Service postgresql*
```

✅ **Check:** the status is `Running`.

## Step 3: Connect pgAdmin 4 to the server

1. Open **pgAdmin 4** from the Start menu.
   - If it asks you to set or enter a **master password**: that is pgAdmin's own lock for the passwords it
     remembers – **not** your PostgreSQL password. Choose one you will remember.
2. On the **Dashboard**, click **Add New Server** (or right-click **Servers** → **Register** → **Server…**).
3. Fill in the two tabs:

   | Tab | Field | Value |
   | --- | --- | --- |
   | General | Name | `Local PostgreSQL 18` (any name you like) |
   | Connection | Host name/address | `localhost` |
   | Connection | Port | `5432` |
   | Connection | Maintenance database | `postgres` |
   | Connection | Username | `postgres` |
   | Connection | Password | the password from Step 1 |
   | Connection | Save password? | On |

4. Click **Save**.

✅ **Check:** the left panel shows **Servers → Local PostgreSQL 18 → Databases → postgres**.

❌ **`password authentication failed for user "postgres"`** – PostgreSQL *was* reached, so the host and port are
correct; only the password is wrong. Check Caps Lock and the keyboard layout and try again. If the password is
forgotten, follow [Appendix A](#appendix-a-reset-a-forgotten-postgres-password).

❌ **`connection refused`**, **`could not connect to server`** or a timeout – the server is not running or the port is
wrong. Go back to [Step 2](#step-2-check-that-the-server-is-running).

## Step 4: Put the connection details in .env

ArborGIS reads its settings from the file **`backend/.env`** (the `.env` file inside the `backend` folder of the project).

1. Open `backend/.env` in VS Code. If it does not exist yet, create it from the template (in the project folder):

   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

2. Fill in the database section. `DB_PASSWORD` is the **same password that works in pgAdmin**:

   ```ini
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=arborgis
   DB_USER=postgres
   DB_PASSWORD=your-postgres-password
   ```

   - Write no spaces around `=`.
   - If the password contains `#` or spaces, put it in double quotes: `DB_PASSWORD="my#password"`.
     Without quotes, everything from `#` onwards is ignored.

3. Save the file.

> 🔒 `backend/.env` holds secrets. It is excluded from Git – never commit it, paste it into chats or show it in screenshots.

Now test the connection from the VS Code terminal:

```powershell
npm run db:status
```

✅ **Check:** before Step 5, this is the expected – good – result. The password works; the database just does not
exist yet:

```
Database: postgres@localhost:5432/arborgis
✖ Database "arborgis" does not exist yet. Run: npm run db:setup
```

❌ `PostgreSQL rejected the password for "postgres"…` – `DB_PASSWORD` is not the password that works in pgAdmin.
❌ `PostgreSQL requires a password for "postgres"…` – `DB_PASSWORD` is empty, or the file was not saved.

## Step 5: Create the ArborGIS database

In the VS Code terminal, in the project folder, run **one** of these:

```powershell
npm run db:setup              # empty system, for real use
npm run db:setup -- --demo    # with sample data, for demonstrations, testing and training
```

The command:

1. creates the database `arborgis` (UTF-8),
2. creates all tables, rules and indexes from the SQL files in [`backend/database/migrations`](../backend/database/migrations),
3. adds 26 Philippine tree species, 6 articles and the first administrator account,
4. with `--demo`, also adds 285 sample trees, 2 planting sites, 3 events, 6 incidents and 4 demo accounts. You can
   remove them later with `npm run db:demo:clear`.

Expected output (the passwords are hidden here; the `demo` lines appear only with `--demo`):

```
Setting up arborgis on localhost:5432…
Created database "arborgis".
Applying migrations…
  → applying 001_foundation.sql
  → applying 002_species.sql
  → applying 003_field_data.sql
  → applying 004_content_layers.sql
  → applying 005_publishing.sql
  → applying 006_profile_branding.sql
Seeding reference data…
  → administrator created: admin@arborgis.local
    generated password: ••••-••••-••••-••••
    (shown only once – sign in and change it under My account → Security)
  → species catalog: 26 added (0 already present)
  → articles: 6 added
Seeding demo data…
  → demo data: 285 trees, 675 measurements, 2 sites, 3 events, 6 incidents
  → demo accounts (all share one password):
      monitor     maria.santos@demo.arborgis.local
      expert      jose.reyes@demo.arborgis.local
      contributor ana.cruz@demo.arborgis.local
      contributor paolo.garcia@demo.arborgis.local
    password: ••••-••••-••••-••••  (generated – shown only once)
All set. Start the app with: npm run dev
```

> ⚠️ **Copy the administrator password now** – it is shown only once. Lost it anyway? See
> [Appendix C](#appendix-c-recover-the-arborgis-administrator-password). To choose the password yourself instead,
> set `SEED_ADMIN_PASSWORD` (at least 10 characters) in `backend/.env` before running the command.

Running the command again is safe: it skips everything that already exists and never deletes data.

## Step 6: Look at the database in pgAdmin

1. In pgAdmin, right-click **Databases** → **Refresh**. **arborgis** appears.
2. Open **arborgis → Schemas → public → Tables**: there are 25 tables. **Views** contains `tree_latest_measurements`.
3. To see the data in a table, right-click it (for example `species`) → **View/Edit Data** → **All Rows**.
4. To run SQL, click **arborgis**, then **Tools → Query Tool**. Try:

   ```sql
   -- Trees recorded per species
   SELECT s.common_name, count(t.id) AS trees
   FROM species s
   LEFT JOIN trees t ON t.species_id = s.id
   GROUP BY s.common_name
   ORDER BY trees DESC;

   -- Threatened species in the catalog
   SELECT common_name, scientific_name, iucn_status, denr_status
   FROM species
   WHERE is_threatened
   ORDER BY common_name;
   ```

The main tables are `trees`, `tree_measurements`, `species`, `planting_sites`, `planting_batches`,
`survival_checks`, `incidents`, `events`, `users` and `audit_logs`. The table `schema_migrations` lists the SQL
files that have been applied.

> Add and change records **in ArborGIS** – the app checks the data and writes the audit log. Use pgAdmin to look,
> report, back up and restore. Editing rows directly in pgAdmin skips those checks.

## Step 7: Start ArborGIS

Double-click **`Start ArborGIS.bat`** in the project folder – it starts the API and the web app together and opens the
browser (close its window, or double-click **`Stop ArborGIS.bat`**, to stop). From a terminal, the same is:

```powershell
npm run dev
```

1. Open <http://localhost:5173> – this is the **Public Portal** that visitors see.
2. Click **Sign in** and use `admin@arborgis.local` with the password from Step 5. Staff accounts land on the **Admin Panel** (`/admin`); **View site** takes you back to the public pages.
3. Open **My account → Security** and change the password.

Keep the terminal open while you use the app, and press **Ctrl + C** to stop it. PostgreSQL keeps running in the
background and starts automatically with Windows.

✅ **Check:** `npm run db:status` now lists the six migrations with ✔ and the number of rows in the main tables.

---

## Everyday tasks

### Back up

- **In pgAdmin:** right-click **arborgis** → **Backup…** → enter a file name such as `arborgis-2026-11-10.backup`,
  choose **Format: Custom** → **Backup**.
- **In a terminal** (asks for the `postgres` password):

  ```powershell
  & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" -h localhost -U postgres -F c -f arborgis.backup arborgis
  ```

- Also copy the **`backend/uploads`** folder – it holds the photos.

### Restore a backup

1. If the database does not exist, create an empty one: right-click **Databases** → **Create** → **Database…**,
   name it `arborgis` and save.
2. Right-click **arborgis** → **Restore…** → **Format: Custom or tar** → choose the backup file → **Restore**.
3. Put the `backend/uploads` folder back.

### Update the database after getting new code

```powershell
npm run db:migrate
```

When the database is behind, ArborGIS also warns at start-up: `⚠ 1 database migration(s) pending – run: npm run db:migrate`.

### Change the database structure (developers)

Add a new SQL file such as `backend/database/migrations/007_add_something.sql` and run `npm run db:migrate`. Never edit a
file that was already applied – the migrator stops with `Migration … was changed after it was applied`.

### Remove the demo data

```powershell
npm run db:demo:clear
```

### Start over completely

⚠️ This deletes **all** ArborGIS data. In pgAdmin, click the **postgres** database, open **Tools → Query Tool** and run:

```sql
DROP DATABASE arborgis WITH (FORCE);
```

Then run `npm run db:setup` again.

---

## Troubleshooting

| You see | What it means | What to do |
| --- | --- | --- |
| pgAdmin: `password authentication failed for user "postgres"` | The server was reached (the port is fine), but the password is wrong. | Retype it carefully. Forgotten? [Appendix A](#appendix-a-reset-a-forgotten-postgres-password). |
| pgAdmin: `connection refused`, `could not connect to server` or a timeout | The server is not running, or the port is wrong. | [Step 2](#step-2-check-that-the-server-is-running). The real port is the `port = …` line in `C:\Program Files\PostgreSQL\18\data\postgresql.conf`. |
| `✖ Cannot reach PostgreSQL at localhost:5432. Is the PostgreSQL service running?` | Same as above. | [Step 2](#step-2-check-that-the-server-is-running); `DB_PORT` must match the server's port. |
| `✖ PostgreSQL requires a password for "postgres". Set DB_PASSWORD in backend/.env.` | `DB_PASSWORD` is empty. | [Step 4](#step-4-put-the-connection-details-in-env) – and save the file. |
| `✖ PostgreSQL rejected the password for "postgres". …` | `DB_PASSWORD` differs from the real password. | Use the password that works in pgAdmin; quote it if it contains `#`. |
| `✖ The PostgreSQL user "…" does not exist. …` | Typing mistake in `DB_USER`. | Normally `DB_USER=postgres`. |
| `✖ Database "arborgis" does not exist yet. Run: npm run db:setup` | The connection works; the database is not created yet. | [Step 5](#step-5-create-the-arborgis-database). |
| `✖ The database has no ArborGIS tables yet. Run: npm run db:setup` (on `npm run dev`) | The database exists but is empty. | [Step 5](#step-5-create-the-arborgis-database). |
| `⚠ … database migration(s) pending` | New code needs database changes. | `npm run db:migrate` |
| `✖ The PostgreSQL user "…" is not allowed to create databases. …` | A limited account is in use. | [Appendix B](#appendix-b-use-a-dedicated-database-account-production), or run the setup once as `postgres`. |
| `Migration … was changed after it was applied` | An already-applied SQL file was edited. | Undo the edit; put the change in a new migration file. |
| The installer chose port 5433 | Another PostgreSQL version is installed. | Use that port in pgAdmin and as `DB_PORT`. |
| `npm` or `node` is not recognized | Node.js is missing, or the terminal was opened before it was installed. | Install Node.js (LTS), then restart VS Code. |

**Still stuck?** PostgreSQL writes a log to `C:\Program Files\PostgreSQL\18\data\log\`. Open the newest file – its
last lines usually say exactly why a connection was refused.

---

## Appendix A: Reset a forgotten postgres password

Use this only when the password is really lost. For a few minutes, PostgreSQL will let `postgres` sign in **from this
computer** without a password – do everything in one go and do not skip step 5.

1. Open **Notepad as administrator**: Start → type *Notepad* → right-click → **Run as administrator**.
   Choose **File → Open**, set the file type to **All Files**, and open
   `C:\Program Files\PostgreSQL\18\data\pg_hba.conf`.
2. Add these two lines at the **very top** of the file and save:

   ```
   host    all    postgres    127.0.0.1/32    trust
   host    all    postgres    ::1/128         trust
   ```

3. Restart the server: **services.msc** → **postgresql-x64-18** → right-click → **Restart**.
4. In pgAdmin, connect to the server – register it as in [Step 3](#step-3-connect-pgadmin-4-to-the-server), or
   right-click it → **Connect Server**. Any password works at this moment. Open **Tools → Query Tool** and run, with
   your new password:

   ```sql
   ALTER USER postgres WITH PASSWORD 'type-your-new-password-here';
   ```

   Do not use the `'` character in the password. Write the new password down.
5. Back in Notepad, **delete the two lines** you added and save.
6. In the Query Tool, switch the password check back on:

   ```sql
   SELECT pg_reload_conf();
   ```

   (Restarting the service as in step 3 does the same.)
7. Test it: in pgAdmin, right-click the server → **Disconnect from server**, then right-click → **Clear Saved Password**,
   then **Connect Server** and enter the new password. Finally, put it in `backend/.env`
   ([Step 4](#step-4-put-the-connection-details-in-env)).

> 🔒 Never leave `trust` lines in `pg_hba.conf` – with them, anyone using this computer can open the database without
> a password.

## Appendix B: Use a dedicated database account (production)

On a server that other people use, ArborGIS should not sign in as the all-powerful `postgres`. Do this **before
[Step 5](#step-5-create-the-arborgis-database)**:

1. In pgAdmin, click the **postgres** database and open **Tools → Query Tool**. Run these two statements **one at a
   time** (select a line and press **F5**), using your own long password:

   ```sql
   CREATE ROLE arborgis_app LOGIN PASSWORD 'a-long-random-password';
   ```

   ```sql
   CREATE DATABASE arborgis OWNER arborgis_app ENCODING 'UTF8' TEMPLATE template0;
   ```

2. In `backend/.env`, set `DB_USER=arborgis_app` and `DB_PASSWORD=` to that password.
3. Continue with [Step 5](#step-5-create-the-arborgis-database). The setup works without superuser rights: it reports
   `Database "arborgis" already exists.` and creates everything inside it.

For a database on another computer, also set `DB_HOST` (and `DB_SSL=true` if that server requires SSL, or
`DB_SSL=no-verify` if it uses its own certificates); that server's `pg_hba.conf` must allow the connection. For a
cloud database such as Neon, see [deployment.md](deployment.md).

## Appendix C: Recover the ArborGIS administrator password

If the administrator password from Step 5 is lost:

- If there is another administrator, they can set a new password in ArborGIS under **Admin Panel → Users**.
- Otherwise, run:

  ```powershell
  npm run db:admin-password
  ```

  It sets a new password for `SEED_ADMIN_EMAIL` (or the first administrator), re-enables the account, signs it out
  everywhere and prints the new password once. If `SEED_ADMIN_PASSWORD` is set in `backend/.env`, that value is used instead.

## Where things are

| What | Where |
| --- | --- |
| PostgreSQL programs (`psql`, `pg_dump`) | `C:\Program Files\PostgreSQL\18\bin\` |
| Server settings (`postgresql.conf`, `pg_hba.conf`) | `C:\Program Files\PostgreSQL\18\data\` |
| Server logs | `C:\Program Files\PostgreSQL\18\data\log\` |
| Windows service | `postgresql-x64-18` |
| ArborGIS connection settings | `backend/.env` (template: [`backend/.env.example`](../backend/.env.example)) |
| ArborGIS database structure (SQL) | [`backend/database/migrations`](../backend/database/migrations) |
| Uploaded photos | `backend/uploads/` (setting `UPLOAD_DIR`) |

Replace `18` with your PostgreSQL version number if it is different.
