import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Layers, Plus, Trash2 } from 'lucide-react';
import { LAYER_CATEGORIES, LAYER_CATEGORY_LABELS, MAX_LAYER_UPLOAD_MB, type LayerCategory } from '@shared/constants';
import { layerMetaSchema } from '@shared/schemas';
import type { LayerDTO } from '@shared/types';
import { PublishStatusBadge } from '@/components/domain/Badges';
import { Badge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { PublishButtons } from '@/features/publishing/PublishControls';
import { StatusTabs } from '@/features/publishing/StatusTabs';
import { useStatusParam } from '@/features/publishing/usePublish';
import { cn } from '@/components/ui/cn';
import { useRemoval } from '@/hooks/motion';
import { api, errorMessage } from '@/services/api';
import { fmt } from '@/lib/format';
import { zodErrors } from '@/lib/forms';

/** Query keys that show layers – the public map and this list. */
const LAYER_KEYS = ['layers', 'admin-layers', 'layer-features', 'admin-summary'];

/** Admin Panel → Map layers: imported GeoJSON. New layers start as drafts and appear on the public map once published. */
export default function LayersPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useStatusParam();
  const refresh = () => qc.invalidateQueries({ predicate: (q) => LAYER_KEYS.includes(String(q.queryKey[0])) });
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-layers', status],
    queryFn: async () => (await api.get<{ items: LayerDTO[] }>('/api/layers', { status })).items,
    placeholderData: keepPreviousData,
  });
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Partial<LayerDTO> }) => api.patch(`/api/layers/${id}`, body),
    onSuccess: async () => {
      await refresh();
      toast.success('Layer updated.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const removal = useRemoval();
  const remove = async (l: LayerDTO) => {
    if (!(await confirm({ title: `Delete “${l.name}”?`, message: `${fmt.number(l.featureCount)} features will be removed from the map.`, confirmLabel: 'Delete layer' }))) return;
    try {
      await removal.run(l.id, () => api.del(`/api/layers/${l.id}`), refresh);
      toast.success('Layer deleted.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <Page wide>
      <PageHeader
        title="Map layers"
        description="Publish a layer to show it on the public map."
        actions={
          <Button variant="primary" icon={<Plus />} onClick={() => setOpen(true)}>
            Import layer
          </Button>
        }
      />
      <StatusTabs type="layers" value={status} onChange={setStatus} className="mb-4" />
      <Card padded={false} className={isFetching && !isLoading ? 'opacity-70 transition-opacity' : undefined}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.length ? (
          status === 'all' ? (
            <EmptyState
              icon={<Layers />}
              title="No layers yet"
              description="Export municipal or barangay boundaries from QGIS as GeoJSON in EPSG:4326 and import them here."
              action={<Button variant="primary" icon={<FileUp />} onClick={() => setOpen(true)}>Import a layer</Button>}
            />
          ) : (
            <EmptyState icon={<Layers />} title="No layers with this status" />
          )
        ) : (
          <ul className="divide-y divide-line">
            {data.map((l, i) => (
              <li
                key={l.id}
                data-exiting={removal.isExiting(l.id) || undefined}
                style={{ animationDelay: removal.isExiting(l.id) ? undefined : `${Math.min(i, 10) * 35}ms` }}
                className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4', removal.isExiting(l.id) ? 'animate-exit' : 'animate-enter')}
              >
                <label className="relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-md border border-line" title="Change colour">
                  <span className="absolute inset-0" style={{ background: l.color }} />
                  <input
                    type="color"
                    aria-label={`Colour of ${l.name}`}
                    value={l.color}
                    onChange={(e) => patch.mutate({ id: l.id, body: { color: e.target.value } })}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </label>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                    {l.name}
                    <PublishStatusBadge status={l.status} />
                    <Badge>{LAYER_CATEGORY_LABELS[l.category]}</Badge>
                  </p>
                  <p className="text-[12.5px] text-ink-3">
                    {fmt.number(l.featureCount)} features{l.source && ` · ${l.source}`} · added {fmt.date(l.createdAt)}
                  </p>
                </div>
                <Checkbox label="Shown by default" checked={l.showByDefault} onChange={(e) => patch.mutate({ id: l.id, body: { showByDefault: e.target.checked } })} />
                <div className="flex items-center gap-2">
                  <PublishButtons type="layers" id={l.id} title={l.name} status={l.status} />
                  <IconButton label={`Delete ${l.name}`} icon={<Trash2 />} onClick={() => void remove(l)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {open && <ImportLayerModal onClose={() => setOpen(false)} onImported={refresh} />}
    </Page>
  );
}

function ImportLayerModal({ onClose, onImported }: { onClose: () => void; onImported: () => Promise<void> }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<LayerCategory>('boundary');
  const [color, setColor] = useState('#2a78d6');
  const [nameProperty, setNameProperty] = useState('');
  const [source, setSource] = useState('');
  const [description, setDescription] = useState('');
  const [showByDefault, setShowByDefault] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const upload = useMutation({
    mutationFn: (meta: unknown) => {
      const form = new FormData();
      form.append('file', file!);
      form.append('data', JSON.stringify(meta));
      return api.upload<{ layer: LayerDTO }>('/api/layers', form);
    },
    onSuccess: async ({ layer }) => {
      await onImported();
      toast.success(`Imported ${fmt.number(layer.featureCount)} features as a draft. Publish the layer to show it on the public map.`);
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = () => {
    const meta = {
      name,
      category,
      color,
      nameProperty: nameProperty.trim() || null,
      source: source.trim() || null,
      description: description.trim() || null,
      showByDefault,
    };
    const parsed = layerMetaSchema.safeParse(meta);
    const found = parsed.success ? {} : zodErrors(parsed.error);
    if (!file) found.file = 'Choose a GeoJSON file';
    else if (file.size > MAX_LAYER_UPLOAD_MB * 1024 * 1024) found.file = `The file must be smaller than ${MAX_LAYER_UPLOAD_MB} MB`;
    setErrors(found);
    if (Object.keys(found).length === 0) upload.mutate(meta);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Import a GeoJSON layer"
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={upload.isPending} onClick={submit}>
            Import as draft
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed border-line px-4 py-5 hover:border-accent hover:bg-accent-soft/40">
          <FileUp className="size-6 text-accent-ink" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium text-ink">{file ? file.name : 'Choose a .geojson file'}</span>
            <span className="text-[12.5px] text-ink-3">WGS84 longitude/latitude · up to {MAX_LAYER_UPLOAD_MB} MB and 5,000 features</span>
          </span>
          <input
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !name) setName(f.name.replace(/\.(geo)?json$/i, '').replace(/[_-]+/g, ' '));
            }}
          />
        </label>
        {errors.file && <p className="text-[12.5px] text-danger-ink">{errors.file}</p>}
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem_5rem]">
          <Field label="Layer name" htmlFor="layer-name" required error={errors.name}>
            <Input id="layer-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Category" htmlFor="layer-cat">
            <Select id="layer-cat" value={category} onChange={(e) => setCategory(e.target.value as LayerCategory)}>
              {LAYER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {LAYER_CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Colour" htmlFor="layer-color">
            <input id="layer-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-10 w-full cursor-pointer rounded-md border border-line bg-surface p-1" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name attribute" htmlFor="layer-prop" optional hint="Property holding feature names, e.g. ADM3_EN" error={errors.nameProperty}>
            <Input id="layer-prop" value={nameProperty} onChange={(e) => setNameProperty(e.target.value)} maxLength={60} />
          </Field>
          <Field label="Source / attribution" htmlFor="layer-src" optional error={errors.source}>
            <Input id="layer-src" value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} placeholder="e.g. PSA / NAMRIA" />
          </Field>
        </div>
        <Field label="Description" htmlFor="layer-desc" optional>
          <Textarea id="layer-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />
        </Field>
        <Checkbox label="Shown by default" description="Turned on when the map opens" checked={showByDefault} onChange={(e) => setShowByDefault(e.target.checked)} />
      </div>
    </Modal>
  );
}
