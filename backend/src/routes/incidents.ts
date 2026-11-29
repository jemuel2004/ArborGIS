import { Router } from 'express';
import type { Request } from 'express';
import { INCIDENT_SEVERITIES, INCIDENT_STATUSES, INCIDENT_STATUS_LABELS, INCIDENT_TYPE_LABELS } from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import { idParam, incidentCreateSchema, incidentListQuerySchema, incidentUpdateSchema } from '../../../shared/schemas.js';
import type { IncidentDetail, IncidentSummary, SessionUser } from '../../../shared/types.js';
import { maybeOne, one, pool, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { badRequest, conflict, currentUser, notFound, parseJsonField, requireAuth, requirePermission } from '../utils/http.js';
import { uploadLimiter } from '../middleware/rate-limit.js';
import { PHOTO_JSON, insertPhotos, photoKeysFor, photoUpload, removeStoredImages, withStoredImages } from '../services/photos.js';
import { Params } from '../services/tree-queries.js';

export const incidentsRouter = Router();
incidentsRouter.use(requireAuth);

/** The reporter's name is hidden from everyone except administrators when they asked to stay anonymous. */
const incidentColumns = (viewer: SessionUser, p: Params) => {
  const canSeeHidden = can(viewer.role, 'incidents.reporter') ? 'true' : `i.reporter_id = ${p.add(viewer.id)}`;
  return `
    i.id, i.type, i.severity, i.status, i.description, i.latitude, i.longitude, i.occurred_on AS "occurredOn",
    i.created_at AS "createdAt", i.updated_at AS "updatedAt",
    CASE WHEN t.id IS NULL THEN NULL ELSE json_build_object('id', t.id, 'code', t.code) END AS tree,
    CASE WHEN ru.id IS NULL OR (i.hide_identity AND NOT (${canSeeHidden})) THEN NULL
         ELSE json_build_object('id', ru.id, 'fullName', ru.full_name) END AS reporter,
    CASE WHEN au.id IS NULL THEN NULL ELSE json_build_object('id', au.id, 'fullName', au.full_name) END AS "assignedTo"`;
};
const INCIDENT_FROM = `
  FROM incidents i
  LEFT JOIN trees t ON t.id = i.tree_id
  LEFT JOIN users ru ON ru.id = i.reporter_id
  LEFT JOIN users au ON au.id = i.assigned_to`;

incidentsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const q = incidentListQuerySchema.parse(req.query);
  const p = new Params();
  const where: string[] = [];
  if (!can(user.role, 'incidents.view') || q.mine) where.push(`i.reporter_id = ${p.add(user.id)}`);
  if (q.assignedToMe) where.push(`i.assigned_to = ${p.add(user.id)}`);
  if (q.status === 'open') where.push(`i.status IN ('submitted', 'verified', 'in_progress')`);
  else if (q.status) where.push(`i.status = ${p.add(q.status)}`);
  if (q.type) where.push(`i.type = ${p.add(q.type)}`);
  if (q.severity) where.push(`i.severity = ${p.add(q.severity)}`);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // The count gets only the filter's parameters: PostgreSQL refuses a parameter the statement does not use.
  const total = await one<{ n: number }>(`SELECT count(*)::int AS n FROM incidents i ${whereSql}`, [...p.values]);
  // The columns may add a parameter of their own (who sees an anonymous reporter), so they come after the count.
  const cols = incidentColumns(user, p);
  const items = await query<IncidentSummary>(
    `SELECT ${cols} ${INCIDENT_FROM} ${whereSql}
      ORDER BY (i.status IN ('submitted', 'verified', 'in_progress')) DESC,
               array_position(ARRAY['critical', 'high', 'medium', 'low'], i.severity), i.created_at DESC
      LIMIT ${p.add(q.pageSize)} OFFSET ${p.add((q.page - 1) * q.pageSize)}`,
    p.values,
  );
  res.json({ items, total: total.n, page: q.page, pageSize: q.pageSize });
});

