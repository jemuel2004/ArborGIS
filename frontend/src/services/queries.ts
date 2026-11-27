import { useQuery } from '@tanstack/react-query';
import type { ContentType } from '@shared/constants';
import { canEditContent } from '@shared/permissions';
import type { AdminSummary, FamilyDTO, LayerDTO, MySummary, PublicConfig, SiteSummary, SpeciesOption } from '@shared/types';
import { useAuth } from '@/hooks/auth';
import { useArea } from '@/lib/area';
import { api } from './api';

/**
 * In the Admin Panel, staff who manage a content type also see its drafts (e.g. a species being prepared can be
 * picked when recording trees). Everywhere else only published content is requested.
 */
function useStatusScope(type: ContentType): 'all' | undefined {
  const area = useArea();
  const { user } = useAuth();
  return area === 'admin' && canEditContent(user?.role, type) ? 'all' : undefined;
}

/** Shared reference-data queries (cached and reused across pages). */
export function useSpeciesOptions() {
  const status = useStatusScope('species');
  return useQuery({
    queryKey: ['species-options', status ?? 'published'],
    queryFn: async () => (await api.get<{ items: SpeciesOption[] }>('/api/species/options', { status })).items,
    staleTime: 5 * 60_000,
  });
}

export function useFamilies() {
  const status = useStatusScope('species');
  return useQuery({
    queryKey: ['families', status ?? 'published'],
    queryFn: async () => (await api.get<{ items: FamilyDTO[] }>('/api/species/families', { status })).items,
    staleTime: 5 * 60_000,
  });
}

export function useSites() {
  const status = useStatusScope('sites');
  return useQuery({
    queryKey: ['sites', status ?? 'published'],
    queryFn: async () => (await api.get<{ items: SiteSummary[] }>('/api/sites', { status })).items,
    staleTime: 60_000,
  });
}

export function useLayers() {
  const status = useStatusScope('layers');
  return useQuery({
    queryKey: ['layers', status ?? 'published'],
    queryFn: async () => (await api.get<{ items: LayerDTO[] }>('/api/layers', { status })).items,
    staleTime: 5 * 60_000,
  });
}

export function useStaff(enabled: boolean) {
  return useQuery({
    queryKey: ['staff'],
    queryFn: async () => (await api.get<{ items: { id: number; fullName: string; role: string }[] }>('/api/users/staff')).items,
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function usePublicConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: () => api.get<PublicConfig>('/api/config'),
    staleTime: 30 * 60_000,
  });
}

/** Work waiting for the signed-in staff member (Admin Dashboard, content counts). */
export function useAdminSummary() {
  return useQuery({
    queryKey: ['admin-summary'],
    queryFn: () => api.get<AdminSummary>('/api/stats/admin'),
    staleTime: 30_000,
  });
}

/** The signed-in person's own numbers (My contributions). */
export function useMySummary(enabled = true) {
  return useQuery({
    queryKey: ['my-summary'],
    queryFn: () => api.get<MySummary>('/api/stats/me'),
    staleTime: 30_000,
    enabled,
  });
}
