import { Leaf } from 'lucide-react';
import { Link } from 'react-router';
import type { SpeciesSummary } from '@shared/types';
import { usePaths } from '@/lib/area';
import { fmt } from '@/lib/format';
import { assetUrl } from '@/services/api';
import { cn } from '@/components/ui/cn';
import { DenrBadge, IucnBadge, OriginBadge, PublishStatusBadge, ThreatenedBadge } from './Badges';

export function SpeciesThumb({ species, className }: { species: Pick<SpeciesSummary, 'coverPhoto' | 'commonName'>; className?: string }) {
  return species.coverPhoto ? (
    <img
      src={assetUrl(species.coverPhoto.thumbUrl)}
      alt={`${species.commonName}`}
      loading="lazy"
      decoding="async"
      className={cn('size-full object-cover', className)}
    />
  ) : (
    <div className={cn('grid size-full place-items-center bg-accent-soft text-accent-ink', className)} aria-hidden>
      <Leaf className="size-8 opacity-70" />
    </div>
  );
}

export function SpeciesCard({ species }: { species: SpeciesSummary }) {
  const paths = usePaths();
  return (
    <Link
      to={paths.species(species.id)}
      className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-line-strong hover:shadow-lg"
    >
      <div className="aspect-[16/10] overflow-hidden bg-subtle">
        <SpeciesThumb species={species} className="transition-transform duration-500 ease-out group-hover:scale-[1.06]" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-ink">{species.commonName}</h3>
          <p className="truncate text-[13px] italic text-ink-2">{species.scientificName}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {species.status !== 'published' && <PublishStatusBadge status={species.status} />}
          <OriginBadge origin={species.origin} />
          <ThreatenedBadge show={species.isThreatened} />
          <DenrBadge status={species.denrStatus} />
          <IucnBadge status={species.iucnStatus} />
        </div>
        <p className="mt-auto pt-1 text-[12.5px] text-ink-3">
          {species.family} · {fmt.plural(species.treeCount, 'record')}
        </p>
      </div>
    </Link>
  );
}