/** Compact points for the staff map layer: [id, lat, lng, severityIndex, open]. */
incidentsRouter.get('/points', requirePermission('incidents.view'), async (_req, res) => {
  const rows = await pool.query({
    text: `SELECT id, latitude, longitude, array_position($1::text[], severity) - 1,
                  (status IN ('submitted', 'verified', 'in_progress'))::int
             FROM incidents WHERE status <> 'rejected' ORDER BY id`,
    values: [INCIDENT_SEVERITIES],
    rowMode: 'array',
  });
  res.json({ points: rows.rows });
});

async function loadIncident(id: number, viewer: SessionUser): Promise<IncidentDetail> {
  const p = new Params();
  const cols = incidentColumns(viewer, p);
  const row = await maybeOne<IncidentDetail & { reporterId: number | null }>(
    `SELECT ${cols}, i.hide_identity AS "hideIdentity", i.resolved_at AS "resolvedAt", i.reporter_id AS "reporterId",
            coalesce((SELECT json_agg(${PHOTO_JSON('p')} ORDER BY p.id) FROM photos p WHERE p.incident_id = i.id), '[]') AS photos,
            coalesce((SELECT json_agg(json_build_object('id', u.id, 'status', u.status, 'note', u.note, 'createdAt', u.created_at,
                        'author', CASE WHEN au2.id IS NULL THEN NULL ELSE json_build_object('id', au2.id, 'fullName', au2.full_name) END)
                        ORDER BY u.created_at, u.id)
                        FROM incident_updates u LEFT JOIN users au2 ON au2.id = u.author_id WHERE u.incident_id = i.id), '[]') AS updates
       ${INCIDENT_FROM} WHERE i.id = ${p.add(id)}`,
    p.values,
  );
  if (!row) throw notFound('Incident');
  if (!can(viewer.role, 'incidents.view') && row.reporterId !== viewer.id) throw notFound('Incident');
  const { reporterId: _reporterId, ...incident } = row;
  // Anonymous reporters: hide the author of the initial "submitted" entry as well.
  if (incident.hideIdentity && !can(viewer.role, 'incidents.reporter') && row.reporterId !== viewer.id) {
    incident.updates = incident.updates.map((u) => (u.status === 'submitted' ? { ...u, author: null } : u));
  }
  return { ...incident, canManage: can(viewer.role, 'incidents.manage') };
}

incidentsRouter.get('/:id', async (req, res) => {
  res.json({ incident: await loadIncident(idParam.parse(req.params.id), currentUser(req)) });
});

