import { Router } from 'express';
import {
  deleteAccountSchema,
  loginSchema,
  passwordChangeSchema,
  profileSchema,
  registerSchema,
} from '../../../shared/schemas.js';
import type { SessionUser } from '../../../shared/types.js';
import { maybeOne, one, pool, query, tx, type Db } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { cropFrom, removeUpload, singleImageUpload, storeSquareImage } from '../services/photos.js';
import { HttpError, badRequest, conflict, currentUser, requireAuth } from '../utils/http.js';
import { accountLoginLimiter, authLimiter, uploadLimiter } from '../middleware/rate-limit.js';
import { generatePassword, getDummyHash, hashPassword, verifyPassword } from '../utils/security.js';
import { avatarUrl, createSession, destroySession, revokeUserSessions } from '../services/session.js';

export async function loadSessionUser(id: number, db?: Db): Promise<SessionUser> {
  const { avatarKey, ...row } = await one<Omit<SessionUser, 'avatarUrl'> & { avatarKey: string | null; createdAt: Date }>(
    `SELECT id, email, full_name AS "fullName", organization, role, avatar_key AS "avatarKey", created_at AS "createdAt",
            must_change_password AS "mustChangePassword", (privacy_consent_at IS NULL) AS "needsConsent"
       FROM users WHERE id = $1`,
    [id],
    db,
  );
  return { ...row, avatarUrl: avatarUrl(avatarKey), createdAt: new Date(row.createdAt).toISOString() };
}

export const authRouter = Router();

authRouter.get('/me', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user: req.user ?? null });
});

