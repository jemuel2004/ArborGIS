import { useEffect } from 'react';
import type { Ring } from '@shared/geo';
import { cn } from '@/components/ui/cn';
import L, { pickIcon } from './leaflet';
import { useLeafletMap } from './useLeafletMap';

/** Small, non-interactive locator map for detail pages (point and/or polygon). */
export function MiniMap({
  lat,
  lng,
  ring,
  zoom = 15,
  masked,
  className,
}: {
  lat: number;
  lng: number;
  ring?: Ring | null;
  zoom?: number;
  masked?: boolean;
  className?: string;
}) {
  const { ref, map } = useLeafletMap({ center: [lat, lng], zoom: masked ? 11 : zoom, interactive: false, zoomControl: false });
  useEffect(() => {
    if (!map) return;
    const group = L.featureGroup().addTo(map);
    if (masked) {
      // Generalised location: show the ~5 km grid cell rather than a pin.
      const half = 0.025;
      L.rectangle(
        [
          [lat - half, lng - half],
          [lat + half, lng + half],
        ],
        { color: '#2a78d6', weight: 2, fillOpacity: 0.12, dashArray: undefined },
      ).addTo(group);
    } else {
      L.marker([lat, lng], { icon: pickIcon, keyboard: false, interactive: false }).addTo(group);
    }
    if (ring && ring.length > 2) {
      const poly = L.polygon(
        ring.map(([x, y]) => [y, x] as L.LatLngTuple),
        { color: '#18794e', weight: 2, fillOpacity: 0.12 },
      ).addTo(group);
      map.fitBounds(poly.getBounds(), { padding: [16, 16], maxZoom: 17 });
    } else {
      map.setView([lat, lng], masked ? 11 : zoom);
    }
    return () => {
      group.remove();
    };
  }, [map, lat, lng, ring, zoom, masked]);
  return <div ref={ref} className={cn('z-0 h-56 w-full overflow-hidden rounded-lg border border-line', className)} role="img" aria-label="Location map" />;
}
