import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { HEALTH_LABELS, INCIDENT_TYPE_LABELS, SPECIES_ORIGIN_LABELS, type SpeciesOrigin } from '@shared/constants';
import type { DashboardStats } from '@shared/types';
import { BarList } from '@/components/charts/BarList';
import { ChartFrame, LegendItem } from '@/components/charts/ChartFrame';
import { LineChart } from '@/components/charts/LineChart';
import { Meter, SegmentedBar } from '@/components/charts/SegmentedBar';
import { cn } from '@/components/ui/cn';
import { Input } from '@/components/ui/Form';
import { StatTile } from '@/components/ui/Layout';
import { Skeleton } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { usePaths } from '@/lib/area';
import { fmt, todayIso } from '@/lib/format';
import { api } from '@/services/api';

type Preset = 'all' | '24m' | '90d' | 'ytd' | 'custom';
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'ytd', label: 'This year' },
  { id: '24m', label: 'Last 24 months' },
  { id: 'custom', label: 'Custom' },
];

function rangeFor(preset: Preset, custom: { from: string; to: string }): { from?: string; to?: string } {
  const today = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  switch (preset) {
    case '90d':
      return { from: iso(new Date(today.getTime() - 89 * 86_400_000)), to: todayIso() };
    case 'ytd':
      return { from: `${today.getFullYear()}-01-01`, to: todayIso() };
    case '24m':
      return { from: iso(new Date(today.getFullYear(), today.getMonth() - 23, 1)), to: todayIso() };
    case 'custom':
      return { from: custom.from || undefined, to: custom.to || undefined };
    default:
      return {};
  }
}

const ORIGIN_COLORS: Record<SpeciesOrigin | 'unidentified', { color: string; ink?: string }> = {
  endemic: { color: 'var(--series-1)' },
  native: { color: 'var(--series-3)' },
  introduced: { color: 'var(--series-2)' },
  invasive: { color: 'var(--series-4)', ink: '#0b0b0b' },
  unidentified: { color: 'var(--series-5)' },
};

/**
 * Statistics with a period picker. `public` uses only published, expert-verified information (Public Portal);
 * `staff` covers every active record and adds the review backlog and incident reports (Admin Panel).
 */
