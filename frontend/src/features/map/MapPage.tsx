import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Filter, Hand, Info, Layers, LocateFixed, MapPin, PenTool, Plus, Search, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { HOTSPOT_METRIC_LABELS, RAPID_CONDITION_LABELS, RAPID_CONDITIONS, type RapidCondition } from '@shared/constants';
import type { AreaAnalysis, ChoroplethValue, HotspotCell, LayerFeatureCollection, MapPointsResponse } from '@shared/types';
import L, { isBasemapId, userLocationIcon, type BasemapId } from '@/components/map/leaflet';
import { TreeLayer } from '@/components/map/treeMarkers';
import { useLeafletMap } from '@/components/map/useLeafletMap';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useToast } from '@/components/ui/feedback-context';
import { api, assetUrl, errorMessage } from '@/services/api';
import { useManage } from '@/hooks/auth';
import { usePaths, useTreeScope } from '@/lib/area';
import { todayIso } from '@/lib/format';
import { getPosition } from '@/lib/geolocation';
import { useTitle } from '@/hooks';
import { useLayers, useSpeciesOptions } from '@/services/queries';
import { useTheme } from '@/lib/theme';
import { AnalysisPanel } from './AnalysisPanel';
import { ClusterList } from './ClusterList';
import { DRAW_HINTS, DrawController, type DrawMode, type DrawState } from './drawTools';
import { activeFilterCount, filterQuery, readFilters, type MapFilters } from './filters';
import { FiltersPanel } from './FiltersPanel';
import { LayersPanel, type Thematic } from './LayersPanel';
import { MapLegend } from './MapLegend';
import { classIndex, quantileBreaks, rampIndex, sequentialRamp } from './overlays';
import { TreeQuickView } from './TreeQuickView';

type Panel = 'filters' | 'layers' | 'tools' | 'legend';
const VIEW_KEY = 'arborgis-map-view';
const BASEMAP_KEY = 'arborgis-basemap';
const TIP_KEY = 'arborgis-map-tip';

function readTipSeen(): boolean {
  try {
    return localStorage.getItem(TIP_KEY) === 'seen';
  } catch {
    return false;
  }
}

function rememberTipSeen(): void {
  try {
    localStorage.setItem(TIP_KEY, 'seen');
  } catch {
    // shown again next visit
  }
}

function storedView(): { center: [number, number]; zoom: number } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null') as { center: [number, number]; zoom: number } | null;
    return v && Array.isArray(v.center) ? v : null;
  } catch {
    return null;
  }
}

const combineData = <T,>(results: { data?: T }[]): (T | undefined)[] => results.map((r) => r.data);

function textTooltip(text: string): () => HTMLElement {
  return () => {
    const el = document.createElement('span');
    el.textContent = text;
    return el;
  };
}

