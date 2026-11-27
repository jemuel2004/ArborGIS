import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

/**
 * Where the ArborGIS API lives. Empty (the default) means the same origin as the web app – the Vite proxy in
 * development, or a host rule that forwards /api and /uploads to the backend. Set VITE_API_URL at build time when
 * the API runs on its own address, e.g. https://api.arborgis.example.ph.
 */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
const CROSS_ORIGIN = API_BASE !== '' && new URL(API_BASE, window.location.href).origin !== window.location.origin;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly fields?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

/** URL of an API endpoint (absolute when the API lives on another origin). */
export function buildUrl(path: string, query?: QueryParams): string {
  const url = new URL(API_BASE + path, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return API_BASE ? url.toString() : url.pathname + url.search;
}

/** URL of a file served by the API (uploaded photos are returned as /uploads/… paths). */
export function assetUrl(path: string): string;
export function assetUrl(path: string | null | undefined): string | undefined;
export function assetUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  return API_BASE && path.startsWith('/') ? API_BASE + path : path;
}

interface RequestOptions {
  query?: QueryParams;
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body,
      // The session cookie must travel with requests to an API on another origin.
      credentials: CROSS_ORIGIN ? 'include' : 'same-origin',
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'You appear to be offline. Check your connection and try again.', 'NETWORK');
  }
  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get('content-type')?.includes('application/json') ?? false;
  const data: unknown = isJson ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const err = isJson ? (data as { error?: { message?: string; code?: string; fields?: Record<string, string[]> } } | null)?.error : undefined;
    throw new ApiError(res.status, err?.message ?? `Request failed (${res.status})`, err?.code, err?.fields);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, query?: QueryParams, signal?: AbortSignal) => request<T>('GET', path, { query, signal }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body: body ?? {} }),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, { body }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  del: <T = void>(path: string, body?: unknown) => request<T>('DELETE', path, { body }),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, { form }),
};

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** Copies server-side field errors onto a react-hook-form instance. Returns true when any field matched. */
export function applyFieldErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>, fieldNames: string[]): boolean {
  if (!(err instanceof ApiError) || !err.fields) return false;
  let matched = false;
  for (const [field, messages] of Object.entries(err.fields)) {
    const name = fieldNames.find((f) => field === f || field.startsWith(`${f}.`));
    if (name && messages[0]) {
      setError(name as Path<T>, { type: 'server', message: messages[0] });
      matched = true;
    }
  }
  return matched;
}
