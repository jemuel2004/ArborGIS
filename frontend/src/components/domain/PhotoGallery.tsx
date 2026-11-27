import { useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, Trash2 } from 'lucide-react';
import { PHOTO_PART_LABELS } from '@shared/constants';
import type { PhotoDTO } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Modal } from '@/components/ui/Modal';
import { assetUrl } from '@/services/api';

/** Thumbnail grid with an accessible lightbox (arrow keys, captions, credits). */
export function PhotoGallery({
  photos,
  alt,
  onDelete,
  canDelete,
  emptyText = 'No photos yet.',
  columns = 'grid-cols-3 sm:grid-cols-4',
}: {
  photos: PhotoDTO[];
  alt: string;
  onDelete?: (photo: PhotoDTO) => void;
  canDelete?: (photo: PhotoDTO) => boolean;
  emptyText?: string;
  columns?: string;
}) {
  const [index, setIndex] = useState<number | null>(null);
  if (photos.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-4 py-6 text-[13.5px] text-ink-3">
        <ImageOff className="size-5" aria-hidden /> {emptyText}
      </div>
    );
  }
  const current = index !== null ? photos[index] : undefined;
  const step = (d: number) => setIndex((i) => (i === null ? null : (i + d + photos.length) % photos.length));
  return (
    <>
      <ul className={cn('grid gap-2', columns)}>
        {photos.map((p, i) => (
          <li key={p.id} className="animate-enter" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              className="group relative block aspect-square w-full overflow-hidden rounded-md bg-subtle"
              aria-label={`Open photo ${i + 1} of ${photos.length}: ${PHOTO_PART_LABELS[p.part]}`}
            >
              <img src={assetUrl(p.thumbUrl)} alt={`${alt} – ${PHOTO_PART_LABELS[p.part].toLowerCase()}`} loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
              <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1.5 py-0.5 text-[10.5px] font-medium text-white">{PHOTO_PART_LABELS[p.part]}</span>
            </button>
          </li>
        ))}
      </ul>
      <Modal open={!!current} onClose={() => setIndex(null)} title={current ? `${alt} – ${PHOTO_PART_LABELS[current.part]}` : ''} size="xl">
        {current && (
          <div
            className="space-y-3"
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') step(1);
              if (e.key === 'ArrowLeft') step(-1);
            }}
          >
            <div className="relative grid place-items-center overflow-hidden rounded-lg bg-black">
              <img src={assetUrl(current.url)} alt={`${alt} – ${PHOTO_PART_LABELS[current.part].toLowerCase()}`} className="max-h-[65dvh] w-auto object-contain" />
              {photos.length > 1 && (
                <>
                  <button type="button" onClick={() => step(-1)} aria-label="Previous photo" className="absolute left-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70">
                    <ChevronLeft className="size-5" />
                  </button>
                  <button type="button" onClick={() => step(1)} aria-label="Next photo" className="absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/70">
                    <ChevronRight className="size-5" />
                  </button>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
              <span>
                {current.caption ?? PHOTO_PART_LABELS[current.part]}
                {current.credit && <span className="text-ink-3"> · Photo: {current.credit}</span>}
                <span className="text-ink-3">
                  {' '}
                  · {index! + 1} / {photos.length}
                </span>
              </span>
              {onDelete && (!canDelete || canDelete(current)) && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Trash2 />}
                  onClick={() => {
                    onDelete(current);
                    setIndex(null);
                  }}
                >
                  Delete photo
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
