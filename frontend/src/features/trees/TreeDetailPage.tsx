import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Heart, HeartOff, ImagePlus, Pencil, Plus, QrCode, Trash2, TriangleAlert } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ID_METHOD_LABELS,
  LOCATION_SOURCE_LABELS,
  PHENOLOGY_LABELS,
  THREAT_LABELS,
  TREE_ORIGIN_LABELS,
} from '@shared/constants';
import { isStaff } from '@shared/permissions';
import { BIOMASS_METHODS } from '@shared/ecology';
import { formatLatLng, toDms } from '@shared/geo';
import type { MeasurementDTO, PhotoDTO, TreeDetail } from '@shared/types';
import { GrowthChart } from '@/components/charts/GrowthChart';
import {
  HealthBadge,
  MaskedBadge,
  OriginBadge,
  PublishStatusBadge,
  ThreatenedBadge,
  TreeStatusBadge,
  VerificationBadge,
} from '@/components/domain/Badges';
import { PhotoGallery } from '@/components/domain/PhotoGallery';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { MiniMap } from '@/components/map/MiniMap';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field, Input } from '@/components/ui/Form';
import { DescriptionList, Page, PageHeader } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { api, errorMessage } from '@/services/api';
import { cn } from '@/components/ui/cn';
import { useManage } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { photoFormData } from '@/lib/images';
import { MeasurementModal } from './MeasurementModal';
import { QrTagModal } from './QrTag';
import { TreePublicationNotice } from './TreePublication';
import { VerifyPanel } from './VerifyPanel';

/**
 * A tree record. Admin Panel: the full management view (review, edit, delete). Public Portal: the published record,
 * plus what a contributor may do with their own records and the trees they adopted.
 */
