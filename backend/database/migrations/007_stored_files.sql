-- ArborGIS · 007 · Uploaded images in the database.
--
-- With UPLOAD_STORAGE=database the API keeps uploaded photos, profile photos and the logo in this table instead of
-- the uploads folder – for hosts whose disk is wiped on every restart or deploy (for example Render's free plan).
-- With the default UPLOAD_STORAGE=disk the table stays empty. Either way the images are served at /uploads/<key>.

CREATE TABLE stored_files (
  key           text        PRIMARY KEY CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.(webp|jpe?g|png)$'),
  content_type  text        NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg', 'image/png')),
  bytes         integer     NOT NULL CHECK (bytes >= 0),
  data          bytea       NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- The images are already compressed (WebP), so they are stored as they are instead of being compressed again.
ALTER TABLE stored_files ALTER COLUMN data SET STORAGE EXTERNAL;

COMMENT ON TABLE stored_files IS 'Uploaded images when UPLOAD_STORAGE=database, served at /uploads/<key>. Empty with disk storage.';
