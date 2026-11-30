import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ImageOff, ImagePlus, RotateCcw, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Modal } from '@/components/ui/Modal';
import { usePublicConfig } from '@/services/queries';

const MAX_ZOOM = 5;
/** Below this many source pixels across, the result would look soft on high-resolution screens. */
const LOW_RES_PX = 320;
const ACCEPT = 'image/jpeg,image/png,image/webp';

interface View {
  zoom: number;
  x: number;
  y: number;
}

/** What the cropper hands back: the image to upload and the chosen square in that image's pixels. */
export interface CropResult {
  blob: Blob;
  fileName: string;
  crop: { x: number; y: number; size: number };
}

type Size = { w: number; h: number };

/** Clamps zoom and position so the image always covers the whole square. */
function clampView(v: View, natural: Size | null, stage: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
  if (!natural) return { ...v, zoom };
  const scale = Math.max(stage / natural.w, stage / natural.h) * zoom;
  const maxX = Math.max(0, (natural.w * scale - stage) / 2);
  const maxY = Math.max(0, (natural.h * scale - stage) / 2);
  return { zoom, x: Math.min(maxX, Math.max(-maxX, v.x)), y: Math.min(maxY, Math.max(-maxY, v.y)) };
}

/** Zooms around the centre of the crop circle. */
const zoomTo = (v: View, zoom: number): View => {
  const z = Math.min(MAX_ZOOM, Math.max(1, zoom));
  return { zoom: z, x: v.x * (z / v.zoom), y: v.y * (z / v.zoom) };
};

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * The image to upload. The original file is sent whenever the server can take it, so the server crops from full
 * resolution (best quality, one resize). Only very large files are first scaled down here.
 */