incidentsRouter.post('/', uploadLimiter, photoUpload, async (req: Request, res) => {
  const user = currentUser(req);
  const input = incidentCreateSchema.parse(parseJsonField((req.body as { data?: unknown } | undefined)?.data));
  if (input.clientId) {
    const existing = await maybeOne<{ id: number }>('SELECT id FROM incidents WHERE client_ref = $1 AND reporter_id = $2', [input.clientId, user.id]);
    if (existing) return void res.status(200).json({ id: existing.id, duplicate: true });
  }
  let treeId: number | null = null;
  if (input.treeCode) {
    const tree = await maybeOne<{ id: number }>('SELECT id FROM trees WHERE code = $1', [input.treeCode]);
    if (!tree) throw badRequest(`No tree with code ${input.treeCode} exists.`, { treeCode: ['Unknown tree code'] });
    treeId = tree.id;
  }
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const id = await withStoredImages(files, (images) =>
    tx(async (client) => {
      const row = await one<{ id: number }>(
        `INSERT INTO incidents (type, severity, description, latitude, longitude, occurred_on, tree_id, reporter_id, hide_identity, client_ref)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [input.type, input.severity, input.description, input.latitude, input.longitude, input.occurredOn, treeId, user.id, input.hideIdentity, input.clientId ?? null],
        client,
      );
      await query(`INSERT INTO incident_updates (incident_id, status, author_id) VALUES ($1, 'submitted', $2)`, [row.id, user.id], client);
      await insertPhotos(client, images, { incidentId: row.id }, input.photoParts, user.id);
      const staff = await query<{ id: number }>(`SELECT id FROM users WHERE is_active AND role IN ('monitor', 'admin')`, [], client);
      await notify(
        client,
        staff.map((s) => s.id),
        {
          kind: 'incident.new',
          title: `New incident: ${INCIDENT_TYPE_LABELS[input.type]} (${input.severity})`,
          body: input.description.slice(0, 140),
          link: `/admin/incidents/${row.id}`,
        },
        user.id,
      );
      await audit(client, req, { action: 'incident.create', entity: 'incident', entityId: row.id, summary: `Reported ${INCIDENT_TYPE_LABELS[input.type]}` });
      return row.id;
    }),
  );
  res.status(201).json({ id, duplicate: false });
});

incidentsRouter.patch('/:id', requirePermission('incidents.manage'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = incidentUpdateSchema.parse(req.body);
  if (!(INCIDENT_STATUSES as readonly string[]).includes(input.status)) throw badRequest('Unknown status');
  await tx(async (client) => {
    const current = await maybeOne<{ status: string; reporterId: number | null; assignedTo: number | null }>(
      `SELECT status, reporter_id AS "reporterId", assigned_to AS "assignedTo" FROM incidents WHERE id = $1 FOR UPDATE`,
      [id],
      client,
    );
    if (!current) throw notFound('Incident');
    if (input.assignedTo) {
      const assignee = await maybeOne(`SELECT 1 FROM users WHERE id = $1 AND is_active AND role IN ('monitor', 'expert', 'admin')`, [input.assignedTo], client);
      if (!assignee) throw badRequest('Incidents can only be assigned to active staff members.');
    }
    const statusChanged = input.status !== current.status;
    const assigneeChanged = input.assignedTo !== current.assignedTo;
    if (!statusChanged && !assigneeChanged && !input.note) throw conflict('Nothing changed.');
    await query(
      `UPDATE incidents SET status = $2, assigned_to = $3,
              resolved_at = CASE WHEN $2 = 'resolved' THEN coalesce(resolved_at, now()) ELSE NULL END
        WHERE id = $1`,
      [id, input.status, input.assignedTo],
      client,
    );
    await query(`INSERT INTO incident_updates (incident_id, status, note, author_id) VALUES ($1, $2, $3, $4)`, [id, input.status, input.note, user.id], client);
    if (statusChanged || input.note) {
      await notify(
        client,
        [current.reporterId],
        { kind: 'incident.update', title: `Your report is now: ${INCIDENT_STATUS_LABELS[input.status]}`, body: input.note, link: `/account/reports/${id}` },
        user.id,
      );
    }
    if (assigneeChanged && input.assignedTo) {
      await notify(client, [input.assignedTo], { kind: 'incident.assigned', title: 'An incident was assigned to you', link: `/admin/incidents/${id}` }, user.id);
    }
    await audit(client, req, {
      action: 'incident.update',
      entity: 'incident',
      entityId: id,
      summary: `Incident #${id}: ${current.status} → ${input.status}${assigneeChanged ? ' (reassigned)' : ''}`,
    });
  });
  res.json({ incident: await loadIncident(id, user) });
});

incidentsRouter.delete('/:id', requirePermission('records.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  const files = await tx(async (client) => {
    const keys = await photoKeysFor(client, 'incident_id = $1', [id]);
    const row = await maybeOne('DELETE FROM incidents WHERE id = $1 RETURNING id', [id], client);
    if (!row) throw notFound('Incident');
    await audit(client, req, { action: 'incident.delete', entity: 'incident', entityId: id, summary: `Deleted incident #${id}` });
    return keys;
  });
  await removeStoredImages(files);
  res.status(204).end();
});
