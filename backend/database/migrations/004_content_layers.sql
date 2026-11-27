-- ArborGIS · 004 · Education articles and GIS map layers (imported GeoJSON).

CREATE TABLE articles (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug          text        NOT NULL,
  title         text        NOT NULL,
  summary       text        NOT NULL,
  body          text        NOT NULL,
  category      text        NOT NULL,
  is_published  boolean     NOT NULL DEFAULT false,
  published_at  timestamptz,
  author_id     integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT articles_slug_key       UNIQUE (slug),
  CONSTRAINT articles_slug_check     CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT articles_category_check CHECK (category IN ('guide', 'law', 'species', 'conservation', 'news')),
  CONSTRAINT articles_published_check CHECK (NOT is_published OR published_at IS NOT NULL)
);
COMMENT ON COLUMN articles.body IS 'Markdown. Rendered with raw HTML disabled.';
CREATE TRIGGER articles_set_updated_at BEFORE UPDATE ON articles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX articles_published_idx ON articles (published_at DESC) WHERE is_published;

CREATE TABLE map_layers (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             text        NOT NULL,
  description      text,
  category         text        NOT NULL,
  color            text        NOT NULL DEFAULT '#2a78d6',
  is_public        boolean     NOT NULL DEFAULT true,
  show_by_default  boolean     NOT NULL DEFAULT false,
  name_property    text,
  source           text,
  feature_count    integer     NOT NULL DEFAULT 0,
  extent           box,
  created_by       integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT map_layers_name_key       UNIQUE (name),
  CONSTRAINT map_layers_category_check CHECK (category IN ('boundary', 'protected_area', 'forest_cover', 'hydrology', 'other')),
  CONSTRAINT map_layers_color_check    CHECK (color ~ '^#[0-9a-f]{6}$')
);
CREATE TRIGGER map_layers_set_updated_at BEFORE UPDATE ON map_layers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE layer_features (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  layer_id    integer NOT NULL REFERENCES map_layers (id) ON DELETE CASCADE,
  name        text,
  properties  jsonb   NOT NULL DEFAULT '{}'::jsonb,
  geometry    jsonb   NOT NULL,
  bbox        box     NOT NULL
);
COMMENT ON COLUMN layer_features.geometry IS 'GeoJSON geometry (WGS84) as uploaded, used for display.';
CREATE INDEX layer_features_layer_idx ON layer_features (layer_id);
CREATE INDEX layer_features_bbox_gist ON layer_features USING gist (bbox);

-- Polygon rings of each feature as native polygons: the spatial index used for point-in-area queries
-- (choropleths, "which area is this tree in"). Holes are matched to their outer ring by part.
CREATE TABLE layer_feature_rings (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  feature_id  integer NOT NULL REFERENCES layer_features (id) ON DELETE CASCADE,
  part        integer NOT NULL,
  is_hole     boolean NOT NULL,
  ring        polygon NOT NULL,
  bbox        box     NOT NULL
);
CREATE INDEX layer_feature_rings_feature_idx ON layer_feature_rings (feature_id);
CREATE INDEX layer_feature_rings_bbox_gist   ON layer_feature_rings USING gist (bbox);
