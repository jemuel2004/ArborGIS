import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Ruler, TreeDeciduous } from 'lucide-react';
import { Link } from 'react-router';
import { formatLatLng } from '@shared/geo';
import type { TreeDetail } from '@shared/types';
import { HealthBadge, MaskedBadge, PublishStatusBadge, ThreatenedBadge, TreeStatusBadge, VerificationBadge } from '@/components/domain/Badges';
import { PhotoHero } from '@/components/domain/PhotoHero';
import { LinkButton } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { usePaths } from '@/lib/area';
import { api } from '@/services/api';
import { fmt } from '@/lib/format';

/** Compact summary of a tree shown in the map side panel. */
export function TreeQuickView({ id, actions }: { id: number; actions?: React.ReactNode }) {
  const paths = usePaths();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['tree', id],
    queryFn: async () => (await api.get<{ tree: TreeDetail }>(`/api/trees/${id}`)).tree,
  });
  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="aspect-[16/9] w-full" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }
  if (error || !data) return <ErrorState error={error} onRetry={() => void refetch()} />;
  const t = data;
  const name = t.species?.commonName ?? t.suggestedName ?? 'Unidentified tree';
  const own = t.photos[0];
  // No photo of this tree yet: show the species' reference photo, clearly labelled, so it can still be recognised.
  const reference = own ? null : t.speciesPhoto;
  const m = t.latestMeasurement;
  return (
    <div className="space-y-4">
      {own ? (
        <PhotoHero photo={own} alt={`${name} ${t.code}`} />
      ) : reference ? (
        <div className="space-y-1.5">
          <PhotoHero photo={reference} alt={name} badge="Species photo" />
          <p className="line-clamp-2 text-[11.5px] text-ink-3">
            Species reference, not this exact tree{reference.credit ? ` · Photo: ${reference.credit}` : ''}
          </p>
        </div>
      ) : (
        <div className="grid aspect-[16/9] place-items-center rounded-lg bg-subtle text-ink-3">
          <TreeDeciduous className="size-10 opacity-60" aria-hidden />
        </div>
      )}
      <div>
        <p className="text-[12px] font-medium tracking-wide text-ink-3">{t.code}</p>
        <h3 className="text-[17px] font-semibold text-ink">{name}</h3>
        {t.species && <p className="text-[13.5px] italic text-ink-2">{t.species.scientificName}</p>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <VerificationBadge status={t.verification} />
        {t.publication === 'unpublished' && <PublishStatusBadge status="unpublished" />}
        <ThreatenedBadge show={!!t.species?.isThreatened} />
        <TreeStatusBadge status={t.status} />
        <MaskedBadge show={t.masked} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-[13px]">
        <div className="rounded-md bg-subtle p-2.5">
          <dt className="text-ink-3">DBH</dt>
          <dd className="tabular mt-0.5 font-semibold text-ink">{m?.dbhCm != null ? `${m.dbhCm} cm` : '–'}</dd>
        </div>
        <div className="rounded-md bg-subtle p-2.5">
          <dt className="text-ink-3">Height</dt>
          <dd className="tabular mt-0.5 font-semibold text-ink">{m?.heightM != null ? `${m.heightM} m` : '–'}</dd>
        </div>
        <div className="rounded-md bg-subtle p-2.5">
          <dt className="text-ink-3">Condition</dt>
          <dd className="mt-1">{m ? <HealthBadge health={m.health} /> : '–'}</dd>
        </div>
        <div className="rounded-md bg-subtle p-2.5">
          <dt className="text-ink-3">CO₂ stored</dt>
          <dd className="tabular mt-0.5 font-semibold text-ink">{t.carbon ? fmt.mass(t.carbon.co2eKg) : '–'}</dd>
        </div>
      </dl>
      <p className="text-[12.5px] text-ink-3">
        <Ruler className="mr-1 inline size-3.5" aria-hidden />
        {m ? `Last measured ${fmt.date(m.observedOn)}` : 'Not measured yet'} · {formatLatLng(t.latitude, t.longitude, 4)}
      </p>
      <div className="flex flex-wrap gap-2">
        <LinkButton to={paths.tree(t.id)} variant="primary" iconRight={<ArrowRight />}>
          View details
        </LinkButton>
        {t.species && (
          <Link to={paths.species(t.species.id)} className="inline-flex h-10 items-center rounded-md px-3 text-sm font-medium text-accent-ink hover:bg-accent-soft">
            About this species
          </Link>
        )}
      </div>
      {actions}
    </div>
  );
}
