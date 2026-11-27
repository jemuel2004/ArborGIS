import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileChartColumn, Printer } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { REPORT_DESCRIPTIONS, REPORT_LABELS, REPORT_TYPES, type ReportType } from '@shared/constants';
import type { ReportResult } from '@shared/types';
import { LogoMark } from '@/layouts/Logo';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Field, Input, Select } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api, buildUrl } from '@/services/api';
import { fmt, todayIso } from '@/lib/format';
import { useSites } from '@/services/queries';
import { StatsOverview } from '@/features/stats/StatsOverview';

type View = 'overview' | 'download';
const VIEWS: { value: View; label: string }[] = [
  { value: 'overview', label: 'Charts' },
  { value: 'download', label: 'Printable reports' },
];

/** Admin Panel → Statistics & reports: the one place for numbers – charts of every active record, and reports to print or download. */
export default function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'download' ? 'download' : 'overview';
  return (
    <Page wide>
      <PageHeader
        title="Statistics & reports"
        description={view === 'overview' ? 'Every active record, including those still waiting for review.' : 'Print to PDF or download for Excel.'}
      />
      <Tabs
        label="View"
        value={view}
        onChange={(v) => setParams(v === 'overview' ? {} : { view: v }, { replace: true })}
        tabs={VIEWS}
        className="no-print mb-5"
      />
      {view === 'overview' ? <StatsOverview source="staff" /> : <ReportBuilder />}
    </Page>
  );
}

function ReportBuilder() {
  const sites = useSites();
  const [type, setType] = useState<ReportType>('species_inventory');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [siteId, setSiteId] = useState('');
  const params = { type, from: from || undefined, to: to || undefined, siteId: type === 'survival' ? siteId || undefined : undefined };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['report', params],
    queryFn: () => api.get<ReportResult>('/api/stats/reports', params),
  });
  const periodUsed = type !== 'threatened_species' && type !== 'carbon';

  return (
    <>
      <div className="no-print mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Report type">
        {REPORT_TYPES.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={type === r}
            onClick={() => setType(r)}
            className={cn(
              'rounded-lg border p-4 text-left transition-[border-color,background-color]',
              type === r ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong',
            )}
          >
            <span className={cn('block text-[14.5px] font-semibold', type === r ? 'text-accent-ink' : 'text-ink')}>{REPORT_LABELS[r]}</span>
            <span className="mt-0.5 block text-[13px] text-ink-2">{REPORT_DESCRIPTIONS[r]}</span>
          </button>
        ))}
      </div>
      <Card className="no-print mb-6">
        <div className="flex flex-wrap items-end gap-3">
          {periodUsed && (
            <>
              <Field label="From" htmlFor="rep-from">
                <Input id="rep-from" type="date" value={from} max={to || todayIso()} onChange={(e) => setFrom(e.target.value)} className="w-44" />
              </Field>
              <Field label="To" htmlFor="rep-to">
                <Input id="rep-to" type="date" value={to} min={from} max={todayIso()} onChange={(e) => setTo(e.target.value)} className="w-44" />
              </Field>
            </>
          )}
          {type === 'survival' && (
            <Field label="Planting site" htmlFor="rep-site">
              <Select id="rep-site" value={siteId} onChange={(e) => setSiteId(e.target.value)} className="w-64">
                <option value="">All sites</option>
                {sites.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="ml-auto flex gap-2">
            <Button icon={<Printer />} disabled={!data} onClick={() => window.print()}>
              Print / PDF
            </Button>
            <a
              href={buildUrl('/api/stats/reports', { ...params, format: 'csv' })}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-on-accent shadow-xs hover:bg-accent-hover [&_svg]:size-[18px]"
            >
              <Download aria-hidden /> Download CSV
            </a>
          </div>
        </div>
      </Card>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <LoadingRows />
      ) : (
        <article className={cn('print-plain rounded-lg border border-line bg-surface p-6 shadow-xs transition-opacity', isFetching && 'opacity-60')}>
          <header className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
            <div className="flex items-center gap-3">
              <LogoMark className="size-10" />
              <div>
                <h2 className="text-[1.25rem] font-semibold text-ink">{data.title}</h2>
                <p className="text-[13px] text-ink-3">
                  {data.period.from || data.period.to
                    ? `${data.period.from ? fmt.date(data.period.from) : 'Beginning'} – ${data.period.to ? fmt.date(data.period.to) : 'today'}`
                    : 'All records'}{' '}
                  · Generated {fmt.dateTime(data.generatedAt)}
                </p>
              </div>
            </div>
          </header>
          {data.summary.length > 0 && (
            <dl className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.summary.map((s) => (
                <div key={s.label} className="rounded-md bg-subtle p-3">
                  <dt className="text-[12px] text-ink-3">{s.label}</dt>
                  <dd className="mt-0.5 text-[15px] font-semibold text-ink">{s.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {data.rows.length === 0 ? (
            <EmptyState icon={<FileChartColumn />} title="No data for this report and period" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead>
                  <tr className="border-b-2 border-line text-left text-ink-2">
                    {data.columns.map((c) => (
                      <th key={c.key} scope="col" className={cn('px-2 py-2 font-semibold', c.align === 'right' && 'text-right')}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row, i) => (
                    <tr key={i} className="border-b border-line">
                      {data.columns.map((c) => (
                        <td key={c.key} className={cn('px-2 py-1.5 text-ink', c.align === 'right' && 'tabular text-right')}>
                          {row[c.key] ?? '–'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-[12px] text-ink-3">{fmt.plural(data.rows.length, 'row')}</p>
            </div>
          )}
        </article>
      )}
    </>
  );
}
