import { Router } from 'express';
import { z } from 'zod';
import { type PublishStatus } from '../../../shared/constants.js';
import { can } from '../../../shared/permissions.js';
import { attendanceSchema, contentStatusParam, eventInputSchema, idParam, qp } from '../../../shared/schemas.js';
import type { CertificateDTO, EventDetail, EventSummary, SessionUser } from '../../../shared/types.js';
import { maybeOne, one, query, tx } from '../db/pool.js';
import { audit, notify } from '../services/audit.js';
import { assertEditable, canView, statusFilter, statusHandler } from '../services/publishing.js';
import { Params } from '../services/tree-queries.js';
import { badRequest, conflict, currentUser, forbidden, notFound, requireAuth, requirePermission } from '../utils/http.js';

export const eventsRouter = Router();

const eventColumns = (p: Params, viewer: SessionUser | undefined) => `
  e.id, e.title, e.description, e.starts_at AS "startsAt", e.ends_at AS "endsAt", e.location_name AS "locationName",
  e.latitude, e.longitude, e.capacity, e.is_cancelled AS "isCancelled", (e.ends_at < now()) AS "hasEnded",
  e.status, e.published_at AS "publishedAt",
  CASE WHEN ps.id IS NULL THEN NULL ELSE json_build_object('id', ps.id, 'name', ps.name) END AS site,
  CASE WHEN o.id IS NULL THEN NULL ELSE json_build_object('id', o.id, 'fullName', o.full_name) END AS organizer,
  (SELECT count(*)::int FROM event_registrations r WHERE r.event_id = e.id) AS registered,
  (SELECT coalesce(sum(b.quantity), 0)::int FROM planting_batches b WHERE b.event_id = e.id) AS "treesPlanted",
  (SELECT json_build_object('registeredAt', r.registered_at, 'attended', r.attended)
     FROM event_registrations r WHERE r.event_id = e.id AND r.user_id = ${p.add(viewer?.id ?? null)}::int) AS "myRegistration"`;
const EVENT_FROM = `FROM events e LEFT JOIN planting_sites ps ON ps.id = e.site_id LEFT JOIN users o ON o.id = e.organizer_id`;

eventsRouter.get('/', async (req, res) => {
  const { scope, status } = z
    .object({ scope: qp(z.enum(['upcoming', 'past', 'mine', 'all']).default('upcoming')), status: contentStatusParam })
    .parse(req.query);
  const p = new Params();
  const cols = eventColumns(p, req.user);
  const where: string[] = [];
  if (scope === 'mine') {
    // Events I registered for stay listed for me even if they are later taken off the public portal.
    where.push(`EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = e.id AND r.user_id = ${p.add(req.user?.id ?? 0)}::int)`);
  } else {
    where.push(statusFilter('e.status', 'events', req.user, status, p));
    if (scope === 'upcoming') where.push('e.ends_at >= now()');
    if (scope === 'past') where.push('e.ends_at < now()');
  }
  const order = scope === 'past' ? 'e.starts_at DESC' : 'e.starts_at ASC';
  const items = await query<EventSummary>(`SELECT ${cols} ${EVENT_FROM} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 200`, p.values);
  res.json({ items });
});

async function loadEvent(id: number, viewer: SessionUser | undefined): Promise<EventDetail> {
  const p = new Params();
  const cols = eventColumns(p, viewer);
  const event = await maybeOne<EventSummary & { organizerId: number | null }>(
    `SELECT ${cols}, e.organizer_id AS "organizerId" ${EVENT_FROM} WHERE e.id = ${p.add(id)}`,
    p.values,
  );
  if (!event) throw notFound('Event');
  // Unpublished events stay visible to staff (preview), their organizer and people already registered.
  const visible = canView(event.status, 'events', viewer) || (!!viewer && event.organizerId === viewer.id) || event.myRegistration !== null;
  if (!visible) throw notFound('Event');
  const canManage = !!viewer && (can(viewer.role, 'events.manage') || event.organizerId === viewer.id);
  const participants = canManage
    ? await query<NonNullable<EventDetail['participants']>[number]>(
        `SELECT json_build_object('id', u.id, 'fullName', u.full_name, 'email', u.email, 'organization', u.organization) AS user,
                r.registered_at AS "registeredAt", r.attended
           FROM event_registrations r JOIN users u ON u.id = r.user_id
          WHERE r.event_id = $1 ORDER BY u.full_name`,
        [id],
      )
    : null;
  const batches = await query<EventDetail['batches'][number]>(
    `SELECT b.id, b.quantity,
            json_build_object('id', s.id, 'commonName', s.common_name, 'scientificName', s.scientific_name, 'isThreatened', s.is_threatened) AS species,
            json_build_object('id', ps.id, 'name', ps.name) AS site
       FROM planting_batches b JOIN species s ON s.id = b.species_id JOIN planting_sites ps ON ps.id = b.site_id
      WHERE b.event_id = $1 ORDER BY b.id`,
    [id],
  );
  const { organizerId: _organizerId, ...rest } = event;
  return { ...rest, canManage, participants, batches };
}

