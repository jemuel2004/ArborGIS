/** Map filter state, mirrored in the URL so views can be shared. */
export interface MapFilters {
  speciesId?: string;
  threatened?: string;
  status?: string;
  verification?: string;
  origin?: string;
  heritage?: string;
  mother?: string;
  from?: string;
  to?: string;
}

export const FILTER_KEYS: (keyof MapFilters)[] = ['speciesId', 'threatened', 'status', 'verification', 'origin', 'heritage', 'mother', 'from', 'to'];

export function readFilters(params: URLSearchParams): MapFilters {
  const f: MapFilters = {};
  for (const key of FILTER_KEYS) {
    const v = params.get(key);
    if (v !== null) f[key] = v;
  }
  return f;
}

/** Query parameters for /api/trees/points (status defaults to living trees). */
export function filterQuery(f: MapFilters): Record<string, string | undefined> {
  return { ...f, status: f.status === undefined ? 'active' : f.status || undefined };
}

export function activeFilterCount(f: MapFilters): number {
  return FILTER_KEYS.filter((k) => (k === 'status' ? f.status !== undefined && f.status !== 'active' : f[k] !== undefined)).length;
}
