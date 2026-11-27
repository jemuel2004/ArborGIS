import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import {
  DENR_LABELS,
  DENR_STATUSES,
  IUCN_LABELS,
  IUCN_STATUSES,
  KEY_TRAIT_IDS,
  KEY_TRAITS,
  MONTHS,
  SPECIES_ORIGIN_LABELS,
  SPECIES_ORIGINS,
  USE_LABELS,
  type PublishStatus,
  type SpeciesTrait,
} from '@shared/constants';
import { speciesInputSchema, type SpeciesInput } from '@shared/schemas';
import type { SpeciesDetail } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, ChipGroup, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { useManage } from '@/hooks/auth';
import { api, applyFieldErrors, errorMessage } from '@/services/api';
import { asNumber } from '@/lib/forms';
import { useFamilies, useSpeciesOptions } from '@/services/queries';

function toInput(s: SpeciesDetail): SpeciesInput {
  return {
    scientificName: s.scientificName,
    authority: s.authority ?? '',
    commonName: s.commonName,
    familyName: s.family,
    origin: s.origin,
    iucnStatus: s.iucnStatus,
    denrStatus: s.denrStatus,
    maskLocations: s.maskLocations,
    description: s.description ?? '',
    identificationNotes: s.identificationNotes ?? '',
    habitatNotes: s.habitatNotes ?? '',
    uses: s.uses ?? '',
    propagation: s.propagation ?? '',
    elevationMinM: s.elevationMinM,
    elevationMaxM: s.elevationMaxM,
    maxHeightM: s.maxHeightM,
    woodDensity: s.woodDensity,
    floweringMonths: s.floweringMonths,
    fruitingMonths: s.fruitingMonths,
    dataSources: s.dataSources ?? '',
    localNames: s.localNameList,
    traits: s.traits,
    lookalikeIds: s.lookalikes.map((l) => l.id),
  };
}

const EMPTY: SpeciesInput = {
  scientificName: '',
  authority: '',
  commonName: '',
  familyName: '',
  origin: 'native',
  iucnStatus: null,
  denrStatus: null,
  maskLocations: false,
  description: '',
  identificationNotes: '',
  habitatNotes: '',
  uses: '',
  propagation: '',
  elevationMinM: null,
  elevationMaxM: null,
  maxHeightM: null,
  woodDensity: null,
  floweringMonths: [],
  fruitingMonths: [],
  dataSources: '',
  localNames: [],
  traits: {},
  lookalikeIds: [],
};

export default function SpeciesFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['species', Number(id)],
    queryFn: async () => (await api.get<{ species: SpeciesDetail }>(`/api/species/${id}`)).species,
    enabled: editing,
  });
  if (editing && isLoading) return <LoadingPage />;
  if (editing && (error || !data)) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  return <SpeciesForm key={data?.id ?? 'new'} initial={data ? toInput(data) : EMPTY} speciesId={data?.id} status={data?.status} />;
}

/** Query keys that show species – refreshed after saving so both interfaces update. */
const SPECIES_KEYS = ['species', 'species-options', 'families', 'identify-key', 'admin-species', 'admin-summary'];

