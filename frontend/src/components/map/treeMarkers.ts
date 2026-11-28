// Order matters: './leaflet' installs the global `L` that the cluster plugin extends.
import L from './leaflet';
import 'leaflet.markercluster';
import { POINT_FLAGS, type MapPoint } from '@shared/types';

interface TreeMarkerOptions extends L.MarkerOptions {
  treeId: number;
  kind: number;
  flags: number;
  /** Thumbnail of the species' photo, shown as the marker. */
  photo?: string;
}

/** A simple filled tree (round crown, trunk) that stays recognisable at marker size. */
export const TREE_GLYPH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="12" cy="7.6" r="5"/><circle cx="7.6" cy="11.6" r="4.4"/><circle cx="16.4" cy="11.6" r="4.4"/><rect x="10.8" y="12" width="2.4" height="9.6" rx="1.2"/></g></svg>';

/** Groups with up to this many trees list them in the side panel when tapped; bigger groups zoom in. */
export const CLUSTER_LIST_MAX = 25;

/** From close up (this zoom and nearer) markers grow, so the species photo is easier to make out. */
const CLOSE_ZOOM = 17;

const iconCache = new Map<string, L.DivIcon>();
const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A tree on the map: the photo of its species in a circle, with a coloured ring for what it is (green tree, red
 * threatened species). Unidentified trees and species without a photo show the tree symbol instead. The symbol also
 * sits under every photo, so a photo that fails to load still leaves a tree marker.
 */
