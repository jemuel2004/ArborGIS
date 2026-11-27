import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitCompareArrows, ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  DENR_LABELS,
  IUCN_LABELS,
  KEY_TRAIT_IDS,
  KEY_TRAITS,
  SPECIES_ORIGIN_HINTS,
  USE_LABELS,
  type SpeciesUse,
} from '@shared/constants';
import type { PhotoDTO, SpeciesDetail } from '@shared/types';
import { PhenologyStrip } from '@/components/charts/PhenologyStrip';
import { DenrBadge, IucnBadge, OriginBadge, ThreatenedBadge } from '@/components/domain/Badges';
import { PhotoGallery } from '@/components/domain/PhotoGallery';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { SpeciesMiniThumb } from '@/components/domain/Thumbs';
import { DistributionMap } from '@/components/map/DistributionMap';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input } from '@/components/ui/Form';
import { DescriptionList, Page, PageHeader } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { api, errorMessage } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { photoFormData } from '@/lib/images';

function TextSection({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <section>
      <h2 className="mb-1.5 text-[15px] font-semibold text-ink">{title}</h2>
      <p className="whitespace-pre-line text-[14.5px] leading-relaxed text-ink-2">{text}</p>
    </section>
  );
}

/**
 * A species profile. Public Portal: the published profile. Admin Panel: the same profile with its publishing status
 * and, for species editors, editing tools (published species can only be changed by an administrator).
 */