/** Admin Panel: add or edit a species. New species are drafts; administrators can publish while saving. */
function SpeciesForm({ initial, speciesId, status }: { initial: SpeciesInput; speciesId?: number; status?: PublishStatus }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { canPublish } = useManage();
  const published = status === 'published';
  const families = useFamilies();
  const options = useSpeciesOptions();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(speciesInputSchema), defaultValues: initial });
  const { register, control, handleSubmit, setError, formState, setValue } = form;
  const localNames = useFieldArray({ control, name: 'localNames' });
  const [iucn, denr] = useWatch({ control, name: ['iucnStatus', 'denrStatus'] });
  const e = formState.errors;

  const save = useMutation({
    mutationFn: async ({ values, publish }: { values: unknown; publish: boolean }) => {
      const res = speciesId
        ? await api.put<{ species: SpeciesDetail }>(`/api/species/${speciesId}`, values)
        : await api.post<{ species: SpeciesDetail }>('/api/species', values);
      if (publish) await api.patch(`/api/species/${res.species.id}/status`, { status: 'published' });
      return { ...res, publish };
    },
    onSuccess: async ({ species, publish }) => {
      await qc.invalidateQueries({ predicate: (q) => SPECIES_KEYS.includes(String(q.queryKey[0])) });
      toast.success(
        publish
          ? `${species.commonName} is published – it is now in the public catalog.`
          : published
            ? 'Changes saved and live on the public site.'
            : canPublish
              ? 'Draft saved.'
              : 'Draft saved. An administrator will review and publish it.',
      );
      void navigate(`/admin/species/${species.id}`);
    },
    onError: (err) => {
      if (!applyFieldErrors(err, setError, Object.keys(EMPTY))) setFormError(errorMessage(err));
    },
  });

  const submitWith = (publish: boolean) =>
    handleSubmit((values) => {
      setFormError(null);
      save.mutate({ values, publish });
    });
  const suggestMask = (iucn === 'CR' || iucn === 'EN' || denr === 'CR' || denr === 'EN') && !initial.maskLocations;

  return (
    <Page>
      <PageHeader
        back={speciesId ? { to: `/admin/species/${speciesId}`, label: 'Back to species' } : { to: '/admin/species', label: 'Species' }}
        title={speciesId ? `Edit ${initial.commonName}` : 'Add a species'}
      />
      {speciesId && status && <PublishNotice type="species" id={speciesId} title={initial.commonName} status={status} />}
      <form onSubmit={(ev) => void submitWith(false)(ev)} noValidate className="space-y-6">
        {formError && (
          <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-[14px] text-danger-ink">
            {formError}
          </div>
        )}
        <Card title="Names & classification">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Scientific name" htmlFor="scientificName" required error={e.scientificName?.message} hint="Binomial, e.g. Pterocarpus indicus">
              <Input id="scientificName" className="italic" invalid={!!e.scientificName} {...register('scientificName')} />
            </Field>
            <Field label="Authority" htmlFor="authority" optional error={e.authority?.message} hint="e.g. Willd.">
              <Input id="authority" {...register('authority')} />
            </Field>
            <Field label="Common name" htmlFor="commonName" required error={e.commonName?.message}>
              <Input id="commonName" invalid={!!e.commonName} {...register('commonName')} />
            </Field>
            <Field label="Family" htmlFor="familyName" required error={e.familyName?.message}>
              <Input id="familyName" list="family-list" invalid={!!e.familyName} {...register('familyName')} />
              <datalist id="family-list">
                {families.data?.map((f) => <option key={f.id} value={f.name} />)}
              </datalist>
            </Field>
            <Field label="Origin in the Philippines" htmlFor="origin" required>
              <Select id="origin" {...register('origin')}>
                {SPECIES_ORIGINS.map((o) => (
                  <option key={o} value={o}>
                    {SPECIES_ORIGIN_LABELS[o]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-5">
            <h3 className="mb-2 text-[13px] font-medium text-ink">Local names</h3>
            <div className="space-y-2">
              {localNames.fields.map((f, i) => (
                <div key={f.id} className="flex gap-2">
                  <Input aria-label="Local name" placeholder="Name" {...register(`localNames.${i}.name`)} invalid={!!e.localNames?.[i]?.name} />
                  <Input aria-label="Language" placeholder="Language (e.g. Cebuano)" {...register(`localNames.${i}.language`)} invalid={!!e.localNames?.[i]?.language} />
                  <Button variant="ghost" icon={<Trash2 />} onClick={() => localNames.remove(i)} aria-label="Remove local name" />
                </div>
              ))}
              <Button size="sm" icon={<Plus />} onClick={() => localNames.append({ name: '', language: '' })}>
                Add local name
              </Button>
            </div>
          </div>
        </Card>

        <Card title="Conservation" description="Use the current DENR administrative order and the IUCN Red List.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="DENR national list" htmlFor="denrStatus">
              <Select id="denrStatus" {...register('denrStatus', { setValueAs: (v: string) => v || null })}>
                <option value="">Not listed</option>
                {DENR_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s} – {DENR_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="IUCN Red List" htmlFor="iucnStatus">
              <Select id="iucnStatus" {...register('iucnStatus', { setValueAs: (v: string) => v || null })}>
                <option value="">Not assessed</option>
                {IUCN_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s} – {IUCN_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-4">
            <Checkbox
              {...register('maskLocations')}
              label="Hide exact locations from the public"
              description="Recommended for threatened species at risk of poaching or illegal cutting. Staff and recorders still see exact coordinates."
            />
            {suggestMask && (
              <button type="button" onClick={() => setValue('maskLocations', true)} className="mt-2 text-[13px] font-medium text-accent-ink hover:underline">
                This species is Critically Endangered or Endangered – hide its locations
              </button>
            )}
          </div>
        </Card>

        <Card title="Description">
          <div className="grid gap-4">
            <Field label="About" htmlFor="description" error={e.description?.message}>
              <Textarea id="description" rows={4} {...register('description')} />
            </Field>
            <Field label="How to recognise it" htmlFor="identificationNotes" error={e.identificationNotes?.message}>
              <Textarea id="identificationNotes" rows={3} {...register('identificationNotes')} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Habitat" htmlFor="habitatNotes">
                <Textarea id="habitatNotes" rows={3} {...register('habitatNotes')} />
              </Field>
              <Field label="Uses" htmlFor="uses">
                <Textarea id="uses" rows={3} {...register('uses')} />
              </Field>
            </div>
            <Field label="Propagation" htmlFor="propagation">
              <Textarea id="propagation" rows={2} {...register('propagation')} />
            </Field>
          </div>
        </Card>

        <Card title="Ecology" description="Used by the planting recommender and the carbon calculator.">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Min. elevation" htmlFor="elevationMinM" error={e.elevationMinM?.message}>
              <Input id="elevationMinM" type="number" inputMode="numeric" suffix="m" {...register('elevationMinM', { setValueAs: asNumber })} />
            </Field>
            <Field label="Max. elevation" htmlFor="elevationMaxM" error={e.elevationMaxM?.message}>
              <Input id="elevationMaxM" type="number" inputMode="numeric" suffix="m" {...register('elevationMaxM', { setValueAs: asNumber })} />
            </Field>
            <Field label="Max. height" htmlFor="maxHeightM" error={e.maxHeightM?.message}>
              <Input id="maxHeightM" type="number" step="0.1" inputMode="decimal" suffix="m" {...register('maxHeightM', { setValueAs: asNumber })} />
            </Field>
            <Field label="Wood density" htmlFor="woodDensity" error={e.woodDensity?.message}>
              <Input id="woodDensity" type="number" step="0.001" inputMode="decimal" suffix="g/cm³" {...register('woodDensity', { setValueAs: asNumber })} />
            </Field>
          </div>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            {(['floweringMonths', 'fruitingMonths'] as const).map((name) => (
              <div key={name}>
                <h3 className="mb-2 text-[13px] font-medium text-ink">{name === 'floweringMonths' ? 'Flowering months' : 'Fruiting months'}</h3>
                <Controller
                  control={control}
                  name={name}
                  render={({ field }) => (
                    <ChipGroup
                      size="sm"
                      label={name === 'floweringMonths' ? 'Flowering months' : 'Fruiting months'}
                      options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
                      value={(field.value ?? []).map(String)}
                      onChange={(v) => field.onChange(v.map(Number).sort((a, b) => a - b))}
                    />
                  )}
                />
              </div>
            ))}
          </div>
        </Card>

        <Card title="Identification characters" description="Select every value that applies. These power the interactive identification key.">
          <div className="space-y-5">
            {([...KEY_TRAIT_IDS, 'use'] as SpeciesTrait[]).map((trait) => {
              const opts = trait === 'use' ? USE_LABELS : (KEY_TRAITS[trait].options as Record<string, string>);
              return (
                <div key={trait}>
                  <h3 className="mb-2 text-[13px] font-medium text-ink">{trait === 'use' ? 'Uses' : KEY_TRAITS[trait].label}</h3>
                  <Controller
                    control={control}
                    name={`traits.${trait}`}
                    render={({ field }) => (
                      <ChipGroup
                        size="sm"
                        label={trait}
                        options={Object.entries(opts).map(([value, label]) => ({ value, label }))}
                        value={(field.value) ?? []}
                        onChange={field.onChange}
                      />
                    )}
                  />
                </div>
              );
            })}
          </div>
        </Card>

        <Card title="Look-alikes & sources">
          <div className="grid gap-4">
            <Field label="Easily confused with" htmlFor="lookalikes" hint="Hold Ctrl (Cmd on Mac) to select several">
              <Controller
                control={control}
                name="lookalikeIds"
                render={({ field }) => (
                  <select
                    id="lookalikes"
                    multiple
                    value={(field.value ?? []).map(String)}
                    onChange={(ev) => field.onChange([...ev.target.selectedOptions].map((o) => Number(o.value)))}
                    className="h-40 w-full rounded-md border border-line bg-surface p-2 text-[14px] text-ink focus:border-accent focus:outline-none"
                  >
                    {options.data
                      ?.filter((o) => o.id !== speciesId)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.commonName} ({o.scientificName})
                        </option>
                      ))}
                  </select>
                )}
              />
            </Field>
            <Field label="Data sources & notes" htmlFor="dataSources" optional>
              <Textarea id="dataSources" rows={2} {...register('dataSources')} />
            </Field>
          </div>
        </Card>

        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-canvas/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
          <p className="mr-auto hidden text-[12.5px] text-ink-3 md:block">
            {published ? 'Published – saving updates the public catalog right away.' : 'Not public until an administrator publishes it.'}
          </p>
          <Button onClick={() => void navigate(-1)}>Cancel</Button>
          {published ? (
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save changes
            </Button>
          ) : (
            <>
              <Button type="submit" variant={canPublish ? 'secondary' : 'primary'} loading={save.isPending && !save.variables?.publish}>
                Save draft
              </Button>
              {canPublish && (
                <Button variant="primary" loading={save.isPending && !!save.variables?.publish} onClick={() => void submitWith(true)()}>
                  Save and publish
                </Button>
              )}
            </>
          )}
        </div>
      </form>
    </Page>
  );
}
