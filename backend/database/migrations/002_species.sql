-- ArborGIS · 002 · Species catalog: families, species, local names, identification traits, look-alikes.

CREATE TABLE families (
  id    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name  text NOT NULL,
  CONSTRAINT families_name_key   UNIQUE (name),
  CONSTRAINT families_name_check CHECK (name ~ '^[A-Z][a-z]+$')
);

CREATE TABLE species (
  id                    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scientific_name       text        NOT NULL,
  authority             text,
  common_name           text        NOT NULL,
  family_id             integer     NOT NULL REFERENCES families (id) ON DELETE RESTRICT,
  origin                text        NOT NULL,
  iucn_status           text,
  denr_status           text,
  -- Threatened in the Philippine context: on the DENR national list, or globally threatened (IUCN) and native.
  is_threatened         boolean     GENERATED ALWAYS AS (
                          denr_status IS NOT NULL
                          OR (coalesce(iucn_status IN ('CR', 'EN', 'VU'), false) AND origin IN ('endemic', 'native'))
                        ) STORED,
  mask_locations        boolean     NOT NULL DEFAULT false,
  description           text,
  identification_notes  text,
  habitat_notes         text,
  uses                  text,
  propagation           text,
  elevation_min_m       integer,
  elevation_max_m       integer,
  max_height_m          numeric(5,1),
  wood_density          numeric(4,3),
  flowering_months      smallint[]  NOT NULL DEFAULT '{}',
  fruiting_months       smallint[]  NOT NULL DEFAULT '{}',
  data_sources          text,
  created_by            integer     REFERENCES users (id) ON DELETE SET NULL,
  updated_by            integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT species_scientific_name_key UNIQUE (scientific_name),
  CONSTRAINT species_origin_check   CHECK (origin IN ('endemic', 'native', 'introduced', 'invasive')),
  CONSTRAINT species_iucn_check     CHECK (iucn_status IN ('EX', 'EW', 'CR', 'EN', 'VU', 'NT', 'LC', 'DD')),
  CONSTRAINT species_denr_check     CHECK (denr_status IN ('CR', 'EN', 'VU', 'OTS')),
  CONSTRAINT species_elevation_check CHECK (
    (elevation_min_m IS NULL OR elevation_min_m BETWEEN 0 AND 3200) AND
    (elevation_max_m IS NULL OR elevation_max_m BETWEEN 0 AND 3200) AND
    (elevation_min_m IS NULL OR elevation_max_m IS NULL OR elevation_min_m <= elevation_max_m)),
  CONSTRAINT species_height_check   CHECK (max_height_m IS NULL OR (max_height_m > 0 AND max_height_m <= 100)),
  CONSTRAINT species_wood_density_check CHECK (wood_density IS NULL OR (wood_density >= 0.1 AND wood_density <= 1.5)),
  CONSTRAINT species_months_check   CHECK (
    flowering_months <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[] AND
    fruiting_months  <@ '{1,2,3,4,5,6,7,8,9,10,11,12}'::smallint[])
);
COMMENT ON COLUMN species.mask_locations IS 'When true, exact coordinates are only shown to staff and the recorder; the public sees a 0.05° grid cell.';
COMMENT ON COLUMN species.wood_density IS 'Basic wood density in g/cm³, used for carbon estimates.';
CREATE TRIGGER species_set_updated_at BEFORE UPDATE ON species FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX species_family_idx      ON species (family_id);
CREATE INDEX species_threatened_idx  ON species (is_threatened) WHERE is_threatened;
CREATE INDEX species_scientific_trgm ON species USING gin (scientific_name gin_trgm_ops);
CREATE INDEX species_common_trgm     ON species USING gin (common_name gin_trgm_ops);

CREATE TABLE species_local_names (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  species_id  integer NOT NULL REFERENCES species (id) ON DELETE CASCADE,
  name        text    NOT NULL,
  language    text    NOT NULL,
  CONSTRAINT species_local_names_key UNIQUE (species_id, name, language)
);
CREATE INDEX species_local_names_species_idx ON species_local_names (species_id);
CREATE INDEX species_local_names_trgm        ON species_local_names USING gin (name gin_trgm_ops);

-- Identification characters (multi-access key) and use categories, one row per value.
CREATE TABLE species_traits (
  species_id  integer NOT NULL REFERENCES species (id) ON DELETE CASCADE,
  trait       text    NOT NULL,
  value       text    NOT NULL,
  PRIMARY KEY (species_id, trait, value),
  CONSTRAINT species_traits_trait_check CHECK (trait IN (
    'leaf_type', 'leaf_arrangement', 'leaf_margin', 'leaf_size', 'bark', 'exudate',
    'flower_color', 'fruit_type', 'trunk', 'habitat', 'use'))
);
CREATE INDEX species_traits_lookup_idx ON species_traits (trait, value);

-- Pairs of species that are easily confused (stored once, lower id first).
CREATE TABLE species_lookalikes (
  species_a  integer NOT NULL REFERENCES species (id) ON DELETE CASCADE,
  species_b  integer NOT NULL REFERENCES species (id) ON DELETE CASCADE,
  note       text,
  PRIMARY KEY (species_a, species_b),
  CONSTRAINT species_lookalikes_order_check CHECK (species_a < species_b)
);
CREATE INDEX species_lookalikes_b_idx ON species_lookalikes (species_b);
