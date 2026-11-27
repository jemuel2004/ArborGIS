import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mountain, TriangleAlert } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  ID_METHOD_LABELS,
  ID_METHODS,
  TREE_ORIGIN_LABELS,
  TREE_ORIGINS,
  type IdMethod,
  type LocationSource,
  type TreeOrigin,
} from '@shared/constants';
import { isInPhilippines } from '@shared/geo';
import { treeCreateSchema } from '@shared/schemas';
import type { NearbyTree } from '@shared/types';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { SpeciesCombobox } from '@/components/domain/SpeciesCombobox';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { api, errorMessage } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { todayIso } from '@/lib/format';
import { apiFieldErrors, asNumber, zodErrors } from '@/lib/forms';
import { submitOrQueue } from '@/services/offline';
import { useSites, useSpeciesOptions } from '@/services/queries';
import { emptyMeasurement, measurementPayload } from './measurement';
import { MeasurementEditor } from './MeasurementEditor';

function initialLocation(params: URLSearchParams): PickedLocation | null {
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  return params.get('lat') && params.get('lng') && isInPhilippines(lat, lng) ? { lat, lng, source: 'map' } : null;
}

/** Record a tree: Public Portal → Contribute (anyone signed in), or Admin Panel → Tree records (with staff-only fields). */
export default function TreeFormPage() {
  const [params] = useSearchParams();
  // Staff-only fields (planting site, heritage and mother tree) appear in the Admin Panel only.
  const { isStaff, can, inAdmin } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const sites = useSites();
  const speciesOptions = useSpeciesOptions();

  const [location, setLocation] = useState<PickedLocation | null>(() => initialLocation(params));
  const [speciesId, setSpeciesId] = useState<number | null>(() => Number(params.get('speciesId')) || null);
  const [unknown, setUnknown] = useState(false);
  const [suggestedName, setSuggestedName] = useState('');
  const [idMethod, setIdMethod] = useState<IdMethod>(() => {
    const m = params.get('idMethod');
    return m && (ID_METHODS as readonly string[]).includes(m) ? (m as IdMethod) : 'manual';
  });
  const [elevation, setElevation] = useState('');
  const [locality, setLocality] = useState('');
  const [origin, setOrigin] = useState<TreeOrigin>('unknown');
  const [plantedOn, setPlantedOn] = useState('');
  const [siteId, setSiteId] = useState('');
  const [isHeritage, setIsHeritage] = useState(false);
  const [isMotherTree, setIsMotherTree] = useState(false);
  const [notes, setNotes] = useState('');
  const [withMeasurement, setWithMeasurement] = useState(true);
  const [measurement, setMeasurement] = useState(emptyMeasurement);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [photoLocation, setPhotoLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [lookingUpElevation, setLookingUpElevation] = useState(false);

  const nearby = useQuery({
    queryKey: ['nearby', location?.lat, location?.lng, speciesId],
    queryFn: () =>
      api.get<{ items: NearbyTree[] }>('/api/trees/nearby', {
        lat: location!.lat,
        lng: location!.lng,
        radius: 20,
        speciesId: unknown ? undefined : (speciesId ?? undefined),
      }),
    enabled: !!location,
  });

  const setPickedLocation = (loc: PickedLocation) => {
    setLocation(loc);
    if (loc.altitude != null && !elevation) setElevation(String(Math.max(0, loc.altitude)));
  };

  const lookupElevation = async () => {
    if (!location) return;
    setLookingUpElevation(true);
    try {
      const res = await api.get<{ elevationM: number }>('/api/geo/elevation', { lat: location.lat, lng: location.lng });
      setElevation(String(res.elevationM));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLookingUpElevation(false);
    }
  };

  const speciesName = speciesOptions.data?.find((s) => s.id === speciesId)?.commonName;

  const submit = async () => {
    const data = {
      speciesId: unknown ? null : speciesId,
      suggestedName: unknown ? suggestedName.trim() || null : null,
      latitude: location?.lat,
      longitude: location?.lng,
      accuracyM: location?.accuracy ?? null,
      elevationM: asNumber(elevation),
      locationSource: (location?.source ?? 'map') as LocationSource,
      locality: locality.trim() || null,
      origin,
      plantedOn: origin === 'planted' && plantedOn ? plantedOn : null,
      siteId: isStaff && siteId ? Number(siteId) : null,
      isHeritage: isStaff && isHeritage,
      isMotherTree: isStaff && isMotherTree,
      notes: notes.trim() || null,
      idMethod: unknown ? 'manual' : idMethod,
      measurement: withMeasurement ? measurementPayload(measurement) : null,
      photoParts: photos.map((p) => p.part),
      clientId: crypto.randomUUID(),
    };
    const parsed = treeCreateSchema.safeParse(data);
    const found = parsed.success ? {} : zodErrors(parsed.error);
    if (!location) found.latitude = 'Pick the tree location on the map or use your GPS';
    if (!unknown && !speciesId) found.speciesId = 'Choose a species, or tick “I don’t know the species”';
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error('Please check the highlighted fields.');
      document.querySelector('[aria-invalid="true"], [data-error="true"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSaving(true);
    try {
      const res = await submitOrQueue<{ id: number; code: string }>({
        kind: 'tree',
        path: '/api/trees',
        label: `${unknown ? suggestedName || 'Unidentified tree' : (speciesName ?? 'Tree')} at ${location!.lat.toFixed(4)}, ${location!.lng.toFixed(4)}`,
        data: data,
        photos: photos.map((p) => ({ blob: p.blob, name: p.name })),
      });
      await qc.invalidateQueries({ queryKey: ['map-points'] });
      if (res.queued) {
        toast.info('No connection – the tree was saved on this device and will upload automatically.');
        void navigate('/account?tab=offline');
      } else {
        toast.success(inAdmin ? `Tree ${res.result.code} recorded.` : `Tree ${res.result.code} recorded. Thank you! It will appear on the public map once an expert verifies it.`);
        await qc.invalidateQueries({ queryKey: ['trees'] });
        await qc.invalidateQueries({ queryKey: ['my-summary'] });
        void navigate(paths.tree(res.result.id));
      }
    } catch (err) {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const duplicates = nearby.data?.items ?? [];
  return (
    <Page>
      <PageHeader
        back={{ to: paths.trees, label: inAdmin ? 'Tree records' : 'My contributions' }}
        title="Record a tree"
        description="Fields marked * are required."
      />
      <div className="space-y-6">
        <Card title="1 · Location" description="Stand next to the tree and use your GPS for the best accuracy.">
          <div data-error={!!errors.latitude || undefined}>
            <LocationPicker value={location} onChange={setPickedLocation} />
          </div>
          {(errors.latitude || errors.longitude) && (
            <p role="alert" className="mt-2 text-[12.5px] text-danger-ink">
              {errors.latitude ?? errors.longitude}
            </p>
          )}
          {photoLocation && (!location || location.source !== 'photo') && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md bg-info-soft px-3 py-2 text-[13px] text-info-ink">
              Your photo contains a location ({photoLocation.lat.toFixed(5)}, {photoLocation.lng.toFixed(5)}).
              <Button size="sm" onClick={() => setLocation({ ...photoLocation, source: 'photo' })}>
                Use photo location
              </Button>
            </div>
          )}
          {duplicates.length > 0 && (
            <div className="mt-3 rounded-md border border-warning-ink/25 bg-warning-soft px-4 py-3 text-[13.5px] text-warning-ink" role="status">
              <p className="flex items-center gap-2 font-medium">
                <TriangleAlert className="size-4" aria-hidden /> Is this tree already recorded?
              </p>
              <ul className="mt-1.5 space-y-1">
                {duplicates.map((d) => (
                  <li key={d.id}>
                    <Link to={paths.tree(d.id)} className="font-medium underline-offset-2 hover:underline">
                      {d.code} · {d.species?.commonName ?? 'Unidentified'}
                    </Link>{' '}
                    is {Math.round(d.distanceM)} m away – add a measurement to it instead of creating a duplicate.
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field label="Locality" htmlFor="locality" optional hint="Barangay, municipality and a landmark" error={errors.locality}>
              <Input id="locality" value={locality} onChange={(e) => setLocality(e.target.value)} maxLength={200} placeholder="e.g. Brgy. Batong Malake, Los Baños – near the gate" />
            </Field>
            <Field label="Elevation" htmlFor="elevation" optional error={errors.elevationM}>
              <div className="flex gap-2">
                <Input id="elevation" type="number" inputMode="numeric" suffix="m" value={elevation} onChange={(e) => setElevation(e.target.value)} />
                <Button variant="secondary" icon={<Mountain />} aria-label="Look up elevation" title="Look up elevation from the map" disabled={!location} loading={lookingUpElevation} onClick={() => void lookupElevation()} />
              </div>
            </Field>
          </div>
        </Card>

        <Card title="2 · Species">
          <div className="space-y-4">
            {!unknown && (
              <Field label="Species" htmlFor="species" required error={errors.speciesId}>
                <SpeciesCombobox id="species" value={speciesId} onChange={(v) => setSpeciesId(v)} invalid={!!errors.speciesId} />
              </Field>
            )}
            <Checkbox
              label="I don’t know the species"
              description={
                <>
                  An expert will identify it from your photos. Try the{' '}
                  <Link to="/identify" target="_blank" className="font-medium text-accent-ink hover:underline">
                    identification key
                  </Link>{' '}
                  first.
                </>
              }
              checked={unknown}
              onChange={(e) => setUnknown(e.target.checked)}
            />
            {unknown ? (
              <Field label="Your best guess" htmlFor="suggested" optional hint="Any name you know it by, even a local name" error={errors.suggestedName}>
                <Input id="suggested" value={suggestedName} onChange={(e) => setSuggestedName(e.target.value)} maxLength={120} />
              </Field>
            ) : (
              <Field label="How did you identify it?" htmlFor="idMethod">
                <Select id="idMethod" value={idMethod} onChange={(e) => setIdMethod(e.target.value as IdMethod)}>
                  {ID_METHODS.filter((m) => m !== 'import' && (m !== 'expert' || can('records.verify'))).map((m) => (
                    <option key={m} value={m}>
                      {ID_METHOD_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        </Card>

        <Card title="3 · Photos" description="A whole-tree photo plus close-ups of leaves, bark, flowers or fruit make verification fast.">
          <PhotoPicker photos={photos} onChange={setPhotos} onLocation={(loc) => (location ? setPhotoLocation(loc) : setLocation({ ...loc, source: 'photo' }))} />
        </Card>

        <Card
          title="4 · Measurements"
          actions={<Checkbox label="Measure now" checked={withMeasurement} onChange={(e) => setWithMeasurement(e.target.checked)} />}
        >
          {withMeasurement ? (
            <MeasurementEditor value={measurement} onChange={setMeasurement} errors={errors} prefix="measurement." idPrefix="tm" />
          ) : (
            <p className="text-[14px] text-ink-3">You can add measurements later from the tree page.</p>
          )}
        </Card>

        <Card title="5 · More details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Origin" htmlFor="origin">
              <Select id="origin" value={origin} onChange={(e) => setOrigin(e.target.value as TreeOrigin)}>
                {TREE_ORIGINS.map((o) => (
                  <option key={o} value={o}>
                    {TREE_ORIGIN_LABELS[o]}
                  </option>
                ))}
              </Select>
            </Field>
            {origin === 'planted' && (
              <Field label="Planted on" htmlFor="plantedOn" optional error={errors.plantedOn}>
                <Input id="plantedOn" type="date" max={todayIso()} value={plantedOn} onChange={(e) => setPlantedOn(e.target.value)} />
              </Field>
            )}
            {isStaff && (
              <Field label="Planting site" htmlFor="site" optional>
                <Select id="site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                  <option value="">Not part of a planting site</option>
                  {sites.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {isStaff && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Checkbox label="Heritage tree" description="Old, large or culturally significant" checked={isHeritage} onChange={(e) => setIsHeritage(e.target.checked)} />
              <Checkbox label="Mother tree" description="Healthy seed source for nurseries" checked={isMotherTree} onChange={(e) => setIsMotherTree(e.target.checked)} />
            </div>
          )}
          <Field label="Notes" htmlFor="notes" optional className="mt-4" error={errors.notes}>
            <Textarea id="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </Field>
        </Card>

        <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-line bg-canvas/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
          <Button onClick={() => void navigate(-1)}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            Save tree
          </Button>
        </div>
      </div>
    </Page>
  );
}
