import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { GitCompareArrows, Leaf } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { HABITAT_LABELS, HABITATS, SPECIES_ORIGIN_LABELS, SPECIES_ORIGINS } from '@shared/constants';
import type { Paginated, SpeciesSummary } from '@shared/types';
import { SpeciesCard } from '@/components/domain/SpeciesCard';
import { LinkButton } from '@/components/ui/Button';
import { SearchInput, Select } from '@/components/ui/Form';
import { Reveal } from '@/components/ui/Reveal';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { api } from '@/services/api';
import { useDebounced } from '@/hooks';
import { useFamilies } from '@/services/queries';
import { useState } from 'react';

const PAGE_SIZE = 24;

/** Public Portal → Species: the published catalog (species are managed in Admin Panel → Species). */
export default function SpeciesListPage() {
  const [params, setParams] = useSearchParams();
  const families = useFamilies();
  const [q, setQ] = useState(params.get('q') ?? '');
  const debounced = useDebounced(q, 300);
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

  const query = {
    q: debounced,
    familyId: get('familyId'),
    origin: get('origin'),
    threatened: get('threatened'),
    habitat: get('habitat'),
    sort: get('sort') || 'name',
    page,
    pageSize: PAGE_SIZE,
  };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['species', query],
    queryFn: () => api.get<Paginated<SpeciesSummary>>('/api/species', query),
    placeholderData: keepPreviousData,
  });

  return (
    <Page wide>
      <PageHeader
        title="Species catalog"
        description="Philippine trees with identification features, conservation status, uses and where they have been recorded."
        actions={
          <LinkButton to="/species/compare" icon={<GitCompareArrows />}>
            Compare
          </LinkButton>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))]">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            set({ q: v });
          }}
          placeholder="Search by common, scientific or local name"
          label="Search species"
          className="sm:col-span-2 lg:col-span-1"
        />
        <Select aria-label="Family" value={get('familyId')} onChange={(e) => set({ familyId: e.target.value })}>
          <option value="">All families</option>
          {families.data?.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} ({f.speciesCount})
            </option>
          ))}
        </Select>
        <Select aria-label="Origin" value={get('origin')} onChange={(e) => set({ origin: e.target.value })}>
          <option value="">Any origin</option>
          {SPECIES_ORIGINS.map((o) => (
            <option key={o} value={o}>
              {SPECIES_ORIGIN_LABELS[o]}
            </option>
          ))}
        </Select>
        <Select aria-label="Conservation status" value={get('threatened')} onChange={(e) => set({ threatened: e.target.value })}>
          <option value="">Any status</option>
          <option value="true">Threatened</option>
          <option value="false">Not threatened</option>
        </Select>
        <Select aria-label="Habitat" value={get('habitat')} onChange={(e) => set({ habitat: e.target.value })}>
          <option value="">Any habitat</option>
          {HABITATS.map((h) => (
            <option key={h} value={h}>
              {HABITAT_LABELS[h]}
            </option>
          ))}
        </Select>
        <Select aria-label="Sort" value={get('sort') || 'name'} onChange={(e) => set({ sort: e.target.value === 'name' ? '' : e.target.value })}>
          <option value="name">Sort: Common name</option>
          <option value="scientific">Sort: Scientific name</option>
          <option value="records">Sort: Most recorded</option>
          <option value="recent">Sort: Recently updated</option>
        </Select>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <EmptyState icon={<Leaf />} title="No species match" description="Try a different name or clear some filters." />
      ) : (
        <div className={isFetching ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          <p className="mb-3 text-[13px] text-ink-3" aria-live="polite">
            {data?.total.toLocaleString('en-PH')} species
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data?.items.map((s, i) => (
              <Reveal key={s.id} delay={(i % 4) * 70} className="h-full">
                <SpeciesCard species={s} />
              </Reveal>
            ))}
          </div>
          {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={(p) => set({ page: String(p) })} />}
        </div>
      )}
    </Page>
  );
}
