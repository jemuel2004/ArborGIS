import { HOTSPOT_CELLS, HOTSPOT_METRIC_LABELS, HOTSPOT_METRICS, LAYER_CATEGORY_LABELS, type HotspotMetric } from '@shared/constants';
import type { LayerDTO } from '@shared/types';
import { BasemapSwitcher } from '@/components/map/BasemapSwitcher';
import { PublishStatusBadge } from '@/components/domain/Badges';
import type { BasemapId } from '@/components/map/leaflet';
import { Checkbox, Field, Select } from '@/components/ui/Form';

export type Thematic =
  | { kind: 'none' }
  | { kind: 'hotspots'; metric: HotspotMetric; cell: number }
  | { kind: 'choropleth'; layerId: number; metric: 'trees' | 'species' | 'threatened_trees' };

export function LayersPanel({
  basemap,
  onBasemap,
  layers,
  visible,
  onToggleLayer,
  showSites,
  onSites,
  showIncidents,
  onIncidents,
  canSeeIncidents,
  thematic,
  onThematic,
}: {
  basemap: BasemapId;
  onBasemap: (b: BasemapId) => void;
  layers: LayerDTO[];
  visible: number[];
  onToggleLayer: (id: number) => void;
  showSites: boolean;
  onSites: (v: boolean) => void;
  showIncidents: boolean;
  onIncidents: (v: boolean) => void;
  canSeeIncidents: boolean;
  thematic: Thematic;
  onThematic: (t: Thematic) => void;
}) {
  const boundaryLayers = layers.filter((l) => l.category === 'boundary' || l.category === 'protected_area');
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 text-[13px] font-semibold text-ink">Base map</h3>
        <BasemapSwitcher value={basemap} onChange={onBasemap} className="w-full justify-between overflow-x-auto shadow-none" />
      </section>

      <section>
        <h3 className="mb-2 text-[13px] font-semibold text-ink">Overlays</h3>
        <div className="space-y-2">
          <Checkbox label="Planting sites" description="Restoration site outlines" checked={showSites} onChange={(e) => onSites(e.target.checked)} />
          {canSeeIncidents && (
            <Checkbox label="Incident reports" description="Visible to staff only" checked={showIncidents} onChange={(e) => onIncidents(e.target.checked)} />
          )}
          {layers.map((l) => (
            <Checkbox
              key={l.id}
              checked={visible.includes(l.id)}
              onChange={() => onToggleLayer(l.id)}
              label={
                <span className="inline-flex items-start gap-2">
                  <span aria-hidden className="mt-1 size-3 shrink-0 rounded-[3px] border-2" style={{ borderColor: l.color }} />
                  {/* Long names wrap beside the colour swatch instead of dropping below it. */}
                  <span className="min-w-0">
                    {l.name}
                    {/* Only administrators receive unpublished layers (Admin Panel map). */}
                    {l.status !== 'published' && (
                      <span className="ml-2 inline-flex align-middle">
                        <PublishStatusBadge status={l.status} />
                      </span>
                    )}
                  </span>
                </span>
              }
              description={`${LAYER_CATEGORY_LABELS[l.category]} · ${l.featureCount.toLocaleString('en-PH')} features${l.source ? ` · ${l.source}` : ''}`}
            />
          ))}
          {layers.length === 0 && <p className="text-[12.5px] text-ink-3">No map layers are available yet.</p>}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-[13px] font-semibold text-ink">Thematic map</h3>
        <div className="space-y-3">
          <Field label="Show" htmlFor="thematic-kind">
            <Select
              id="thematic-kind"
              value={thematic.kind}
              onChange={(e) => {
                const kind = e.target.value;
                if (kind === 'hotspots') onThematic({ kind: 'hotspots', metric: 'threatened_species', cell: 0.1 });
                else if (kind === 'choropleth' && boundaryLayers[0]) onThematic({ kind: 'choropleth', layerId: boundaryLayers[0].id, metric: 'trees' });
                else onThematic({ kind: 'none' });
              }}
            >
              <option value="none">None</option>
              <option value="hotspots">Hotspot grid</option>
              <option value="choropleth" disabled={boundaryLayers.length === 0}>
                Totals by area{boundaryLayers.length === 0 ? ' (import a boundary layer)' : ''}
              </option>
            </Select>
          </Field>
          {thematic.kind === 'hotspots' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Measure" htmlFor="hs-metric">
                <Select id="hs-metric" value={thematic.metric} onChange={(e) => onThematic({ ...thematic, metric: e.target.value as HotspotMetric })}>
                  {HOTSPOT_METRICS.map((m) => (
                    <option key={m} value={m}>
                      {HOTSPOT_METRIC_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Cell size" htmlFor="hs-cell">
                <Select id="hs-cell" value={thematic.cell} onChange={(e) => onThematic({ ...thematic, cell: Number(e.target.value) })}>
                  {HOTSPOT_CELLS.map((c) => (
                    <option key={c} value={c}>
                      ≈ {Math.round(c * 111)} km
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          {thematic.kind === 'choropleth' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Areas" htmlFor="ch-layer">
                <Select id="ch-layer" value={thematic.layerId} onChange={(e) => onThematic({ ...thematic, layerId: Number(e.target.value) })}>
                  {boundaryLayers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Measure" htmlFor="ch-metric">
                <Select id="ch-metric" value={thematic.metric} onChange={(e) => onThematic({ ...thematic, metric: e.target.value as 'trees' })}>
                  <option value="trees">Living trees</option>
                  <option value="species">Species richness</option>
                  <option value="threatened_trees">Threatened trees</option>
                </Select>
              </Field>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
