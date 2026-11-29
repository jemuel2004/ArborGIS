import { createContext, useContext, useMemo } from 'react';

/**
 * Which interface a page is rendered in. The same feature components serve both the Public Portal and the Admin
 * Panel; the area decides what data they ask for and whether management controls may appear at all.
 */
export type Area = 'public' | 'admin';

export const AreaContext = createContext<Area>('public');
export const useArea = (): Area => useContext(AreaContext);

/**
 * Which tree records to ask the API for: the Admin Panel (staff only) works with every record, including those
 * awaiting review; the Public Portal shows verified records plus the signed-in person's own.
 */
export const useTreeScope = (): 'manage' | undefined => (useArea() === 'admin' ? 'manage' : undefined);

/** Links to records that stay inside the area the user is working in. */
export function pathsFor(area: Area) {
  const admin = area === 'admin';
  const at = (lat?: number, lng?: number) => (lat != null && lng != null ? `?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}` : '');
  const qs = (params: Record<string, string | number | undefined>) => {
    const s = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]]))).toString();
    return s ? `?${s}` : '';
  };
  return {
    home: admin ? '/admin' : '/',
    map: (params: Record<string, string | number | undefined> = {}) => `${admin ? '/admin/map' : '/map'}${qs(params)}`,
    trees: admin ? '/admin/trees' : '/account/records',
    tree: (id: number) => (admin ? `/admin/trees/${id}` : `/trees/${id}`),
    treeEdit: (id: number) => (admin ? `/admin/trees/${id}/edit` : `/trees/${id}/edit`),
    newTree: (lat?: number, lng?: number) => `${admin ? '/admin/trees/new' : '/contribute'}${at(lat, lng)}`,
    newTreeWith: (params: Record<string, string | number | undefined>) => `${admin ? '/admin/trees/new' : '/contribute'}${qs(params)}`,
    speciesList: admin ? '/admin/species' : '/species',
    species: (id: number) => (admin ? `/admin/species/${id}` : `/species/${id}`),
    sites: admin ? '/admin/sites' : '/sites',
    site: (id: number) => (admin ? `/admin/sites/${id}` : `/sites/${id}`),
    events: admin ? '/admin/events' : '/events',
    event: (id: number) => (admin ? `/admin/events/${id}` : `/events/${id}`),
    incidents: admin ? '/admin/incidents' : '/account/reports',
    incident: (id: number) => (admin ? `/admin/incidents/${id}` : `/account/reports/${id}`),
    /** Report an incident; from a tree's page, about that tree and starting at its location. */
    newIncident: (tree?: { code: string; latitude: number; longitude: number }) =>
      `${admin ? '/admin/incidents/new' : '/report'}${qs({ tree: tree?.code, lat: tree?.latitude.toFixed(6), lng: tree?.longitude.toFixed(6) })}`,
    article: (slug: string) => `/news/${slug}`,
  };
}

export type Paths = ReturnType<typeof pathsFor>;
/** Stable per area, so it can be used in effect dependencies. */
export function usePaths(): Paths {
  const area = useArea();
  return useMemo(() => pathsFor(area), [area]);
}
