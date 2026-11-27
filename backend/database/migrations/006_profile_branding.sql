-- ArborGIS · 006 · Profile photos and system branding.
--
-- Every account can have a profile photo (a square WebP in the uploads folder, shown as a circle).
-- Administrators can replace the system logo shown on the Public Portal and in the Admin Panel; it is stored
-- in app_settings so later system-wide settings can live in the same table.

ALTER TABLE users ADD COLUMN avatar_key text;
ALTER TABLE users ADD CONSTRAINT users_avatar_key_check CHECK (avatar_key IS NULL OR avatar_key ~ '^[0-9a-f-]{36}\.webp$');
COMMENT ON COLUMN users.avatar_key IS 'Profile photo file in the uploads folder (square WebP), or NULL for initials.';

CREATE TABLE app_settings (
  key         text        PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{1,62}$'),
  value       jsonb       NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  integer     REFERENCES users (id) ON DELETE SET NULL
);
COMMENT ON TABLE app_settings IS 'System-wide settings changed in Admin Panel → Settings (for example branding.logo).';
COMMENT ON COLUMN app_settings.value IS 'JSON value; branding.logo = {"key": "<file>.webp"}.';
