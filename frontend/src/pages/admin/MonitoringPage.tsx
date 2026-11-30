import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ClipboardCheck, Plus, Sprout, Wind } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import type { MonitoringOverview } from '@shared/types';
import { HealthBadge } from '@/components/domain/Badges';
import { Meter } from '@/components/charts/SegmentedBar';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, Input } from '@/components/ui/Form';
import { Page, PageHeader, StatTile } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingPage } from '@/components/ui/States';
import { api } from '@/services/api';
import { fmt } from '@/lib/format';
import { MeasurementModal } from '@/features/trees/MeasurementModal';

export default function MonitoringPage() {
  const navigate = useNavigate();
  const [label, setLabel] = useState('');
  const [measuring, setMeasuring] = useState<{ id: number; code: string } | null>(null);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['monitoring'],
    queryFn: () => api.get<MonitoringOverview>('/api/stats/monitoring'),
  });

  const startAssessment = (e: FormEvent) => {
    e.preventDefault();
    if (label.trim().length < 2) return;
    void navigate(`/admin/map?assess=${encodeURIComponent(label.trim())}`);
  };

  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;

  return (
    <Page wide>
      <PageHeader title="Monitoring" />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <StatTile label="Trees due for a visit" value={fmt.number(data.dueCount)} icon={<CalendarClock />} context="Past their monitoring interval" />
        <StatTile label="Overdue by 30+ days" value={fmt.number(data.overdueCount)} icon={<ClipboardCheck />} context="Prioritise these first" />
        <StatTile label="Sites needing a survival count" value={fmt.number(data.sitesNeedingCheck.length)} icon={<Sprout />} to="/admin/sites" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card title="Due for measurement" description="Least recently measured first (top 50)" padded={false}>
            {data.due.length === 0 ? (
              <EmptyState icon={<ClipboardCheck />} title="All caught up" description="Every living tree has been measured within its interval." />
            ) : (
              <ul className="divide-y divide-line">
                {data.due.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <Link to={`/admin/trees/${t.id}`} className="-my-1.5 inline-block py-1.5 font-medium text-ink hover:text-accent-ink">
                        {t.species?.commonName ?? t.suggestedName ?? 'Unidentified tree'}
                      </Link>
                      <p className="text-[12.5px] text-ink-3">
                        {t.code}
                        {t.site && ` · ${t.site.name}`} ·{' '}
                        {t.daysSinceMeasured == null ? 'never measured' : `last measured ${fmt.plural(t.daysSinceMeasured, 'day')} ago`}
                      </p>
                    </div>
                    {t.latestMeasurement && <HealthBadge health={t.latestMeasurement.health} />}
                    <Button size="sm" icon={<Plus />} onClick={() => setMeasuring({ id: t.id, code: t.code })}>
                      Measure
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Recent measurements" padded={false}>
            <ul className="divide-y divide-line">
              {data.recent.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <Link to={`/admin/trees/${m.tree.id}`} className="-my-1.5 inline-block py-1.5 text-[14px] font-medium text-ink hover:text-accent-ink">
                      {m.tree.species?.commonName ?? 'Unidentified'} · {m.tree.code}
                    </Link>
                    <p className="text-[12.5px] text-ink-3">
                      {fmt.date(m.observedOn)} · {m.recordedBy?.fullName ?? 'Unknown'}
                      {m.assessmentLabel && ` · ${m.assessmentLabel}`}
                      {m.dbhCm != null && ` · DBH ${m.dbhCm} cm`}
                    </p>
                  </div>
                  <HealthBadge health={m.health} />
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card title="Rapid damage assessment" description="After a typhoon or flood, walk the area and tag every tree’s condition from the map.">
            <form onSubmit={startAssessment} className="space-y-3">
              <Field label="Assessment name" htmlFor="assess-label" hint="Shown on every record, e.g. the typhoon’s name">
                <Input id="assess-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Typhoon assessment – Nov 2026" maxLength={80} />
              </Field>
              <Button type="submit" variant="primary" block icon={<Wind />} disabled={label.trim().length < 2}>
                Start on the map
              </Button>
            </form>
          </Card>

          <Card title="Sites needing a survival count">
            {data.sitesNeedingCheck.length === 0 ? (
              <p className="text-[14px] text-ink-3">All planting sites are up to date.</p>
            ) : (
              <ul className="space-y-4">
                {data.sitesNeedingCheck.map((s) => (
                  <li key={s.id}>
                    <Link to={`/admin/sites/${s.id}`} className="-my-1.5 inline-block py-1.5 text-[14px] font-medium text-ink hover:text-accent-ink">
                      {s.name}
                    </Link>
                    <p className="mb-1.5 text-[12.5px] text-ink-3">{s.lastCheckedOn ? `Last counted ${fmt.date(s.lastCheckedOn)}` : 'Never counted'}</p>
                    <Meter value={s.survivalRate} label={`Survival at ${s.name}`} />
                  </li>
                ))}
              </ul>
            )}
            <LinkButton to="/admin/sites" size="sm" block className="mt-4">
              All planting sites
            </LinkButton>
          </Card>
        </aside>
      </div>
      {measuring && (
        <MeasurementModal
          open
          onClose={() => {
            setMeasuring(null);
            void refetch();
          }}
          treeId={measuring.id}
          treeCode={measuring.code}
        />
      )}
    </Page>
  );
}
