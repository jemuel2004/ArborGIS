import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { eventInputSchema } from '@shared/schemas';
import type { EventDetail } from '@shared/types';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { useManage } from '@/hooks/auth';
import { api, errorMessage } from '@/services/api';
import { fromLocalInput, toLocalInput } from '@/lib/format';
import { apiFieldErrors, asNumber, zodErrors } from '@/lib/forms';
import { useSites } from '@/services/queries';

const EVENT_KEYS = ['events', 'event', 'admin-events', 'admin-summary'];

export default function EventFormPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['event', Number(id)],
    queryFn: async () => (await api.get<{ event: EventDetail }>(`/api/events/${id}`)).event,
    enabled: !!id,
  });
  if (id && isLoading) return <LoadingPage />;
  if (id && (error || !data)) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  if (data && !data.canManage) return <Page><ErrorState error={new Error('Only the organizer or field staff can edit this event.')} /></Page>;
  return <EventForm key={data?.id ?? 'new'} event={data} />;
}

/** Admin Panel: create or edit an event. New events are drafts – people can only see and join published events. */
function EventForm({ event }: { event?: EventDetail }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { canPublish } = useManage();
  const published = event?.status === 'published';
  const sites = useSites();
  const [title, setTitle] = useState(event?.title ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [startsAt, setStartsAt] = useState(event ? toLocalInput(event.startsAt) : '');
  const [endsAt, setEndsAt] = useState(event ? toLocalInput(event.endsAt) : '');
  const [locationName, setLocationName] = useState(event?.locationName ?? '');
  const [location, setLocation] = useState<PickedLocation | null>(
    event?.latitude != null && event.longitude != null ? { lat: event.latitude, lng: event.longitude, source: 'map' } : null,
  );
  const [siteId, setSiteId] = useState(event?.site ? String(event.site.id) : '');
  const [capacity, setCapacity] = useState(event?.capacity ? String(event.capacity) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: async ({ body, publish }: { body: unknown; publish: boolean }) => {
      const res = event ? await api.put<{ event: EventDetail }>(`/api/events/${event.id}`, body) : await api.post<{ event: EventDetail }>('/api/events', body);
      if (publish) await api.patch(`/api/events/${res.event.id}/status`, { status: 'published' });
      return { ...res, publish };
    },
    onSuccess: async ({ event: saved, publish }) => {
      await qc.invalidateQueries({ predicate: (q) => EVENT_KEYS.includes(String(q.queryKey[0])) });
      toast.success(
        publish
          ? `${saved.title} is published – people can now register.`
          : published
            ? 'Changes saved and live on the public site.'
            : canPublish
              ? 'Draft saved.'
              : 'Draft saved. An administrator will review and publish it.',
      );
      void navigate(`/admin/events/${saved.id}`);
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });

  const submit = (publish: boolean) => {
    const body = {
      title,
      description: description.trim() || null,
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
      locationName,
      latitude: location?.lat ?? null,
      longitude: location?.lng ?? null,
      siteId: siteId ? Number(siteId) : null,
      capacity: asNumber(capacity),
    };
    const parsed = eventInputSchema.safeParse(body);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    save.mutate({ body, publish });
  };

  return (
    <Page>
      <PageHeader back={event ? { to: `/admin/events/${event.id}`, label: 'Back to event' } : { to: '/admin/events', label: 'Events' }} title={event ? 'Edit event' : 'New event'} />
      {event && <PublishNotice type="events" id={event.id} title={event.title} status={event.status} />}
      <div className="space-y-6">
        <Card title="Event">
          <div className="grid gap-4">
            <Field label="Title" htmlFor="ev-title" required error={errors.title}>
              <Input id="ev-title" value={title} invalid={!!errors.title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="e.g. Arbor Day planting at the river park" />
            </Field>
            <Field label="Description" htmlFor="ev-desc" optional hint="What to bring, meeting point, what participants will do">
              <Textarea id="ev-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Starts" htmlFor="ev-start" required error={errors.startsAt}>
                <Input id="ev-start" type="datetime-local" value={startsAt} invalid={!!errors.startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              </Field>
              <Field label="Ends" htmlFor="ev-end" required error={errors.endsAt}>
                <Input id="ev-end" type="datetime-local" value={endsAt} min={startsAt} invalid={!!errors.endsAt} onChange={(e) => setEndsAt(e.target.value)} />
              </Field>
              <Field label="Capacity" htmlFor="ev-cap" optional hint="Leave empty for no limit" error={errors.capacity}>
                <Input id="ev-cap" type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              </Field>
            </div>
          </div>
        </Card>
        <Card title="Location">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Venue" htmlFor="ev-loc" required error={errors.locationName}>
              <Input id="ev-loc" value={locationName} invalid={!!errors.locationName} onChange={(e) => setLocationName(e.target.value)} maxLength={200} />
            </Field>
            <Field label="Planting site" htmlFor="ev-site" optional>
              <Select id="ev-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                <option value="">Not linked to a site</option>
                {sites.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-4">
            <LocationPicker value={location} onChange={setLocation} height="h-64" />
            {errors.latitude && <p className="mt-2 text-[12.5px] text-danger-ink">{errors.latitude}</p>}
          </div>
        </Card>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p className="mr-auto text-[13px] text-ink-3">
            {published ? 'Published – saving updates the public site right away.' : 'Not public until an administrator publishes it.'}
          </p>
          <Button onClick={() => void navigate(-1)}>Cancel</Button>
          {published ? (
            <Button variant="primary" loading={save.isPending} onClick={() => submit(false)}>
              Save changes
            </Button>
          ) : (
            <>
              <Button variant={canPublish ? 'secondary' : 'primary'} loading={save.isPending && !save.variables?.publish} onClick={() => submit(false)}>
                Save draft
              </Button>
              {canPublish && (
                <Button variant="primary" loading={save.isPending && !!save.variables?.publish} onClick={() => submit(true)}>
                  Save and publish
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </Page>
  );
}