function treeIcon(kind: number, flags: number, selected: boolean, photo?: string): L.DivIcon {
  const key = `${kind}:${flags}:${selected ? 1 : 0}:${photo ?? ''}`;
  let icon = iconCache.get(key);
  if (!icon) {
    const cls = ['tree-marker'];
    if (flags & POINT_FLAGS.pending) cls.push('is-pending');
    if (flags & POINT_FLAGS.inactive) cls.push('is-inactive');
    if (flags & POINT_FLAGS.masked) cls.push('is-masked');
    if (flags & POINT_FLAGS.unpublished) cls.push('is-unpublished');
    if (photo) cls.push('has-photo');
    const img = photo ? `<img src="${escapeAttr(photo)}" alt="" decoding="async" draggable="false">` : '';
    const size = photo ? 44 : 36;
    icon = L.divIcon({
      className: `tree-pin${selected ? ' is-selected' : ''}`,
      html: `<span class="${cls.join(' ')}" data-kind="${kind}">${TREE_GLYPH}${img}</span>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

function clusterIcon(cluster: L.MarkerCluster): L.DivIcon {
  const count = cluster.getChildCount();
  const threatened = cluster.getAllChildMarkers().some((m) => (m.options as TreeMarkerOptions).kind === 1);
  const size = count < 10 ? 38 : count < 100 ? 44 : count < 1000 ? 50 : 56;
  const label = count >= 1000 ? `${Math.round(count / 100) / 10}k` : String(count);
  return L.divIcon({
    className: '',
    html: `<div class="tree-cluster" style="width:${size}px;height:${size}px" title="${count} trees – tap to see them">${label}${threatened ? '<span class="threat-badge"></span>' : ''}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

/**
 * Clustered tree markers with selection highlight. Tapping a group zooms to its trees – or spreads them out when
 * they stand (almost) on the same spot – and small groups also hand their trees to `onCluster` to be listed.
 */
export class TreeLayer {
  readonly group: L.MarkerClusterGroup;
  private markers = new Map<number, L.Marker>();
  private selected: number | null = null;

  constructor(
    private readonly map: L.Map,
    private readonly handlers: { onSelect: (id: number) => void; onCluster?: (ids: number[]) => void },
  ) {
    this.group = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      // Taps on groups are handled in openCluster().
      zoomToBoundsOnClick: false,
      spiderfyOnMaxZoom: false,
      // Small groups when zoomed in, so only trees that would overlap are grouped. Grouping stays on at every zoom,
      // so trees at (almost) the same spot can always be spread out and tapped one by one.
      maxClusterRadius: (zoom) => (zoom >= 18 ? 20 : zoom >= 15 ? 34 : 55),
      spiderfyDistanceMultiplier: 1.8,
      spiderLegPolylineOptions: { weight: 2, color: '#18794e', opacity: 0.7 },
      iconCreateFunction: clusterIcon,
    });
    this.group.on('clusterclick', (e) => this.openCluster((e as unknown as { layer: L.MarkerCluster }).layer));
    this.map.on('zoomend', this.markZoom);
    this.markZoom();
  }

  private readonly markZoom = () => this.map.getContainer().classList.toggle('trees-close', this.map.getZoom() >= CLOSE_ZOOM);

  /** Stops following the map's zoom (call when the layer is removed). */
  dispose(): void {
    this.map.off('zoomend', this.markZoom);
    this.map.getContainer().classList.remove('trees-close');
  }

  /** Room taken by the side panel (right, desktop) or the bottom sheet (phones), so trees are not hidden behind it. */
  private panelPadding(): { paddingTopLeft: L.PointTuple; paddingBottomRight: L.PointTuple } {
    const phone = window.matchMedia('(max-width: 639px)').matches;
    return phone
      ? { paddingTopLeft: [48, 88], paddingBottomRight: [48, Math.round(this.map.getSize().y * 0.62) + 24] }
      : { paddingTopLeft: [80, 80], paddingBottomRight: [470, 80] };
  }

  private openCluster(cluster: L.MarkerCluster): void {
    const markers = cluster.getAllChildMarkers();
    const listed = markers.length <= CLUSTER_LIST_MAX;
    if (listed) this.handlers.onCluster?.(markers.map((m) => (m.options as TreeMarkerOptions).treeId));
    const bounds = cluster.getBounds();
    const sameSpot = bounds.getNorthEast().distanceTo(bounds.getSouthWest()) < 5; // metres
    if (sameSpot || this.map.getZoom() >= Math.min(19, this.map.getMaxZoom())) {
      // Keep the spot clear of the panel that lists the trees, then spread them out.
      if (listed) this.map.panInside(cluster.getLatLng(), this.panelPadding());
      window.setTimeout(() => cluster.spiderfy(), listed ? 300 : 0);
      return;
    }
    // After zooming in, trees that still stand too close together are spread out right away – one tap is enough.
    this.map.once('moveend', () =>
      window.setTimeout(() => {
        const first = markers[0];
        const parent: unknown = first ? this.group.getVisibleParent(first) : null;
        if (parent instanceof L.MarkerCluster && parent.getChildCount() <= CLUSTER_LIST_MAX) parent.spiderfy();
      }, 350),
    );
    this.map.flyToBounds(bounds, { ...(listed ? this.panelPadding() : { padding: [72, 72] }), maxZoom: Math.min(19, this.map.getMaxZoom()), duration: 0.6 });
  }

  /** Shows these trees; `photos` maps a species id to the thumbnail used as its trees' marker. */
  setPoints(points: MapPoint[], photos?: ReadonlyMap<number, string>): void {
    this.group.clearLayers();
    this.markers.clear();
    const list: L.Marker[] = [];
    for (const [id, lat, lng, kind, flags, speciesId] of points) {
      const photo = speciesId ? photos?.get(speciesId) : undefined;
      const marker = L.marker([lat, lng], {
        icon: treeIcon(kind, flags, id === this.selected, photo),
        keyboard: false,
        zIndexOffset: id === this.selected ? 1000 : 0,
        treeId: id,
        kind,
        flags,
        photo,
      } as TreeMarkerOptions);
      marker.on('click', () => this.handlers.onSelect(id));
      this.markers.set(id, marker);
      list.push(marker);
    }
    this.group.addLayers(list);
  }

  select(id: number | null): void {
    const prev = this.selected !== null ? this.markers.get(this.selected) : undefined;
    if (prev) {
      const o = prev.options as TreeMarkerOptions;
      prev.setIcon(treeIcon(o.kind, o.flags, false, o.photo));
      prev.setZIndexOffset(0);
    }
    this.selected = id;
    const next = id !== null ? this.markers.get(id) : undefined;
    if (next) {
      const o = next.options as TreeMarkerOptions;
      next.setIcon(treeIcon(o.kind, o.flags, true, o.photo));
      next.setZIndexOffset(1000);
    }
  }

  /** Zooms so a marker hidden inside a cluster becomes visible. */
  reveal(id: number): void {
    const marker = this.markers.get(id);
    if (marker) this.group.zoomToShowLayer(marker);
  }

  /** Shows one tree: zooms in or spreads its group out if needed, and keeps it clear of the side panel. */
  focus(id: number): void {
    const marker = this.markers.get(id);
    if (marker) this.group.zoomToShowLayer(marker, () => this.map.panInside(marker.getLatLng(), this.panelPadding()));
  }

  has(id: number): boolean {
    return this.markers.has(id);
  }
}
