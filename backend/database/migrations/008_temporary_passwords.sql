-- ArborGIS · 008 · Accounts added by an administrator, and temporary passwords.
--
-- When an administrator adds an account or resets a password, the person receives a temporary password. At the next
-- sign-in they must choose their own password – and, for an account an administrator added, give their own consent to
-- the privacy notice (RA 10173): nobody can consent on their behalf. Until then the API answers only that step (and
-- signing out).

ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN users.must_change_password IS 'Signed in with a temporary password from an administrator: must choose a new password first.';

ALTER TABLE users ALTER COLUMN privacy_consent_at DROP NOT NULL;
COMMENT ON COLUMN users.privacy_consent_at IS 'When the person accepted the privacy notice; NULL for an account an administrator added, until its first sign-in.';
