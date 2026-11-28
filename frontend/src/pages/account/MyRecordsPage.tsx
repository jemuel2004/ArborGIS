import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { CalendarDays, Download, Heart, Plus, TreeDeciduous, TriangleAlert } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { EXPORT_FORMAT_LABELS, EXPORT_FORMATS, type VerificationStatus } from '@shared/constants';
import type { MySummary, Paginated, TreeSummary } from '@shared/types';
import { PublishStatusBadge, TreeStatusBadge, VerificationBadge } from '@/components/domain/Badges';
import { TreeThumb } from '@/components/domain/Thumbs';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { Menu } from '@/components/ui/Menu';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { fmt } from '@/lib/format';
import { api, buildUrl } from '@/services/api';
import { useMySummary } from '@/services/queries';

type Filter = 'all' | VerificationStatus | 'unpublished';
/** The four numbers at the top double as the filter for the list below. */
const FILTERS: { value: Filter; label: string; hint: string; count: keyof MySummary['records'] }[] = [
  { value: 'all', label: 'Trees I recorded', hint: 'Everything you sent', count: 'total' },
  { value: 'pending', label: 'Waiting for review', hint: 'An expert will check them', count: 'pending' },
  { value: 'verified', label: 'On the public map', hint: 'Verified by an expert', count: 'verified' },
  { value: 'rejected', label: 'Not accepted', hint: 'See the reason on each record', count: 'rejected' },
  // Shown only when an administrator took one of the person's records off the public map.
  { value: 'unpublished', label: 'Taken off the map', hint: 'By an administrator – see why on each record', count: 'unpublished' },
];
const isFilter = (v: string | null): v is Filter => FILTERS.some((f) => f.value === v);

/**
 * Public Portal → My contributions: a contributor's own dashboard. Their numbers first (which also filter the list),
 * then adopted trees, events and incident reports when they have any, then their tree records.
 */
export default function MyRecordsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('show');
  const filter: Filter = isFilter(raw) ? raw : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const summary = useMySummary().data;
  const shownFilters = FILTERS.filter((f) => f.value !== 'unpublished' || filter === 'unpublished' || (summary?.records.unpublished ?? 0) > 0);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['trees', 'mine', filter, page],
    queryFn: () =>
      api.get<Paginated<TreeSummary>>('/api/trees', {
        mine: true,
        verification: filter === 'all' || filter === 'unpublished' ? undefined : filter,
        publication: filter === 'verified' ? 'published' : filter === 'unpublished' ? 'unpublished' : undefined,
        sort: 'recent',
        page,
        pageSize: 20,
      }),
    placeholderData: keepPreviousData,
  });
  const update = (next: Record<string, string | null>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [k, v] of Object.entries(next)) {
        if (v === null) n.delete(k);
        else n.set(k, v);
      }
      return n;
    });

  return (
    <Page>
      <PageHeader
        title="My contributions"
        description="Every tree you record is checked by an expert. Once verified, it appears on the public map for everyone."
        actions={
          <>
            {/* Your own records in open formats (data portability under the Data Privacy Act). */}
            <Menu
              trigger={({ open, toggle, id }) => (
                <Button icon={<Download />} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={id}>
                  Export
                </Button>
              )}
              items={EXPORT_FORMATS.map((f) => ({
                key: f,
                label: EXPORT_FORMAT_LABELS[f],
                onSelect: () => window.location.assign(buildUrl('/api/trees/export', { mine: 'true', format: f })),
              }))}
            />
            <LinkButton to="/contribute" variant="primary" icon={<Plus />}>
              Record a tree
            </LinkButton>
          </>
        }
      />
      <div role="group" aria-label="Show records" className={cn('mb-4 grid grid-cols-2 gap-2.5', shownFilters.length > 4 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
        {shownFilters.map((f) => {
          const active = filter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={active}
              onClick={() => update({ show: f.value === 'all' ? null : f.value, page: null })}
              className={cn(
                'rounded-xl border px-4 py-3 text-left transition-[border-color,background-color,box-shadow] duration-200',
                active ? 'border-accent-line bg-accent-soft/70 shadow-xs' : 'border-line bg-surface hover:border-line-strong hover:bg-hover/50',
              )}
            >
              <span className="tabular block text-[1.6rem] font-semibold leading-none text-ink">{summary ? fmt.number(summary.records[f.count]) : '–'}</span>
              <span className={cn('mt-1.5 block text-[13.5px] font-medium', active ? 'text-accent-ink' : 'text-ink')}>{f.label}</span>
              <span className="block text-[12px] leading-snug text-ink-3">{f.hint}</span>
            </button>
          );
        })}
      </div>
      {summary && (summary.adoptions > 0 || summary.upcomingEvents > 0 || summary.openReports > 0) && (
        <ul className="mb-5 flex flex-wrap gap-2 text-[13px]">
          {[
            { n: summary.adoptions, to: '/account?tab=adoptions', icon: Heart, text: fmt.plural(summary.adoptions, 'adopted tree') },
            { n: summary.upcomingEvents, to: '/account?tab=events', icon: CalendarDays, text: fmt.plural(summary.upcomingEvents, 'upcoming event') },
            { n: summary.openReports, to: '/account/reports', icon: TriangleAlert, text: fmt.plural(summary.openReports, 'open incident report') },
          ]
            .filter((x) => x.n > 0)
            .map((x) => (
              <li key={x.to}>
                <Link to={x.to} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink">
                  <x.icon className="size-3.5 text-accent-ink" aria-hidden />
                  {x.text}
                </Link>
              </li>
            ))}
        </ul>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingRows rows={6} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={<TreeDeciduous />}
          title={filter === 'all' ? 'You have not recorded a tree yet' : 'Nothing here'}
          description={filter === 'all' ? 'Record your first tree – it takes about a minute with your phone.' : 'No records with this status.'}
          action={filter === 'all' ? <LinkButton to="/contribute" variant="primary">Record a tree</LinkButton> : undefined}
        />
      ) : (
        <>
          <Card padded={false} className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
            <ul className="divide-y divide-line">
              {data.items.map((tree) => (
                <li key={tree.id}>
                  <Link to={`/trees/${tree.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-hover sm:px-5">
                    <TreeThumb tree={tree} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14.5px] font-medium text-ink">
                        {tree.species?.commonName ?? tree.suggestedName ?? 'Unidentified tree'}
                      </span>
                      <span className="block truncate text-[12.5px] text-ink-3">
                        {tree.code} · recorded {fmt.relative(tree.createdAt)}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                      <TreeStatusBadge status={tree.status} />
                      <VerificationBadge status={tree.verification} />
                      {tree.publication === 'unpublished' && <PublishStatusBadge status="unpublished" />}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Pagination page={page} pageSize={data.pageSize} total={data.total} onChange={(p) => update({ page: String(p) })} />
        </>
      )}
    </Page>
  );
}