export default function SpeciesDetailPage() {
  const id = Number(useParams().id);
  const { user, inAdmin, canEdit, canPublish } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [credit, setCredit] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['species', id],
    queryFn: async () => (await api.get<{ species: SpeciesDetail }>(`/api/species/${id}`)).species,
    enabled: Number.isInteger(id) && id > 0,
  });

  const upload = useMutation({
    mutationFn: () =>
      api.upload<{ species: SpeciesDetail }>(
        `/api/species/${id}/photos`,
        photoFormData({ parts: photos.map((p) => p.part), credit: credit || null }, photos.map((p) => ({ blob: p.blob, name: p.name }))),
      ),
    onSuccess: ({ species }) => {
      qc.setQueryData(['species', id], species);
      void qc.invalidateQueries({ queryKey: ['species'] });
      setUploadOpen(false);
      setPhotos([]);
      setCredit('');
      toast.success('Photos added to the species profile.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const deletePhoto = async (photo: PhotoDTO) => {
    if (!(await confirm({ title: 'Delete this photo?', message: 'The photo will be removed from the species profile.', confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/api/photos/${photo.id}`);
      toast.success('Photo deleted.');
      await refetch();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const remove = async () => {
    if (!data) return;
    const ok = await confirm({
      title: `Delete ${data.commonName}?`,
      message: 'This removes the species and its reference photos. Species with tree records or planting batches cannot be deleted.',
      confirmLabel: 'Delete species',
    });
    if (!ok) return;
    try {
      await api.del(`/api/species/${id}`);
      await qc.invalidateQueries({ queryKey: ['species'] });
      await qc.invalidateQueries({ queryKey: ['species-options'] });
      toast.success(`${data.commonName} was deleted.`);
      void navigate(paths.speciesList);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const s = data;
  const uses = (s.traits.use ?? []) as SpeciesUse[];
  // The API only accepts changes to a published species from an administrator.
  const editable = canEdit('species') && (s.status !== 'published' || canPublish);
  const back = !inAdmin
    ? { to: '/species', label: 'Species catalog' }
    : canEdit('species')
      ? { to: '/admin/species', label: 'Species' }
      : { to: '/admin/trees', label: 'Tree records' };

  return (
    <Page wide>
      <PublishNotice type="species" id={s.id} title={s.commonName} status={s.status} adminHref={`/admin/species/${s.id}`} />
      <PageHeader
        back={back}
        documentTitle={s.commonName}
        eyebrow={
          <div className="flex flex-wrap gap-1.5">
            <OriginBadge origin={s.origin} />
            <ThreatenedBadge show={s.isThreatened} />
            <DenrBadge status={s.denrStatus} />
            <IucnBadge status={s.iucnStatus} />
          </div>
        }
        title={s.commonName}
        description={
          <span>
            <em className="text-ink">{s.scientificName}</em> {s.authority && <span className="text-ink-3">{s.authority}</span>} · {s.family}
          </span>
        }
        actions={
          <>
            {user && s.status === 'published' && (
              <LinkButton to={paths.newTreeWith({ speciesId: s.id })} variant={inAdmin ? 'secondary' : 'primary'} icon={<Plus />}>
                Record this species
              </LinkButton>
            )}
            {!inAdmin && (
              <LinkButton to={`/species/compare?a=${s.id}`} icon={<GitCompareArrows />}>
                Compare
              </LinkButton>
            )}
            {editable && (
              <LinkButton to={`/admin/species/${s.id}/edit`} variant="primary" icon={<Pencil />}>
                Edit
              </LinkButton>
            )}
            {inAdmin && user?.role === 'admin' && <Button variant="ghost" icon={<Trash2 />} onClick={() => void remove()} aria-label="Delete species" />}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card reveal
            title="Photos"
            actions={
              editable ? (
                <Button size="sm" icon={<ImagePlus />} onClick={() => setUploadOpen(true)}>
                  Add photos
                </Button>
              ) : undefined
            }
          >
            <PhotoGallery photos={s.photos} alt={s.commonName} onDelete={editable ? (p) => void deletePhoto(p) : undefined} emptyText="No reference photos yet." />
            {s.fieldPhotos.length > 0 && (
              <div className="mt-5">
                <h3 className="mb-2 text-[13px] font-semibold text-ink-2">From verified field records</h3>
                <PhotoGallery photos={s.fieldPhotos} alt={s.commonName} columns="grid-cols-4 sm:grid-cols-6" />
              </div>
            )}
          </Card>

          <Card reveal>
            <div className="space-y-5">
              <TextSection title="About" text={s.description} />
              <TextSection title="How to recognise it" text={s.identificationNotes} />
              <TextSection title="Habitat" text={s.habitatNotes} />
              <TextSection title="Uses" text={s.uses} />
              <TextSection title="Propagation" text={s.propagation} />
              {!s.description && !s.identificationNotes && <p className="text-[14px] text-ink-3">No description yet.</p>}
            </div>
          </Card>

          <Card reveal title="Identification features" description="Characters used by the interactive identification key">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {KEY_TRAIT_IDS.map((t) => {
                const values = s.traits[t] ?? [];
                const options = KEY_TRAITS[t].options as Record<string, string>;
                return (
                  <div key={t}>
                    <dt className="text-[12.5px] text-ink-3">{KEY_TRAITS[t].label}</dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">
                      {values.length ? values.map((v) => <Badge key={v}>{options[v] ?? v}</Badge>) : <span className="text-[13px] text-ink-3">Not recorded</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </Card>

          <Card reveal title="Where it has been recorded" description={s.maskLocations ? 'Locations of this sensitive species are generalised for the public.' : undefined}>
            <DistributionMap speciesId={s.id} />
          </Card>
        </div>

        <aside className="space-y-6">
          <Card reveal title="Conservation status">
            <DescriptionList
              items={[
                { label: 'Origin', value: SPECIES_ORIGIN_HINTS[s.origin] },
                { label: 'DENR list', value: s.denrStatus ? `${s.denrStatus} – ${DENR_LABELS[s.denrStatus]}` : 'Not listed' },
                { label: 'IUCN Red List', value: s.iucnStatus ? `${s.iucnStatus} – ${IUCN_LABELS[s.iucnStatus]}` : 'Not assessed in ArborGIS' },
                { label: 'Locations', value: s.maskLocations ? 'Generalised for the public' : 'Shown exactly' },
              ]}
            />
          </Card>

          <Card reveal title="In ArborGIS">
            <div className="grid grid-cols-3 gap-2.5">
              {[
                ['Verified trees', s.stats.verified],
                ['Mother trees', s.stats.motherTrees],
                ['Planting sites', s.stats.sites],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-subtle p-3">
                  <div className="text-[12px] text-ink-3">{label}</div>
                  <div className="text-[1.25rem] font-semibold text-ink">{fmt.number(value as number)}</div>
                </div>
              ))}
            </div>
            <LinkButton to={paths.map({ speciesId: s.id })} block className="mt-3" size="sm">
              Show on the map
            </LinkButton>
          </Card>

          <Card reveal title="Quick facts">
            <DescriptionList
              items={[
                { label: 'Family', value: s.family },
                { label: 'Elevation', value: s.elevationMinM != null && s.elevationMaxM != null ? `${fmt.number(s.elevationMinM)}–${fmt.number(s.elevationMaxM)} m` : '–' },
                { label: 'Max height', value: s.maxHeightM ? `${s.maxHeightM} m` : '–' },
                { label: 'Wood density', value: s.woodDensity ? `${s.woodDensity} g/cm³` : 'Default 0.57 g/cm³ used for carbon' },
                { label: 'Uses', value: uses.length ? uses.map((u) => USE_LABELS[u]).join(', ') : '–' },
              ]}
            />
          </Card>

          <Card reveal title="Flowering & fruiting">
            <PhenologyStrip flowering={s.floweringMonths} fruiting={s.fruitingMonths} compact={false} />
            <p className="mt-2 text-[12px] text-ink-3">Months in which flowers or fruits have been seen. They vary between regions and years.</p>
          </Card>

          {s.localNameList.length > 0 && (
            <Card reveal title="Local names">
              <ul className="space-y-1.5 text-[14px]">
                {s.localNameList.map((n) => (
                  <li key={`${n.name}-${n.language}`} className="flex justify-between gap-3">
                    <span className="font-medium text-ink">{n.name}</span>
                    <span className="text-ink-3">{n.language}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {s.lookalikes.length > 0 && (
            <Card reveal title="Easily confused with">
              <ul className="space-y-3">
                {s.lookalikes.map((l) => (
                  <li key={l.id} className="flex gap-3">
                    <Link to={paths.species(l.id)} tabIndex={-1} aria-hidden className="shrink-0">
                      <SpeciesMiniThumb url={l.thumbUrl} className="size-14 rounded-lg" />
                    </Link>
                    <div className="min-w-0">
                      <Link to={paths.species(l.id)} className="font-medium text-accent-ink hover:underline">
                        {l.commonName}
                      </Link>{' '}
                      <em className="text-[13px] text-ink-3">{l.scientificName}</em>
                      {l.note && <p className="mt-0.5 text-[13px] text-ink-2">{l.note}</p>}
                      {!inAdmin && (
                        <Link to={`/species/compare?a=${s.id}&b=${l.id}`} className="mt-1 inline-block text-[12.5px] font-medium text-accent-ink hover:underline">
                          Compare side by side →
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {s.dataSources && (
            <p className="whitespace-pre-line px-1 text-[12px] leading-relaxed text-ink-3">
              <Linkified text={s.dataSources} />
            </p>
          )}
        </aside>
      </div>

      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Add reference photos"
        description="Clear photos of leaves, bark, flowers and fruit help people identify this species."
        size="lg"
        footer={
          <>
            <Button onClick={() => setUploadOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => upload.mutate()} disabled={photos.length === 0} loading={upload.isPending}>
              Upload {photos.length > 0 ? `${photos.length} photo${photos.length === 1 ? '' : 's'}` : ''}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <PhotoPicker photos={photos} onChange={setPhotos} defaultPart="leaf" />
          <Field label="Photo credit" htmlFor="credit" optional hint="Name of the photographer, shown with the photos">
            <Input id="credit" value={credit} onChange={(e) => setCredit(e.target.value)} maxLength={120} />
          </Field>
        </div>
      </Modal>
    </Page>
  );
}

/** Plain text with its web addresses turned into links – for the data sources and the licenses they name. */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {/* Parentheses inside an address are kept, e.g. …/wiki/Ficus_variegata_(plant); one closing the sentence is not. */}
      {text.split(/(https?:\/\/(?:[^\s()]|\([^\s()]*\))+)/g).map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2 hover:text-ink-2">
            {part.replace(/^https?:\/\//, '')}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}
