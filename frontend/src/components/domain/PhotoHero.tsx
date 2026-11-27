import { useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { PHOTO_PART_LABELS } from '@shared/constants';
import type { PhotoDTO } from '@shared/types';
import { Modal } from '@/components/ui/Modal';
import { assetUrl } from '@/services/api';

/** One wide photo (16:9) that opens full size with its caption and credit – e.g. at the top of the map's tree panel. */
export function PhotoHero({ photo, alt, badge }: { photo: PhotoDTO; alt: string; badge?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`View larger: ${alt}`}
        className="group relative block aspect-[16/9] w-full overflow-hidden rounded-lg bg-subtle"
      >
        <img src={assetUrl(photo.thumbUrl)} alt={alt} decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        {badge && <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white">{badge}</span>}
        <span aria-hidden className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-md bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
          <Maximize2 className="size-3.5" />
        </span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={badge ? `${alt} (${badge.toLowerCase()})` : alt} size="xl">
        <div className="space-y-3">
          <div className="grid place-items-center overflow-hidden rounded-lg bg-black">
            <img src={assetUrl(photo.url)} alt={alt} className="max-h-[65dvh] w-auto object-contain" />
          </div>
          <p className="text-[13px] text-ink-2">
            {photo.caption ?? PHOTO_PART_LABELS[photo.part]}
            {photo.credit && <span className="text-ink-3"> · Photo: {photo.credit}</span>}
          </p>
        </div>
      </Modal>
    </>
  );
}
