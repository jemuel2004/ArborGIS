import {
  HEALTH_LABELS,
  HEALTH_STATES,
  PHENOLOGY_LABELS,
  PHENOLOGY_STAGES,
  THREAT_LABELS,
  THREATS,
  type HealthState,
  type PhenologyStage,
  type Threat,
} from '@shared/constants';
import { ChipGroup, Field, Input, Textarea } from '@/components/ui/Form';
import { todayIso } from '@/lib/format';
import type { MeasurementDraft } from './measurement';

/** Inputs for one monitoring visit: date, DBH, height, crown, condition, phenology and threats. */
export function MeasurementEditor({
  value,
  onChange,
  errors = {},
  prefix = '',
  idPrefix = 'm',
}: {
  value: MeasurementDraft;
  onChange: (next: MeasurementDraft) => void;
  errors?: Record<string, string>;
  prefix?: string;
  idPrefix?: string;
}) {
  const set = <K extends keyof MeasurementDraft>(key: K, v: MeasurementDraft[K]) => onChange({ ...value, [key]: v });
  const err = (k: string) => errors[`${prefix}${k}`];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Date" htmlFor={`${idPrefix}-date`} error={err('observedOn')} required>
          <Input id={`${idPrefix}-date`} type="date" min="1900-01-01" max={todayIso()} value={value.observedOn} invalid={!!err('observedOn')} onChange={(e) => set('observedOn', e.target.value)} />
        </Field>
        <Field label="DBH" htmlFor={`${idPrefix}-dbh`} error={err('dbhCm')} hint="At 1.3 m">
          <Input id={`${idPrefix}-dbh`} type="number" inputMode="decimal" step="0.1" min="0" suffix="cm" value={value.dbhCm} invalid={!!err('dbhCm')} onChange={(e) => set('dbhCm', e.target.value)} />
        </Field>
        <Field label="Height" htmlFor={`${idPrefix}-height`} error={err('heightM')}>
          <Input id={`${idPrefix}-height`} type="number" inputMode="decimal" step="0.5" min="0" suffix="m" value={value.heightM} invalid={!!err('heightM')} onChange={(e) => set('heightM', e.target.value)} />
        </Field>
        <Field label="Crown width" htmlFor={`${idPrefix}-crown`} error={err('crownWidthM')}>
          <Input id={`${idPrefix}-crown`} type="number" inputMode="decimal" step="0.5" min="0" suffix="m" value={value.crownWidthM} invalid={!!err('crownWidthM')} onChange={(e) => set('crownWidthM', e.target.value)} />
        </Field>
      </div>
      <div>
        <p className="mb-2 text-[13px] font-medium text-ink">
          Condition <span className="text-danger-ink" aria-hidden>*</span>
        </p>
        <ChipGroup<HealthState>
          label="Condition"
          multiple={false}
          options={HEALTH_STATES.map((h) => ({ value: h, label: HEALTH_LABELS[h] }))}
          value={[value.health]}
          onChange={(v) => v[0] && set('health', v[0])}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-2 text-[13px] font-medium text-ink">Phenology</p>
          <ChipGroup<PhenologyStage>
            label="Phenology"
            size="sm"
            options={PHENOLOGY_STAGES.map((p) => ({ value: p, label: PHENOLOGY_LABELS[p] }))}
            value={value.phenology}
            onChange={(v) => set('phenology', v)}
          />
        </div>
        <div>
          <p className="mb-2 text-[13px] font-medium text-ink">Threats observed</p>
          <ChipGroup<Threat>
            label="Threats observed"
            size="sm"
            options={THREATS.map((t) => ({ value: t, label: THREAT_LABELS[t] }))}
            value={value.threats}
            onChange={(v) => set('threats', v)}
          />
        </div>
      </div>
      <Field label="Notes" htmlFor={`${idPrefix}-notes`} optional error={err('notes')}>
        <Textarea id={`${idPrefix}-notes`} rows={2} value={value.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} />
      </Field>
    </div>
  );
}
