-- ArborGIS · 003 · Field data: planting sites, events, trees, measurements, incidents, photos, adoption.
-- Spatial data uses PostgreSQL's built-in geometric types with GiST indexes (no extension required).
-- Coordinates are WGS84 decimal degrees; indexes use point(longitude, latitude).

-- ── Planting sites & events ──────────────────────────────────────────────────
CREATE TABLE planting_sites (
  id                        integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                      text        NOT NULL,
  description               text,
  program                   text        NOT NULL DEFAULT 'other',
  managing_org              text,
  established_on            date,
  center_lat                double precision NOT NULL,
  center_lng                double precision NOT NULL,
  boundary                  polygon,
  area_ha                   numeric(12,2),
  monitoring_interval_days  integer     NOT NULL DEFAULT 90,
  created_by                integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT planting_sites_name_key       UNIQUE (name),
  CONSTRAINT planting_sites_program_check  CHECK (program IN ('ngp', 'lgu', 'school', 'community', 'private', 'other')),
  CONSTRAINT planting_sites_center_check   CHECK (center_lat BETWEEN 4.0 AND 21.5 AND center_lng BETWEEN 114.0 AND 127.0),
  CONSTRAINT planting_sites_interval_check CHECK (monitoring_interval_days BETWEEN 7 AND 730),
  CONSTRAINT planting_sites_area_check     CHECK (area_ha IS NULL OR area_ha > 0)
);
COMMENT ON COLUMN planting_sites.boundary IS 'Site outline as a polygon of (longitude, latitude) vertices.';
CREATE TRIGGER planting_sites_set_updated_at BEFORE UPDATE ON planting_sites FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX planting_sites_boundary_gist ON planting_sites USING gist (boundary);

CREATE TABLE events (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title         text        NOT NULL,
  description   text,
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz NOT NULL,
  location_name text        NOT NULL,
  latitude      double precision,
  longitude     double precision,
  site_id       integer     REFERENCES planting_sites (id) ON DELETE SET NULL,
  capacity      integer,
  is_cancelled  boolean     NOT NULL DEFAULT false,
  organizer_id  integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_time_check     CHECK (ends_at > starts_at),
  CONSTRAINT events_capacity_check CHECK (capacity IS NULL OR capacity > 0),
  CONSTRAINT events_location_check CHECK (
    (latitude IS NULL AND longitude IS NULL) OR
    (latitude BETWEEN 4.0 AND 21.5 AND longitude BETWEEN 114.0 AND 127.0))
);
CREATE TRIGGER events_set_updated_at BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX events_starts_at_idx ON events (starts_at);

