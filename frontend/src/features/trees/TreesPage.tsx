import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, FileUp, Plus, TreeDeciduous } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { EXPORT_FORMAT_LABELS, EXPORT_FORMATS, TREE_STATUS_LABELS, TREE_STATUSES } from '@shared/constants';
import type { Paginated, TreeSummary } from '@shared/types';
import { HealthBadge, MaskedBadge, PublishStatusBadge, ThreatenedBadge, TreeStatusBadge, VerificationBadge } from '@/components/domain/Badges';
import { TreeThumb } from '@/components/domain/Thumbs';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { Menu } from '@/components/ui/Menu';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api, buildUrl } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { useDebounced } from '@/hooks';
import { useSpeciesOptions } from '@/services/queries';
import { ImportModal } from './ImportModal';
import { TreePublishButton } from './TreePublication';

const PAGE_SIZE = 25;
const FILTERS = ['q', 'speciesId', 'siteId', 'status', 'verification', 'publication', 'threatened', 'mine', 'heritage', 'mother', 'sort'] as const;

/** Admin Panel → Tree records: every record, including those awaiting review (staff management scope). */
export default function TreesPage() {
  const [params, setParams] = useSearchParams();
  const { user, isStaff, can } = useManage();
  const canPublish = can('records.publish');
  const paths = usePaths();
  const species = useSpeciesOptions();
  const [q, setQ] = useState(params.get('q') ?? '');
  const debounced = useDebounced(q, 300);
  const [importOpen, setImportOpen] = useState(false);
  const get = (k: string) => params.get(k) ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };
  const filters = Object.fromEntries(FILTERS.map((k) => [k, k === 'q' ? debounced : get(k)])) as Record<(typeof FILTERS)[number], string>;
  const scope = isStaff ? 'manage' : undefined;
  const query = { ...filters, page, pageSize: PAGE_SIZE, scope };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['trees', query],
    queryFn: () => api.get<Paginated<TreeSummary>>('/api/trees', query),
    placeholderData: keepPreviousData,
  });
  const exportFilters = { ...Object.fromEntries(Object.entries(filters).filter(([k, v]) => v && k !== 'sort')), scope };

  return (
    <Page wide>
      <PageHeader
        title={filters.mine === 'true' ? 'My tree records' : 'Tree records'}
        actions={
          <>
            <Menu
              trigger={({ open, toggle, id }) => (
                <Button icon={<Download />} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-controls={id}>
                  Export
                </Button>
              )}
              items={EXPORT_FORMATS.map((f) => ({
                key: f,
                label: EXPORT_FORMAT_LABELS[f],
                onSelect: () => window.location.assign(buildUrl('/api/trees/export', { ...exportFilters, format: f })),
              }))}
            />
            {isStaff && (
              <Button icon={<FileUp />} onClick={() => setImportOpen(true)}>
                Import
              </Button>
            )}
            <LinkButton to={paths.newTree()} variant="primary" icon={<Plus />}>
              Record a tree
            </LinkButton>
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_repeat(5,minmax(0,1fr))]">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            set({ q: v });
          }}
          placeholder="Code, species or name"
          label="Search trees"
          className="sm:col-span-2 lg:col-span-1"
        />
        <Select aria-label="Species" value={get('speciesId')} onChange={(e) => set({ speciesId: e.target.value })}>
          <option value="">All species</option>
          {species.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.commonName}
            </option>
          ))}
        </Select>
        <Select aria-label="Status" value={get('status')} onChange={(e) => set({ status: e.target.value })}>
          <option value="">Any status</option>
          {TREE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TREE_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Select aria-label="Review status" value={get('verification')} onChange={(e) => set({ verification: e.target.value })}>
          <option value="">Any review status</option>
          <option value="verified">Verified</option>
          <option value="pending">Awaiting review</option>
          <option value="rejected">Rejected</option>
        </Select>
        <Select aria-label="Public map" value={get('publication')} onChange={(e) => set({ publication: e.target.value })}>
          <option value="">Any visibility</option>
          <option value="published">Published</option>
          <option value="unpublished">Unpublished</option>
        </Select>
        <Select aria-label="Sort" value={get('sort') || 'recent'} onChange={(e) => set({ sort: e.target.value === 'recent' ? '' : e.target.value })}>
          <option value="recent">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="code">By code</option>
          <option value="species">By species</option>
          <option value="due">Least recently measured</option>
        </Select>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.siteId && (
          <FilterToggle active onClick={() => set({ siteId: '' })}>
            One planting site ×
          </FilterToggle>
        )}
        {user && (
          <FilterToggle active={filters.mine === 'true'} onClick={() => set({ mine: filters.mine === 'true' ? '' : 'true' })}>
            My trees
          </FilterToggle>
        )}
        <FilterToggle active={filters.threatened === 'true'} onClick={() => set({ threatened: filters.threatened === 'true' ? '' : 'true' })}>
          Threatened species
        </FilterToggle>
        <FilterToggle active={filters.heritage === 'true'} onClick={() => set({ heritage: filters.heritage === 'true' ? '' : 'true' })}>
          Heritage trees
        </FilterToggle>
        <FilterToggle active={filters.mother === 'true'} onClick={() => set({ mother: filters.mother === 'true' ? '' : 'true' })}>
          Mother trees
        </FilterToggle>
      </div>

      <Card padded={false}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.items.length ? (
          <EmptyState icon={<TreeDeciduous />} title="No trees found" description="Try different filters, or record the first tree." />
        ) : (
          <div className={isFetching ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
            <table className="hidden w-full text-[14px] md:table">
              <thead className="border-b border-line bg-subtle/60 text-left text-[12.5px] text-ink-3">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">Tree</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Latest measurement</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Recorded</th>
                  {canPublish && (
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">
                      <span className="sr-only">Public map</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-hover">
                    <td className="px-5 py-3">
                      <Link to={paths.tree(t.id)} className="flex items-center gap-3">
                        <TreeThumb tree={t} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink">{t.species?.commonName ?? t.suggestedName ?? 'Unidentified tree'}</span>
                          <span className="block truncate text-[12.5px] text-ink-3">
                            {t.code}
                            {t.site && ` · ${t.site.name}`}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      {t.latestMeasurement ? (
                        <div className="flex items-center gap-2">
                          <HealthBadge health={t.latestMeasurement.health} />
                          <span className="tabular text-[12.5px] text-ink-2">
                            {t.latestMeasurement.dbhCm != null && `${t.latestMeasurement.dbhCm} cm`}
                            {t.latestMeasurement.heightM != null && ` · ${t.latestMeasurement.heightM} m`}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[13px] text-ink-3">Not measured</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <VerificationBadge status={t.verification} />
                        {t.publication === 'unpublished' && <PublishStatusBadge status="unpublished" />}
                        <ThreatenedBadge show={!!t.species?.isThreatened} />
                        <TreeStatusBadge status={t.status} />
                        <MaskedBadge show={t.masked} />
                      </div>
                    </td>
                    <td className="px-5 py-3 text-[13px] text-ink-2">
                      {fmt.date(t.createdAt)}
                      <span className="block text-[12px] text-ink-3">{t.recordedBy?.fullName ?? '–'}</span>
                    </td>
                    {canPublish && (
                      <td className="px-5 py-3 text-right">
                        <TreePublishButton tree={t} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y divide-line md:hidden">
              {data.items.map((t) => (
                <li key={t.id}>
                  <Link to={paths.tree(t.id)} className="flex gap-3 px-4 py-3 hover:bg-hover">
                    <TreeThumb tree={t} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{t.species?.commonName ?? t.suggestedName ?? 'Unidentified tree'}</span>
                      <span className="block text-[12.5px] text-ink-3">
                        {t.code} · {fmt.date(t.createdAt)}
                      </span>
                      <span className="mt-1.5 flex flex-wrap gap-1.5">
                        <VerificationBadge status={t.verification} />
                        {t.publication === 'unpublished' && <PublishStatusBadge status="unpublished" />}
                        {t.latestMeasurement && <HealthBadge health={t.latestMeasurement.health} />}
                        <ThreatenedBadge show={!!t.species?.isThreatened} />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={(p) => set({ page: String(p) })} />}
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </Page>
  );
}

function FilterToggle({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={
        active
          ? 'rounded-full border border-accent bg-accent-soft px-3 py-1.5 text-[13px] font-medium text-accent-ink'
          : 'rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] text-ink-2 hover:bg-hover hover:text-ink'
      }
    >
      {children}
    </button>
  );
}
