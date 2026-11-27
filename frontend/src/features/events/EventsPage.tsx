import { useQuery } from '@tanstack/react-query';
import { CalendarDays, MapPin, Sprout, Users } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { EventSummary } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { api } from '@/services/api';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';

type Scope = 'upcoming' | 'past' | 'mine';

export function EventDateBadge({ iso, className }: { iso: string; className?: string }) {
  const d = new Date(iso);
  return (
    <span className={`grid w-14 shrink-0 place-items-center rounded-lg border border-line bg-subtle py-2 text-center leading-tight ${className ?? ''}`}>
      <span className="text-[11px] font-semibold uppercase text-accent-ink">{d.toLocaleString('en-PH', { month: 'short' })}</span>
      <span className="text-[20px] font-semibold text-ink">{d.getDate()}</span>
    </span>
  );
}

/** Public Portal → Events: published events, plus the ones the signed-in person joined (managed in Admin Panel → Events). */
export default function EventsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const scope = (['upcoming', 'past', 'mine'].includes(params.get('scope') ?? '') ? params.get('scope') : 'upcoming') as Scope;
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['events', scope],
    queryFn: () => api.get<{ items: EventSummary[] }>('/api/events', { scope }),
  });
  return (
    <Page wide>
      <PageHeader
        title="Events"
        description="Tree planting, identification walks and clean-ups. Join one – attendees receive a certificate of participation."
      />
      <Tabs
        label="Event list"
        className="mb-5"
        value={scope}
        onChange={(s) => setParams(s === 'upcoming' ? {} : { scope: s }, { replace: true })}
        tabs={[
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'past', label: 'Past' },
          ...(user ? [{ value: 'mine' as const, label: 'My events' }] : []),
        ]}
      />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState icon={<CalendarDays />} title={scope === 'mine' ? 'You have not joined any events' : 'No events here yet'} description="Check back soon, or ask your LGU or school to organise one." />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.items.map((ev, i) => (
            <Reveal as="li" key={ev.id} delay={(i % 2) * 90} className="h-full">
              <Link
                to={`/events/${ev.id}`}
                className="flex h-full gap-4 rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-line-strong hover:shadow-md"
              >
                <EventDateBadge iso={ev.startsAt} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15.5px] font-semibold text-ink">{ev.title}</h2>
                    {ev.isCancelled && <Badge tone="danger">Cancelled</Badge>}
                    {ev.myRegistration && !ev.isCancelled && <Badge tone="success">Registered</Badge>}
                  </div>
                  <p className="mt-1 text-[13px] text-ink-2">
                    {fmt.dateTime(ev.startsAt)} – {fmt.time(ev.endsAt)}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-ink-3">
                    <MapPin className="size-3.5 shrink-0" aria-hidden /> {ev.locationName}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-3 text-[12.5px] text-ink-2">
                    <span className="flex items-center gap-1">
                      <Users className="size-3.5" aria-hidden /> {ev.registered}
                      {ev.capacity ? ` / ${ev.capacity}` : ''} registered
                    </span>
                    {ev.treesPlanted > 0 && (
                      <span className="flex items-center gap-1">
                        <Sprout className="size-3.5" aria-hidden /> {fmt.number(ev.treesPlanted)} planted
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            </Reveal>
          ))}
        </ul>
      )}
    </Page>
  );
}