export default function TreeDetailPage() {
  const id = Number(useParams().id);
  const { user, inAdmin, can } = useManage();
  const paths = usePaths();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [measureOpen, setMeasureOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [nickname, setNickname] = useState('');
  const [photoOpen, setPhotoOpen] = useState(false);
  const removal = useRemoval();
  const [newPhotos, setNewPhotos] = useState<PickedPhoto[]>([]);

  const { data: tree, isLoading, error, refetch } = useQuery({
    queryKey: ['tree', id],
    queryFn: async () => (await api.get<{ tree: TreeDetail }>(`/api/trees/${id}`)).tree,
    enabled: Number.isInteger(id) && id > 0,
  });

  const setTree = (t: TreeDetail) => qc.setQueryData(['tree', id], t);
  const adopt = useMutation({
    mutationFn: () => api.post<{ tree: TreeDetail }>(`/api/trees/${id}/adopt`, { nickname: nickname.trim() || null }),
    onSuccess: ({ tree: t }) => {
      setTree(t);
      setAdoptOpen(false);
      toast.success('You adopted this tree – you will be notified when it is updated.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const unadopt = useMutation({
    mutationFn: () => api.del<{ tree: TreeDetail }>(`/api/trees/${id}/adopt`),
    onSuccess: ({ tree: t }) => {
      setTree(t);
      toast.info('You are no longer following this tree.');
    },
  });
  const addPhotos = useMutation({
    mutationFn: () =>
      api.upload<{ tree: TreeDetail }>(`/api/trees/${id}/photos`, photoFormData({ parts: newPhotos.map((p) => p.part) }, newPhotos.map((p) => ({ blob: p.blob, name: p.name })))),
    onSuccess: ({ tree: t }) => {
      setTree(t);
      setNewPhotos([]);
      setPhotoOpen(false);
      toast.success('Photos added.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (isLoading) return <LoadingPage />;
  if (error || !tree) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const t = tree;
  const title = t.species?.commonName ?? t.suggestedName ?? 'Unidentified tree';
  const owner = !!user && t.recordedBy?.id === user.id;
  // The API decides what is allowed; on the Public Portal only a contributor's own actions are offered.
  const p = inAdmin
    ? t.permissions
    : {
        ...t.permissions,
        canEdit: t.permissions.canEdit && owner && t.verification === 'pending',
        canDelete: t.permissions.canDelete && owner && t.verification === 'pending',
        canVerify: false,
        canMeasure: t.permissions.canMeasure && (owner || t.adoption.adoptedByMe),
      };
  const back = inAdmin
    ? { to: paths.trees, label: 'Tree records' }
    : owner
      ? { to: '/account/records', label: 'My contributions' }
      : { to: paths.map(), label: 'Map' };
  const canReport = inAdmin ? can('incidents.report') : !!user;

  const removeTree = async () => {
    if (!(await confirm({ title: `Delete ${t.code}?`, message: 'The tree, its measurements and photos will be permanently deleted.', confirmLabel: 'Delete tree' }))) return;
    try {
      await api.del(`/api/trees/${t.id}`);
      await qc.invalidateQueries({ queryKey: ['trees'] });
      await qc.invalidateQueries({ queryKey: ['my-summary'] });
      await qc.invalidateQueries({ queryKey: ['map-points'] });
      toast.success(`${t.code} deleted.`);
      void navigate(paths.trees);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const removeMeasurement = async (m: MeasurementDTO) => {
    if (!(await confirm({ title: 'Delete this measurement?', message: `Measurement from ${fmt.date(m.observedOn)} will be removed.`, confirmLabel: 'Delete' }))) return;
    try {
      await removal.run(m.id, () => api.del(`/api/measurements/${m.id}`), refetch);
      toast.success('Measurement deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const removePhoto = async (photo: PhotoDTO) => {
    if (!(await confirm({ title: 'Delete this photo?', confirmLabel: 'Delete' }))) return;
    try {
      await api.del(`/api/photos/${photo.id}`);
      await refetch();
      toast.success('Photo deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const copyCoords = async () => {
    try {
      await navigator.clipboard.writeText(`${t.latitude}, ${t.longitude}`);
      toast.success('Coordinates copied.');
    } catch {
      toast.error('Could not copy to the clipboard.');
    }
  };

  const dbhPoints = t.measurements.filter((m) => m.dbhCm != null).map((m) => ({ date: m.observedOn, value: m.dbhCm! }));
  const heightPoints = t.measurements.filter((m) => m.heightM != null).map((m) => ({ date: m.observedOn, value: m.heightM! }));

  return (
    <Page wide>
      <PageHeader
        back={back}
        documentTitle={`${title} · ${t.code}`}
        eyebrow={
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="neutral">{t.code}</Badge>
            <VerificationBadge status={t.verification} />
            {t.publication === 'unpublished' && <PublishStatusBadge status="unpublished" />}
            <ThreatenedBadge show={!!t.species?.isThreatened} />
            {t.isHeritage && <Badge tone="accent">Heritage tree</Badge>}
            {t.isMotherTree && <Badge tone="accent">Mother tree</Badge>}
            <TreeStatusBadge status={t.status} />
            <MaskedBadge show={t.masked} />
          </div>
        }
        title={title}
        description={
          t.species ? (
            <span>
              <Link to={paths.species(t.species.id)} className="italic text-ink hover:text-accent-ink">
                {t.species.scientificName}
              </Link>
              {t.speciesDetail && <span className="text-ink-3"> · {t.speciesDetail.family}</span>}
            </span>
          ) : (
            'Species not yet identified – an expert will review the photos.'
          )
        }
        actions={
          <>
            {p.canMeasure && (
              <Button variant="primary" icon={<Plus />} onClick={() => setMeasureOpen(true)}>
                Add measurement
              </Button>
            )}
            {(inAdmin || owner) && (
              <Button icon={<QrCode />} onClick={() => setQrOpen(true)}>
                Tag
              </Button>
            )}
            {!inAdmin && user && t.status === 'alive' && (
              t.adoption.adoptedByMe ? (
                <Button icon={<HeartOff />} onClick={() => unadopt.mutate()} loading={unadopt.isPending}>
                  Unadopt
                </Button>
              ) : (
                <Button icon={<Heart />} onClick={() => setAdoptOpen(true)}>
                  Adopt
                </Button>
              )
            )}
            {p.canEdit && <LinkButton to={paths.treeEdit(t.id)} icon={<Pencil />}>Edit</LinkButton>}
            {canReport && (
              <LinkButton to={paths.newIncident(t)} variant="ghost" icon={<TriangleAlert />}>
                Report
              </LinkButton>
            )}
            {p.canDelete && <IconButton label="Delete tree" icon={<Trash2 />} onClick={() => void removeTree()} />}
          </>
        }
      />

      <TreePublicationNotice tree={t} />
      {t.verification === 'rejected' && t.verificationNote && (
        <div role="status" className="mb-6 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-[14px] text-danger-ink">
          <strong>Rejected by the reviewer:</strong> {t.verificationNote}
        </div>
      )}
      {!inAdmin && t.verification === 'pending' && (
        <div role="status" className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning-ink/25 bg-warning-soft px-4 py-3 text-[14px] text-warning-ink">
          <span className="flex-1">
            {owner
              ? 'Awaiting review – only you and the reviewers can see this record until an expert verifies it.'
              : 'Awaiting review – this record is not on the public site yet.'}
          </span>
          {isStaff(user?.role) && (
            <Link to={`/admin/trees/${t.id}`} className="font-semibold underline">
              Open in Admin Panel
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {p.canVerify && t.verification === 'pending' && <VerifyPanel tree={t} />}

          <Card reveal
            title="Photos"
            actions={
              p.canMeasure ? (
                <Button size="sm" icon={<ImagePlus />} onClick={() => setPhotoOpen(true)}>
                  Add photos
                </Button>
              ) : undefined
            }
          >
            {t.photos.length === 0 && t.speciesPhoto ? (
              // No photo of this tree yet: the species' reference photo helps people recognise it.
              <div className="space-y-3">
                <p className="text-[13.5px] text-ink-3">No photos of this tree yet. Reference photo of the species:</p>
                <PhotoGallery photos={[t.speciesPhoto]} alt={`${title} (species reference)`} />
              </div>
            ) : (
              <PhotoGallery
                photos={t.photos}
                alt={title}
                onDelete={user ? (ph) => void removePhoto(ph) : undefined}
                canDelete={() => p.canEdit || can('records.delete')}
                emptyText="No photos yet – photos make verification much faster."
              />
            )}
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card reveal title="Diameter (DBH)" description="Centimetres at breast height (1.3 m)">
              <GrowthChart points={dbhPoints} unit="cm" label="DBH" />
            </Card>
            <Card reveal title="Height" description="Metres">
              <GrowthChart points={heightPoints} unit="m" label="Height" />
            </Card>
          </div>

          <Card reveal title="Monitoring history" description={fmt.plural(t.measurements.length, 'visit')} padded={false}>
            {t.measurements.length === 0 ? (
              <p className="p-5 text-[14px] text-ink-3">No measurements yet.</p>
            ) : (
              <ol className="divide-y divide-line">
                {t.measurements.map((m) => (
                  <li key={m.id} data-exiting={removal.isExiting(m.id) || undefined} className={cn('px-5 py-4', removal.isExiting(m.id) ? 'animate-exit' : 'animate-enter')}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[14px] font-semibold text-ink">{fmt.date(m.observedOn)}</p>
                        <p className="text-[12.5px] text-ink-3">
                          {m.recordedBy?.fullName ?? 'Unknown recorder'}
                          {m.assessmentLabel && <> · {m.assessmentLabel}</>}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <HealthBadge health={m.health} />
                        {!!user && (can('records.delete') || m.recordedBy?.id === user.id) && (
                          <IconButton size="sm" label="Delete measurement" icon={<Trash2 />} onClick={() => void removeMeasurement(m)} />
                        )}
                      </div>
                    </div>
                    <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
                      {m.dbhCm != null && (
                        <div className="flex gap-1.5">
                          <dt className="text-ink-3">DBH</dt>
                          <dd className="tabular font-medium text-ink">{m.dbhCm} cm</dd>
                        </div>
                      )}
                      {m.heightM != null && (
                        <div className="flex gap-1.5">
                          <dt className="text-ink-3">Height</dt>
                          <dd className="tabular font-medium text-ink">{m.heightM} m</dd>
                        </div>
                      )}
                      {m.crownWidthM != null && (
                        <div className="flex gap-1.5">
                          <dt className="text-ink-3">Crown</dt>
                          <dd className="tabular font-medium text-ink">{m.crownWidthM} m</dd>
                        </div>
                      )}
                    </dl>
                    {(m.phenology.length > 0 || m.threats.length > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.phenology.map((ph) => (
                          <Badge key={ph} tone="info">
                            {PHENOLOGY_LABELS[ph]}
                          </Badge>
                        ))}
                        {m.threats.map((th) => (
                          <Badge key={th} tone="danger">
                            {THREAT_LABELS[th]}
                          </Badge>
                        ))}
                      </div>
                    )}
                    {m.notes && <p className="mt-2 text-[13.5px] text-ink-2">{m.notes}</p>}
                    {m.photos.length > 0 && (
                      <div className="mt-3 max-w-md">
                        <PhotoGallery photos={m.photos} alt={`${title} on ${fmt.date(m.observedOn)}`} columns="grid-cols-4" />
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <aside className="space-y-6">
          <Card reveal title="Location">
            <MiniMap lat={t.latitude} lng={t.longitude} masked={t.masked} />
            <div className="mt-3 space-y-1 text-[13px]">
              {t.masked ? (
                <p className="text-ink-2">The exact location of this sensitive species is hidden. The square shows the ~5 km area it is in.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular text-ink">{formatLatLng(t.latitude, t.longitude)}</span>
                    <IconButton size="sm" label="Copy coordinates" icon={<Copy />} onClick={() => void copyCoords()} />
                  </div>
                  <p className="tabular text-ink-3">
                    {toDms(t.latitude, 'N', 'S')} · {toDms(t.longitude, 'E', 'W')}
                  </p>
                  <a
                    className="-my-2 inline-block py-2 font-medium text-accent-ink hover:underline"
                    href={`https://www.google.com/maps/dir/?api=1&destination=${t.latitude},${t.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Directions →
                  </a>
                </>
              )}
            </div>
          </Card>

          <Card reveal title="Details">
            <DescriptionList
              items={[
                { label: 'Locality', value: t.locality, hidden: !t.locality },
                { label: 'Elevation', value: t.elevationM != null ? `${fmt.number(t.elevationM)} m` : null, hidden: t.elevationM == null },
                { label: 'GPS accuracy', value: t.accuracyM != null ? `±${t.accuracyM} m` : null, hidden: t.accuracyM == null },
                { label: 'Location from', value: LOCATION_SOURCE_LABELS[t.locationSource] },
                { label: 'Origin', value: TREE_ORIGIN_LABELS[t.origin] },
                { label: 'Species origin', value: t.speciesDetail ? <OriginBadge origin={t.speciesDetail.origin} /> : '–' },
                { label: 'Planted', value: t.plantedOn ? fmt.date(t.plantedOn) : null, hidden: !t.plantedOn },
                { label: 'Planting site', value: t.site ? <Link className="text-accent-ink hover:underline" to={paths.site(t.site.id)}>{t.site.name}</Link> : null, hidden: !t.site },
                { label: 'Identified by', value: ID_METHOD_LABELS[t.idMethod] },
                { label: 'Recorded', value: `${fmt.date(t.createdAt)} by ${t.recordedBy?.fullName ?? 'a contributor'}` },
                { label: 'Verified', value: t.verifiedBy ? `${fmt.date(t.verifiedAt)} by ${t.verifiedBy.fullName}` : null, hidden: !t.verifiedBy },
              ]}
            />
            {t.notes && <p className="mt-4 whitespace-pre-line rounded-md bg-subtle p-3 text-[13.5px] text-ink-2">{t.notes}</p>}
          </Card>

          <Card reveal title="Carbon stored" description="Estimated above-ground, from the latest DBH">
            {t.carbon ? (
              <div>
                <p className="text-[2rem] font-semibold leading-none text-ink">{fmt.mass(t.carbon.co2eKg)}</p>
                <p className="mt-1 text-[13px] text-ink-3">CO₂ equivalent · {fmt.mass(t.carbon.carbonKg)} carbon · {fmt.mass(t.carbon.agbKg)} biomass</p>
                <details className="mt-3 text-[12.5px] text-ink-2">
                  <summary className="cursor-pointer font-medium text-accent-ink">How is this calculated?</summary>
                  <p className="mt-2">
                    {BIOMASS_METHODS[t.carbon.method].label}: <code>{BIOMASS_METHODS[t.carbon.method].formula}</code> with D = {t.carbon.dbhCm} cm
                    {t.carbon.heightM != null && <>, H = {t.carbon.heightM} m</>}
                    {t.carbon.method === 'chave2014' && (
                      <>
                        , ρ = {t.carbon.woodDensity} g/cm³{t.carbon.woodDensityIsDefault && ' (default)'}
                      </>
                    )}
                    . Carbon = biomass × 0.47; CO₂e = carbon × 44/12. Source: {BIOMASS_METHODS[t.carbon.method].reference}.
                  </p>
                </details>
              </div>
            ) : (
              <p className="text-[14px] text-ink-3">Add a DBH measurement to estimate stored carbon.</p>
            )}
          </Card>

          <Card reveal title="Adopters">
            <p className="text-[14px] text-ink-2">
              {t.adoption.count === 0
                ? 'Nobody has adopted this tree yet.'
                : `${fmt.plural(t.adoption.count, 'person', 'people')} follow${t.adoption.count === 1 ? 's' : ''} this tree.`}
              {t.adoption.adoptedByMe && t.adoption.nickname && <> You call it “{t.adoption.nickname}”.</>}
            </p>
          </Card>
        </aside>
      </div>

      <MeasurementModal open={measureOpen} onClose={() => setMeasureOpen(false)} treeId={t.id} treeCode={t.code} />
      <QrTagModal open={qrOpen} onClose={() => setQrOpen(false)} code={t.code} species={title} />
      <Modal
        open={adoptOpen}
        onClose={() => setAdoptOpen(false)}
        title="Adopt this tree"
        description="Follow its growth – you will get a notification whenever someone records a new measurement."
        size="sm"
        footer={
          <>
            <Button onClick={() => setAdoptOpen(false)}>Cancel</Button>
            <Button variant="primary" icon={<Heart />} loading={adopt.isPending} onClick={() => adopt.mutate()}>
              Adopt
            </Button>
          </>
        }
      >
        <Field label="Give it a nickname" htmlFor="nickname" optional>
          <Input id="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={60} placeholder="e.g. Lolo Narra" />
        </Field>
      </Modal>
      <Modal
        open={photoOpen}
        onClose={() => setPhotoOpen(false)}
        title="Add photos"
        size="lg"
        footer={
          <>
            <Button onClick={() => setPhotoOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={newPhotos.length === 0} loading={addPhotos.isPending} onClick={() => addPhotos.mutate()}>
              Upload
            </Button>
          </>
        }
      >
        <PhotoPicker photos={newPhotos} onChange={setNewPhotos} />
      </Modal>
    </Page>
  );
}