CREATE TABLE event_registrations (
  event_id       integer     NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  user_id        integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  registered_at  timestamptz NOT NULL DEFAULT now(),
  attended       boolean     NOT NULL DEFAULT false,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_registrations_user_idx ON event_registrations (user_id);

CREATE TABLE planting_batches (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id     integer     NOT NULL REFERENCES planting_sites (id) ON DELETE CASCADE,
  species_id  integer     NOT NULL REFERENCES species (id) ON DELETE RESTRICT,
  quantity    integer     NOT NULL,
  planted_on  date        NOT NULL,
  event_id    integer     REFERENCES events (id) ON DELETE SET NULL,
  notes       text,
  created_by  integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT planting_batches_quantity_check CHECK (quantity BETWEEN 1 AND 1000000)
);
COMMENT ON TABLE planting_batches IS 'Seedlings of one species planted at a site on one date (survival is tracked per batch).';
CREATE INDEX planting_batches_site_idx    ON planting_batches (site_id);
CREATE INDEX planting_batches_species_idx ON planting_batches (species_id);
CREATE INDEX planting_batches_event_idx   ON planting_batches (event_id);

CREATE TABLE survival_checks (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_id     integer     NOT NULL REFERENCES planting_batches (id) ON DELETE CASCADE,
  checked_on   date        NOT NULL,
  alive_count  integer     NOT NULL,
  notes        text,
  recorded_by  integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT survival_checks_batch_day_key UNIQUE (batch_id, checked_on),
  CONSTRAINT survival_checks_alive_check   CHECK (alive_count >= 0)
);

-- A survival count can never exceed the number of seedlings planted in the batch.
CREATE FUNCTION check_survival_count() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  planted integer;
BEGIN
  SELECT quantity INTO planted FROM planting_batches WHERE id = NEW.batch_id;
  IF NEW.alive_count > planted THEN
    RAISE EXCEPTION 'alive_count (%) exceeds the % seedlings planted in this batch', NEW.alive_count, planted
      USING ERRCODE = 'check_violation', CONSTRAINT = 'survival_checks_alive_within_quantity';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER survival_checks_validate BEFORE INSERT OR UPDATE ON survival_checks
  FOR EACH ROW EXECUTE FUNCTION check_survival_count();

-- ── Trees (individual tree registry) ─────────────────────────────────────────
CREATE SEQUENCE tree_code_seq;

CREATE TABLE trees (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code               text        NOT NULL DEFAULT ('ARB-' || lpad(nextval('tree_code_seq')::text, 6, '0')),
  species_id         integer     REFERENCES species (id) ON DELETE RESTRICT,
  suggested_name     text,
  latitude           double precision NOT NULL,
  longitude          double precision NOT NULL,
  accuracy_m         real,
  elevation_m        real,
  location_source    text        NOT NULL DEFAULT 'map',
  locality           text,
  origin             text        NOT NULL DEFAULT 'unknown',
  status             text        NOT NULL DEFAULT 'alive',
  verification       text        NOT NULL DEFAULT 'pending',
  id_method          text        NOT NULL DEFAULT 'manual',
  is_heritage        boolean     NOT NULL DEFAULT false,
  is_mother_tree     boolean     NOT NULL DEFAULT false,
  site_id            integer     REFERENCES planting_sites (id) ON DELETE SET NULL,
  planted_on         date,
  notes              text,
  client_ref         uuid,
  created_by         integer     REFERENCES users (id) ON DELETE SET NULL,
  verified_by        integer     REFERENCES users (id) ON DELETE SET NULL,
  verified_at        timestamptz,
  verification_note  text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trees_code_key              UNIQUE (code),
  CONSTRAINT trees_client_ref_key        UNIQUE (client_ref),
  CONSTRAINT trees_latitude_check        CHECK (latitude BETWEEN 4.0 AND 21.5),
  CONSTRAINT trees_longitude_check       CHECK (longitude BETWEEN 114.0 AND 127.0),
  CONSTRAINT trees_accuracy_check        CHECK (accuracy_m IS NULL OR accuracy_m BETWEEN 0 AND 10000),
  CONSTRAINT trees_elevation_check       CHECK (elevation_m IS NULL OR elevation_m BETWEEN -50 AND 3200),
  CONSTRAINT trees_location_source_check CHECK (location_source IN ('gps', 'photo', 'map', 'manual', 'import')),
  CONSTRAINT trees_origin_check          CHECK (origin IN ('planted', 'natural', 'unknown')),
  CONSTRAINT trees_status_check          CHECK (status IN ('alive', 'dead', 'fallen', 'removed')),
  CONSTRAINT trees_verification_check    CHECK (verification IN ('pending', 'verified', 'rejected')),
  CONSTRAINT trees_id_method_check       CHECK (id_method IN ('manual', 'key', 'photo', 'expert', 'import')),
  CONSTRAINT trees_verified_species_check CHECK (verification <> 'verified' OR species_id IS NOT NULL)
);
COMMENT ON TABLE trees IS 'Individual trees. Each tree has a printable code (QR tag) and is monitored through tree_measurements.';
COMMENT ON COLUMN trees.client_ref IS 'Idempotency key sent by offline-capable clients so retried uploads never create duplicates.';
CREATE TRIGGER trees_set_updated_at BEFORE UPDATE ON trees FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX trees_location_gist    ON trees USING gist (point(longitude, latitude));
CREATE INDEX trees_species_idx      ON trees (species_id);
CREATE INDEX trees_site_idx         ON trees (site_id);
CREATE INDEX trees_created_by_idx   ON trees (created_by);
CREATE INDEX trees_created_at_idx   ON trees (created_at DESC);
CREATE INDEX trees_pending_idx      ON trees (created_at) WHERE verification = 'pending';

CREATE TABLE tree_measurements (
  id                integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tree_id           integer     NOT NULL REFERENCES trees (id) ON DELETE CASCADE,
  observed_on       date        NOT NULL,
  dbh_cm            numeric(6,1),
  height_m          numeric(5,1),
  crown_width_m     numeric(5,1),
  health            text        NOT NULL,
  phenology         text[]      NOT NULL DEFAULT '{}',
  threats           text[]      NOT NULL DEFAULT '{}',
  notes             text,
  assessment_label  text,
  client_ref        uuid,
  recorded_by       integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tree_measurements_client_ref_key UNIQUE (client_ref),
  CONSTRAINT tree_measurements_dbh_check    CHECK (dbh_cm IS NULL OR (dbh_cm > 0 AND dbh_cm <= 1500)),
  CONSTRAINT tree_measurements_height_check CHECK (height_m IS NULL OR (height_m > 0 AND height_m <= 100)),
  CONSTRAINT tree_measurements_crown_check  CHECK (crown_width_m IS NULL OR (crown_width_m > 0 AND crown_width_m <= 80)),
  CONSTRAINT tree_measurements_health_check CHECK (health IN ('healthy', 'stressed', 'diseased', 'damaged', 'dead')),
  CONSTRAINT tree_measurements_phenology_check CHECK (phenology <@ ARRAY['flowering', 'fruiting', 'flushing', 'leafless']),
  CONSTRAINT tree_measurements_threats_check CHECK (threats <@ ARRAY['illegal_cutting', 'kaingin', 'fire', 'pests',
    'disease', 'typhoon_damage', 'encroachment', 'vandalism', 'other']),
  CONSTRAINT tree_measurements_date_check   CHECK (observed_on >= DATE '1900-01-01')
);
COMMENT ON COLUMN tree_measurements.dbh_cm IS 'Diameter at breast height (1.3 m) in centimetres.';
COMMENT ON COLUMN tree_measurements.assessment_label IS 'Name of a rapid assessment (e.g. a typhoon) this record belongs to.';
CREATE INDEX tree_measurements_tree_idx ON tree_measurements (tree_id, observed_on DESC, id DESC);
CREATE INDEX tree_measurements_observed_idx ON tree_measurements (observed_on);

-- Most recent measurement of each tree – handy in pgAdmin and used throughout the API.
CREATE VIEW tree_latest_measurements AS
  SELECT DISTINCT ON (tree_id) *
  FROM tree_measurements
  ORDER BY tree_id, observed_on DESC, id DESC;

CREATE TABLE tree_adoptions (
  tree_id     integer     NOT NULL REFERENCES trees (id) ON DELETE CASCADE,
  user_id     integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  nickname    text,
  adopted_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tree_id, user_id)
);
CREATE INDEX tree_adoptions_user_idx ON tree_adoptions (user_id);

