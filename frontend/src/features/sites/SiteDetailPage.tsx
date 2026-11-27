import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { SITE_PROGRAM_LABELS } from '@shared/constants';
import { batchInputSchema, survivalCheckSchema } from '@shared/schemas';
import type { BatchDTO, SiteDetail } from '@shared/types';
import { ChartFrame } from '@/components/charts/ChartFrame';
import { LineChart } from '@/components/charts/LineChart';
import { Meter } from '@/components/charts/SegmentedBar';
import { SpeciesCombobox } from '@/components/domain/SpeciesCombobox';
import { MiniMap } from '@/components/map/MiniMap';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { DescriptionList, Page, PageHeader, StatTile } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { api, errorMessage } from '@/services/api';
import { cn } from '@/components/ui/cn';
import { useManage } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { usePaths } from '@/lib/area';
import { fmt, todayIso } from '@/lib/format';
import { apiFieldErrors, asNumber, zodErrors } from '@/lib/forms';

/**
 * A planting site. Public Portal: the published site and its survival figures. Admin Panel: plus planting batches,
 * survival counts and editing for site managers.
 */
export default function SiteDetailPage() {
  const id = Number(useParams().id);
  const { user, inAdmin, canEdit, canPublish } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [batchOpen, setBatchOpen] = useState(false);
  const [checkBatch, setCheckBatch] = useState<BatchDTO | null>(null);
  const removal = useRemoval();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['site', id],
    queryFn: async () => (await api.get<{ site: SiteDetail }>(`/api/sites/${id}`)).site,
  });
  const setSite = (site: SiteDetail) => {
    qc.setQueryData(['site', id], site);
    void qc.invalidateQueries({ predicate: (q) => ['sites', 'admin-sites'].includes(String(q.queryKey[0])) });
  };

  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const s = data;
  // Management tools only in the Admin Panel; the API checks every action again.
  const manage = inAdmin && s.canManage;
  const editable = manage && (s.status !== 'published' || canPublish);
  const back = !inAdmin
    ? { to: '/sites', label: 'Planting sites' }
    : canEdit('sites')
      ? { to: '/admin/sites', label: 'Planting sites' }
      : { to: '/admin', label: 'Dashboard' };

  const deleteBatch = async (b: BatchDTO) => {
    if (!(await confirm({ title: 'Delete this batch?', message: `${b.quantity} ${b.species.commonName} and all their survival counts will be removed.`, confirmLabel: 'Delete batch' }))) return;
    try {
      let updated: SiteDetail | null = null;
      await removal.run(
        b.id,
        async () => {
          updated = (await api.del<{ site: SiteDetail }>(`/api/batches/${b.id}`)).site;
        },
        () => {
          if (updated) setSite(updated);
          return Promise.resolve();
        },
      );
      toast.success('Batch deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const deleteCheck = async (checkId: number) => {
    if (!(await confirm({ title: 'Delete this survival count?', confirmLabel: 'Delete' }))) return;
    try {
      setSite((await api.del<{ site: SiteDetail }>(`/api/checks/${checkId}`)).site);
      toast.success('Survival count deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const deleteSite = async () => {
    if (!(await confirm({ title: `Delete ${s.name}?`, message: 'All planting batches and survival counts of this site will be deleted. Tagged trees are kept.', confirmLabel: 'Delete site' }))) return;
    try {
      await api.del(`/api/sites/${s.id}`);
      await qc.invalidateQueries({ predicate: (q) => ['sites', 'admin-sites', 'admin-summary'].includes(String(q.queryKey[0])) });
      toast.success('Site deleted.');
      void navigate(paths.sites);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Page wide>
      <PublishNotice type="sites" id={s.id} title={s.name} status={s.status} adminHref={`/admin/sites/${s.id}`} />
      <PageHeader
        back={back}
        eyebrow={<Badge tone="accent">{SITE_PROGRAM_LABELS[s.program]}</Badge>}
        title={s.name}
        description={s.managingOrg ?? undefined}
        actions={
          manage && (
            <>
              <Button variant="primary" icon={<Plus />} onClick={() => setBatchOpen(true)}>
                Record planting
              </Button>
              {editable && (
                <LinkButton to={`/admin/sites/${s.id}/edit`} icon={<Pencil />}>
                  Edit
                </LinkButton>
              )}
              {user?.role === 'admin' && <IconButton label="Delete site" icon={<Trash2 />} onClick={() => void deleteSite()} />}
            </>
          )
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Seedlings planted" value={fmt.number(s.planted)} />
        <StatTile label="Alive at last count" value={fmt.number(s.alive)} context={s.lastCheckedOn ? fmt.date(s.lastCheckedOn) : 'Not counted yet'} />
        <StatTile label="Survival rate" value={fmt.percent(s.survivalRate, 1)} />
        <StatTile label="Species richness" value={fmt.number(s.diversity.richness)} context={`Shannon H′ ${s.diversity.shannon.toFixed(2)}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card reveal title="Planting batches" padded={false}>
            {s.batches.length === 0 ? (
              <EmptyState
                icon={<ClipboardCheck />}
                title="No plantings recorded"
                description="Record each batch of seedlings planted at this site."
                action={manage ? <Button variant="primary" icon={<Plus />} onClick={() => setBatchOpen(true)}>Record planting</Button> : undefined}
              />
            ) : (
              <ul className="divide-y divide-line">
                {s.batches.map((b) => (
                  <li key={b.id} data-exiting={removal.isExiting(b.id) || undefined} className={cn('px-5 py-4', removal.isExiting(b.id) ? 'animate-exit' : 'animate-enter')}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={paths.species(b.species.id)} className="font-medium text-ink hover:text-accent-ink">
                          {b.species.commonName}
                        </Link>
                        <p className="text-[12.5px] text-ink-3">
                          {fmt.number(b.quantity)} planted on {fmt.date(b.plantedOn)}
                          {b.event && (
                            <>
                              {' '}
                              · <Link to={paths.event(b.event.id)} className="hover:underline">{b.event.title}</Link>
                            </>
                          )}
                        </p>
                      </div>
                      {manage && (
                        <div className="flex gap-1.5">
                          <Button size="sm" icon={<ClipboardCheck />} onClick={() => setCheckBatch(b)}>
                            Count survivors
                          </Button>
                          <IconButton size="sm" label="Delete batch" icon={<Trash2 />} onClick={() => void deleteBatch(b)} />
                        </div>
                      )}
                    </div>
                    <div className="mt-3 max-w-md">
                      <Meter value={b.survivalRate} label={`Survival of ${b.species.commonName}`} />
                    </div>
                    {b.checks.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {b.checks.map((c) => (
                          <li key={c.id} className="inline-flex items-center gap-1 rounded-full bg-subtle px-2.5 py-0.5 text-[12px] text-ink-2">
                            {fmt.date(c.checkedOn)}: <span className="tabular font-medium text-ink">{fmt.number(c.aliveCount)}</span> alive
                            {manage && (
                              <button type="button" aria-label={`Delete count from ${fmt.date(c.checkedOn)}`} onClick={() => void deleteCheck(c.id)} className="ml-0.5 rounded text-ink-3 hover:text-danger-ink">
                                <Trash2 className="size-3" />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {s.survivalTrend.length > 1 && (
            <ChartFrame
              title="Survival over time"
              description="Share of counted seedlings alive at each survival count"
              table={{
                columns: [
                  { key: 'date', label: 'Count date' },
                  { key: 'rate', label: 'Survival', align: 'right' },
                ],
                rows: s.survivalTrend.map((t) => ({ date: fmt.date(t.checkedOn), rate: fmt.percent(t.rate, 1) })),
              }}
            >
              <LineChart
                ariaLabel="Survival rate over time"
                labels={s.survivalTrend.map((t) => t.checkedOn)}
                formatLabel={(l) => fmt.date(l)}
                series={[{ key: 'rate', label: 'Survival', color: 'var(--series-1)', values: s.survivalTrend.map((t) => Math.round(t.rate * 1000) / 10) }]}
                formatValue={(v) => `${v}%`}
                height={200}
              />
            </ChartFrame>
          )}
        </div>

        <aside className="space-y-6">
          <Card reveal title="Site">
            <MiniMap lat={s.centerLat} lng={s.centerLng} ring={s.boundary} />
            <DescriptionList
              className="mt-4"
              items={[
                { label: 'Area', value: s.areaHa ? `${s.areaHa} ha` : 'No boundary drawn' },
                { label: 'Established', value: fmt.date(s.establishedOn) },
                { label: 'Monitoring', value: `Every ${s.monitoringIntervalDays} days` },
                {
                  label: 'Tagged trees',
                  value:
                    inAdmin && s.taggedTrees ? (
                      <Link className="text-accent-ink hover:underline" to={`/admin/trees?siteId=${s.id}`}>
                        {fmt.number(s.taggedTrees)}
                      </Link>
                    ) : (
                      fmt.number(s.taggedTrees)
                    ),
                },
                { label: 'Evenness J′', value: s.diversity.evenness?.toFixed(2) ?? '–' },
                { label: 'Created by', value: s.createdBy?.fullName ?? '–', hidden: !inAdmin },
              ]}
            />
            {s.description && <p className="mt-4 whitespace-pre-line text-[13.5px] text-ink-2">{s.description}</p>}
          </Card>
        </aside>
      </div>

      {batchOpen && <BatchModal siteId={s.id} onClose={() => setBatchOpen(false)} onSaved={setSite} />}
      {checkBatch && <CheckModal batch={checkBatch} onClose={() => setCheckBatch(null)} onSaved={setSite} />}
    </Page>
  );
}

function BatchModal({ siteId, onClose, onSaved }: { siteId: number; onClose: () => void; onSaved: (s: SiteDetail) => void }) {
  const toast = useToast();
  const [speciesId, setSpeciesId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState('');
  const [plantedOn, setPlantedOn] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => api.post<{ site: SiteDetail }>(`/api/sites/${siteId}/batches`, body),
    onSuccess: ({ site }) => {
      onSaved(site);
      toast.success('Planting recorded.');
      onClose();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const body = { speciesId, quantity: asNumber(quantity), plantedOn, notes: notes.trim() || null };
    const parsed = batchInputSchema.safeParse(body);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    save.mutate(body);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Record planting"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Species" htmlFor="batch-species" required error={errors.speciesId}>
          <SpeciesCombobox id="batch-species" value={speciesId} onChange={setSpeciesId} invalid={!!errors.speciesId} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Seedlings planted" htmlFor="batch-qty" required error={errors.quantity}>
            <Input id="batch-qty" type="number" min="1" inputMode="numeric" value={quantity} invalid={!!errors.quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
          <Field label="Planted on" htmlFor="batch-date" required error={errors.plantedOn}>
            <Input id="batch-date" type="date" max={todayIso()} value={plantedOn} onChange={(e) => setPlantedOn(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes" htmlFor="batch-notes" optional>
          <Textarea id="batch-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
        </Field>
      </div>
    </Modal>
  );
}

function CheckModal({ batch, onClose, onSaved }: { batch: BatchDTO; onClose: () => void; onSaved: (s: SiteDetail) => void }) {
  const toast = useToast();
  const [checkedOn, setCheckedOn] = useState(todayIso());
  const [alive, setAlive] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => api.post<{ site: SiteDetail }>(`/api/batches/${batch.id}/checks`, body),
    onSuccess: ({ site }) => {
      onSaved(site);
      toast.success('Survival count saved.');
      onClose();
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = () => {
    const body = { checkedOn, aliveCount: asNumber(alive), notes: notes.trim() || null };
    const parsed = survivalCheckSchema.safeParse(body);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    if ((body.aliveCount ?? 0) > batch.quantity) return setErrors({ aliveCount: `At most ${batch.quantity} (the number planted)` });
    save.mutate(body);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Survival count · ${batch.species.commonName}`}
      description={`${fmt.number(batch.quantity)} seedlings planted on ${fmt.date(batch.plantedOn)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save count
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date counted" htmlFor="check-date" required error={errors.checkedOn}>
            <Input id="check-date" type="date" min={batch.plantedOn} max={todayIso()} value={checkedOn} onChange={(e) => setCheckedOn(e.target.value)} />
          </Field>
          <Field label="Seedlings alive" htmlFor="check-alive" required error={errors.aliveCount}>
            <Input id="check-alive" type="number" min="0" max={batch.quantity} inputMode="numeric" value={alive} invalid={!!errors.aliveCount} onChange={(e) => setAlive(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes" htmlFor="check-notes" optional hint="Causes of mortality, replanting needs…">
          <Textarea id="check-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
        </Field>
      </div>
    </Modal>
  );
}
