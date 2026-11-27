import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { INCIDENT_STATUS_LABELS, INCIDENT_STATUSES, INCIDENT_TYPE_LABELS, type IncidentStatus } from '@shared/constants';
import { formatLatLng } from '@shared/geo';
import type { IncidentDetail } from '@shared/types';
import { IncidentStatusBadge, SeverityBadge } from '@/components/domain/Badges';
import { PhotoGallery } from '@/components/domain/PhotoGallery';
import { MiniMap } from '@/components/map/MiniMap';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Select, Textarea } from '@/components/ui/Form';
import { DescriptionList, Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { api, errorMessage } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { useStaff } from '@/services/queries';

/** An incident report: the reporter follows its progress on the Public Portal; staff handle it in the Admin Panel. */
export default function IncidentDetailPage() {
  const id = Number(useParams().id);
  const { user, inAdmin } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['incident', id],
    queryFn: async () => (await api.get<{ incident: IncidentDetail }>(`/api/incidents/${id}`)).incident,
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const i = data;

  const remove = async () => {
    if (!(await confirm({ title: `Delete incident #${i.id}?`, message: 'The report, its photos and history will be permanently deleted.', confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/api/incidents/${i.id}`);
      await qc.invalidateQueries({ queryKey: ['incidents'] });
      toast.success('Incident deleted.');
      void navigate(paths.incidents);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PageHeader
        back={{ to: paths.incidents, label: inAdmin ? 'Incidents' : 'My incident reports' }}
        eyebrow={
          <div className="flex gap-1.5">
            <SeverityBadge severity={i.severity} />
            <IncidentStatusBadge status={i.status} />
          </div>
        }
        title={`${INCIDENT_TYPE_LABELS[i.type]} #${i.id}`}
        description={`Reported ${fmt.dateTime(i.createdAt)}${i.reporter ? ` by ${i.reporter.fullName}` : i.hideIdentity ? ' anonymously' : ''}`}
        actions={inAdmin && user?.role === 'admin' && <IconButton label="Delete incident" icon={<Trash2 />} onClick={() => void remove()} />}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card title="Report">
            <p className="whitespace-pre-line text-[14.5px] leading-relaxed text-ink">{i.description}</p>
            <div className="mt-4">
              <PhotoGallery photos={i.photos} alt={INCIDENT_TYPE_LABELS[i.type]} emptyText="No photos attached." />
            </div>
          </Card>
          {inAdmin && i.canManage && <StatusForm incident={i} onSaved={(updated) => qc.setQueryData(['incident', id], updated)} />}
          <Card title="Timeline">
            <ol className="relative space-y-5 border-l border-line pl-5">
              {i.updates.map((u) => (
                <li key={u.id} className="relative">
                  <span className="absolute -left-[26px] top-1 size-3 rounded-full border-2 border-surface bg-accent" aria-hidden />
                  <div className="flex flex-wrap items-center gap-2">
                    <IncidentStatusBadge status={u.status} />
                    <span className="text-[12.5px] text-ink-3">
                      {fmt.dateTime(u.createdAt)}
                      {u.author && ` · ${u.author.fullName}`}
                    </span>
                  </div>
                  {u.note && <p className="mt-1.5 text-[14px] text-ink-2">{u.note}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <aside className="space-y-6">
          <Card title="Location">
            <MiniMap lat={i.latitude} lng={i.longitude} zoom={15} />
            <DescriptionList
              className="mt-4"
              items={[
                { label: 'Coordinates', value: formatLatLng(i.latitude, i.longitude, 5) },
                { label: 'Occurred', value: fmt.date(i.occurredOn) },
                { label: 'Tree', value: i.tree ? <Link className="text-accent-ink hover:underline" to={paths.tree(i.tree.id)}>{i.tree.code}</Link> : '–' },
                { label: 'Assigned to', value: i.assignedTo?.fullName ?? 'Nobody yet' },
                { label: 'Resolved', value: i.resolvedAt ? fmt.dateTime(i.resolvedAt) : null, hidden: !i.resolvedAt },
              ]}
            />
          </Card>
        </aside>
      </div>
    </Page>
  );
}

function StatusForm({ incident, onSaved }: { incident: IncidentDetail; onSaved: (i: IncidentDetail) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const staff = useStaff(true);
  const [status, setStatus] = useState<IncidentStatus>(incident.status);
  const [assignedTo, setAssignedTo] = useState(incident.assignedTo ? String(incident.assignedTo.id) : '');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api.patch<{ incident: IncidentDetail }>(`/api/incidents/${incident.id}`, {
        status,
        note: note.trim() || null,
        assignedTo: assignedTo ? Number(assignedTo) : null,
      }),
    onSuccess: async ({ incident: updated }) => {
      onSaved(updated);
      setNote('');
      await qc.invalidateQueries({ queryKey: ['incidents'] });
      await qc.invalidateQueries({ queryKey: ['badge', 'incidents'] });
      toast.success('Incident updated – the reporter has been notified.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const unchanged = status === incident.status && (assignedTo || null) === (incident.assignedTo ? String(incident.assignedTo.id) : null) && !note.trim();
  return (
    <Card title="Update status" description="Each update is added to the timeline and sent to the reporter.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Status" htmlFor="inc-status">
          <Select id="inc-status" value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)}>
            {INCIDENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {INCIDENT_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Assign to" htmlFor="inc-assign">
          <Select id="inc-assign" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
            <option value="">Unassigned</option>
            {staff.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Note" htmlFor="inc-note" optional className="mt-4" hint="Actions taken, agencies contacted…">
        <Textarea id="inc-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      </Field>
      <div className="mt-4 flex justify-end">
        <Button variant="primary" disabled={unchanged} loading={save.isPending} onClick={() => save.mutate()}>
          Save update
        </Button>
      </div>
    </Card>
  );
}
