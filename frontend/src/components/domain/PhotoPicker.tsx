import { useEffect, useId, useRef, useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { MAX_PHOTOS_PER_UPLOAD, PHOTO_PART_LABELS, PHOTO_PARTS, type PhotoPart } from '@shared/constants';
import { preparePhoto, readPhotoLocation } from '@/lib/images';
import { cn } from '@/components/ui/cn';

export interface PickedPhoto {
  id: string;
  blob: Blob;
  name: string;
  part: PhotoPart;
  preview: string;
}

/**
 * Photo chooser for field forms: camera or gallery, client-side downscaling, part labels and
 * optional detection of GPS coordinates embedded in the first photo.
 */
export function PhotoPicker({
  photos,
  onChange,
  onLocation,
  max = MAX_PHOTOS_PER_UPLOAD,
  defaultPart = 'whole',
}: {
  photos: PickedPhoto[];
  onChange: (photos: PickedPhoto[]) => void;
  onLocation?: (loc: { lat: number; lng: number }) => void;
  max?: number;
  defaultPart?: PhotoPart;
}) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);

  // Release preview URLs when the picker unmounts.
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const room = Math.max(0, max - photos.length);
      const picked = [...files].slice(0, room);
      if (onLocation && photos.length === 0 && picked[0]) {
        const loc = await readPhotoLocation(picked[0]);
        if (loc) onLocation(loc);
      }
      const prepared = await Promise.all(
        picked.map(async (f, i) => {
          const blob = await preparePhoto(f);
          return {
            id: crypto.randomUUID(),
            blob,
            name: f.name.replace(/\.[^.]+$/, '') + (blob.type === 'image/jpeg' ? '.jpg' : ''),
            part: photos.length + i === 0 ? defaultPart : 'leaf',
            preview: URL.createObjectURL(blob),
          } satisfies PickedPhoto;
        }),
      );
      onChange([...photos, ...prepared]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="overflow-hidden rounded-lg border border-line bg-surface">
              <div className="relative aspect-[4/3] bg-subtle">
                <img src={p.preview} alt="" className="size-full object-cover" />
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(p.preview);
                    onChange(photos.filter((x) => x.id !== p.id));
                  }}
                  aria-label="Remove photo"
                  className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 pointer-coarse:size-9"
                >
                  <X className="size-4" />
                </button>
              </div>
              <label className="block p-2">
                <span className="sr-only">Photo shows</span>
                <select
                  value={p.part}
                  onChange={(e) => onChange(photos.map((x) => (x.id === p.id ? { ...x, part: e.target.value as PhotoPart } : x)))}
                  className="h-8 w-full rounded-md border border-line bg-surface px-2 text-[12.5px] text-ink pointer-coarse:h-10"
                >
                  {PHOTO_PARTS.map((part) => (
                    <option key={part} value={part}>
                      {PHOTO_PART_LABELS[part]}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
      {photos.length < max && (
        <label
          htmlFor={inputId}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-line px-4 py-6 text-center transition-colors hover:border-accent hover:bg-accent-soft/40',
            busy && 'pointer-events-none opacity-60',
          )}
        >
          <span className="flex gap-2 text-accent-ink">
            <Camera className="size-5" aria-hidden />
            <ImagePlus className="size-5" aria-hidden />
          </span>
          <span className="text-[14px] font-medium text-ink">{busy ? 'Preparing photos…' : 'Take or choose photos'}</span>
          <span className="text-[12.5px] text-ink-3">
            Up to {max} · leaf, bark, flower, fruit or the whole tree · location data is removed when uploaded
          </span>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      )}
    </div>
  );
}
