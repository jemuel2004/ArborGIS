import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pentagon, Undo2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { SITE_PROGRAM_LABELS, SITE_PROGRAMS, type SiteProgram } from '@shared/constants';
import type { LngLat } from '@shared/geo';
import { siteInputSchema } from '@shared/schemas';
import type { SiteDetail } from '@shared/types';
import { BasemapSwitcher } from '@/components/map/BasemapSwitcher';
import type { BasemapId } from '@/components/map/leaflet';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { useManage } from '@/hooks/auth';
import { api, errorMessage } from '@/services/api';
import { todayIso } from '@/lib/format';
import { apiFieldErrors, asNumber, zodErrors } from '@/lib/forms';
import { DrawController, type DrawState } from '@/features/map/drawTools';

const SITE_KEYS = ['sites', 'site-shapes', 'admin-sites', 'admin-summary'];

export default function SiteFormPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['site', Number(id)],
    queryFn: async () => (await api.get<{ site: SiteDetail }>(`/api/sites/${id}`)).site,
    enabled: !!id,
  });
  if (id && isLoading) return <LoadingPage />;
  if (id && (error || !data)) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  return <SiteForm key={data?.id ?? 'new'} site={data} />;
}

/** Admin Panel: create or edit a planting site (new sites are drafts until an administrator publishes them). */
function SiteForm({ site }: { site?: SiteDetail }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { canPublish } = useManage();
  const published = site?.status === 'published';
  const [name, setName] = useState(site?.name ?? '');
  const [program, setProgram] = useState<SiteProgram>(site?.program ?? 'ngp');
  const [managingOrg, setManagingOrg] = useState(site?.managingOrg ?? '');
  const [establishedOn, setEstablishedOn] = useState(site?.establishedOn ?? '');
  const [interval, setMonitorInterval] = useState(String(site?.monitoringIntervalDays ?? 90));
  const [description, setDescription] = useState(site?.description ?? '');
  const [drawState, setDrawState] = useState<DrawState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [basemap, setBasemap] = useState<BasemapId>('satellite');
  const { ref, map } = useLeafletMap(site ? { center: [site.centerLat, site.centerLng], zoom: 16, scale: true } : { scale: true }, basemap);
  const ctrl = useRef<DrawController | null>(null);
  const initialRing = useRef(site?.boundary ?? null);

  useEffect(() => {
    if (!map) return;
    const c = new DrawController(map, 'polygon', setDrawState);
    ctrl.current = c;
    if (initialRing.current) c.load(initialRing.current);
    return () => {
      c.destroy();
      ctrl.current = null;
    };
  }, [map]);

  const save = useMutation({
    mutationFn: async ({ body, publish }: { body: unknown; publish: boolean }) => {
      const res = site ? await api.put<{ site: SiteDetail }>(`/api/sites/${site.id}`, body) : await api.post<{ site: SiteDetail }>('/api/sites', body);
      if (publish) await api.patch(`/api/sites/${res.site.id}/status`, { status: 'published' });
      return { ...res, publish };
    },
    onSuccess: async ({ site: saved, publish }) => {
      await qc.invalidateQueries({ predicate: (q) => SITE_KEYS.includes(String(q.queryKey[0])) || q.queryKey[0] === 'site' });
      toast.success(
        publish
          ? `${saved.name} is published.`
          : published
            ? 'Changes saved and live on the public site.'
            : canPublish
              ? 'Draft saved.'
              : 'Draft saved. An administrator will review and publish it.',
      );
      void navigate(`/admin/sites/${saved.id}`);
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });

  const submit = (publish: boolean) => {
    const points = drawState?.points ?? [];
    const ring: LngLat[] | null = drawState?.finished && points.length >= 3 ? [...points, points[0]!] : null;
    const body = {
      name,
      program,
      managingOrg: managingOrg.trim() || null,
      establishedOn: establishedOn || null,
      boundary: ring,
      centerLat: ring ? null : (site?.centerLat ?? null),
      centerLng: ring ? null : (site?.centerLng ?? null),
      monitoringIntervalDays: asNumber(interval) ?? 90,
      description: description.trim() || null,
    };
    const parsed = siteInputSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    save.mutate({ body, publish });
  };

  const pointCount = drawState?.points.length ?? 0;
  return (
    <Page>
      <PageHeader
        back={site ? { to: `/admin/sites/${site.id}`, label: 'Back to site' } : { to: '/admin/sites', label: 'Planting sites' }}
        title={site ? `Edit ${site.name}` : 'New planting site'}
      />
      {site && <PublishNotice type="sites" id={site.id} title={site.name} status={site.status} />}
      <div className="space-y-6">
        <Card title="Boundary" description="Click the map to add the corners of the site; click the first corner (or Finish) to close it. The area is calculated automatically.">
          <div className="overflow-hidden rounded-lg border border-line">
            <div className="relative">
              <div ref={ref} className="z-0 h-96 w-full" role="application" aria-label="Draw the site boundary" />
              <div className="absolute left-2 top-2 z-[500]">
                <BasemapSwitcher value={basemap} onChange={setBasemap} />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-subtle px-3 py-2.5">
              <span className="flex items-center gap-2 text-[13px] text-ink-2" aria-live="polite">
                <Pentagon className="size-4 text-ink-3" aria-hidden />
                {drawState?.summary ?? 'Click the map to add corners'}
              </span>
              <div className="flex gap-2">
                <Button size="sm" icon={<Undo2 />} disabled={pointCount === 0} onClick={() => ctrl.current?.undo()}>
                  Undo
                </Button>
                <Button size="sm" icon={<Check />} disabled={pointCount < 3 || drawState?.finished} onClick={() => ctrl.current?.finish()}>
                  Finish
                </Button>
              </div>
            </div>
          </div>
          {errors.boundary && <p className="mt-2 text-[12.5px] text-danger-ink">{errors.boundary}</p>}
        </Card>

        <Card title="Details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Site name" htmlFor="site-name" required error={errors.name}>
              <Input id="site-name" value={name} invalid={!!errors.name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </Field>
            <Field label="Program" htmlFor="site-program" required>
              <Select id="site-program" value={program} onChange={(e) => setProgram(e.target.value as SiteProgram)}>
                {SITE_PROGRAMS.map((p) => (
                  <option key={p} value={p}>
                    {SITE_PROGRAM_LABELS[p]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Managing organisation" htmlFor="site-org" optional>
              <Input id="site-org" value={managingOrg} onChange={(e) => setManagingOrg(e.target.value)} maxLength={160} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Established" htmlFor="site-est" optional error={errors.establishedOn}>
                <Input id="site-est" type="date" max={todayIso()} value={establishedOn} onChange={(e) => setEstablishedOn(e.target.value)} />
              </Field>
              <Field label="Monitor every" htmlFor="site-interval" error={errors.monitoringIntervalDays}>
                <Input id="site-interval" type="number" min="7" max="730" suffix="days" value={interval} onChange={(e) => setMonitorInterval(e.target.value)} />
              </Field>
            </div>
          </div>
          <Field label="Description" htmlFor="site-desc" optional className="mt-4">
            <Textarea id="site-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
          </Field>
        </Card>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p className="mr-auto text-[13px] text-ink-3">
            {published ? 'Published – saving updates the public site right away.' : 'Not public until an administrator publishes it.'}
          </p>
          <Button onClick={() => void navigate(-1)}>Cancel</Button>
          {published ? (
            <Button variant="primary" loading={save.isPending} onClick={() => submit(false)}>
              Save changes
            </Button>
          ) : (
            <>
              <Button variant={canPublish ? 'secondary' : 'primary'} loading={save.isPending && !save.variables?.publish} onClick={() => submit(false)}>
                Save draft
              </Button>
              {canPublish && (
                <Button variant="primary" loading={save.isPending && !!save.variables?.publish} onClick={() => submit(true)}>
                  Save and publish
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </Page>
  );
}
