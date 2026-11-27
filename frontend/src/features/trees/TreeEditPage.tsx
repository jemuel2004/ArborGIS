import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { TREE_ORIGIN_LABELS, TREE_ORIGINS, TREE_STATUS_LABELS, TREE_STATUSES, type TreeOrigin, type TreeStatus } from '@shared/constants';
import { treeUpdateSchema } from '@shared/schemas';
import type { TreeDetail } from '@shared/types';
import { SpeciesCombobox } from '@/components/domain/SpeciesCombobox';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { api, errorMessage } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { todayIso } from '@/lib/format';
import { apiFieldErrors, asNumber, zodErrors } from '@/lib/forms';
import { useSites } from '@/services/queries';

/** Edit a tree record: staff in the Admin Panel, or the recorder on the Public Portal while it awaits review. */
export default function TreeEditPage() {
  const id = Number(useParams().id);
  const { user, inAdmin } = useManage();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['tree', id],
    queryFn: async () => (await api.get<{ tree: TreeDetail }>(`/api/trees/${id}`)).tree,
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const ownPending = data.recordedBy?.id === user?.id && data.verification === 'pending';
  if (!data.permissions.canEdit || (!inAdmin && !ownPending)) {
    return (
      <Page>
        <ErrorState error={new Error('Only staff can edit a record after it has been reviewed.')} />
      </Page>
    );
  }
  return <TreeEditor key={data.id} tree={data} />;
}

function TreeEditor({ tree }: { tree: TreeDetail }) {
  // Staff-only fields (status, planting site, heritage and mother tree) appear in the Admin Panel only.
  const { isStaff } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const sites = useSites();
  const [speciesId, setSpeciesId] = useState<number | null>(tree.species?.id ?? null);
  const [suggestedName, setSuggestedName] = useState(tree.suggestedName ?? '');
  const [location, setLocation] = useState<PickedLocation | null>(
    tree.masked ? null : { lat: tree.latitude, lng: tree.longitude, accuracy: tree.accuracyM, source: tree.locationSource === 'gps' ? 'gps' : 'map' },
  );
  const [locality, setLocality] = useState(tree.locality ?? '');
  const [elevation, setElevation] = useState(tree.elevationM != null ? String(tree.elevationM) : '');
  const [origin, setOrigin] = useState<TreeOrigin>(tree.origin);
  const [plantedOn, setPlantedOn] = useState(tree.plantedOn ?? '');
  const [status, setStatus] = useState<TreeStatus>(tree.status);
  const [siteId, setSiteId] = useState(tree.site ? String(tree.site.id) : '');
  const [isHeritage, setIsHeritage] = useState(tree.isHeritage);
  const [isMotherTree, setIsMotherTree] = useState(tree.isMotherTree);
  const [notes, setNotes] = useState(tree.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.patch<{ tree: TreeDetail }>(`/api/trees/${tree.id}`, body),
    onSuccess: async ({ tree: updated }) => {
      qc.setQueryData(['tree', tree.id], updated);
      await qc.invalidateQueries({ queryKey: ['trees'] });
      await qc.invalidateQueries({ queryKey: ['my-summary'] });
      await qc.invalidateQueries({ queryKey: ['map-points'] });
      toast.success('Changes saved.');
      void navigate(paths.tree(tree.id));
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });

  const submit = () => {
    const body: Record<string, unknown> = {
      speciesId,
      suggestedName: suggestedName.trim() || null,
      locality: locality.trim() || null,
      elevationM: asNumber(elevation),
      origin,
      plantedOn: origin === 'planted' && plantedOn ? plantedOn : null,
      status,
      notes: notes.trim() || null,
    };
    if (location && (location.lat !== tree.latitude || location.lng !== tree.longitude)) {
      Object.assign(body, { latitude: location.lat, longitude: location.lng, accuracyM: location.accuracy ?? null, locationSource: location.source === 'photo' ? 'photo' : location.source });
    }
    if (isStaff) Object.assign(body, { siteId: siteId ? Number(siteId) : null, isHeritage, isMotherTree });
    const parsed = treeUpdateSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error));
      return;
    }
    save.mutate(body);
  };

  return (
    <Page>
      <PageHeader back={{ to: paths.tree(tree.id), label: `Back to ${tree.code}` }} title={`Edit ${tree.code}`} />
      <div className="space-y-6">
        <Card title="Species">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Species" htmlFor="species" error={errors.speciesId} hint={tree.verification === 'verified' ? 'Changing a verified species sends the record back for review.' : undefined}>
              <SpeciesCombobox id="species" value={speciesId} onChange={setSpeciesId} />
            </Field>
            <Field label="Suggested / local name" htmlFor="suggested" optional error={errors.suggestedName}>
              <Input id="suggested" value={suggestedName} onChange={(e) => setSuggestedName(e.target.value)} maxLength={120} />
            </Field>
          </div>
        </Card>
        <Card title="Location" description={tree.masked ? 'The exact location is hidden from you; pick a new point only if you are correcting it.' : undefined}>
          <LocationPicker value={location} onChange={setLocation} />
          {errors.latitude && <p className="mt-2 text-[12.5px] text-danger-ink">{errors.latitude}</p>}
          <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field label="Locality" htmlFor="locality" optional>
              <Input id="locality" value={locality} onChange={(e) => setLocality(e.target.value)} maxLength={200} />
            </Field>
            <Field label="Elevation" htmlFor="elevation" optional error={errors.elevationM}>
              <Input id="elevation" type="number" suffix="m" value={elevation} onChange={(e) => setElevation(e.target.value)} />
            </Field>
          </div>
        </Card>
        <Card title="Status & details">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Status" htmlFor="status">
              <Select id="status" value={status} onChange={(e) => setStatus(e.target.value as TreeStatus)}>
                {TREE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {TREE_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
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
          </div>
          {isStaff && (
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field label="Planting site" htmlFor="site">
                <Select id="site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                  <option value="">None</option>
                  {sites.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Checkbox className="sm:mt-7" label="Heritage tree" checked={isHeritage} onChange={(e) => setIsHeritage(e.target.checked)} />
              <Checkbox className="sm:mt-7" label="Mother tree" checked={isMotherTree} onChange={(e) => setIsMotherTree(e.target.checked)} />
            </div>
          )}
          <Field label="Notes" htmlFor="notes" optional className="mt-4">
            <Textarea id="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </Field>
        </Card>
        <div className="flex justify-end gap-2">
          <Button onClick={() => void navigate(-1)}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save changes
          </Button>
        </div>
      </div>
    </Page>
  );
}
