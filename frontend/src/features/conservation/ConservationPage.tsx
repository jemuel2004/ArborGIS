import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Ban, Leaf, MapPin, Mountain, ShieldAlert, Sparkles, Sprout, TreeDeciduous } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { HABITAT_LABELS, HABITATS, MONTH_NAMES, MONTHS, SPECIES_ORIGIN_LABELS, type Habitat } from '@shared/constants';
import type { HotspotCell, Paginated, RecommendationResponse, SpeciesSummary, TreeSummary } from '@shared/types';
import { DenrBadge, IucnBadge, OriginBadge } from '@/components/domain/Badges';
import { SpeciesThumb } from '@/components/domain/SpeciesCard';
import { SpeciesMiniThumb, TreeThumb } from '@/components/domain/Thumbs';
import { LocationPicker, type PickedLocation } from '@/components/map/LocationPicker';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Select } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api, errorMessage } from '@/services/api';
import { fmt } from '@/lib/format';

type Tab = 'overview' | 'recommend' | 'calendar' | 'registry';

export default function ConservationPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['overview', 'recommend', 'calendar', 'registry'].includes(params.get('tab') ?? '') ? params.get('tab') : 'overview') as Tab;
  return (
    <Page wide>
      <PageHeader title="Conservation" description="Where threatened trees grow, what to plant, when to collect seeds, and the trees that deserve special protection." />
      <Tabs
        label="Conservation sections"
        className="mb-6"
        value={tab}
        onChange={(t) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })}
        tabs={[
          { value: 'overview', label: 'Threatened species' },
          { value: 'recommend', label: 'What to plant' },
          { value: 'calendar', label: 'Seed calendar' },
          { value: 'registry', label: 'Heritage & mother trees' },
        ]}
      />
      {tab === 'overview' && <Overview />}
      {tab === 'recommend' && <Recommender />}
      {tab === 'calendar' && <SeedCalendar />}
      {tab === 'registry' && <Registry />}
    </Page>
  );
}

