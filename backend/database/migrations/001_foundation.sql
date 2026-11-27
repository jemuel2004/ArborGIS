-- ArborGIS · 001 · Foundation: extensions, shared functions, users, sessions, audit trail, notifications.
-- Applied automatically by `npm run db:migrate`; each file runs inside a single transaction.

-- Trigram similarity powers typo-tolerant search on species and local names (ships with PostgreSQL).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Keeps updated_at current on every UPDATE.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Great-circle distance in metres between two WGS84 coordinates (haversine).
CREATE FUNCTION haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT 2 * 6371008.8 * asin(least(1.0, sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
$$;

-- Snaps a coordinate to the centre of its 0.05° grid cell (≈5.5 km). Used to generalise the
-- public location of sensitive species. Must stay in sync with maskCoordinate() in shared/geo.ts.
CREATE FUNCTION mask_coord(v double precision) RETURNS double precision
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT round(((floor(v / 0.05) * 0.05) + 0.025)::numeric, 6)::double precision;
$$;

-- Above-ground biomass (kg). Chave et al. 2014 when height is known, otherwise Brown 1997 (moist tropical).
-- wood_density in g/cm³; defaults to 0.57 (tropical Asia mean, Reyes et al. 1992).
CREATE FUNCTION agb_kg(dbh_cm numeric, height_m numeric, wood_density numeric)
RETURNS double precision
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN dbh_cm IS NULL OR dbh_cm <= 0 THEN NULL
    WHEN height_m IS NOT NULL AND height_m > 0 THEN
      0.0673 * power(coalesce(wood_density, 0.57)::double precision
                     * power(dbh_cm::double precision, 2) * height_m::double precision, 0.976)
    ELSE exp(-2.134 + 2.530 * ln(dbh_cm::double precision))
  END;
$$;

-- ── Users & authentication ───────────────────────────────────────────────────
CREATE TABLE users (
  id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email               text        NOT NULL,
  password_hash       text        NOT NULL,
  full_name           text        NOT NULL,
  organization        text,
  role                text        NOT NULL DEFAULT 'contributor',
  is_active           boolean     NOT NULL DEFAULT true,
  privacy_consent_at  timestamptz NOT NULL,
  last_login_at       timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_key       UNIQUE (email),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_format    CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT users_role_check      CHECK (role IN ('contributor', 'monitor', 'expert', 'admin')),
  CONSTRAINT users_full_name_check CHECK (char_length(full_name) BETWEEN 2 AND 120)
);
COMMENT ON TABLE users IS 'People who sign in to ArborGIS. Passwords are stored as salted scrypt hashes.';
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  id            text        PRIMARY KEY,
  user_id       integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  ip            inet,
  user_agent    text
);
COMMENT ON TABLE sessions IS 'Server-side sessions. id is the SHA-256 hash of the session token; the raw token only exists in the HttpOnly cookie.';
CREATE INDEX sessions_user_id_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- ── Audit trail ──────────────────────────────────────────────────────────────
CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    integer     REFERENCES users (id) ON DELETE SET NULL,
  action      text        NOT NULL,
  entity      text        NOT NULL,
  entity_id   text,
  summary     text        NOT NULL,
  meta        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  ip          inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE audit_logs IS 'Append-only record of who changed what and when.';
CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_entity_idx     ON audit_logs (entity, entity_id);
CREATE INDEX audit_logs_actor_idx      ON audit_logs (actor_id);

-- ── In-app notifications ─────────────────────────────────────────────────────
CREATE TABLE notifications (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind        text        NOT NULL,
  title       text        NOT NULL,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_link_check CHECK (link IS NULL OR link LIKE '/%')
);
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx       ON notifications (user_id) WHERE read_at IS NULL;
