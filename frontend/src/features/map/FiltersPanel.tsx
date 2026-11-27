import { RotateCcw } from 'lucide-react';
import { TREE_ORIGIN_LABELS, TREE_ORIGINS } from '@shared/constants';
import { Button } from '@/components/ui/Button';
import { Checkbox, Field, Input, Select } from '@/components/ui/Form';
import { useManage } from '@/hooks/auth';
import { useSpeciesOptions } from '@/services/queries';
import { FILTER_KEYS, type MapFilters } from './filters';

export function FiltersPanel({
  filters,
  onChange,
  count,
}: {
  filters: MapFilters;
  onChange: (patch: Partial<MapFilters>) => void;
  count: number | null;
}) {
  const species = useSpeciesOptions();
  // Admin Panel: every record. Public Portal: verified records, plus a signed-in person's own records under review.
  const { user, inAdmin } = useManage();
  return (
    <div className="space-y-4">
      <Field label="Species" htmlFor="f-species">
        <Select id="f-species" value={filters.speciesId ?? ''} onChange={(e) => onChange({ speciesId: e.target.value || undefined })}>
          <option value="">All species</option>
          {species.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.commonName} ({s.scientificName})
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Conservation" htmlFor="f-threat">
          <Select id="f-threat" value={filters.threatened ?? ''} onChange={(e) => onChange({ threatened: e.target.value || undefined })}>
            <option value="">All</option>
            <option value="true">Threatened</option>
            <option value="false">Not threatened</option>
          </Select>
        </Field>
        <Field label="Status" htmlFor="f-status">
          <Select id="f-status" value={filters.status ?? 'active'} onChange={(e) => onChange({ status: e.target.value })}>
            <option value="active">Alive</option>
            <option value="">All statuses</option>
            <option value="dead">Dead</option>
            <option value="fallen">Fallen</option>
            <option value="removed">Removed</option>
          </Select>
        </Field>
        {(inAdmin || user) && (
          <Field label="Review" htmlFor="f-ver">
            <Select id="f-ver" value={filters.verification ?? ''} onChange={(e) => onChange({ verification: e.target.value || undefined })}>
              <option value="">All</option>
              <option value="verified">Verified</option>
              <option value="pending">{inAdmin ? 'Awaiting review' : 'My records awaiting review'}</option>
              <option value="rejected">{inAdmin ? 'Rejected' : 'My rejected records'}</option>
            </Select>
          </Field>
        )}
        <Field label="Origin" htmlFor="f-origin">
          <Select id="f-origin" value={filters.origin ?? ''} onChange={(e) => onChange({ origin: e.target.value || undefined })}>
            <option value="">Any</option>
            {TREE_ORIGINS.filter((o) => o !== 'unknown').map((o) => (
              <option key={o} value={o}>
                {TREE_ORIGIN_LABELS[o]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="space-y-2">
        <Checkbox label="Heritage trees only" checked={filters.heritage === 'true'} onChange={(e) => onChange({ heritage: e.target.checked ? 'true' : undefined })} />
        <Checkbox label="Mother (seed source) trees only" checked={filters.mother === 'true'} onChange={(e) => onChange({ mother: e.target.checked ? 'true' : undefined })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Recorded from" htmlFor="f-from">
          <Input id="f-from" type="date" value={filters.from ?? ''} max={filters.to} onChange={(e) => onChange({ from: e.target.value || undefined })} />
        </Field>
        <Field label="Recorded to" htmlFor="f-to">
          <Input id="f-to" type="date" value={filters.to ?? ''} min={filters.from} onChange={(e) => onChange({ to: e.target.value || undefined })} />
        </Field>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-[13px] text-ink-2" aria-live="polite">
          {count == null ? 'Loading…' : `${count.toLocaleString('en-PH')} tree${count === 1 ? '' : 's'} shown`}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon={<RotateCcw />}
          onClick={() => onChange(Object.fromEntries(FILTER_KEYS.map((k) => [k, undefined])))}
        >
          Reset
        </Button>
      </div>
    </div>
  );
}
