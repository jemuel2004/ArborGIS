import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { Link } from 'react-router';
import type { Paginated, TreeDetail, TreeSummary } from '@shared/types';
import { PhotoGallery } from '@/components/domain/PhotoGallery';
import { TreeThumb } from '@/components/domain/Thumbs';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DescriptionList, Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api } from '@/services/api';
import { fmt } from '@/lib/format';
import { formatLatLng } from '@shared/geo';
import { VerifyPanel } from '@/features/trees/VerifyPanel';

const PAGE_SIZE = 20;

/** Admin Panel → Review queue: every record awaiting an expert (management scope, oldest first). */
export default function ReviewPage() {
  const [page, setPage] = useState(1);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const query = { verification: 'pending', scope: 'manage', sort: 'oldest', page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['trees', query],
    queryFn: () => api.get<Paginated<TreeSummary>>('/api/trees', query),
    placeholderData: keepPreviousData,
  });
  return (
    <Page wide>
      <PageHeader title="Review queue" description="Oldest first." />
      <Card padded={false}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.items.length ? (
          <EmptyState icon={<ClipboardList />} title="Nothing to review" description="Every submitted record has been reviewed. Great work!" />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <TreeThumb tree={t} className="size-14" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{t.species?.commonName ?? (t.suggestedName ? `“${t.suggestedName}”` : 'Unidentified')}</p>
                  <p className="text-[12.5px] text-ink-3">
                    {t.code} · {t.recordedBy?.fullName ?? 'Contributor'} · {fmt.relative(t.createdAt)}
                  </p>
                </div>
                <Button size="sm" variant="primary" onClick={() => setReviewing(t.id)}>
                  Review
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />}
      {reviewing !== null && (
        <ReviewModal
          id={reviewing}
          onClose={() => {
            setReviewing(null);
            void refetch();
          }}
        />
      )}
    </Page>
  );
}

function ReviewModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tree', id],
    queryFn: async () => (await api.get<{ tree: TreeDetail }>(`/api/trees/${id}`)).tree,
  });
  const latest = data?.measurements[0];
  return (
    <Modal open onClose={onClose} title={data ? `Review ${data.code}` : 'Review'} size="xl">
      {isLoading ? (
        <LoadingRows rows={3} />
      ) : error || !data ? (
        <ErrorState error={error} />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <PhotoGallery photos={data.photos} alt={data.species?.commonName ?? 'Tree'} columns="grid-cols-3" emptyText="No photos submitted." />
            {data.speciesPhoto && (
              <div>
                <p className="mb-1.5 text-[12.5px] font-medium text-ink-3">Reference photo of {data.species?.commonName ?? 'the species'}, to compare</p>
                <PhotoGallery photos={[data.speciesPhoto]} alt={`${data.species?.commonName ?? 'Species'} (species reference)`} columns="grid-cols-3" />
              </div>
            )}
            <DescriptionList
              items={[
                { label: 'Location', value: formatLatLng(data.latitude, data.longitude, 4) },
                { label: 'Locality', value: data.locality, hidden: !data.locality },
                { label: 'Recorded by', value: data.recordedBy?.fullName ?? '–' },
                { label: 'Latest DBH', value: latest?.dbhCm != null ? `${latest.dbhCm} cm` : '–' },
                { label: 'Height', value: latest?.heightM != null ? `${latest.heightM} m` : '–' },
                { label: 'Notes', value: data.notes, hidden: !data.notes },
              ]}
            />
            <Link to={`/admin/trees/${data.id}`} className="inline-block text-[13px] font-medium text-accent-ink hover:underline">
              Open the full record →
            </Link>
          </div>
          <VerifyPanel tree={data} onDone={onClose} />
        </div>
      )}
    </Modal>
  );
}
