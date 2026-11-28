import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import type { Paginated, TreeSummary } from '@shared/types';
import { PublishStatusBadge, VerificationBadge } from '@/components/domain/Badges';
import { TreeThumb } from '@/components/domain/Thumbs';
import { ErrorState, LoadingRows } from '@/components/ui/States';
import { api } from '@/services/api';

/** The trees in a group the user tapped on the map – a photo, the name and the code; tap one to open it. */
export function ClusterList({ ids, scope, onPick }: { ids: number[]; scope?: string; onPick: (id: number) => void }) {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['cluster-trees', scope ?? 'public', ids],
    queryFn: () => api.get<Paginated<TreeSummary>>('/api/trees', { ids: ids.join(','), scope, sort: 'species', pageSize: 100 }),
  });
  if (isLoading) return <LoadingRows rows={Math.min(ids.length, 4)} />;
  if (error || !data) return <ErrorState error={error} onRetry={() => void refetch()} />;
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-ink-3">Tap a tree to see its details. It is highlighted on the map.</p>
      <ul className="-mx-1.5 space-y-0.5">
        {data.items.map((t, i) => {
          return (
            <li key={t.id} className="animate-enter" style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}>
              <button
                type="button"
                onClick={() => onPick(t.id)}
                className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left transition-colors hover:bg-hover focus-visible:bg-hover"
              >
                <TreeThumb tree={t} className="size-14" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-ink">{t.species?.commonName ?? t.suggestedName ?? 'Unidentified tree'}</span>
                  {t.species && <span className="block truncate text-[12.5px] italic text-ink-2">{t.species.scientificName}</span>}
                  <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-3">
                    <span className="tabular">{t.code}</span>
                    {t.verification !== 'verified' && <VerificationBadge status={t.verification} />}
                    {t.publication === 'unpublished' && <PublishStatusBadge status="unpublished" />}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      {data.items.length < ids.length && (
        <p className="text-[12.5px] text-ink-3">Some trees in this group are not shown here.</p>
      )}
    </div>
  );
}
