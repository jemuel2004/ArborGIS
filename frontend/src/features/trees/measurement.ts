import type { HealthState, PhenologyStage, Threat } from '@shared/constants';
import { measurementInputSchema } from '@shared/schemas';
import { todayIso } from '@/lib/format';
import { asNumber, zodErrors } from '@/lib/forms';

/** Editable measurement values (inputs keep strings until submit). */
export interface MeasurementDraft {
  observedOn: string;
  dbhCm: string;
  heightM: string;
  crownWidthM: string;
  health: HealthState;
  phenology: PhenologyStage[];
  threats: Threat[];
  notes: string;
}

export const emptyMeasurement = (): MeasurementDraft => ({
  observedOn: todayIso(),
  dbhCm: '',
  heightM: '',
  crownWidthM: '',
  health: 'healthy',
  phenology: [],
  threats: [],
  notes: '',
});

export function measurementPayload(d: MeasurementDraft) {
  return {
    observedOn: d.observedOn,
    dbhCm: asNumber(d.dbhCm),
    heightM: asNumber(d.heightM),
    crownWidthM: asNumber(d.crownWidthM),
    health: d.health,
    phenology: d.phenology,
    threats: d.threats,
    notes: d.notes.trim() || null,
  };
}

/** Validates with the shared schema; returns field errors keyed by field name. */
export function validateMeasurement(d: MeasurementDraft): Record<string, string> {
  const result = measurementInputSchema.safeParse(measurementPayload(d));
  return result.success ? {} : zodErrors(result.error);
}
