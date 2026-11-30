import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Sprout } from 'lucide-react';
import { Link } from 'react-router';
import { SITE_PROGRAM_LABELS } from '@shared/constants';
import type { SiteSummary } from '@shared/types';
import { PublishStatusBadge } from '@/components/domain/Badges';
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

/** Admin Panel → Planting sites: reforestation sites with their batches and survival counts. */
export default function SitesAdminPage() {
  const [status, setStatus] = useStatusParam();
  const { canPublish } = useManage();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-sites', status],
    queryFn: () => api.get<{ items: SiteSummary[] }>('/api/sites', { status }),
    placeholderData: keepPreviousData,
  });

  return (
    <Page wide>
      <PageHeader
        title="Planting sites"
        actions={
          <LinkButton to="/admin/sites/new" variant="primary" icon={<Plus />}>
            New site
          </LinkButton>
        }
      />
      <StatusTabs type="sites" value={status} onChange={setStatus} className="mb-4" />

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={6} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState icon={<Sprout />} title="No planting sites" description="Draw the boundary of a reforestation site to start." />
      ) : (
        <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
          <DataTable
            caption="Planting sites"
            rows={data.items}
            rowKey={(s) => s.id}
            columns={[
              {
                key: 'name',
                header: 'Site',
                cell: (s) => (
                  <span className="block min-w-0">
                    <Link to={`/admin/sites/${s.id}`} className="-my-1.5 block truncate py-1.5 font-medium text-ink hover:text-accent-ink">
                      {s.name}
                    </Link>
                    <span className="block truncate text-[12.5px] text-ink-3">
                      {SITE_PROGRAM_LABELS[s.program]}
                      {s.managingOrg ? ` · ${s.managingOrg}` : ''}
                    </span>
                  </span>
                ),
              },
              { key: 'planted', header: 'Planted', align: 'right', cell: (s) => fmt.number(s.planted) },
              { key: 'survival', header: 'Survival', align: 'right', cell: (s) => fmt.percent(s.survivalRate) },
              {
                key: 'checked',
                header: 'Last count',
                mobile: false,
                cell: (s) => <span className="text-ink-2">{s.lastCheckedOn ? fmt.date(s.lastCheckedOn) : 'Not yet'}</span>,
              },
              { key: 'status', header: 'Status', cell: (s) => <PublishStatusBadge status={s.status} /> },
            ]}
            actions={(s) => (
              <>
                <LinkButton to={`/admin/sites/${s.id}`} size="sm">
                  Manage
                </LinkButton>
                {(s.status !== 'published' || canPublish) && (
                  <LinkButton to={`/admin/sites/${s.id}/edit`} size="sm" variant="ghost">
                    Edit
                  </LinkButton>
                )}
                <PublishButtons type="sites" id={s.id} title={s.name} status={s.status} />
              </>
            )}
          />
        </Card>
      )}
    </Page>
  );
}
