-- ArborGIS · 010 · Publishing tree records.
--
-- A tree record reaches the public map once an expert verifies it. An administrator can now also unpublish a record
-- – take it off the Public Portal, e.g. a tree on private land or one at risk of being cut or vandalised – and publish
-- it again later. Unpublishing never changes the verification: the record stays verified, visible to staff, to the
-- person who recorded it and to the people who adopted it, and it is counted again once it is published.

ALTER TABLE trees
  ADD COLUMN publication      text        NOT NULL DEFAULT 'published',
  ADD COLUMN unpublished_at   timestamptz,
  ADD COLUMN unpublished_by   integer     REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN unpublish_reason text,
  ADD CONSTRAINT trees_publication_check CHECK (publication IN ('published', 'unpublished')),
  -- When and why only describe a record that is unpublished.
  ADD CONSTRAINT trees_unpublished_check
    CHECK ((publication = 'unpublished') = (unpublished_at IS NOT NULL)
           AND (publication = 'unpublished' OR num_nulls(unpublished_by, unpublish_reason) = 2));

CREATE INDEX trees_unpublished_idx ON trees (id) WHERE publication = 'unpublished';

COMMENT ON COLUMN trees.publication IS 'published | unpublished – a verified record is public only while published (administrators decide).';
COMMENT ON COLUMN trees.unpublish_reason IS 'Why an administrator took the record off the public map; shown to staff and to its recorder.';
