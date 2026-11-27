import { Leaf, TreeDeciduous } from 'lucide-react';
import type { TreeSummary } from '@shared/types';
import { cn } from '@/components/ui/cn';
import { assetUrl } from '@/services/api';

/** `cn` does not resolve conflicting classes, so the default size only applies when the caller sets none. */
const sizeOr = (className: string | undefined, fallback: string) => (/(^|\s)size-/.test(className ?? '') ? undefined : fallback);

/**
 * Square photo of a tree for lists. Its own photo first; otherwise the species' reference photo, marked with a small
 * leaf ("not this exact tree"); otherwise a tree icon.
 */
export function TreeThumb({ tree, className }: { tree: Pick<TreeSummary, 'coverPhoto' | 'speciesPhoto'>; className?: string }) {
  const photo = tree.coverPhoto ?? tree.speciesPhoto;
  const reference = !tree.coverPhoto && !!tree.speciesPhoto;
  return (
    <span className={cn('relative grid shrink-0 place-items-center overflow-hidden rounded-md bg-subtle text-ink-3', sizeOr(className, 'size-12'), className)}>
      {photo ? (
        <img src={assetUrl(photo.thumbUrl)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <TreeDeciduous className="size-[45%]" aria-hidden />
      )}
      {reference && (
        <span title="Species photo – no photo of this tree yet" className="absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-full bg-black/60 text-white">
          <Leaf className="size-2.5" aria-hidden />
          <span className="sr-only">Species photo</span>
        </span>
      )}
    </span>
  );
}

/** Small photo of a species from its thumbnail URL – for lists and pickers – with a leaf when there is none. */
export function SpeciesMiniThumb({ url, className }: { url: string | null | undefined; className?: string }) {
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center overflow-hidden rounded-md bg-accent-soft text-accent-ink', sizeOr(className, 'size-9'), className)}>
      {url ? <img src={assetUrl(url)} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <Leaf className="size-[50%]" />}
    </span>
  );
}
