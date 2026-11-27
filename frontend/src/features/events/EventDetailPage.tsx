import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Ban, CalendarPlus, LogOut, Pencil, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { EventDetail } from '@shared/types';
import { MiniMap } from '@/components/map/MiniMap';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { DescriptionList, Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { api, errorMessage } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { EventDateBadge } from './EventsPage';

/**
 * An event. Public Portal: details and registration. Admin Panel: publishing status, editing, cancellation and the
 * participant list with attendance (participants' contact details never appear on the public site).
 */
export default function EventDetailPage() {
  const id = Number(useParams().id);
  const { user, inAdmin, canPublish } = useManage();
  const paths = usePaths();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['event', id],
    queryFn: async () => (await api.get<{ event: EventDetail }>(`/api/events/${id}`)).event,
  });
  const setEvent = (ev: EventDetail) => {
    qc.setQueryData(['event', id], ev);
    void qc.invalidateQueries({ predicate: (q) => ['events', 'admin-events'].includes(String(q.queryKey[0])) });
  };
  const register = useMutation({
    mutationFn: () => api.post<{ event: EventDetail }>(`/api/events/${id}/register`),
    onSuccess: ({ event }) => {
      setEvent(event);
      toast.success('You are registered. See you there!');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const unregister = useMutation({
    mutationFn: () => api.del<{ event: EventDetail }>(`/api/events/${id}/register`),
    onSuccess: ({ event }) => {
      setEvent(event);
      toast.info('Your registration was cancelled.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const attendance = useMutation({
    mutationFn: ({ userId, attended }: { userId: number; attended: boolean }) =>
      api.patch<{ event: EventDetail }>(`/api/events/${id}/registrations/${userId}`, { attended }),
    onSuccess: ({ event }) => setEvent(event),
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const ev = data;
  const ended = ev.hasEnded;
  const full = ev.capacity != null && ev.registered >= ev.capacity;
  const manage = inAdmin && ev.canManage;
  // Published events can only be changed by an administrator (the API enforces this as well).
  const editable = manage && !ended && (ev.status !== 'published' || canPublish);

  const cancelEvent = async () => {
    if (!(await confirm({ title: 'Cancel this event?', message: 'Everyone registered will be notified. This cannot be undone.', confirmLabel: 'Cancel event' }))) return;
    try {
      setEvent((await api.post<{ event: EventDetail }>(`/api/events/${id}/cancel`)).event);
      toast.success('Event cancelled and participants notified.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const deleteEvent = async () => {
    if (!(await confirm({ title: 'Delete this event?', message: 'The event and its registrations will be permanently deleted.', confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/api/events/${id}`);
      await qc.invalidateQueries({ predicate: (q) => ['events', 'admin-events', 'admin-summary'].includes(String(q.queryKey[0])) });
      toast.success('Event deleted.');
      void navigate(paths.events);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  // Registering is something people do on the Public Portal, and only for published events.
  let cta: React.ReactNode = null;
  if (ev.isCancelled) cta = <Badge tone="danger">This event was cancelled</Badge>;
  else if (inAdmin || ev.status !== 'published') cta = null;
  else if (ev.myRegistration) {
    cta = ended ? (
      ev.myRegistration.attended ? (
        <LinkButton to={`/events/${ev.id}/certificate`} variant="primary" icon={<Award />}>
          View certificate
        </LinkButton>
      ) : (
        <span className="text-[13.5px] text-ink-3">Attendance not confirmed by the organizer.</span>
      )
    ) : (
      <Button icon={<LogOut />} loading={unregister.isPending} onClick={() => unregister.mutate()}>
        Cancel my registration
      </Button>
    );
  } else if (!ended) {
    cta = user ? (
      <Button variant="primary" icon={<CalendarPlus />} disabled={full} loading={register.isPending} onClick={() => register.mutate()}>
        {full ? 'Event is full' : 'Register'}
      </Button>
    ) : (
      <LinkButton to={`/login?next=/events/${ev.id}`} variant="primary">
        Sign in to register
      </LinkButton>
    );
  }

  return (
    <Page wide>
      <PublishNotice type="events" id={ev.id} title={ev.title} status={ev.status} adminHref={`/admin/events/${ev.id}`} />
      <PageHeader
        back={{ to: paths.events, label: 'Events' }}
        eyebrow={
          <div className="flex gap-1.5">
            {ended && !ev.isCancelled && <Badge>Past event</Badge>}
            {!inAdmin && ev.myRegistration && !ev.isCancelled && <Badge tone="success">Registered</Badge>}
          </div>
        }
        title={ev.title}
        description={`${fmt.dateTime(ev.startsAt)} – ${fmt.dateTime(ev.endsAt)}`}
        actions={
          <>
            {cta}
            {editable && (
              <LinkButton to={`/admin/events/${ev.id}/edit`} icon={<Pencil />}>
                Edit
              </LinkButton>
            )}
            {manage && !ev.isCancelled && !ended && <IconButton label="Cancel event" icon={<Ban />} onClick={() => void cancelEvent()} />}
            {inAdmin && user?.role === 'admin' && <IconButton label="Delete event" icon={<Trash2 />} onClick={() => void deleteEvent()} />}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card reveal title="About this event">
            <div className="flex gap-4">
              <EventDateBadge iso={ev.startsAt} />
              <p className="whitespace-pre-line text-[14.5px] leading-relaxed text-ink-2">{ev.description ?? 'No description provided.'}</p>
            </div>
          </Card>
          {ev.batches.length > 0 && (
            <Card reveal title="Planted during this event" description={`${fmt.number(ev.treesPlanted)} seedlings`}>
              <ul className="space-y-2 text-[14px]">
                {ev.batches.map((b) => (
                  <li key={b.id} className="flex justify-between gap-3">
                    <Link to={paths.species(b.species.id)} className="text-ink hover:text-accent-ink">
                      {b.species.commonName}
                    </Link>
                    <span className="tabular text-ink-2">
                      {fmt.number(b.quantity)} at{' '}
                      <Link to={paths.site(b.site.id)} className="hover:underline">
                        {b.site.name}
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {inAdmin && ev.participants && (
            <Card reveal title="Participants" description={ended ? 'Mark who attended – attendees can download a certificate.' : 'People registered so far'} padded={false}>
              {ev.participants.length === 0 ? (
                <p className="p-5 text-[14px] text-ink-3">No registrations yet.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {ev.participants.map((p) => (
                    <li key={p.user.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium text-ink">{p.user.fullName}</p>
                        <p className="truncate text-[12.5px] text-ink-3">
                          {p.user.email}
                          {p.user.organization && ` · ${p.user.organization}`}
                        </p>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
                        <input
                          type="checkbox"
                          checked={p.attended}
                          disabled={attendance.isPending}
                          onChange={(e) => attendance.mutate({ userId: p.user.id, attended: e.target.checked })}
                          className="size-4 accent-[var(--accent)]"
                        />
                        Attended
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
        <aside className="space-y-6">
          <Card reveal title="Where & when">
            {ev.latitude != null && ev.longitude != null && <MiniMap lat={ev.latitude} lng={ev.longitude} zoom={14} className="mb-4" />}
            <DescriptionList
              items={[
                { label: 'Location', value: ev.locationName },
                { label: 'Starts', value: fmt.dateTime(ev.startsAt) },
                { label: 'Ends', value: fmt.dateTime(ev.endsAt) },
                { label: 'Registered', value: `${ev.registered}${ev.capacity ? ` of ${ev.capacity}` : ''}` },
                { label: 'Planting site', value: ev.site ? <Link className="text-accent-ink hover:underline" to={paths.site(ev.site.id)}>{ev.site.name}</Link> : null, hidden: !ev.site },
                { label: 'Organizer', value: ev.organizer?.fullName ?? '–' },
              ]}
            />
          </Card>
        </aside>
      </div>
    </Page>
  );
}
