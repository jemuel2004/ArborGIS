-- ArborGIS · 009 · Cover images for articles and announcements.
--
-- An optional picture at the top of an article and on its card in the news lists. It is stored like the other photos
-- (re-encoded as WebP with all metadata removed – see backend/src/services/photos.ts): a large copy for the article
-- and a small one for the cards. A picture made by someone else carries its credit (author and licence) and, when it
-- has one, the page it came from, e.g. its Wikimedia Commons page.

ALTER TABLE articles
  ADD COLUMN cover_key        text,
  ADD COLUMN cover_thumb_key  text,
  ADD COLUMN cover_width      integer,
  ADD COLUMN cover_height     integer,
  ADD COLUMN cover_alt        text,
  ADD COLUMN cover_credit     text,
  ADD COLUMN cover_source_url text,
  -- The stored files and their size come together, and the details only describe a picture that exists.
  ADD CONSTRAINT articles_cover_files_check
    CHECK (num_nulls(cover_key, cover_thumb_key, cover_width, cover_height) IN (0, 4)),
  ADD CONSTRAINT articles_cover_details_check
    CHECK (cover_key IS NOT NULL OR num_nulls(cover_alt, cover_credit, cover_source_url) = 3),
  ADD CONSTRAINT articles_cover_size_check CHECK (cover_width > 0 AND cover_height > 0),
  ADD CONSTRAINT articles_cover_source_check CHECK (cover_source_url ~ '^https?://');

COMMENT ON COLUMN articles.cover_key IS 'Stored file of the cover picture (WebP, at most 1600 px), or NULL for none.';
COMMENT ON COLUMN articles.cover_thumb_key IS 'Smaller copy of the cover picture for the news cards (at most 480 px).';
COMMENT ON COLUMN articles.cover_alt IS 'What the picture shows, for people who cannot see it.';
COMMENT ON COLUMN articles.cover_credit IS 'Who made the picture and under which licence, e.g. "Photo: Name, CC BY-SA 4.0".';
COMMENT ON COLUMN articles.cover_source_url IS 'Page the picture came from (e.g. its Wikimedia Commons page), linked from the credit.';