authRouter.post('/register', authLimiter, async (req, res) => {
  const input = registerSchema.parse(req.body);
  const passwordHash = await hashPassword(input.password);
  const userId = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO users (email, password_hash, full_name, organization, privacy_consent_at)
       VALUES ($1, $2, $3, $4, now()) RETURNING id`,
      [input.email, passwordHash, input.fullName, input.organization],
      client,
    );
    await createSession(req, res, row.id, client);
    await audit(client, req, {
      action: 'auth.register',
      entity: 'user',
      entityId: row.id,
      summary: `New account registered: ${input.email}`,
      actorId: row.id,
    });
    return row.id;
  });
  res.status(201).json({ user: await loadSessionUser(userId) });
});

authRouter.post('/login', authLimiter, accountLoginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const row = await maybeOne<{ id: number; passwordHash: string; isActive: boolean }>(
    `SELECT id, password_hash AS "passwordHash", is_active AS "isActive" FROM users WHERE email = $1`,
    [input.email],
  );
  // Always run a hash comparison so response time does not reveal whether the email exists.
  const valid = await verifyPassword(input.password, row?.passwordHash ?? (await getDummyHash()));
  if (!row || !valid) throw new HttpError(401, 'Incorrect email or password.', 'BAD_CREDENTIALS');
  if (!row.isActive) throw new HttpError(403, 'This account has been deactivated. Please contact an administrator.', 'INACTIVE');

  // Prevent session fixation: drop any session that came with the request.
  if (req.sessionHash) await query('DELETE FROM sessions WHERE id = $1', [req.sessionHash]);
  await tx(async (client) => {
    await createSession(req, res, row.id, client);
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [row.id], client);
    await audit(client, req, { action: 'auth.login', entity: 'user', entityId: row.id, summary: 'Signed in', actorId: row.id });
  });
  res.json({ user: await loadSessionUser(row.id) });
});

authRouter.post('/logout', async (req, res) => {
  await destroySession(req, res);
  res.status(204).end();
});

authRouter.post('/logout-all', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const revoked = await revokeUserSessions(user.id);
  await audit(pool, req, {
    action: 'auth.logout_all',
    entity: 'user',
    entityId: user.id,
    summary: `Signed out of ${revoked} session(s)`,
    actorId: user.id,
  });
  await destroySession(req, res);
  res.status(204).end();
});

// ── Own account ──────────────────────────────────────────────────────────────
export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.patch('/', async (req, res) => {
  const user = currentUser(req);
  const input = profileSchema.parse(req.body);
  // The email is how the person signs in, so changing it needs their current password (as a password change does).
  const changingEmail = input.email !== undefined && input.email !== user.email;
  if (changingEmail) {
    const row = await one<{ passwordHash: string }>('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [user.id]);
    if (!input.currentPassword || !(await verifyPassword(input.currentPassword, row.passwordHash))) {
      throw new HttpError(400, 'Enter your current password to change your email.', 'BAD_PASSWORD', {
        currentPassword: [input.currentPassword ? 'Your current password is incorrect.' : 'Enter your current password to change your email.'],
      });
    }
  }
  await tx(async (client) => {
    await query(
      'UPDATE users SET full_name = $2, organization = $3, email = coalesce($4, email) WHERE id = $1',
      [user.id, input.fullName, input.organization, changingEmail ? input.email : null],
      client,
    );
    await audit(client, req, {
      action: 'account.update',
      entity: 'user',
      entityId: user.id,
      summary: changingEmail ? `Updated profile and changed the sign-in email to ${input.email}` : 'Updated profile',
    });
  });
  res.json({ user: await loadSessionUser(user.id) });
});

/**
 * Profile photo: the original image plus the square the person chose in the cropper. The server cuts that square
 * from the full-resolution original and stores a 640 px WebP (shown as a circle).
 */
accountRouter.post('/avatar', uploadLimiter, singleImageUpload, async (req, res) => {
  const user = currentUser(req);
  if (!req.file) throw badRequest('Choose an image to upload.');
  const key = await storeSquareImage(req.file.buffer, 640, cropFrom(req.body));
  const previous = await tx(async (client) => {
    const old = await one<{ avatarKey: string | null }>('SELECT avatar_key AS "avatarKey" FROM users WHERE id = $1 FOR UPDATE', [user.id], client);
    await query('UPDATE users SET avatar_key = $2 WHERE id = $1', [user.id, key], client);
    await audit(client, req, { action: 'account.avatar', entity: 'user', entityId: user.id, summary: 'Changed profile photo' });
    return old.avatarKey;
  }).catch(async (err: unknown) => {
    await removeUpload(key); // no orphaned file when the database update fails
    throw err;
  });
  await removeUpload(previous);
  res.json({ user: await loadSessionUser(user.id) });
});

accountRouter.delete('/avatar', async (req, res) => {
  const user = currentUser(req);
  const previous = await tx(async (client) => {
    const old = await one<{ avatarKey: string | null }>('SELECT avatar_key AS "avatarKey" FROM users WHERE id = $1 FOR UPDATE', [user.id], client);
    if (old.avatarKey) {
      await query('UPDATE users SET avatar_key = NULL WHERE id = $1', [user.id], client);
      await audit(client, req, { action: 'account.avatar', entity: 'user', entityId: user.id, summary: 'Removed profile photo' });
    }
    return old.avatarKey;
  });
  await removeUpload(previous);
  res.json({ user: await loadSessionUser(user.id) });
});

accountRouter.post('/password', async (req, res) => {
  const user = currentUser(req);
  const input = passwordChangeSchema.parse(req.body);
  const row = await one<{ passwordHash: string }>('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(input.currentPassword, row.passwordHash))) {
    throw new HttpError(400, 'Your current password is incorrect.', 'BAD_PASSWORD', {
      currentPassword: ['Your current password is incorrect.'],
    });
  }
  if (user.needsConsent && input.consent !== true) {
    throw badRequest('Please accept the privacy notice to continue.', { consent: ['Please accept the privacy notice to continue'] });
  }
  const hash = await hashPassword(input.newPassword);
  const revoked = await tx(async (client) => {
    // Also ends a first sign-in: the temporary password is gone, and the person's own consent is recorded.
    await query(
      `UPDATE users SET password_hash = $2, must_change_password = false,
              privacy_consent_at = coalesce(privacy_consent_at, CASE WHEN $3 THEN now() END)
        WHERE id = $1`,
      [user.id, hash, input.consent === true],
      client,
    );
    const n = await revokeUserSessions(user.id, req.sessionHash, client);
    await audit(client, req, {
      action: 'account.password',
      entity: 'user',
      entityId: user.id,
      summary: user.mustChangePassword
        ? `Replaced the temporary password${user.needsConsent ? ' and accepted the privacy notice' : ''}`
        : `Changed password and signed out ${n} other session(s)`,
    });
    return n;
  });
  res.json({ ok: true, otherSessionsRevoked: revoked, user: await loadSessionUser(user.id) });
});

/** Deletes the account by anonymising it: contributions stay (unattributed), personal data is removed. */
accountRouter.delete('/', async (req, res) => {
  const user = currentUser(req);
  const input = deleteAccountSchema.parse(req.body);
  const row = await one<{ passwordHash: string }>('SELECT password_hash AS "passwordHash" FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(input.password, row.passwordHash))) {
    throw new HttpError(400, 'Incorrect password.', 'BAD_PASSWORD', { password: ['Incorrect password.'] });
  }
  if (user.role === 'admin') {
    const admins = await one<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active`);
    if (admins.n <= 1) throw conflict('You are the only administrator. Promote another administrator before deleting your account.');
  }
  const unusable = await hashPassword(generatePassword(24));
  const avatarKey = await tx(async (client) => {
    const old = await one<{ avatarKey: string | null }>('SELECT avatar_key AS "avatarKey" FROM users WHERE id = $1', [user.id], client);
    await query(
      `UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', full_name = 'Deleted user', organization = NULL,
              avatar_key = NULL, password_hash = $2, role = 'contributor', is_active = false WHERE id = $1`,
      [user.id, unusable],
      client,
    );
    await query('DELETE FROM notifications WHERE user_id = $1', [user.id], client);
    await query('DELETE FROM tree_adoptions WHERE user_id = $1', [user.id], client);
    await query(
      `DELETE FROM event_registrations r USING events e WHERE r.event_id = e.id AND r.user_id = $1 AND e.starts_at > now()`,
      [user.id],
      client,
    );
    await query(`UPDATE incidents SET hide_identity = true WHERE reporter_id = $1`, [user.id], client);
    await revokeUserSessions(user.id, undefined, client);
    await audit(client, req, { action: 'account.delete', entity: 'user', entityId: user.id, summary: 'Account deleted and anonymised' });
    return old.avatarKey;
  });
  await removeUpload(avatarKey);
  await destroySession(req, res);
  res.status(204).end();
});