export default function MapPage() {
  useTitle('Map');
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const assessLabel = params.get('assess');
  // In the Public Portal `isStaff` is always false: no incident overlay, rapid assessment or review filters there.
  const { user, can, canEdit } = useManage();
  const paths = usePaths();
  const scope = useTreeScope();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();

  const [basemap, setBasemapState] = useState<BasemapId>(() => {
    try {
      const saved = sessionStorage.getItem(BASEMAP_KEY);
      return isBasemapId(saved) ? saved : 'auto';
    } catch {
      return 'auto';
    }
  });
  const setBasemap = (b: BasemapId) => {
    setBasemapState(b);
    try {
      sessionStorage.setItem(BASEMAP_KEY, b);
    } catch {
      /* ignore */
    }
  };
  const [initial] = useState(storedView);
  const { ref, map } = useLeafletMap({ center: initial?.center, zoom: initial?.zoom, scale: true }, basemap);

  const [panel, setPanel] = useState<Panel | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // The trees of the group the user tapped (listed in the side panel); kept while one of them is open.
  const [cluster, setCluster] = useState<number[] | null>(null);
  const [showTip, setShowTip] = useState(() => !readTipSeen());
  const [addMode, setAddMode] = useState(false);
  const [drawMode, setDrawMode] = useState<DrawMode | null>(null);
  const [drawState, setDrawState] = useState<DrawState | null>(null);
  const [radius, setRadius] = useState(500);
  const [analysis, setAnalysis] = useState<AreaAnalysis | null>(null);
  const [chosenLayers, setVisibleLayers] = useState<number[] | null>(null);
  const [showSites, setShowSites] = useState(false);
  const [showIncidents, setShowIncidents] = useState(false);
  const [thematic, setThematic] = useState<Thematic>({ kind: 'none' });
  const drawRef = useRef<DrawController | null>(null);
  const treeLayer = useRef<TreeLayer | null>(null);

  // ── Data ──────────────────────────────────────────────────────────────────
  const query = { ...filterQuery(filters), scope };
  const points = useQuery({
    queryKey: ['map-points', query],
    queryFn: () => api.get<MapPointsResponse>('/api/trees/points', query),
    placeholderData: keepPreviousData,
  });
  const layers = useLayers();
  // Layers marked "show by default" are visible until the user changes the selection.
  const visibleLayers = useMemo(
    () => chosenLayers ?? (layers.data ?? []).filter((l) => l.showByDefault).map((l) => l.id),
    [chosenLayers, layers.data],
  );

  const choroplethLayerId = thematic.kind === 'choropleth' ? thematic.layerId : null;
  const featureLayerIds = useMemo(
    () => [...new Set([...visibleLayers, ...(choroplethLayerId ? [choroplethLayerId] : [])])],
    [visibleLayers, choroplethLayerId],
  );
  const featureData = useQueries({
    queries: featureLayerIds.map((id) => ({
      queryKey: ['layer-features', id],
      queryFn: () => api.get<LayerFeatureCollection>(`/api/layers/${id}/features`),
      staleTime: 10 * 60_000,
    })),
    combine: combineData,
  });
  const featuresById = useMemo(() => new Map(featureLayerIds.map((id, i) => [id, featureData[i]])), [featureLayerIds, featureData]);
  // Site managers also see draft sites on the Admin Panel map; everyone else sees published sites.
  const siteStatus = canEdit('sites') ? 'all' : undefined;
  const sites = useQuery({
    queryKey: ['site-shapes', siteStatus ?? 'published'],
    queryFn: async () =>
      (
        await api.get<{ items: { id: number; name: string; centerLat: number; centerLng: number; boundary: [number, number][] | null }[] }>('/api/sites/shapes', {
          status: siteStatus,
        })
      ).items,
    enabled: showSites,
  });
  const incidents = useQuery({
    queryKey: ['incident-points'],
    queryFn: async () => (await api.get<{ points: [number, number, number, number, number][] }>('/api/incidents/points')).points,
    enabled: showIncidents && can('incidents.view'),
  });
  const hotspots = useQuery({
    queryKey: ['hotspots', scope, thematic.kind === 'hotspots' ? [thematic.metric, thematic.cell] : null],
    queryFn: () =>
      thematic.kind === 'hotspots'
        ? api.get<{ cells: HotspotCell[] }>('/api/analysis/hotspots', { metric: thematic.metric, cell: thematic.cell, scope })
        : Promise.resolve({ cells: [] }),
    enabled: thematic.kind === 'hotspots',
  });
  const choropleth = useQuery({
    queryKey: ['choropleth', scope, thematic.kind === 'choropleth' ? [thematic.layerId, thematic.metric] : null],
    queryFn: () =>
      thematic.kind === 'choropleth'
        ? api.get<{ values: ChoroplethValue[] }>('/api/analysis/choropleth', { layerId: thematic.layerId, metric: thematic.metric, scope })
        : Promise.resolve({ values: [] }),
    enabled: thematic.kind === 'choropleth',
  });

  // ── Tree markers ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!map) return;
    const tapped = () => {
      setPanel(null);
      setShowTip(false);
      rememberTipSeen();
    };
    const layer = new TreeLayer(map, {
      onSelect: (id) => {
        tapped();
        setSelected(id);
        setCluster((ids) => (ids?.includes(id) ? ids : null));
      },
      onCluster: (ids) => {
        tapped();
        setSelected(null);
        setCluster(ids);
      },
    });
    layer.group.addTo(map);
    treeLayer.current = layer;
    return () => {
      layer.dispose();
      layer.group.remove();
      treeLayer.current = null;
    };
  }, [map]);
  // Each tree is shown with the photo of its species, so it can be recognised on the map itself.
  const speciesOptions = useSpeciesOptions();
  const speciesPhotos = useMemo(
    () => new Map((speciesOptions.data ?? []).flatMap((o) => (o.thumbUrl ? [[o.id, assetUrl(o.thumbUrl)] as const] : []))),
    [speciesOptions.data],
  );
  useEffect(() => {
    treeLayer.current?.setPoints(points.data?.points ?? [], speciesPhotos);
  }, [points.data, speciesPhotos, map]);
  useEffect(() => {
    treeLayer.current?.select(selected);
  }, [selected, points.data, map]);

  // Persist the view for this session.
  useEffect(() => {
    if (!map) return;
    const save = () => {
      const c = map.getCenter();
      try {
        sessionStorage.setItem(VIEW_KEY, JSON.stringify({ center: [c.lat, c.lng], zoom: map.getZoom() }));
      } catch {
        /* ignore */
      }
    };
    map.on('moveend', save);
    return () => {
      map.off('moveend', save);
    };
  }, [map]);

  // "Record a tree here" mode.
  useEffect(() => {
    if (!map || !addMode) return;
    const handler = (e: L.LeafletMouseEvent) => void navigate(paths.newTree(e.latlng.lat, e.latlng.lng));
    map.on('click', handler);
    map.getContainer().style.cursor = 'crosshair';
    return () => {
      map.off('click', handler);
      map.getContainer().style.cursor = '';
    };
  }, [map, addMode, navigate, paths]);

  // Drawing tools.
  useEffect(() => {
    if (!map || !drawMode) return;
    const ctrl = new DrawController(map, drawMode, setDrawState);
    drawRef.current = ctrl;
    return () => {
      ctrl.destroy();
      drawRef.current = null;
    };
  }, [map, drawMode]);
  useEffect(() => {
    drawRef.current?.setRadius(radius);
  }, [radius, drawMode]);

  // ── Overlays ─────────────────────────────────────────────────────────────
  const layerMeta = layers.data;
  useEffect(() => {
    if (!map || !layerMeta) return;
    const group = L.layerGroup().addTo(map);
    for (const id of visibleLayers) {
      const meta = layerMeta.find((l) => l.id === id);
      const fc = featuresById.get(id);
      if (!meta || !fc) continue;
      L.geoJSON(fc, {
        style: { color: meta.color, weight: 1.5, opacity: 0.9, fillColor: meta.color, fillOpacity: 0.05 },
        pointToLayer: (_f, latlng) => L.circleMarker(latlng, { radius: 5, color: '#ffffff', weight: 1.5, fillColor: meta.color, fillOpacity: 1 }),
        onEachFeature: (feature, layer) => {
          const name = (feature.properties as { name?: string | null } | null)?.name;
          if (name) layer.bindTooltip(textTooltip(`${name} · ${meta.name}`), { sticky: true });
        },
      }).addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [map, layerMeta, visibleLayers, featuresById]);

  useEffect(() => {
    if (!map || !showSites || !sites.data) return;
    const group = L.layerGroup().addTo(map);
    for (const s of sites.data) {
      const shape = s.boundary
        ? L.polygon(
            s.boundary.map(([x, y]) => [y, x] as L.LatLngTuple),
            { color: '#18794e', weight: 2, fillOpacity: 0.12 },
          )
        : L.circleMarker([s.centerLat, s.centerLng], { radius: 8, color: '#ffffff', weight: 2, fillColor: '#18794e', fillOpacity: 1 });
      shape.bindTooltip(textTooltip(`Planting site: ${s.name}`), { sticky: true });
      shape.on('click', () => void navigate(paths.site(s.id)));
      shape.addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [map, showSites, sites.data, navigate, paths]);

  useEffect(() => {
    if (!map || !showIncidents || !incidents.data) return;
    const group = L.layerGroup().addTo(map);
    for (const [id, lat, lng, sev, open] of incidents.data) {
      L.marker([lat, lng], {
        icon: L.divIcon({ className: '', html: `<div class="incident-pin${open ? '' : ' is-closed'}" data-severity="${sev}"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
        keyboard: false,
      })
        .bindTooltip(textTooltip(`Incident #${id}${open ? '' : ' (closed)'}`))
        .on('click', () => void navigate(paths.incident(id)))
        .addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [map, showIncidents, incidents.data, navigate, paths]);

  const hotspotBreaks = useMemo(() => quantileBreaks((hotspots.data?.cells ?? []).map((c) => c.value)), [hotspots.data]);
  useEffect(() => {
    if (!map || thematic.kind !== 'hotspots' || !hotspots.data) return;
    const ramp = sequentialRamp();
    const group = L.layerGroup().addTo(map);
    for (const c of hotspots.data.cells) {
      const ci = classIndex(c.value, hotspotBreaks);
      L.rectangle(
        [
          [c.lat, c.lng],
          [c.lat + c.size, c.lng + c.size],
        ],
        { stroke: true, color: ramp[rampIndex(ci, hotspotBreaks.length)], weight: 1, fillColor: ramp[rampIndex(ci, hotspotBreaks.length)], fillOpacity: 0.55 },
      )
        .bindTooltip(
          textTooltip(
            `${c.value} · ${c.trees} trees, ${c.species} species, ${c.threatenedSpecies} threatened species`,
          ),
          { sticky: true },
        )
        .addTo(group);
    }
    group.eachLayer((l) => (l as L.Path).bringToBack());
    return () => {
      group.remove();
    };
  }, [map, thematic, hotspots.data, hotspotBreaks, theme]);

  const choroplethFeatures = choroplethLayerId ? featuresById.get(choroplethLayerId) : undefined;
  const choroplethBreaks = useMemo(() => quantileBreaks((choropleth.data?.values ?? []).map((v) => v.value)), [choropleth.data]);
  useEffect(() => {
    if (!map || thematic.kind !== 'choropleth' || !choropleth.data || !choroplethFeatures) return;
    const ramp = sequentialRamp();
    const values = new Map(choropleth.data.values.map((v) => [v.featureId, v.value]));
    const layer = L.geoJSON(choroplethFeatures, {
      style: (f) => {
        const v = values.get(Number(f?.id)) ?? 0;
        const ci = classIndex(v, choroplethBreaks);
        return {
          color: theme === 'dark' ? '#3d3d3a' : '#ffffff',
          weight: 1,
          fillColor: ci < 0 ? 'transparent' : ramp[rampIndex(ci, choroplethBreaks.length)],
          fillOpacity: ci < 0 ? 0 : 0.7,
        };
      },
      onEachFeature: (f, l) => {
        const name = (f.properties as { name?: string | null } | null)?.name ?? 'Area';
        l.bindTooltip(textTooltip(`${name}: ${(values.get(Number(f.id)) ?? 0).toLocaleString('en-PH')}`), { sticky: true });
      },
    }).addTo(map);
    layer.bringToBack();
    return () => {
      layer.remove();
    };
  }, [map, thematic, choropleth.data, choroplethFeatures, choroplethBreaks, theme]);

  // ── Actions ──────────────────────────────────────────────────────────────
  const setFilters = (patch: Partial<MapFilters>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || (k === 'status' && v === 'active')) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const [locating, setLocating] = useState(false);
  const userMarker = useRef<L.LayerGroup | null>(null);
  const locate = async () => {
    if (!map) return;
    setLocating(true);
    try {
      const pos = await getPosition();
      userMarker.current?.remove();
      userMarker.current = L.layerGroup([
        L.circle([pos.lat, pos.lng], { radius: pos.accuracy, color: '#2a78d6', weight: 1, fillOpacity: 0.08, interactive: false }),
        L.marker([pos.lat, pos.lng], { icon: userLocationIcon, interactive: false, keyboard: false }),
      ]).addTo(map);
      map.setView([pos.lat, pos.lng], Math.max(map.getZoom(), 16));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLocating(false);
    }
  };

  const analyze = useMutation({
    mutationFn: () => {
      const ctrl = drawRef.current;
      const ring = ctrl?.ring();
      const circle = ctrl?.circle();
      const url = scope ? `/api/analysis/area?scope=${scope}` : '/api/analysis/area';
      if (drawMode === 'polygon' && ring) return api.post<AreaAnalysis>(url, { kind: 'polygon', ring });
      if (drawMode === 'circle' && circle) return api.post<AreaAnalysis>(url, { kind: 'circle', ...circle });
      return Promise.reject(new Error('Draw an area first.'));
    },
    onSuccess: setAnalysis,
    onError: (err) => toast.error(errorMessage(err)),
  });

  const assess = useMutation({
    mutationFn: (condition: RapidCondition) =>
      api.post(`/api/trees/${selected}/assess`, { condition, label: assessLabel, observedOn: todayIso() }),
    onSuccess: async (_d, condition) => {
      toast.success(`Recorded: ${RAPID_CONDITION_LABELS[condition]}`);
      await qc.invalidateQueries({ queryKey: ['map-points'] });
      await qc.invalidateQueries({ queryKey: ['tree', selected] });
      setSelected(null);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const togglePanel = (p: Panel) => {
    setSelected(null);
    setCluster(null);
    setPanel((cur) => (cur === p ? null : p));
    if (p !== 'tools') setDrawMode(null);
  };

  const filterCount = activeFilterCount(filters);
  const thematicLegend =
    thematic.kind === 'hotspots'
      ? { title: HOTSPOT_METRIC_LABELS[thematic.metric], breaks: hotspotBreaks }
      : thematic.kind === 'choropleth'
        ? { title: thematic.metric === 'trees' ? 'Living trees' : thematic.metric === 'species' ? 'Species richness' : 'Threatened trees', breaks: choroplethBreaks }
        : null;

  let panelTitle = '';
  let panelBody: ReactNode = null;
  if (selected !== null) {
    panelTitle = assessLabel && can('records.assess') ? `Rapid assessment: ${assessLabel}` : 'Tree';
    const backToGroup =
      cluster && cluster.length > 1 ? (
        <button
          type="button"
          onClick={() => setSelected(null)}
          className="-ml-1.5 mb-2 inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-[13px] font-medium text-accent-ink hover:bg-accent-soft"
        >
          <ChevronLeft className="size-4" aria-hidden /> All {cluster.length} trees here
        </button>
      ) : null;
    panelBody = (
      <>
        {backToGroup}
        <TreeQuickView
          id={selected}
          actions={
          assessLabel && can('records.assess') ? (
            <div className="space-y-2 border-t border-line pt-4">
              <p className="text-[13px] font-medium text-ink">Condition after the event</p>
              <div className="grid grid-cols-2 gap-2">
                {RAPID_CONDITIONS.map((c) => (
                  <Button key={c} variant={c === 'no_damage' ? 'soft' : c === 'dead' || c === 'fallen' ? 'danger' : 'secondary'} onClick={() => assess.mutate(c)} disabled={assess.isPending}>
                    {RAPID_CONDITION_LABELS[c]}
                  </Button>
                ))}
              </div>
            </div>
          ) : undefined
        }
        />
      </>
    );
  } else if (cluster) {
    panelTitle = `${cluster.length} trees here`;
    panelBody = (
      <ClusterList
        ids={cluster}
        scope={scope}
        onPick={(id) => {
          setSelected(id);
          treeLayer.current?.focus(id);
        }}
      />
    );
  } else if (panel === 'filters') {
    panelTitle = 'Filter trees';
    panelBody = <FiltersPanel filters={filters} onChange={setFilters} count={points.data?.total ?? null} />;
  } else if (panel === 'layers') {
    panelTitle = 'Layers';
    panelBody = (
      <LayersPanel
        basemap={basemap}
        onBasemap={setBasemap}
        layers={layers.data ?? []}
        visible={visibleLayers}
        onToggleLayer={(id) => setVisibleLayers(visibleLayers.includes(id) ? visibleLayers.filter((x) => x !== id) : [...visibleLayers, id])}
        showSites={showSites}
        onSites={setShowSites}
        showIncidents={showIncidents}
        onIncidents={setShowIncidents}
        canSeeIncidents={can('incidents.view')}
        thematic={thematic}
        onThematic={setThematic}
      />
    );
  } else if (panel === 'tools') {
    panelTitle = 'Spatial analysis';
    const finished = drawState?.finished ?? false;
    panelBody = (
      <AnalysisPanel
        mode={drawMode}
        onMode={(m) => {
          setAnalysis(null);
          setDrawState(null);
          setDrawMode(m);
        }}
        summary={drawState && drawState.mode === drawMode ? drawState.summary : drawMode ? DRAW_HINTS[drawMode] : ''}
        canFinish={(drawState?.points.length ?? 0) >= 3 && !finished}
        canAnalyze={drawMode === 'polygon' ? (drawState?.points.length ?? 0) >= 3 : drawMode === 'circle' ? !!drawState?.center : false}
        onUndo={() => drawRef.current?.undo()}
        onFinish={() => drawRef.current?.finish()}
        onAnalyze={() => analyze.mutate()}
        onClear={() => {
          setAnalysis(null);
          setDrawState(null);
          setDrawMode(null);
        }}
        radius={radius}
        onRadius={setRadius}
        analyzing={analyze.isPending}
        result={analysis}
      />
    );
  } else if (panel === 'legend') {
    panelTitle = 'Legend';
    panelBody = <MapLegend thematic={thematicLegend} samplePhoto={speciesPhotos.values().next().value} />;
  }

  return (
    <div className="relative h-full min-h-64 w-full overflow-hidden">
      <div ref={ref} className="absolute inset-0 z-0" role="application" aria-label="Map of recorded trees" />

      {/*
        Top-left column: place search, the rapid-assessment banner and the loading status, stacked so they never cover
        each other. On phones the items below the search keep clear of the toolbar on the right. Above the panels, so
        the search results are never hidden behind them. While a side panel is open on a narrow screen (a tablet, a
        phone held sideways) the column narrows to the space left of the panel instead of covering it.
      */}
      <div
        className={cn(
          'pointer-events-none absolute inset-x-3 top-3 z-[700] flex flex-col gap-2 sm:right-auto',
          panelBody ? 'sm:w-[min(22rem,calc(100%-28.5rem))]' : 'sm:w-[22rem]',
        )}
      >
        <PlaceSearch
          onPick={(r) => {
            if (!map) return;
            if (r.bbox) map.fitBounds([[r.bbox[1], r.bbox[0]], [r.bbox[3], r.bbox[2]]], { maxZoom: 16 });
            else map.setView([r.lat, r.lng], 15);
            // Keyboard users continue on the map (arrow keys pan it); no on-screen keyboard opens for it.
            map.getContainer().focus({ preventScroll: true });
          }}
        />
        {assessLabel && can('records.assess') && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-warning-ink/30 bg-warning-soft py-1.5 pl-4 pr-1.5 text-[13px] text-warning-ink shadow-md max-sm:mr-14">
            <Info className="size-4 shrink-0" aria-hidden />
            <span className="flex-1 py-1">
              Rapid assessment <strong>{assessLabel}</strong>: tap a tree and choose its condition.
            </span>
            <button
              type="button"
              className="min-h-9 shrink-0 rounded-md px-2.5 font-semibold underline hover:bg-warning-ink/10"
              onClick={() =>
                setParams(
                  (p) => {
                    const n = new URLSearchParams(p);
                    n.delete('assess');
                    return n;
                  },
                  { replace: true },
                )
              }
            >
              Finish
            </button>
          </div>
        )}
        {(points.isFetching || points.data?.truncated) && (
          <div role="status" className="pointer-events-auto w-fit rounded-full bg-surface/95 px-3 py-1 text-[12px] text-ink-2 shadow-md max-sm:mr-14">
            {points.isFetching ? 'Loading trees…' : 'Showing the first 30,000 trees – refine the filters to see more.'}
          </div>
        )}
      </div>

      {addMode && (
        <div className="absolute inset-x-3 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-[500] mx-auto flex w-fit items-center gap-3 rounded-full bg-ink py-1.5 pl-4 pr-1.5 text-[13px] text-canvas shadow-lg">
          <MapPin className="size-4 shrink-0" aria-hidden /> Tap the map where the tree stands
          <button type="button" onClick={() => setAddMode(false)} className="min-h-8 shrink-0 rounded-full bg-canvas/15 px-3 font-medium hover:bg-canvas/25 pointer-coarse:min-h-9">
            Cancel
          </button>
        </div>
      )}

      {/* A one-time tip for first-time users; it goes away after the first tap on a tree or group. */}
      {showTip && !panelBody && !addMode && !assessLabel && (
        <div className="absolute bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-3 right-16 z-[500] flex animate-slide-up items-center gap-3 rounded-2xl bg-surface/95 py-2 pl-4 pr-2 text-[13px] text-ink shadow-lg ring-1 ring-line backdrop-blur sm:left-1/2 sm:right-auto sm:w-max sm:max-w-[34rem] sm:-translate-x-1/2">
          <Hand className="size-4 shrink-0 text-accent-ink" aria-hidden />
          <span className="flex-1 py-0.5">
            Tap a <strong>green circle with a number</strong> to list the trees there, or tap a <strong>tree</strong> to see it.
          </span>
          <button
            type="button"
            onClick={() => {
              setShowTip(false);
              rememberTipSeen();
            }}
            className="min-h-9 shrink-0 rounded-md px-3 font-semibold text-accent-ink hover:bg-accent-soft pointer-coarse:min-h-10"
          >
            Got it
          </button>
        </div>
      )}

      {/*
        Right toolbar. On phones an open panel (a bottom sheet) would cover its lower buttons, so it steps aside until the
        panel is closed; on wider screens the panel opens beside it. On short screens (a phone held sideways) the buttons
        form rows of three, because a single column would be taller than the map; there it also steps aside for a panel.
      */}
      <div
        className={cn(
          'absolute right-3 top-[4.5rem] z-[500] flex flex-col gap-2 sm:top-3 short:w-[9.25rem] short:flex-row short:flex-wrap short:justify-end',
          panelBody && 'max-sm:hidden short:hidden',
        )}
      >
        <ToolButton label="Filters" active={panel === 'filters'} badge={filterCount} onClick={() => togglePanel('filters')} icon={<Filter />} />
        <ToolButton label="Layers" active={panel === 'layers'} onClick={() => togglePanel('layers')} icon={<Layers />} />
        <ToolButton label="Spatial analysis" active={panel === 'tools'} onClick={() => togglePanel('tools')} icon={<PenTool />} />
        <ToolButton label="Legend" active={panel === 'legend'} onClick={() => togglePanel('legend')} icon={<Info />} />
        <ToolButton label="Show my location" onClick={() => void locate()} icon={<LocateFixed className={locating ? 'animate-pulse' : ''} />} />
        {user && (
          <ToolButton
            label="Record a tree on the map"
            active={addMode}
            onClick={() => {
              setPanel(null);
              setSelected(null);
              setCluster(null);
              setDrawMode(null);
              setAddMode((v) => !v);
            }}
            icon={<Plus />}
            primary
          />
        )}
      </div>

      {/*
        Side panel (wider screens) / bottom sheet (phones). A flex column: the title bar stays put and only the body
        scrolls, always within the panel's own height, so its last button can be scrolled fully into view. On phones the
        body also keeps clear of the home indicator.
      */}
      {panelBody && (
        <section
          aria-label={panelTitle}
          className="absolute inset-x-0 bottom-0 z-[600] flex max-h-[62%] animate-slide-up flex-col overflow-hidden rounded-t-xl border border-line bg-surface shadow-lg sm:inset-x-auto sm:bottom-auto sm:right-[4.25rem] sm:top-3 sm:max-h-[calc(100%-1.5rem)] sm:w-[23rem] sm:animate-scale-in sm:rounded-xl"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-2 pl-4 pr-2">
            <h2 className="truncate text-[14.5px] font-semibold text-ink">{panelTitle}</h2>
            <button
              type="button"
              aria-label="Close panel"
              onClick={() => {
                setSelected(null);
                setCluster(null);
                setPanel(null);
                setDrawMode(null);
              }}
              className="grid size-9 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-10"
            >
              <X className="size-[18px]" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4">{panelBody}</div>
        </section>
      )}
    </div>
  );
}

function ToolButton({ label, icon, onClick, active, badge, primary }: { label: string; icon: ReactNode; onClick: () => void; active?: boolean; badge?: number; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        'relative grid size-11 place-items-center rounded-lg border shadow-md transition-colors [&_svg]:size-[19px]',
        primary
          ? 'border-accent bg-accent text-on-accent hover:bg-accent-hover'
          : active
            ? 'border-accent bg-accent-soft text-accent-ink'
            : 'border-line bg-surface text-ink-2 hover:bg-hover hover:text-ink',
      )}
    >
      {icon}
      {!!badge && (
        <span className="absolute -right-1.5 -top-1.5 grid min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10.5px] font-semibold leading-[18px] text-on-accent ring-2 ring-surface">
          {badge}
        </span>
      )}
    </button>
  );
}

interface PlaceResult {
  name: string;
  lat: number;
  lng: number;
  bbox: [number, number, number, number] | null;
}

/**
 * Place search on the map. A search field with a search key on phone keyboards and no autofill bar; after a search the
 * phone keyboard closes so the results are not hidden behind it. The list closes on Escape or a tap anywhere else.
 */
function PlaceSearch({ onPick }: { onPick: (r: PlaceResult) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const open = results !== null || error !== null;
  const close = () => {
    setResults(null);
    setError(null);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) {
        setResults(null);
        setError(null);
      }
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return;
    if (window.matchMedia('(pointer: coarse)').matches) input.current?.blur();
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ results: PlaceResult[] }>('/api/geo/search', { q: q.trim() });
      setResults(data.results);
    } catch (err) {
      setError(errorMessage(err));
      setResults(null);
    } finally {
      setLoading(false);
    }
  };
  return (
    <div
      ref={root}
      className="pointer-events-auto"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
          input.current?.focus();
        }
      }}
    >
      <form onSubmit={(e) => void submit(e)} role="search" className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          ref={input}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (!e.target.value) close();
          }}
          placeholder="Search a place (e.g. Los Baños)"
          aria-label="Search a place"
          className="h-11 w-full rounded-lg border border-line bg-surface pl-9 pr-11 text-[14px] text-ink shadow-md placeholder:text-ink-3 focus:border-accent focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)] [&::-webkit-search-cancel-button]:hidden"
        />
        {loading ? (
          <span className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 animate-spin rounded-full border-2 border-ink-3 border-t-transparent" aria-label="Searching" />
        ) : (
          q && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQ('');
                close();
                input.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:bg-hover hover:text-ink"
            >
              <X className="size-4" />
            </button>
          )
        )}
      </form>
      <p className="sr-only" aria-live="polite">
        {results ? (results.length ? `${results.length} ${results.length === 1 ? 'place' : 'places'} found` : 'No places found') : ''}
      </p>
      {open && (
        <ul className="mt-1.5 max-h-[min(18rem,45dvh)] overflow-y-auto overscroll-contain rounded-lg border border-line bg-surface py-1 shadow-lg">
          {error && <li className="px-3 py-2.5 text-[13px] text-danger-ink">{error}</li>}
          {results?.length === 0 && <li className="px-3 py-2.5 text-[13px] text-ink-3">No places found in the Philippines.</li>}
          {results?.map((r) => (
            <li key={`${r.lat},${r.lng},${r.name}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(r);
                  setResults(null);
                }}
                className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] text-ink hover:bg-hover"
              >
                <MapPin className="size-4 shrink-0 text-ink-3" aria-hidden />
                <span className="line-clamp-2">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
