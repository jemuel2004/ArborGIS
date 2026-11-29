import { isInPhilippines } from '@shared/geo';
import type { PickedLocation } from '@/components/map/LocationPicker';

/**
 * A location passed in the page address (`?lat=…&lng=…`) – from a spot picked on the map, or the tree a report is
 * about – when it lies in the Philippines; otherwise none, and the person picks it on the map.
 */
export function locationFromParams(params: URLSearchParams): PickedLocation | null {
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  return params.get('lat') && params.get('lng') && isInPhilippines(lat, lng) ? { lat, lng, source: 'map' } : null;
}
