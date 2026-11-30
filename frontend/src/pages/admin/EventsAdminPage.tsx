import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarDays, Plus } from 'lucide-react';
import { Link } from 'react-router';
import type { EventSummary } from '@shared/types';
import { PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { Page, PageHeader } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

/** Admin Panel → Events: planting days and activities, from draft to published. */
export default function EventsAdminPage() {
  const [status, setStatus] = useStatusParam();
  const { canPublish } = useManage();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-events', status],
    queryFn: () => api.get<{ items: EventSummary[] }>('/api/events', { scope: 'all', status }),
    placeholderData: keepPreviousData,
  });
  // Upcoming first (soonest at the top), then past events (most recent first).
  const items = [...(data?.items ?? [])].sort((a, b) =>
    a.hasEnded === b.hasEnded
      ? a.hasEnded
        ? b.startsAt.localeCompare(a.startsAt)
        : a.startsAt.localeCompare(b.startsAt)
      : a.hasEnded
        ? 1
        : -1,
  );

  return (
    <Page wide>
      <PageHeader
        title="Events"
        actions={
          <LinkButton to="/admin/events/new" variant="primary" icon={<Plus />}>
            New event
          </LinkButton>
        }
      />
      <StatusTabs type="events" value={status} onChange={setStatus} className="mb-4" />

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={6} />
      ) : items.length === 0 ? (
        <EmptyState icon={<CalendarDays />} title="No events" description="Plan a planting day or an identification walk." />
      ) : (
        <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
          <DataTable
            caption="Events"
            rows={items}
            rowKey={(e) => e.id}
            columns={[
              {
                key: 'title',
                header: 'Event',
                cell: (e) => (
                  <span className="block min-w-0">
                    <Link to={`/admin/events/${e.id}`} className="-my-1.5 block truncate py-1.5 font-medium text-ink hover:text-accent-ink">
                      {e.title}
                    </Link>
                    <span className="block truncate text-[12.5px] text-ink-3">{e.locationName}</span>
                  </span>
                ),
              },
              {
                key: 'when',
                header: 'When',
                cell: (e) => (
                  <span className="flex flex-col">
                    <span className="text-ink">{fmt.date(e.startsAt)}</span>
                    <span className="text-[12px] text-ink-3">{fmt.time(e.startsAt)}</span>
                  </span>
                ),
              },
              {
                key: 'registered',
                header: 'Registered',
                align: 'right',
                cell: (e) => (e.capacity ? `${fmt.number(e.registered)} / ${fmt.number(e.capacity)}` : fmt.number(e.registered)),
              },
              { key: 'organizer', header: 'Organizer', mobile: false, cell: (e) => <span className="text-ink-2">{e.organizer?.fullName ?? '–'}</span> },
              {
                key: 'status',
                header: 'Status',
                cell: (e) => (
                  <span className="flex flex-wrap gap-1">
                    <PublishStatusBadge status={e.status} />
                    {e.isCancelled && <Badge tone="danger">Cancelled</Badge>}
                    {!e.isCancelled && e.hasEnded && <Badge>Ended</Badge>}
                  </span>
                ),
              },
            ]}
            actions={(e) => (
              <>
                <LinkButton to={`/admin/events/${e.id}`} size="sm">
                  Manage
                </LinkButton>
                {(e.status !== 'published' || canPublish) && !e.hasEnded && (
                  <LinkButton to={`/admin/events/${e.id}/edit`} size="sm" variant="ghost">
                    Edit
                  </LinkButton>
                )}
                <PublishButtons type="events" id={e.id} title={e.title} status={e.status} />
              </>
            )}
          />
        </Card>
      )}
    </Page>
  );
}
