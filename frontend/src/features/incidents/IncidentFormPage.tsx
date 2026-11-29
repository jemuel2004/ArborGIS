import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import {
  INCIDENT_SEVERITIES,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_TYPE_LABELS,
  INCIDENT_TYPES,
  type IncidentSeverity,
  type IncidentType,
} from '@shared/constants';
import { incidentCreateSchema } from '@shared/schemas';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, ChipGroup, Field, Input, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { errorMessage } from '@/services/api';
import { usePaths } from '@/lib/area';
import { todayIso } from '@/lib/format';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { locationFromParams } from '@/lib/location';
import { submitOrQueue } from '@/services/offline';

export default function IncidentFormPage() {
  const [params] = useSearchParams();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState<IncidentType | null>(null);
  const [severity, setSeverity] = useState<IncidentSeverity>('medium');
  const [description, setDescription] = useState('');
  // Reporting from a tree's page starts at the tree's location; it can still be moved on the map.
  const [location, setLocation] = useState<PickedLocation | null>(() => locationFromParams(params));
  const [occurredOn, setOccurredOn] = useState(todayIso());
  const [treeCode, setTreeCode] = useState(params.get('tree') ?? '');
  const [hideIdentity, setHideIdentity] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const data = {
      type,
      severity,
      description: description.trim(),
      latitude: location?.lat,
      longitude: location?.lng,
      occurredOn: occurredOn || null,
      treeCode: treeCode.trim() || null,
      hideIdentity,
      photoParts: photos.map((p) => p.part),
      clientId: crypto.randomUUID(),
    };
    const parsed = incidentCreateSchema.safeParse(data);
    const found = parsed.success ? {} : zodErrors(parsed.error);
    if (!location) found.latitude = 'Mark where the incident happened';
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error('Please check the highlighted fields.');
      return;
    }
    setSaving(true);
    try {
      const res = await submitOrQueue<{ id: number }>({
        kind: 'incident',
        path: '/api/incidents',
        label: `${INCIDENT_TYPE_LABELS[type!]} report`,
        data,
        photos: photos.map((p) => ({ blob: p.blob, name: p.name })),
      });
      if (res.queued) {
        toast.info('No connection – your report was saved on this device and will be sent automatically.');
        void navigate('/account?tab=offline');
      } else {
        await qc.invalidateQueries({ queryKey: ['incidents'] });
        toast.success('Report sent. Field staff have been notified.');
        void navigate(paths.incident(res.result.id));
      }
    } catch (err) {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page>
      <PageHeader
        back={{ to: paths.incidents, label: paths.incidents === '/admin/incidents' ? 'Incidents' : 'My incident reports' }}
        title="Report an incident"
        description="Illegal cutting, kaingin, fire, pests or storm damage. If anyone is in danger, call 911 first."
      />
      <div className="space-y-6">
        <Card title="What happened?">
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-[13px] font-medium text-ink">
                Type <span className="text-danger-ink" aria-hidden>*</span>
              </p>
              <ChipGroup<IncidentType>
                label="Incident type"
                multiple={false}
                options={INCIDENT_TYPES.map((t) => ({ value: t, label: INCIDENT_TYPE_LABELS[t] }))}
                value={type ? [type] : []}
                onChange={(v) => setType(v[0] ?? null)}
              />
              {errors.type && <p role="alert" className="mt-1.5 text-[12.5px] text-danger-ink">{errors.type}</p>}
            </div>
            <div>
              <p className="mb-2 text-[13px] font-medium text-ink">How serious is it?</p>
              <ChipGroup<IncidentSeverity>
                label="Severity"
                multiple={false}
                options={INCIDENT_SEVERITIES.map((s) => ({ value: s, label: INCIDENT_SEVERITY_LABELS[s] }))}
                value={[severity]}
                onChange={(v) => v[0] && setSeverity(v[0])}
              />
            </div>
            <Field label="Description" htmlFor="inc-desc" required error={errors.description} hint="What did you see, how many trees, any people or vehicles involved?">
              <Textarea id="inc-desc" rows={4} value={description} invalid={!!errors.description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="When did it happen?" htmlFor="inc-date" optional error={errors.occurredOn}>
                <Input id="inc-date" type="date" max={todayIso()} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} />
              </Field>
              <Field label="Tree code" htmlFor="inc-tree" optional hint="If a tagged tree is affected, e.g. ARB-000123" error={errors.treeCode}>
                <Input id="inc-tree" value={treeCode} invalid={!!errors.treeCode} onChange={(e) => setTreeCode(e.target.value)} maxLength={20} />
              </Field>
            </div>
          </div>
        </Card>
        <Card title="Where?">
          <LocationPicker value={location} onChange={setLocation} />
          {errors.latitude && <p role="alert" className="mt-2 text-[12.5px] text-danger-ink">{errors.latitude}</p>}
        </Card>
        <Card title="Photos" description="Optional, but photos help staff assess the situation quickly.">
          <PhotoPicker photos={photos} onChange={setPhotos} />
        </Card>
        <Card>
          <Checkbox
            label="Hide my identity"
            description="Field staff will not see who reported this. Only administrators can, for accountability."
            checked={hideIdentity}
            onChange={(e) => setHideIdentity(e.target.checked)}
          />
        </Card>
        <div className="flex justify-end gap-2">
          <Button onClick={() => void navigate(-1)}>Cancel</Button>
          <Button variant="danger" loading={saving} onClick={() => void submit()}>
            Send report
          </Button>
        </div>
      </div>
    </Page>
  );
}