export function StatsOverview({ source }: { source: 'public' | 'staff' }) {
  const [preset, setPreset] = useState<Preset>('all');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const range = rangeFor(preset, custom);
  const paths = usePaths();
  const staff = source === 'staff';
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['stats', source, range],
    queryFn: () => api.get<DashboardStats>(staff ? '/api/stats/overview' : '/api/stats/public', range),
    placeholderData: keepPreviousData,
  });
  const t = data?.totals;
  const sitesPath = staff ? '/admin/sites' : '/sites';

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Time range">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={preset === p.id}
            onClick={() => setPreset(p.id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors',
              preset === p.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:bg-hover',
            )}
          >
            {preset === p.id && <Check className="size-4" strokeWidth={2.75} aria-hidden />}
            {p.label}
          </button>
        ))}
        {preset === 'custom' && (
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="From" value={custom.from} max={custom.to || todayIso()} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="h-9 w-40" />
            <span className="text-ink-3">–</span>
            <Input type="date" aria-label="To" value={custom.to} min={custom.from} max={todayIso()} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="h-9 w-40" />
          </div>
        )}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading || !data || !t ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : (
        <div className={cn('space-y-6 transition-opacity', isFetching && 'opacity-60')}>
          <section className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)]">
            <div className="flex flex-col justify-between rounded-lg border border-line bg-surface p-6 shadow-xs">
              <div>
                <p className="text-[13px] text-ink-3">{staff ? 'Trees recorded' : 'Verified tree records'}</p>
                <p className="mt-1 text-[3.25rem] font-semibold leading-none tracking-tight text-ink">{fmt.number(t.trees)}</p>
                <p className="mt-2 text-[13.5px] text-ink-2">
                  {fmt.number(t.recordedInPeriod)} recorded in the selected period · {fmt.number(t.alive)} alive
                </p>
              </div>
              {staff && t.pendingReview !== null ? (
                <div className="mt-5">
                  <p className="mb-1.5 text-[12.5px] text-ink-3">Verified by experts</p>
                  <Meter value={t.verifiedShare} label="Share of records verified" thresholds={[0.4, 0.7]} />
                  <p className="mt-1.5 text-[12.5px] text-ink-3">{fmt.plural(t.pendingReview, 'record')} awaiting review</p>
                </div>
              ) : (
                <p className="mt-5 text-[12.5px] text-ink-3">Every record shown here was checked by an expert validator.</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <StatTile label="Species recorded" value={fmt.number(t.species)} />
              <StatTile label="Threatened species" value={fmt.number(t.threatenedSpecies)} to={staff ? undefined : '/conservation'} />
              <StatTile label="CO₂ stored" value={`${fmt.compact(t.co2eTonnes)} t`} context="Living trees, above ground" />
              <StatTile label="Seedlings planted" value={fmt.compact(t.planted)} to={sitesPath} />
              <StatTile label="Seedling survival" value={fmt.percent(t.survivalRate)} context="At the latest counts" to={sitesPath} />
              {staff && t.openIncidents !== null ? (
                <StatTile label="Open incidents" value={fmt.number(t.openIncidents)} context={`${fmt.number(t.contributors)} contributors`} to="/admin/incidents" />
              ) : (
                <StatTile label="Contributors" value={fmt.number(t.contributors)} context="People whose records were verified" />
              )}
            </div>
          </section>

          <ChartFrame
            title="Activity per month"
            description={staff ? 'New trees recorded and measurements taken' : 'Verified trees by month recorded, and their measurements'}
            legend={
              <div className="flex gap-4">
                <LegendItem color="var(--series-1)" label="Trees recorded" shape="line" />
                <LegendItem color="var(--series-2)" label="Measurements" shape="line" />
              </div>
            }
            table={{
              columns: [
                { key: 'month', label: 'Month' },
                { key: 'trees', label: 'Trees recorded', align: 'right' },
                { key: 'measurements', label: 'Measurements', align: 'right' },
              ],
              rows: data.monthly.map((m) => ({ month: fmt.month(m.month), trees: fmt.number(m.trees), measurements: fmt.number(m.measurements) })),
            }}
          >
            <LineChart
              ariaLabel="Trees recorded and measurements per month"
              labels={data.monthly.map((m) => m.month)}
              formatLabel={(l) => fmt.month(l)}
              series={[
                { key: 'trees', label: 'Trees recorded', color: 'var(--series-1)', values: data.monthly.map((m) => m.trees) },
                { key: 'measurements', label: 'Measurements', color: 'var(--series-2)', values: data.monthly.map((m) => m.measurements) },
              ]}
            />
          </ChartFrame>

          <div className="grid gap-6 lg:grid-cols-2">
            <ChartFrame title="Most recorded species" description="Living trees">
              {data.topSpecies.length ? (
                <BarList
                  ariaLabel="Most recorded species"
                  items={data.topSpecies.map((s) => ({
                    key: s.species.id,
                    label: s.species.commonName,
                    hint: s.species.scientificName,
                    value: s.count,
                    href: paths.species(s.species.id),
                  }))}
                />
              ) : (
                <p className="text-[14px] text-ink-3">No identified trees yet.</p>
              )}
            </ChartFrame>
            <div className="space-y-6">
              <ChartFrame
                title="Native or introduced?"
                description="Living trees by species origin"
                table={{
                  columns: [
                    { key: 'origin', label: 'Origin' },
                    { key: 'count', label: 'Trees', align: 'right' },
                  ],
                  rows: data.origin.map((o) => ({ origin: o.origin === 'unidentified' ? 'Unidentified' : SPECIES_ORIGIN_LABELS[o.origin], count: fmt.number(o.count) })),
                }}
              >
                <SegmentedBar
                  ariaLabel="Living trees by species origin"
                  segments={(['endemic', 'native', 'introduced', 'invasive', 'unidentified'] as const).map((key) => ({
                    key,
                    label: key === 'unidentified' ? 'Unidentified' : SPECIES_ORIGIN_LABELS[key],
                    value: data.origin.find((o) => o.origin === key)?.count ?? 0,
                    color: ORIGIN_COLORS[key].color,
                    ink: ORIGIN_COLORS[key].ink,
                  }))}
                />
              </ChartFrame>
              <ChartFrame title="Diversity" description="Living, identified trees">
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    ['Richness (S)', fmt.number(data.diversity.richness)],
                    ['Shannon H′', data.diversity.shannon.toFixed(2)],
                    ['Simpson 1−D', data.diversity.simpson.toFixed(2)],
                    ['Evenness J′', data.diversity.evenness?.toFixed(2) ?? '–'],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-md bg-subtle p-3">
                      <dt className="text-[12px] text-ink-3">{label}</dt>
                      <dd className="tabular text-[17px] font-semibold text-ink">{value}</dd>
                    </div>
                  ))}
                </dl>
              </ChartFrame>
            </div>
          </div>

          <div className={cn('grid gap-6', staff ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
            <ChartFrame title="Conservation status" description="Living trees by the species’ status">
              <BarList ariaLabel="Living trees by conservation status" items={data.conservation.map((c) => ({ key: c.status, label: c.label, value: c.count }))} />
            </ChartFrame>
            <ChartFrame title="Tree condition" description="At the latest measurement">
              {data.health.length ? (
                <BarList ariaLabel="Trees by latest condition" items={data.health.map((h) => ({ key: h.health, label: HEALTH_LABELS[h.health], value: h.count }))} />
              ) : (
                <p className="text-[14px] text-ink-3">No measurements yet.</p>
              )}
            </ChartFrame>
            {staff && (
              <ChartFrame title="Incidents by type" description="Reported in the selected period">
                {data.incidents.length ? (
                  <BarList ariaLabel="Incidents by type" items={data.incidents.map((i) => ({ key: i.type, label: INCIDENT_TYPE_LABELS[i.type], value: i.count }))} />
                ) : (
                  <p className="text-[14px] text-ink-3">No incidents reported in this period.</p>
                )}
              </ChartFrame>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
