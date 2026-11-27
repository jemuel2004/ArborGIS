import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MapPointsResponse } from '@shared/types';
import { useTreeScope } from '@/lib/area';
import { api } from '@/services/api';
import { cn } from '@/components/ui/cn';
import L from './leaflet';
import { useLeafletMap } from './useLeafletMap';

/** Small map of where a species has been recorded (sensitive species appear generalised). */
export function DistributionMap({ speciesId, className }: { speciesId: number; className?: string }) {
  const { ref, map } = useLeafletMap({ zoomControl: true });
  const scope = useTreeScope();
  const { data } = useQuery({
    queryKey: ['map-points', { speciesId: String(speciesId), status: 'active', scope }],
    queryFn: () => api.get<MapPointsResponse>('/api/trees/points', { speciesId, status: 'active', scope }),
  });
  useEffect(() => {
    if (!map || !data) return;
    const group = L.featureGroup(
      data.points.map(([, lat, lng, kind]) =>
        L.circleMarker([lat, lng], { radius: 6, color: '#ffffff', weight: 2, fillColor: kind === 1 ? '#d03b3b' : '#2a78d6', fillOpacity: 1, interactive: false }),
      ),
    ).addTo(map);
    if (data.points.length) map.fitBounds(group.getBounds(), { padding: [24, 24], maxZoom: 12 });
    return () => {
      group.remove();
    };
  }, [map, data]);
  return (
    <div className={cn('relative overflow-hidden rounded-lg border border-line', className)}>
      <div ref={ref} className="z-0 h-64 w-full" role="img" aria-label="Map of recorded locations" />
      {data && data.points.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[500] grid place-items-center bg-surface/60 text-[13px] text-ink-2">No records yet</div>
      )}
    </div>
  );
}
