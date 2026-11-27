import { useQuery } from '@tanstack/react-query';
import { Sprout } from 'lucide-react';
import { Link } from 'react-router';
import { SITE_PROGRAM_LABELS } from '@shared/constants';
import type { DashboardStats } from '@shared/types';
import { Meter } from '@/components/charts/SegmentedBar';
import { Badge } from '@/components/ui/Badge';
import { Page, PageHeader, StatTile } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { api } from '@/services/api';
import { useSites } from '@/services/queries';
import { fmt } from '@/lib/format';

/** Public Portal → Planting sites: published restoration sites (managed in Admin Panel → Planting sites). */
export default function SitesPage() {
  const { data, isLoading, error, refetch } = useSites();
  const overview = useQuery({ queryKey: ['stats', 'public', {}], queryFn: () => api.get<DashboardStats>('/api/stats/public') });
  const planted = data?.reduce((s, x) => s + x.planted, 0) ?? 0;
  const alive = data?.reduce((s, x) => s + (x.alive ?? 0), 0) ?? 0;

  return (
    <Page wide>
      <PageHeader title="Planting sites" description="Reforestation and restoration sites: what was planted, and how many seedlings survive." />
      {data && data.length > 0 && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <StatTile label="Sites" value={fmt.number(data.length)} />
          <StatTile label="Seedlings planted" value={fmt.compact(planted)} />
          <StatTile
            label="Survival (counted batches)"
            value={fmt.percent(overview.data?.totals.survivalRate ?? null)}
            context={`${fmt.compact(alive)} seedlings alive at last count`}
          />
        </div>
      )}
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState icon={<Sprout />} title="No planting sites published yet" description="Restoration sites appear here once they are published." />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((s, i) => (
            <Reveal as="li" key={s.id} delay={(i % 3) * 80} className="h-full">
              <Link
                to={`/sites/${s.id}`}
                className="flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-line-strong hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-[15.5px] font-semibold text-ink">{s.name}</h2>
                  <Badge tone="accent">{SITE_PROGRAM_LABELS[s.program]}</Badge>
                </div>
                <p className="mt-1 text-[13px] text-ink-3">
                  {s.managingOrg ?? 'No managing organisation'}
                  {s.areaHa && ` · ${s.areaHa} ha`}
                </p>
                <dl className="my-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md bg-subtle py-2">
                    <dt className="text-[11.5px] text-ink-3">Planted</dt>
                    <dd className="text-[16px] font-semibold text-ink">{fmt.compact(s.planted)}</dd>
                  </div>
                  <div className="rounded-md bg-subtle py-2">
                    <dt className="text-[11.5px] text-ink-3">Species</dt>
                    <dd className="text-[16px] font-semibold text-ink">{s.speciesCount}</dd>
                  </div>
                  <div className="rounded-md bg-subtle py-2">
                    <dt className="text-[11.5px] text-ink-3">Tagged</dt>
                    <dd className="text-[16px] font-semibold text-ink">{s.taggedTrees}</dd>
                  </div>
                </dl>
                <div className="mt-auto">
                  <p className="mb-1.5 text-[12.5px] text-ink-3">{s.lastCheckedOn ? `Survival at last count (${fmt.date(s.lastCheckedOn)})` : 'Survival'}</p>
                  <Meter value={s.survivalRate} label={`Survival at ${s.name}`} />
                </div>
              </Link>
            </Reveal>
          ))}
        </ul>
      )}
    </Page>
  );
}