async function uploadSource(file: File, image: HTMLImageElement, natural: Size, limitBytes: number): Promise<{ blob: Blob; scale: number; fileName: string }> {
  if (file.size <= limitBytes && /^image\/(jpeg|png|webp)$/.test(file.type)) return { blob: file, scale: 1, fileName: file.name };
  const keepAlpha = file.type !== 'image/jpeg';
  for (const edge of [4096, 3072, 2048, 1536]) {
    const scale = Math.min(1, edge / Math.max(natural.w, natural.h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(natural.w * scale));
    canvas.height = Math.max(1, Math.round(natural.h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await toBlob(canvas, keepAlpha ? 'image/webp' : 'image/jpeg', 0.94);
    if (blob && blob.size <= limitBytes) return { blob, scale, fileName: keepAlpha ? 'image.webp' : 'image.jpg' };
  }
  throw new Error('This image is too large to upload. Choose a smaller image.');
}

interface CropProps {
  file: File;
  shape: 'circle' | 'rounded';
  saveLabel: string;
  onCancel: () => void;
  onSave: (result: CropResult) => Promise<void>;
  onPickAnother?: (file: File) => void;
  onBusy: (busy: boolean) => void;
}

function Cropper({ file, shape, saveLabel, onCancel, onSave, onPickAnother, onBusy }: CropProps) {
  const config = usePublicConfig();
  const limitBytes = Math.max(1, (config.data?.maxUploadMb ?? 10) - 0.5) * 1024 * 1024;
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<Size | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stageSize, setStageSize] = useState(320);
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const another = useRef<HTMLInputElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: View; distance: number; x: number; y: number } | null>(null);

  // A temporary address for the chosen file. Created and released by the same effect, so React's development
  // double-mount (StrictMode) can never leave the picture pointing at a released address.
  useEffect(() => {
    let active = true;
    const objectUrl = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (active) setUrl(objectUrl);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  // Track the stage's size so the image always covers it.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageSize(el.clientWidth || 320));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const update = (next: View) => setView(clampView(next, natural, stageSize));

  // Mouse wheel zoom (needs a non-passive listener to stop the dialog from scrolling).
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => clampView(zoomTo(v, v.zoom * Math.exp(-e.deltaY * 0.0015)), natural, stageSize));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [natural, stageSize]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const distance = pts.length > 1 ? Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) : 0;
    gesture.current = { view, distance, x: e.clientX, y: e.clientY };
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!pointers.current.has(e.pointerId) || !g) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length > 1 && g.distance > 0) {
      const d = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      update(zoomTo(g.view, g.view.zoom * (d / g.distance)));
    } else {
      update({ ...g.view, x: g.view.x + (e.clientX - g.x), y: g.view.y + (e.clientY - g.y) });
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    const rest = [...pointers.current.values()][0];
    gesture.current = rest ? { view, distance: 0, x: rest.x, y: rest.y } : null;
    if (!rest) setDragging(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 10;
    let next: View | null = null;
    if (e.key === 'ArrowLeft') next = { ...view, x: view.x + step };
    else if (e.key === 'ArrowRight') next = { ...view, x: view.x - step };
    else if (e.key === 'ArrowUp') next = { ...view, y: view.y + step };
    else if (e.key === 'ArrowDown') next = { ...view, y: view.y - step };
    else if (e.key === '+' || e.key === '=') next = zoomTo(view, view.zoom * 1.1);
    else if (e.key === '-') next = zoomTo(view, view.zoom / 1.1);
    else if (e.key === '0') next = { zoom: 1, x: 0, y: 0 };
    if (!next) return;
    e.preventDefault();
    update(next);
  };

  const scale = natural ? Math.max(stageSize / natural.w, stageSize / natural.h) * view.zoom : 1;
  /** The chosen square in pixels of the original (upright) image. */
  const cropSize = natural ? stageSize / scale : 0;
  const cropX = natural ? natural.w / 2 - view.x / scale - cropSize / 2 : 0;
  const cropY = natural ? natural.h / 2 - view.y / scale - cropSize / 2 : 0;
  const lowRes = !!natural && cropSize < LOW_RES_PX;

  const save = async () => {
    const image = img.current;
    if (!image || !natural) return;
    setError(null);
    setSaving(true);
    onBusy(true);
    try {
      const source = await uploadSource(file, image, natural, limitBytes);
      await onSave({
        blob: source.blob,
        fileName: source.fileName,
        crop: { x: cropX * source.scale, y: cropY * source.scale, size: cropSize * source.scale },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The image could not be prepared.');
    } finally {
      setSaving(false);
      onBusy(false);
    }
  };

  const imageStyle = (k: number) =>
    natural
      ? { width: natural.w, height: natural.h, transform: `translate(-50%, -50%) translate(${view.x * k}px, ${view.y * k}px) scale(${scale * k})` }
      : undefined;
  const maskRadius = shape === 'circle' ? 'rounded-full' : 'rounded-[22%]';

  if (failed) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-danger-soft text-danger-ink">
          <ImageOff className="size-6" aria-hidden />
        </span>
        <p className="max-w-sm text-[14px] text-ink-2">
          This image could not be opened. Choose a JPEG, PNG or WebP file (iPhone HEIC photos: export or share them as JPEG first).
        </p>
        <div className="flex gap-2">
          <Button onClick={onCancel}>Close</Button>
          {onPickAnother && (
            <Button variant="primary" icon={<ImagePlus />} onClick={() => another.current?.click()}>
              Choose another
            </Button>
          )}
        </div>
        <AnotherInput inputRef={another} onPick={onPickAnother} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div
          ref={stage}
          role="application"
          aria-label="Crop area – drag or use the arrow keys to move the image, plus and minus to zoom, 0 to reset"
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={() => update({ zoom: 1, x: 0, y: 0 })}
          onKeyDown={onKeyDown}
          className={cn(
            'relative aspect-square w-full max-w-[20rem] shrink-0 touch-none select-none overflow-hidden rounded-2xl bg-[#0b0d0c] outline-none focus-visible:ring-3 focus-visible:ring-[color:var(--ring)]',
            dragging ? 'cursor-grabbing' : 'cursor-grab',
          )}
        >
          {url && (
            <img
              ref={img}
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setFailed(true)}
              className={cn(
                'absolute left-1/2 top-1/2 max-w-none origin-center',
                natural ? 'animate-fade-in' : 'opacity-0',
                !dragging && 'transition-transform duration-150 ease-out',
              )}
              style={imageStyle(1)}
            />
          )}
          {!natural && <span className="absolute inset-0 grid place-items-center text-[13px] text-white/60">Loading image…</span>}
          {/* Crop guide with a dimmed outside, and a rule-of-thirds grid while moving. */}
          <div aria-hidden className={cn('pointer-events-none absolute inset-0 shadow-[0_0_0_9999px_rgb(0_0_0/0.58)] ring-2 ring-white/85', maskRadius)} />
          <div
            aria-hidden
            className={cn('pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-200', maskRadius, dragging ? 'opacity-100' : 'opacity-0')}
          >
            <span className="absolute inset-y-0 left-1/3 w-px bg-white/45" />
            <span className="absolute inset-y-0 left-2/3 w-px bg-white/45" />
            <span className="absolute inset-x-0 top-1/3 h-px bg-white/45" />
            <span className="absolute inset-x-0 top-2/3 h-px bg-white/45" />
          </div>
        </div>

        {/* Live result at the sizes it is shown in ArborGIS. */}
        <div className="flex flex-row items-end gap-4 sm:flex-col sm:items-center sm:pt-2">
          <p className="hidden text-[12px] font-medium uppercase tracking-[0.08em] text-ink-3 sm:block">Preview</p>
          {[80, 40, 28].map((px) => (
            <div key={px} className={cn('relative shrink-0 overflow-hidden bg-subtle shadow-sm ring-1 ring-line', maskRadius)} style={{ width: px, height: px }}>
              {url && natural && (
                <img src={url} alt="" aria-hidden draggable={false} className="absolute left-1/2 top-1/2 max-w-none origin-center" style={imageStyle(px / stageSize)} />
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="flex max-w-[20rem] items-center gap-3">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => update(zoomTo(view, view.zoom / 1.2))}
          className="grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-10"
        >
          <ZoomOut className="size-4" />
        </button>
        <input
          type="range"
          aria-label="Zoom"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={view.zoom}
          onChange={(e) => update(zoomTo(view, Number(e.target.value)))}
          className="h-1.5 w-full cursor-pointer accent-[var(--accent)]"
        />
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => update(zoomTo(view, view.zoom * 1.2))}
          className="grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-10"
        >
          <ZoomIn className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Reset crop"
          title="Reset"
          onClick={() => update({ zoom: 1, x: 0, y: 0 })}
          className="grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-10"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>

      {natural && (
        <p className={cn('flex items-center gap-1.5 text-[12.5px]', lowRes ? 'text-warning-ink' : 'text-ink-3')} aria-live="polite">
          {lowRes && <TriangleAlert className="size-3.5 shrink-0" aria-hidden />}
          {lowRes
            ? 'Low resolution – this crop may look blurry. Zoom out or choose a larger image.'
            : `Saved from the original at full quality (${Math.round(cropSize)} × ${Math.round(cropSize)} px selected).`}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-danger-ink">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        {onPickAnother ? (
          <Button variant="ghost" icon={<ImagePlus />} onClick={() => another.current?.click()} disabled={saving}>
            Choose another
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} disabled={!natural} onClick={() => void save()}>
            {saveLabel}
          </Button>
        </div>
      </div>
      <AnotherInput inputRef={another} onPick={onPickAnother} />
    </div>
  );
}

function AnotherInput({ inputRef, onPick }: { inputRef: React.RefObject<HTMLInputElement | null>; onPick?: (file: File) => void }) {
  if (!onPick) return null;
  return (
    <input
      ref={inputRef}
      type="file"
      accept={ACCEPT}
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onPick(f);
        e.target.value = '';
      }}
    />
  );
}

/**
 * Instagram-style crop: drag to reposition, pinch / scroll / slider to zoom, arrow keys to nudge, double-click to
 * reset, with live previews. The original image and the chosen square are uploaded, so the server cuts the final
 * picture from full resolution.
 */
export function ImageCropModal({
  file,
  title,
  description = 'Drag to reposition · zoom with the slider, mouse wheel or two fingers',
  shape = 'circle',
  saveLabel = 'Save',
  onCancel,
  onSave,
  onPickAnother,
}: {
  file: File | null;
  title: string;
  description?: string;
  shape?: 'circle' | 'rounded';
  saveLabel?: string;
  onCancel: () => void;
  onSave: (result: CropResult) => Promise<void>;
  onPickAnother?: (file: File) => void;
}) {
  const [busy, setBusy] = useState(false);
  // Keep showing the last image while the dialog animates closed.
  const [lastFile, setLastFile] = useState(file);
  if (file && file !== lastFile) setLastFile(file);
  const shown = file ?? lastFile;
  return (
    <Modal open={!!file} onClose={() => !busy && onCancel()} title={title} description={description} size="lg">
      {shown && (
        <Cropper
          // A new image starts a new crop.
          key={`${shown.name}-${shown.size}-${shown.lastModified}`}
          file={shown}
          shape={shape}
          saveLabel={saveLabel}
          onCancel={onCancel}
          onSave={onSave}
          onPickAnother={onPickAnother}
          onBusy={setBusy}
        />
      )}
    </Modal>
  );
}
