import { createStore, del, entries, set } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import { ApiError, api } from './api';
import { photoFormData } from '@/lib/images';

/** Submissions captured without a connection, replayed when the device is back online. */
export interface QueuedItem {
  id: string;
  kind: 'tree' | 'measurement' | 'incident';
  path: string;
  label: string;
  data: Record<string, unknown>;
  photos: { blob: Blob; name: string }[];
  createdAt: string;
  attempts: number;
  status: 'pending' | 'failed';
  lastError?: string;
}

const store = typeof indexedDB !== 'undefined' ? createStore('arborgis-offline', 'queue') : undefined;
const listeners = new Set<() => void>();
let snapshot: QueuedItem[] = [];
let syncing = false;

async function refresh(): Promise<void> {
  if (!store) return;
  const all = await entries<string, QueuedItem>(store);
  snapshot = all.map(([, v]) => v).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  listeners.forEach((l) => l());
}

export async function enqueue(item: Omit<QueuedItem, 'createdAt' | 'attempts' | 'status'>): Promise<void> {
  if (!store) throw new Error('Offline storage is not available in this browser.');
  await set(item.id, { ...item, createdAt: new Date().toISOString(), attempts: 0, status: 'pending' } satisfies QueuedItem, store);
  await refresh();
}

export async function removeQueued(id: string): Promise<void> {
  if (!store) return;
  await del(id, store);
  await refresh();
}

export async function retryQueued(id: string): Promise<void> {
  const item = snapshot.find((i) => i.id === id);
  if (!item || !store) return;
  await set(id, { ...item, status: 'pending', lastError: undefined }, store);
  await refresh();
  await syncQueue();
}

/** Uploads pending items in order. Stops at the first network failure (still offline). */
export async function syncQueue(): Promise<{ synced: number; failed: number }> {
  if (!store || syncing || !navigator.onLine) return { synced: 0, failed: 0 };
  syncing = true;
  let synced = 0;
  let failed = 0;
  try {
    await refresh();
    for (const item of snapshot.filter((i) => i.status === 'pending')) {
      try {
        await api.upload(item.path, photoFormData(item.data, item.photos));
        await del(item.id, store);
        synced++;
      } catch (err) {
        if (err instanceof ApiError && (err.isNetwork || err.status >= 500 || err.status === 429)) break;
        const message = err instanceof ApiError && err.status === 401 ? 'Sign in to upload this record.' : (err as Error).message;
        await set(item.id, { ...item, attempts: item.attempts + 1, status: err instanceof ApiError && err.status === 401 ? 'pending' : 'failed', lastError: message }, store);
        if (err instanceof ApiError && err.status === 401) break;
        failed++;
      }
    }
  } finally {
    syncing = false;
    await refresh();
  }
  return { synced, failed };
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (listeners.size === 1) void refresh();
  return () => listeners.delete(cb);
}

export function useOfflineQueue(): QueuedItem[] {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/**
 * Sends a multipart submission, or stores it for later when the device is offline / the network fails.
 * `data` must contain a `clientId` so retries are idempotent on the server.
 */
export async function submitOrQueue<T>(args: {
  kind: QueuedItem['kind'];
  path: string;
  label: string;
  data: Record<string, unknown> & { clientId: string };
  photos: { blob: Blob; name: string }[];
}): Promise<{ queued: true } | { queued: false; result: T }> {
  const queue = async () => {
    await enqueue({ id: args.data.clientId, kind: args.kind, path: args.path, label: args.label, data: args.data, photos: args.photos });
    return { queued: true as const };
  };
  if (!navigator.onLine) return queue();
  try {
    const result = await api.upload<T>(args.path, photoFormData(args.data, args.photos));
    return { queued: false, result };
  } catch (err) {
    if (err instanceof ApiError && err.isNetwork) return queue();
    throw err;
  }
}