eventsRouter.get('/:id', async (req, res) => {
  res.json({ event: await loadEvent(idParam.parse(req.params.id), req.user) });
});

async function assertCanManage(id: number, user: SessionUser): Promise<{ title: string; status: PublishStatus }> {
  const ev = await maybeOne<{ title: string; organizerId: number | null; status: PublishStatus }>(
    'SELECT title, organizer_id AS "organizerId", status FROM events WHERE id = $1',
    [id],
  );
  if (!ev) throw notFound('Event');
  const allowed = can(user.role, 'events.manage') || ev.organizerId === user.id;
  if (!allowed) throw forbidden('Only the organizer or field staff can manage this event.');
  return ev;
}

eventsRouter.post('/', requirePermission('events.edit'), async (req, res) => {
  const user = currentUser(req);
  const input = eventInputSchema.parse(req.body);
  if (input.siteId && !(await maybeOne('SELECT 1 FROM planting_sites WHERE id = $1', [input.siteId]))) throw badRequest('Unknown planting site.');
  const id = await tx(async (client) => {
    const row = await one<{ id: number }>(
      `INSERT INTO events (title, description, starts_at, ends_at, location_name, latitude, longitude, site_id, capacity, organizer_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [input.title, input.description, input.startsAt, input.endsAt, input.locationName, input.latitude, input.longitude, input.siteId, input.capacity, user.id],
      client,
    );
    await audit(client, req, { action: 'event.create', entity: 'event', entityId: row.id, summary: `Created event "${input.title}"` });
    return row.id;
  });
  res.status(201).json({ event: await loadEvent(id, user) });
});

eventsRouter.put('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  assertEditable((await assertCanManage(id, user)).status, user);
  const input = eventInputSchema.parse(req.body);
  await tx(async (client) => {
    const registered = await one<{ n: number }>('SELECT count(*)::int AS n FROM event_registrations WHERE event_id = $1', [id], client);
    if (input.capacity != null && input.capacity < registered.n) {
      throw badRequest(`Capacity cannot be lower than the ${registered.n} people already registered.`, { capacity: [`At least ${registered.n}`] });
    }
    await query(
      `UPDATE events SET title = $2, description = $3, starts_at = $4, ends_at = $5, location_name = $6, latitude = $7,
              longitude = $8, site_id = $9, capacity = $10 WHERE id = $1`,
      [id, input.title, input.description, input.startsAt, input.endsAt, input.locationName, input.latitude, input.longitude, input.siteId, input.capacity],
      client,
    );
    await audit(client, req, { action: 'event.update', entity: 'event', entityId: id, summary: `Updated event "${input.title}"` });
  });
  res.json({ event: await loadEvent(id, user) });
});

eventsRouter.post('/:id/cancel', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const ev = await assertCanManage(id, user);
  await tx(async (client) => {
    const row = await maybeOne('UPDATE events SET is_cancelled = true WHERE id = $1 AND NOT is_cancelled AND ends_at > now() RETURNING id', [id], client);
    if (!row) throw conflict('This event has already ended or was cancelled.');
    const regs = await query<{ userId: number }>('SELECT user_id AS "userId" FROM event_registrations WHERE event_id = $1', [id], client);
    await notify(client, regs.map((r) => r.userId), { kind: 'event.cancelled', title: `Cancelled: ${ev.title}`, body: 'The organizer cancelled this event.', link: `/events/${id}` }, user.id);
    await audit(client, req, { action: 'event.cancel', entity: 'event', entityId: id, summary: `Cancelled event "${ev.title}"` });
  });
  res.json({ event: await loadEvent(id, user) });
});

eventsRouter.patch('/:id/status', requirePermission('content.publish'), statusHandler('events'));

eventsRouter.delete('/:id', requirePermission('content.delete'), async (req, res) => {
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const row = await maybeOne<{ title: string }>('DELETE FROM events WHERE id = $1 RETURNING title', [id], client);
    if (!row) throw notFound('Event');
    await audit(client, req, { action: 'event.delete', entity: 'event', entityId: id, summary: `Deleted event "${row.title}"` });
  });
  res.status(204).end();
});

eventsRouter.post('/:id/register', requirePermission('events.join'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const ev = await maybeOne<{ capacity: number | null; isCancelled: boolean; ended: boolean; title: string }>(
      `SELECT capacity, is_cancelled AS "isCancelled", ends_at < now() AS ended, title FROM events
        WHERE id = $1 AND status = 'published' FOR UPDATE`,
      [id],
      client,
    );
    if (!ev) throw notFound('Event');
    if (ev.isCancelled) throw conflict('This event was cancelled.');
    if (ev.ended) throw conflict('Registration is closed – this event has ended.');
    const count = await one<{ n: number }>('SELECT count(*)::int AS n FROM event_registrations WHERE event_id = $1', [id], client);
    const already = await maybeOne('SELECT 1 FROM event_registrations WHERE event_id = $1 AND user_id = $2', [id, user.id], client);
    if (already) return;
    if (ev.capacity != null && count.n >= ev.capacity) throw conflict('Sorry, this event is full.');
    await query('INSERT INTO event_registrations (event_id, user_id) VALUES ($1, $2)', [id, user.id], client);
    await audit(client, req, { action: 'event.register', entity: 'event', entityId: id, summary: `Registered for "${ev.title}"` });
  });
  res.status(201).json({ event: await loadEvent(id, user) });
});

eventsRouter.delete('/:id/register', requirePermission('events.join'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const row = await maybeOne(
    `DELETE FROM event_registrations r USING events e
      WHERE r.event_id = e.id AND r.event_id = $1 AND r.user_id = $2 AND e.ends_at > now() RETURNING r.event_id`,
    [id, user.id],
  );
  if (!row) throw conflict('You are not registered, or the event has already ended.');
  res.json({ event: await loadEvent(id, user) });
});

eventsRouter.patch('/:id/registrations/:userId', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const userId = idParam.parse(req.params.userId);
  await assertCanManage(id, user);
  const { attended } = attendanceSchema.parse(req.body);
  const row = await maybeOne('UPDATE event_registrations SET attended = $3 WHERE event_id = $1 AND user_id = $2 RETURNING user_id', [id, userId, attended]);
  if (!row) throw notFound('Registration');
  res.json({ event: await loadEvent(id, user) });
});

eventsRouter.get('/:id/certificate', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const row = await maybeOne<{
    title: string;
    startsAt: string;
    endsAt: string;
    locationName: string;
    organizer: string | null;
    attended: boolean;
    ended: boolean;
    treesPlanted: number;
    fullName: string;
    organization: string | null;
  }>(
    `SELECT e.title, e.starts_at AS "startsAt", e.ends_at AS "endsAt", e.location_name AS "locationName",
            o.full_name AS organizer, r.attended, e.ends_at < now() AS ended,
            (SELECT coalesce(sum(b.quantity), 0)::int FROM planting_batches b WHERE b.event_id = e.id) AS "treesPlanted",
            u.full_name AS "fullName", u.organization
       FROM events e
       JOIN event_registrations r ON r.event_id = e.id AND r.user_id = $2
       JOIN users u ON u.id = r.user_id
       LEFT JOIN users o ON o.id = e.organizer_id
      WHERE e.id = $1 AND NOT e.is_cancelled`,
    [id, user.id],
  );
  if (!row) throw notFound('Certificate');
  if (!row.ended || !row.attended) throw forbidden('Certificates are available after the event for participants marked as attended.');
  const certificate: CertificateDTO = {
    participant: row.fullName,
    organization: row.organization,
    event: { id, title: row.title, startsAt: row.startsAt, endsAt: row.endsAt, locationName: row.locationName },
    organizer: row.organizer,
    treesPlanted: row.treesPlanted,
    certificateNo: `ARB-EVT-${String(id).padStart(4, '0')}-${String(user.id).padStart(5, '0')}`,
    issuedAt: row.endsAt,
  };
  res.json({ certificate });
});