function Overview() {
  const species = useQuery({
    queryKey: ['species', { threatened: 'true', sort: 'records', pageSize: 100 }],
    queryFn: () => api.get<Paginated<SpeciesSummary>>('/api/species', { threatened: 'true', sort: 'records', pageSize: 100 }),
  });
  const hotspots = useQuery({
    queryKey: ['hotspots', ['threatened_species', 0.1]],
    queryFn: () => api.get<{ cells: HotspotCell[] }>('/api/analysis/hotspots', { metric: 'threatened_species', cell: 0.1 }),
  });
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card reveal title="Threatened species in the catalog" description="Listed by DENR, or globally threatened (IUCN) and native to the Philippines." padded={false}>
        {species.error ? (
          <ErrorState error={species.error} />
        ) : species.isLoading ? (
          <LoadingRows className="p-5" />
        ) : !species.data?.items.length ? (
          <EmptyState icon={<ShieldAlert />} title="No threatened species recorded" />
        ) : (
          <ul className="divide-y divide-line">
            {species.data.items.map((s) => (
              <li key={s.id}>
                <Link to={`/species/${s.id}`} className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-hover">
                  <span className="size-12 shrink-0 overflow-hidden rounded-md">
                    <SpeciesThumb species={s} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink">{s.commonName}</span>
                    <em className="block truncate text-[13px] text-ink-2">{s.scientificName}</em>
                  </span>
                  <span className="hidden flex-wrap justify-end gap-1.5 sm:flex">
                    <OriginBadge origin={s.origin} />
                    <DenrBadge status={s.denrStatus} />
                    <IucnBadge status={s.iucnStatus} />
                  </span>
                  <span className="tabular w-16 shrink-0 text-right text-[13px] text-ink-2">{fmt.plural(s.treeCount, 'tree')}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <aside className="space-y-6">
        <Card reveal title="Hotspots" description="~11 km cells with the most threatened species">
          {hotspots.data?.cells.length ? (
            <ol className="space-y-2.5">
              {hotspots.data.cells.slice(0, 6).map((c, idx) => (
                <li key={`${c.lat},${c.lng}`} className="flex items-center gap-3 text-[13.5px]">
                  <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent-ink">{idx + 1}</span>
                  <span className="min-w-0 flex-1 text-ink">
                    {fmt.plural(c.threatenedSpecies, 'threatened species', 'threatened species')}
                    <span className="block text-[12px] text-ink-3">
                      {c.trees} trees · near {(c.lat + c.size / 2).toFixed(2)}°N, {(c.lng + c.size / 2).toFixed(2)}°E
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[14px] text-ink-3">No threatened trees recorded yet.</p>
          )}
          <LinkButton to="/map" size="sm" block className="mt-4" icon={<MapPin />}>
            Explore hotspots on the map
          </LinkButton>
          <p className="mt-2 text-[12px] text-ink-3">On the map: Layers → Thematic map → Hotspot grid.</p>
        </Card>
      </aside>
    </div>
  );
}

function Recommender() {
  const toast = useToast();
  const [location, setLocation] = useState<PickedLocation | null>(null);
  const [habitat, setHabitat] = useState<Habitat | ''>('');
  const [elevation, setElevation] = useState('');
  const [radius, setRadius] = useState('25');
  const [lookingUp, setLookingUp] = useState(false);
  const recommend = useMutation({
    mutationFn: () =>
      api.get<RecommendationResponse>('/api/analysis/recommend', {
        lat: location!.lat,
        lng: location!.lng,
        habitat: habitat || undefined,
        elevationM: elevation || undefined,
        radiusKm: radius,
      }),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const lookupElevation = async (loc: PickedLocation) => {
    setLookingUp(true);
    try {
      const r = await api.get<{ elevationM: number }>('/api/geo/elevation', { lat: loc.lat, lng: loc.lng });
      setElevation(String(r.elevationM));
    } catch {
      /* elevation stays editable */
    } finally {
      setLookingUp(false);
    }
  };
  const data = recommend.data;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card reveal title="Planting location" description="Pick the site, describe it, and get native species suited to it.">
        <LocationPicker
          value={location}
          onChange={(loc) => {
            setLocation(loc);
            void lookupElevation(loc);
          }}
          height="h-72"
        />
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Field label="Habitat" htmlFor="rec-habitat">
            <Select id="rec-habitat" value={habitat} onChange={(e) => setHabitat(e.target.value as Habitat | '')}>
              <option value="">Not sure</option>
              {HABITATS.map((h) => (
                <option key={h} value={h}>
                  {HABITAT_LABELS[h]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Elevation" htmlFor="rec-elev" hint={lookingUp ? 'Looking up…' : 'Filled from the map'}>
            <Input id="rec-elev" type="number" min="0" max="3200" suffix="m" value={elevation} onChange={(e) => setElevation(e.target.value)} />
          </Field>
          <Field label="Evidence radius" htmlFor="rec-radius">
            <Select id="rec-radius" value={radius} onChange={(e) => setRadius(e.target.value)}>
              {['10', '25', '50', '100'].map((r) => (
                <option key={r} value={r}>
                  {r} km
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button className="mt-4" variant="primary" block icon={<Sparkles />} disabled={!location} loading={recommend.isPending} onClick={() => recommend.mutate()}>
          Recommend species
        </Button>
      </Card>

      <section aria-live="polite" className="min-w-0 space-y-4">
        {!data && !recommend.isPending && (
          <EmptyState
            icon={<Sprout />}
            title="Native species for your site"
            description="Recommendations consider habitat, elevation range, verified records nearby and conservation priority. Introduced species are never recommended."
          />
        )}
        {recommend.isPending && <LoadingRows rows={4} />}
        {data && (
          <>
            {data.area.length > 0 && (
              <p className="text-[13px] text-ink-2">
                <MapPin className="mr-1 inline size-4 text-ink-3" aria-hidden />
                Inside {data.area.map((a) => a.name ?? a.layer).join(' · ')}
              </p>
            )}
            {data.recommendations.length === 0 ? (
              <EmptyState icon={<Leaf />} title="No strong matches" description="Try another habitat, clear the elevation, or widen the evidence radius." />
            ) : (
              <ol className="space-y-3">
                {data.recommendations.map((r, i) => (
                  <li key={r.species.id} className="flex gap-4 rounded-lg border border-line bg-surface p-4 shadow-xs">
                    <Link to={`/species/${r.species.id}`} className="relative size-20 shrink-0 overflow-hidden rounded-lg sm:size-24" tabIndex={-1} aria-hidden>
                      <SpeciesThumb species={r.species} />
                      <span className="tabular absolute left-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-accent text-[12.5px] font-semibold text-on-accent shadow-md ring-2 ring-white">
                        {i + 1}
                      </span>
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/species/${r.species.id}`} className="text-[15px] font-semibold text-ink hover:text-accent-ink">
                          {r.species.commonName}
                        </Link>
                        <OriginBadge origin={r.species.origin} />
                        {r.species.isThreatened && <Badge tone="danger">Threatened</Badge>}
                      </div>
                      <em className="text-[13px] text-ink-2">{r.species.scientificName}</em>
                      <ul className="mt-2 space-y-0.5 text-[13px] text-ink-2">
                        {r.reasons.map((reason) => (
                          <li key={reason} className="flex gap-1.5">
                            <span aria-hidden className="text-success-ink">✓</span>
                            {reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {data.avoid.length > 0 && (
              <Card reveal title="Avoid for restoration" description="Introduced species already common nearby">
                <ul className="space-y-2">
                  {data.avoid.map((a) => (
                    <li key={a.species.id} className="flex items-center gap-2.5 text-[13.5px]">
                      <span className="relative">
                        <SpeciesMiniThumb url={a.species.thumbUrl} />
                        <Ban className="absolute -bottom-1 -right-1 size-4 rounded-full bg-surface text-danger-ink" aria-hidden />
                      </span>
                      <Link to={`/species/${a.species.id}`} className="font-medium text-ink hover:underline">
                        {a.species.commonName}
                      </Link>
                      <span className="text-ink-3">
                        {SPECIES_ORIGIN_LABELS[a.origin]} · {fmt.plural(a.nearbyRecords, 'record')} nearby
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        )}
      </section>
    </div>
  );
}

interface CalendarItem {
  id: number;
  commonName: string;
  scientificName: string;
  isThreatened: boolean;
  floweringMonths: number[];
  fruitingMonths: number[];
  observedFruitingMonths: number[];
  motherTrees: number;
  thumbUrl: string | null;
}

function SeedCalendar() {
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const { data, isLoading, error } = useQuery({
    queryKey: ['calendar'],
    queryFn: () => api.get<{ items: CalendarItem[] }>('/api/analysis/calendar'),
  });
  if (error) return <ErrorState error={error} />;
  if (isLoading || !data) return <LoadingRows />;
  const fruiting = data.items.filter((s) => s.fruitingMonths.includes(month) || s.observedFruitingMonths.includes(month));
  const flowering = data.items.filter((s) => s.floweringMonths.includes(month));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Month">
        {MONTHS.map((m, i) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={month === i + 1}
            onClick={() => setMonth(i + 1)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors',
              month === i + 1 ? 'border-accent bg-accent text-on-accent' : 'border-line bg-surface text-ink-2 hover:bg-hover',
            )}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Card reveal title={`Fruiting in ${MONTH_NAMES[month - 1]}`} description="Collect seeds or wildlings from mother trees">
          {fruiting.length === 0 ? (
            <p className="text-[14px] text-ink-3">No native species with fruiting records for this month.</p>
          ) : (
            <ul className="space-y-3">
              {fruiting.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-3">
                    <SpeciesMiniThumb url={s.thumbUrl} className="size-10" />
                    <span className="min-w-0">
                      <Link to={`/species/${s.id}`} className="font-medium text-ink hover:text-accent-ink">
                        {s.commonName}
                      </Link>
                      <em className="block text-[12.5px] text-ink-3">{s.scientificName}</em>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {!s.fruitingMonths.includes(month) && <Badge tone="info">Observed</Badge>}
                    {s.motherTrees > 0 ? (
                      <LinkButton size="sm" to={`/map?speciesId=${s.id}&mother=true`} icon={<TreeDeciduous />}>
                        {s.motherTrees} mother tree{s.motherTrees === 1 ? '' : 's'}
                      </LinkButton>
                    ) : (
                      <span className="text-[12.5px] text-ink-3">No mother trees tagged</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card reveal title={`Flowering in ${MONTH_NAMES[month - 1]}`} description="Fruits usually follow within weeks to months">
          {flowering.length === 0 ? (
            <p className="text-[14px] text-ink-3">No native species with flowering records for this month.</p>
          ) : (
            <ul className="space-y-2.5">
              {flowering.map((s) => (
                <li key={s.id} className="flex items-center gap-3">
                  <SpeciesMiniThumb url={s.thumbUrl} />
                  <span className="min-w-0">
                    <Link to={`/species/${s.id}`} className="font-medium text-ink hover:text-accent-ink">
                      {s.commonName}
                    </Link>{' '}
                    <em className="text-[12.5px] text-ink-3">{s.scientificName}</em>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
        <Mountain className="size-4" aria-hidden />
        Based on reference months in the species catalog plus fruiting observed in field measurements. Timing varies by region and year.
      </p>
    </div>
  );
}

function Registry() {
  const heritage = useQuery({
    queryKey: ['trees', { heritage: 'true', pageSize: 50 }],
    queryFn: () => api.get<Paginated<TreeSummary>>('/api/trees', { heritage: 'true', pageSize: 50, status: 'active' }),
  });
  const mothers = useQuery({
    queryKey: ['trees', { mother: 'true', pageSize: 50 }],
    queryFn: () => api.get<Paginated<TreeSummary>>('/api/trees', { mother: 'true', pageSize: 50, status: 'active', sort: 'species' }),
  });
  const list = (q: typeof heritage, empty: string) =>
    q.isLoading ? (
      <LoadingRows rows={3} />
    ) : !q.data?.items.length ? (
      <p className="text-[14px] text-ink-3">{empty}</p>
    ) : (
      <ul className="divide-y divide-line">
        {q.data.items.map((t) => (
          <li key={t.id}>
            <Link to={`/trees/${t.id}`} className="flex items-center gap-3 py-2.5 hover:text-accent-ink">
              <TreeThumb tree={t} className="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium">{t.species?.commonName ?? 'Unidentified'}</span>
                <span className="block text-[12.5px] text-ink-3">{t.code}</span>
              </span>
              <span className="tabular shrink-0 text-[13px] text-ink-2">{t.latestMeasurement?.dbhCm != null ? `DBH ${t.latestMeasurement.dbhCm} cm` : '–'}</span>
            </Link>
          </li>
        ))}
      </ul>
    );
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card reveal title="Heritage trees" description="Old, large or culturally significant trees" actions={<LinkButton size="sm" variant="ghost" to="/map?heritage=true">Map</LinkButton>}>
        {list(heritage, 'No heritage trees designated yet. Staff can mark a tree as heritage when editing it.')}
      </Card>
      <Card reveal title="Mother trees" description="Seed sources for native nurseries" actions={<LinkButton size="sm" variant="ghost" to="/map?mother=true">Map</LinkButton>}>
        {list(mothers, 'No mother trees tagged yet.')}
      </Card>
    </div>
  );
}
