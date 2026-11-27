import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, ShieldCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import {
  INCIDENT_SEVERITIES,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUSES,
  INCIDENT_TYPE_LABELS,
  INCIDENT_TYPES,
} from '@shared/constants';
import type { IncidentSummary, Paginated } from '@shared/types';
import { IncidentStatusBadge, SeverityBadge } from '@/components/domain/Badges';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';

const PAGE_SIZE = 20;

/** Admin Panel → Incidents (every report), or Public Portal → My incident reports (the signed-in person's own). */
export default function IncidentsPage() {
  const { isStaff, user, inAdmin } = useManage();
  const paths = usePaths();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const get = (k: string) => params.get(k) ?? '';
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
    setPage(1);
  };
  // Staff default to open incidents; "all" removes the status filter.
  const statusParam = get('status') || (isStaff ? 'open' : '');
  const query = {
    status: statusParam === 'all' ? '' : statusParam,
    type: get('type'),
    severity: get('severity'),
    assignedToMe: get('assigned'),
    // On the Public Portal everyone – staff included – sees only the reports they made.
    mine: inAdmin ? undefined : 'true',
    page,
    pageSize: PAGE_SIZE,
  };
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['incidents', query],
    queryFn: () => api.get<Paginated<IncidentSummary>>('/api/incidents', query),
    placeholderData: keepPreviousData,
  });

  return (
    <Page wide>
      <PageHeader
        title={isStaff ? 'Incidents' : 'My incident reports'}
        description={
          isStaff
            ? 'Reports of illegal cutting, fire, pests and storm damage. Verify, act and resolve them.'
            : 'Reports you submitted and their progress. Staff are notified of every new report.'
        }
        actions={
          <LinkButton to={paths.newIncident()} variant="primary" icon={<Plus />}>
            Report an incident
          </LinkButton>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select aria-label="Status" value={statusParam} onChange={(e) => set('status', e.target.value)}>
          {isStaff && <option value="open">Open</option>}
          <option value={isStaff ? 'all' : ''}>All statuses</option>
          {INCIDENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {INCIDENT_STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Select aria-label="Type" value={get('type')} onChange={(e) => set('type', e.target.value)}>
          <option value="">All types</option>
          {INCIDENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {INCIDENT_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>
        <Select aria-label="Severity" value={get('severity')} onChange={(e) => set('severity', e.target.value)}>
          <option value="">Any severity</option>
          {INCIDENT_SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {INCIDENT_SEVERITY_LABELS[s]}
            </option>
          ))}
        </Select>
        {isStaff && (
          <Select aria-label="Assignment" value={get('assigned')} onChange={(e) => set('assigned', e.target.value)}>
            <option value="">Assigned to anyone</option>
            <option value="true">Assigned to me</option>
          </Select>
        )}
      </div>
      <Card padded={false}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.items.length ? (
          <EmptyState
            icon={<ShieldCheck />}
            title={isStaff ? 'No incidents match' : 'You have not reported any incidents'}
            description={user ? 'If you witness illegal cutting, fire or damage to trees, report it here.' : undefined}
          />
        ) : (
          <ul className={isFetching ? 'divide-y divide-line opacity-70' : 'divide-y divide-line'}>
            {data.items.map((i) => (
              <li key={i.id}>
                <Link to={paths.incident(i.id)} className="flex flex-wrap items-start gap-3 px-5 py-4 transition-colors hover:bg-hover">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">
                      {INCIDENT_TYPE_LABELS[i.type]} <span className="font-normal text-ink-3">#{i.id}</span>
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[13.5px] text-ink-2">{i.description}</p>
                    <p className="mt-1 text-[12.5px] text-ink-3">
                      {fmt.relative(i.createdAt)}
                      {i.reporter && ` · by ${i.reporter.fullName}`}
                      {i.assignedTo && ` · assigned to ${i.assignedTo.fullName}`}
                      {i.tree && ` · ${i.tree.code}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <SeverityBadge severity={i.severity} />
                    <IncidentStatusBadge status={i.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />}
    </Page>
  );
}
