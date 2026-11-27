import { Router } from 'express';
import { ROLE_LABELS } from '../../../shared/constants.js';
import { idParam, userListQuerySchema, userUpdateSchema } from '../../../shared/schemas.js';
import type { AdminUser } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { conflict, currentUser, likePattern, notFound, requireRole } from '../utils/http.js';
import { generatePassword, hashPassword } from '../utils/security.js';
import { revokeUserSessions } from '../services/session.js';
import { Params } from '../services/tree-queries.js';

export const usersRouter = Router();

/** Active staff, used for "assign to" pickers. */
usersRouter.get('/staff', requireRole('monitor', 'expert'), async (_req, res) => {
  const items = await query(
    `SELECT id, full_name AS "fullName", role FROM users
      WHERE is_active AND role IN ('monitor', 'expert', 'admin') ORDER BY full_name`,
  );
  res.json({ items });
});

usersRouter.use(requireRole());

const USER_COLUMNS = `
  u.id, u.email, u.full_name AS "fullName", u.organization, u.role, u.is_active AS "isActive",
  CASE WHEN u.avatar_key IS NULL THEN NULL ELSE '/uploads/' || u.avatar_key END AS "avatarUrl",
  u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt",
  (SELECT count(*)::int FROM trees t WHERE t.created_by = u.id) AS "treeCount"`;

usersRouter.get('/', async (req, res) => {
  const q = userListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [`u.email NOT LIKE '%@deleted.invalid'`];
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(u.email ILIKE ${like} OR u.full_name ILIKE ${like} OR u.organization ILIKE ${like})`);
  }
  if (q.role) where.push(`u.role = ${p.add(q.role)}`);
  if (q.active !== undefined) where.push(`u.is_active = ${p.add(q.active)}`);
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM users u ${whereSql}`, p.values);
  const items = await query<AdminUser>(
    `SELECT ${USER_COLUMNS} FROM users u ${whereSql}
      ORDER BY u.created_at DESC LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  res.json({ items, total: total.n, page: q.page, pageSize: q.pageSize });
});

async function assertNotLastAdmin(userId: number): Promise<void> {
  const row = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active AND id <> $1`,
    [userId],
  );
  if (row.n === 0) throw conflict('At least one active administrator is required.');
}

usersRouter.patch('/:id', async (req, res) => {
  const actor = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = userUpdateSchema.parse(req.body);
  const target = await maybeOne<{ id: number; role: string; isActive: boolean; fullName: string }>(
    `SELECT id, role, is_active AS "isActive", full_name AS "fullName" FROM users WHERE id = $1`,
    [id],
  );
  if (!target) throw notFound('User');
  const demotingAdmin = target.role === 'admin' && input.role !== undefined && input.role !== 'admin';
  const deactivating = input.isActive === false && target.isActive;
  if (id === actor.id && (demotingAdmin || deactivating)) {
    throw conflict('You cannot remove your own administrator access or deactivate yourself.');
  }
  if ((demotingAdmin || (deactivating && target.role === 'admin')) && id !== actor.id) await assertNotLastAdmin(id);

  await tx(async (client) => {
    await query(
      `UPDATE users SET role = coalesce($2, role), is_active = coalesce($3, is_active) WHERE id = $1`,
      [id, input.role ?? null, input.isActive ?? null],
      client,
    );
    if (deactivating) await revokeUserSessions(id, undefined, client);
    const changes: string[] = [];
    if (input.role && input.role !== target.role) changes.push(`role ${target.role} → ${input.role}`);
    if (input.isActive !== undefined && input.isActive !== target.isActive) changes.push(input.isActive ? 'activated' : 'deactivated');
    await audit(client, req, {
      action: 'user.update',
      entity: 'user',
      entityId: id,
      summary: `${target.fullName}: ${changes.join(', ') || 'no change'}`,
      meta: { ...input },
    });
    if (input.role && input.role !== target.role) {
      await notify(client, [id], {
        kind: 'user.role',
        title: `Your role is now ${ROLE_LABELS[input.role]}`,
        body: 'Your access in ArborGIS was updated by an administrator.',
        link: '/account',
      });
    }
  });
  const user = await one<AdminUser>(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = $1`, [id]);
  res.json({ user });
});

usersRouter.post('/:id/reset-password', async (req, res) => {
  const actor = currentUser(req);
  const id = idParam.parse(req.params.id);
  if (id === actor.id) throw conflict('Use My account → Security to change your own password.');
  const target = await maybeOne<{ fullName: string }>('SELECT full_name AS "fullName" FROM users WHERE id = $1', [id]);
  if (!target) throw notFound('User');
  const temporaryPassword = generatePassword(16);
  const hash = await hashPassword(temporaryPassword);
  await tx(async (client) => {
    await query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, hash], client);
    await revokeUserSessions(id, undefined, client);
    await audit(client, req, {
      action: 'user.password_reset',
      entity: 'user',
      entityId: id,
      summary: `Issued a temporary password for ${target.fullName}`,
    });
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ temporaryPassword });
});
