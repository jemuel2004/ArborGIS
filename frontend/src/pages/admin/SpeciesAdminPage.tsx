import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Leaf, Plus, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { Paginated, SpeciesSummary } from '@shared/types';
import { DenrBadge, IucnBadge, OriginBadge, PublishStatusBadge } from '@/components/domain/Badges';
import { SpeciesThumb } from '@/components/domain/SpeciesCard';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { useDebounced } from '@/hooks';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

/** Admin Panel → Species: the catalog with its publishing status. */
export default function SpeciesAdminPage() {
  const [status, setStatus] = useStatusParam();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const search = useDebounced(q.trim(), 250);
  const page = Math.max(1, Number(params.get('page')) || 1);
  // From the dashboard: profiles still missing a description, identification traits or a photo.
  const incomplete = params.get('incomplete') === '1';
  const { canPublish } = useManage();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-species', status, search, page, incomplete],
    queryFn: () =>
      api.get<Paginated<SpeciesSummary>>('/api/species', {
        status,
        q: search || undefined,
        incomplete: incomplete || undefined,
        sort: search ? 'name' : incomplete ? 'records' : 'recent',
        page,
        pageSize: 25,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <Page wide>
      <PageHeader
        title="Species"
        actions={
          <LinkButton to="/admin/species/new" variant="primary" icon={<Plus />}>
            Add species
          </LinkButton>
        }
      />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <StatusTabs type="species" value={status} onChange={setStatus} className="md:flex-1" />
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setParams((p) => {
              const n = new URLSearchParams(p);
              n.delete('page');
              if (v) n.set('q', v);
              else n.delete('q');
              return n;
            }, { replace: true });
          }}
          placeholder="Search name or family"
          label="Search species"
          className="md:w-72"
        />
      </div>
      {incomplete && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-line/70 bg-accent-soft/60 px-4 py-2.5 text-[13.5px] text-accent-ink">
          <span>Showing profiles to complete: no description, no identification traits or no photo yet. Species with the most trees come first.</span>
          <Button
            size="sm"
            variant="ghost"
            icon={<X />}
            onClick={() =>
              setParams((p) => {
                const n = new URLSearchParams(p);
                n.delete('incomplete');
                n.delete('page');
                return n;
              })
            }
          >
            Show all species
          </Button>
        </div>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={8} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState icon={<Leaf />} title="No species found" description={status === 'draft' ? 'There are no drafts waiting.' : 'Try another search or status.'} />
      ) : (
        <>
          <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
            <DataTable
              caption="Species"
              rows={data.items}
              rowKey={(s) => s.id}
              columns={[
                {
                  key: 'name',
                  header: 'Species',
                  cell: (s) => (
                    <Link to={`/admin/species/${s.id}`} className="group flex min-w-0 items-center gap-3">
                      <span className="size-10 shrink-0 overflow-hidden rounded-md bg-subtle">
                        <SpeciesThumb species={s} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink group-hover:text-accent-ink">{s.commonName}</span>
                        <span className="block truncate text-[12.5px] italic text-ink-3">{s.scientificName}</span>
                      </span>
                    </Link>
                  ),
                },
                { key: 'family', header: 'Family', cell: (s) => <span className="text-ink-2">{s.family}</span> },
                {
                  key: 'status-badges',
                  header: 'Conservation',
                  mobile: false,
                  cell: (s) => (
                    <span className="flex flex-wrap gap-1">
                      <OriginBadge origin={s.origin} />
                      <DenrBadge status={s.denrStatus} />
                      <IucnBadge status={s.iucnStatus} />
                    </span>
                  ),
                },
                { key: 'records', header: 'Verified trees', align: 'right', cell: (s) => fmt.number(s.treeCount) },
                {
                  key: 'publish',
                  header: 'Status',
                  cell: (s) => (
                    <span className="flex flex-col items-start gap-0.5">
                      <PublishStatusBadge status={s.status} />
                      {s.status === 'published' && s.publishedAt && <span className="text-[11.5px] text-ink-3">{fmt.date(s.publishedAt)}</span>}
                    </span>
                  ),
                },
              ]}
              actions={(s) => (
                <>
                  {(s.status !== 'published' || canPublish) && (
                    <LinkButton to={`/admin/species/${s.id}/edit`} size="sm">
                      Edit
                    </LinkButton>
                  )}
                  <PublishButtons type="species" id={s.id} title={s.commonName} status={s.status} />
                </>
              )}
            />
          </Card>
          <Pagination
            page={page}
            pageSize={data.pageSize}
            total={data.total}
            onChange={(p) =>
              setParams((prev) => {
                const n = new URLSearchParams(prev);
                n.set('page', String(p));
                return n;
              })
            }
          />
        </>
      )}
    </Page>
  );
}
