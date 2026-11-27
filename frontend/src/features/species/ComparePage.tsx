import { useQueries } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { DENR_LABELS, HABITAT_LABELS, IUCN_LABELS, KEY_TRAIT_IDS, KEY_TRAITS, SPECIES_ORIGIN_LABELS, type Habitat } from '@shared/constants';
import type { SpeciesDetail } from '@shared/types';
import { PhenologyStrip } from '@/components/charts/PhenologyStrip';
import { SpeciesThumb } from '@/components/domain/SpeciesCard';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Field, Select } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Skeleton } from '@/components/ui/Spinner';
import { api } from '@/services/api';
import { useSpeciesOptions } from '@/services/queries';
import { Link } from 'react-router';

export default function ComparePage() {
  const [params, setParams] = useSearchParams();
  const options = useSpeciesOptions();
  const ids = [params.get('a'), params.get('b')].map((v) => (v ? Number(v) : null));
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['species', id],
      queryFn: async () => (await api.get<{ species: SpeciesDetail }>(`/api/species/${id}`)).species,
      enabled: !!id,
    })),
  });
  const [a, b] = results.map((r) => r.data);
  const choose = (key: 'a' | 'b', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const traitText = (s: SpeciesDetail | undefined, t: (typeof KEY_TRAIT_IDS)[number]) =>
    (s?.traits[t] ?? []).map((v) => (KEY_TRAITS[t].options as Record<string, string>)[v] ?? v).join(', ') || '–';
  const rows: { label: string; render: (s: SpeciesDetail | undefined) => React.ReactNode; differs?: boolean }[] = [
    { label: 'Family', render: (s) => s?.family ?? '–' },
    { label: 'Origin', render: (s) => (s ? SPECIES_ORIGIN_LABELS[s.origin] : '–') },
    { label: 'DENR', render: (s) => (s?.denrStatus ? DENR_LABELS[s.denrStatus] : 'Not listed') },
    { label: 'IUCN', render: (s) => (s?.iucnStatus ? IUCN_LABELS[s.iucnStatus] : 'Not assessed') },
    { label: 'Elevation', render: (s) => (s?.elevationMinM != null && s.elevationMaxM != null ? `${s.elevationMinM}–${s.elevationMaxM} m` : '–') },
    { label: 'Max height', render: (s) => (s?.maxHeightM ? `${s.maxHeightM} m` : '–') },
    ...KEY_TRAIT_IDS.map((t) => ({
      label: KEY_TRAITS[t].label,
      render: (s: SpeciesDetail | undefined) =>
        t === 'habitat' ? (s?.traits.habitat ?? []).map((h) => HABITAT_LABELS[h as Habitat]).join(', ') || '–' : traitText(s, t),
      differs: !!a && !!b && traitText(a, t) !== traitText(b, t),
    })),
  ];
  const note = a && b ? a.lookalikes.find((l) => l.id === b.id)?.note : undefined;

  return (
    <Page wide>
      <PageHeader back={{ to: '/species', label: 'Species catalog' }} title="Compare species" description="Look at two species side by side – differences in identification characters are highlighted." />
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        {(['a', 'b'] as const).map((key, i) => (
          <Field key={key} label={i === 0 ? 'First species' : 'Second species'} htmlFor={`cmp-${key}`}>
            <Select id={`cmp-${key}`} value={params.get(key) ?? ''} onChange={(e) => choose(key, e.target.value)}>
              <option value="">Choose a species…</option>
              {options.data?.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.commonName} ({o.scientificName})
                </option>
              ))}
            </Select>
          </Field>
        ))}
      </div>
      {note && (
        <div className="mb-5 rounded-lg border border-accent-line bg-accent-soft px-4 py-3 text-[14px] text-ink">
          <strong className="text-accent-ink">How to tell them apart: </strong>
          {note}
        </div>
      )}
      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[14px]">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="w-44 p-4 text-left text-[13px] font-medium text-ink-3">
                  Character
                </th>
                {[a, b].map((s, i) => (
                  <th key={i} scope="col" className="p-4 text-left align-top">
                    {results[i]?.isLoading ? (
                      <Skeleton className="h-36 w-full" />
                    ) : s ? (
                      <Link to={`/species/${s.id}`} className="group block">
                        <div className="mb-2 aspect-[16/9] overflow-hidden rounded-md bg-subtle">
                          <SpeciesThumb species={s} />
                        </div>
                        <span className="block text-[15px] font-semibold text-ink group-hover:text-accent-ink">{s.commonName}</span>
                        <em className="text-[13px] font-normal text-ink-2">{s.scientificName}</em>
                      </Link>
                    ) : (
                      <span className="text-[13px] font-normal text-ink-3">No species chosen</span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className={cn('border-b border-line last:border-0', r.differs && 'bg-warning-soft/50')}>
                  <th scope="row" className="p-4 text-left text-[13px] font-medium text-ink-2">
                    {r.label}
                    {r.differs && <span className="ml-1.5 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] text-warning-ink">differs</span>}
                  </th>
                  <td className="p-4 text-ink">{r.render(a)}</td>
                  <td className="p-4 text-ink">{r.render(b)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row" className="p-4 text-left text-[13px] font-medium text-ink-2">
                  Phenology
                </th>
                {[a, b].map((s, i) => (
                  <td key={i} className="p-4">
                    {s ? <PhenologyStrip flowering={s.floweringMonths} fruiting={s.fruitingMonths} compact /> : '–'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </Page>
  );
}
