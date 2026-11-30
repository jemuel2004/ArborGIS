import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CloudUpload, WifiOff } from 'lucide-react';
import { Link } from 'react-router';
import { useOnline } from '@/hooks';
import { syncQueue, useOfflineQueue } from '@/services/offline';
import { useToast } from '@/components/ui/feedback-context';

/** Shows connection state and pending offline uploads; syncs automatically when back online. */
export function SyncStatus() {
  const online = useOnline();
  const queue = useOfflineQueue();
  const toast = useToast();
  const qc = useQueryClient();
  const pending = queue.filter((q) => q.status === 'pending').length;
  const failed = queue.filter((q) => q.status === 'failed').length;

  useEffect(() => {
    if (!online || pending === 0) return;
    let cancelled = false;
    const run = async () => {
      const { synced } = await syncQueue();
      if (cancelled || synced === 0) return;
      toast.success(`${synced} offline record${synced === 1 ? '' : 's'} uploaded.`);
      await qc.invalidateQueries();
    };
    void run();
    const id = setInterval(() => void run(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [online, pending, toast, qc]);

  if (online && pending === 0 && failed === 0) return null;
  return (
    <Link
      to="/account?tab=offline"
      className="flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[12px] font-medium text-ink-2 shadow-xs hover:bg-hover pointer-coarse:min-h-10"
      title={online ? 'Records waiting to upload' : 'You are offline – new records are saved on this device'}
    >
      {online ? <CloudUpload className="size-3.5 text-accent-ink" aria-hidden /> : <WifiOff className="size-3.5 text-warning-ink" aria-hidden />}
      {/* On phones only the icon and the number fit in the header; the word stays for screen readers. */}
      <span className="max-sm:sr-only">{!online ? 'Offline' : 'Syncing'}</span>
      {pending + failed > 0 && (
        <span className="tabular">
          <span className="max-sm:hidden" aria-hidden>
            ·{' '}
          </span>
          {pending + failed}
        </span>
      )}
    </Link>
  );
}
