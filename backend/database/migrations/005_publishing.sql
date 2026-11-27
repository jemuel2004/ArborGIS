-- ArborGIS · 005 · Publishing workflow for public content.
--
-- Species, articles (incl. announcements), events, planting sites and map layers move through
--   draft → published → unpublished (and back).
-- Only rows with status = 'published' appear on the Public Portal. New rows start as drafts; administrators
-- publish them from the Admin Panel. Everything that existed before this migration was already public, so it is
-- marked published here and nothing disappears from the public site.

-- ── Species ──────────────────────────────────────────────────────────────────
ALTER TABLE species
  ADD COLUMN status        text        NOT NULL DEFAULT 'draft',
  ADD COLUMN published_at  timestamptz,
  ADD COLUMN published_by  integer     REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT species_status_check CHECK (status IN ('draft', 'published', 'unpublished'));
UPDATE species SET status = 'published', published_at = created_at;
COMMENT ON COLUMN species.status IS 'draft | published | unpublished – only published species are shown on the Public Portal.';
CREATE INDEX species_status_idx ON species (status);

-- ── Events ───────────────────────────────────────────────────────────────────
ALTER TABLE events
  ADD COLUMN status        text        NOT NULL DEFAULT 'draft',
  ADD COLUMN published_at  timestamptz,
  ADD COLUMN published_by  integer     REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT events_status_check CHECK (status IN ('draft', 'published', 'unpublished'));
UPDATE events SET status = 'published', published_at = created_at;
COMMENT ON COLUMN events.status IS 'draft | published | unpublished – people can only see and register for published events.';
CREATE INDEX events_published_idx ON events (starts_at) WHERE status = 'published';

-- ── Planting sites ───────────────────────────────────────────────────────────
ALTER TABLE planting_sites
  ADD COLUMN status        text        NOT NULL DEFAULT 'draft',
  ADD COLUMN published_at  timestamptz,
  ADD COLUMN published_by  integer     REFERENCES users (id) ON DELETE SET NULL,
  ADD CONSTRAINT planting_sites_status_check CHECK (status IN ('draft', 'published', 'unpublished'));
UPDATE planting_sites SET status = 'published', published_at = created_at;
COMMENT ON COLUMN planting_sites.status IS 'draft | published | unpublished – only published sites are shown on the Public Portal.';

-- ── Articles (one status column replaces is_published; adds the announcement category) ──
ALTER TABLE articles
  ADD COLUMN status        text        NOT NULL DEFAULT 'draft',
  ADD COLUMN published_by  integer     REFERENCES users (id) ON DELETE SET NULL;
UPDATE articles SET status = CASE WHEN is_published THEN 'published' ELSE 'draft' END;
ALTER TABLE articles DROP CONSTRAINT articles_published_check;
DROP INDEX articles_published_idx;
ALTER TABLE articles DROP COLUMN is_published;
ALTER TABLE articles
  ADD CONSTRAINT articles_status_check CHECK (status IN ('draft', 'published', 'unpublished')),
  DROP CONSTRAINT articles_category_check,
  ADD CONSTRAINT articles_category_check CHECK (category IN ('announcement', 'news', 'guide', 'law', 'species', 'conservation'));
COMMENT ON COLUMN articles.status IS 'draft | published | unpublished – only published articles and announcements are public.';
CREATE INDEX articles_published_idx ON articles (published_at DESC) WHERE status = 'published';

-- ── Map layers (one status column replaces is_public) ───────────────────────
ALTER TABLE map_layers
  ADD COLUMN status        text        NOT NULL DEFAULT 'draft',
  ADD COLUMN published_at  timestamptz,
  ADD COLUMN published_by  integer     REFERENCES users (id) ON DELETE SET NULL;
UPDATE map_layers
   SET status = CASE WHEN is_public THEN 'published' ELSE 'unpublished' END,
       published_at = CASE WHEN is_public THEN created_at END;
ALTER TABLE map_layers DROP COLUMN is_public;
ALTER TABLE map_layers ADD CONSTRAINT map_layers_status_check CHECK (status IN ('draft', 'published', 'unpublished'));
COMMENT ON COLUMN map_layers.status IS 'draft | published | unpublished – only published layers are offered on the public map.';