-- ── Incidents ────────────────────────────────────────────────────────────────
CREATE TABLE incidents (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type           text        NOT NULL,
  severity       text        NOT NULL DEFAULT 'medium',
  status         text        NOT NULL DEFAULT 'submitted',
  description    text        NOT NULL,
  latitude       double precision NOT NULL,
  longitude      double precision NOT NULL,
  occurred_on    date,
  tree_id        integer     REFERENCES trees (id) ON DELETE SET NULL,
  reporter_id    integer     REFERENCES users (id) ON DELETE SET NULL,
  hide_identity  boolean     NOT NULL DEFAULT false,
  assigned_to    integer     REFERENCES users (id) ON DELETE SET NULL,
  client_ref     uuid,
  resolved_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incidents_client_ref_key   UNIQUE (client_ref),
  CONSTRAINT incidents_type_check       CHECK (type IN ('illegal_cutting', 'kaingin', 'fire', 'pest_outbreak', 'disease',
                                                     'typhoon_damage', 'encroachment', 'vandalism', 'other')),
  CONSTRAINT incidents_severity_check   CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT incidents_status_check     CHECK (status IN ('submitted', 'verified', 'in_progress', 'resolved', 'rejected')),
  CONSTRAINT incidents_location_check   CHECK (latitude BETWEEN 4.0 AND 21.5 AND longitude BETWEEN 114.0 AND 127.0),
  CONSTRAINT incidents_description_check CHECK (char_length(description) BETWEEN 10 AND 4000)
);
CREATE TRIGGER incidents_set_updated_at BEFORE UPDATE ON incidents FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX incidents_status_idx       ON incidents (status);
CREATE INDEX incidents_reporter_idx     ON incidents (reporter_id);
CREATE INDEX incidents_assigned_idx     ON incidents (assigned_to);
CREATE INDEX incidents_location_gist    ON incidents USING gist (point(longitude, latitude));

CREATE TABLE incident_updates (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_id  integer     NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
  status       text        NOT NULL,
  note         text,
  author_id    integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT incident_updates_status_check CHECK (status IN ('submitted', 'verified', 'in_progress', 'resolved', 'rejected'))
);
CREATE INDEX incident_updates_incident_idx ON incident_updates (incident_id, created_at);

-- ── Photos ───────────────────────────────────────────────────────────────────
CREATE TABLE photos (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  file_key        text        NOT NULL,
  thumb_key       text        NOT NULL,
  width           integer     NOT NULL,
  height          integer     NOT NULL,
  bytes           integer     NOT NULL,
  part            text        NOT NULL DEFAULT 'whole',
  caption         text,
  credit          text,
  tree_id         integer     REFERENCES trees (id) ON DELETE CASCADE,
  measurement_id  integer     REFERENCES tree_measurements (id) ON DELETE CASCADE,
  species_id      integer     REFERENCES species (id) ON DELETE CASCADE,
  incident_id     integer     REFERENCES incidents (id) ON DELETE CASCADE,
  uploaded_by     integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT photos_file_key_key  UNIQUE (file_key),
  CONSTRAINT photos_thumb_key_key UNIQUE (thumb_key),
  CONSTRAINT photos_part_check    CHECK (part IN ('whole', 'leaf', 'bark', 'flower', 'fruit', 'seed', 'other')),
  CONSTRAINT photos_owner_check   CHECK (num_nonnulls(tree_id, species_id, incident_id) = 1),
  CONSTRAINT photos_measurement_check CHECK (measurement_id IS NULL OR tree_id IS NOT NULL)
);
COMMENT ON TABLE photos IS 'Re-encoded WebP images (metadata stripped). Files live in UPLOAD_DIR; rows reference them by key.';
CREATE INDEX photos_tree_idx        ON photos (tree_id) WHERE tree_id IS NOT NULL;
CREATE INDEX photos_measurement_idx ON photos (measurement_id) WHERE measurement_id IS NOT NULL;
CREATE INDEX photos_species_idx     ON photos (species_id) WHERE species_id IS NOT NULL;
CREATE INDEX photos_incident_idx    ON photos (incident_id) WHERE incident_id IS NOT NULL;
