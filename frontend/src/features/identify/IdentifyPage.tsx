import { useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { ArrowDown, Check, CircleHelp, Info, RotateCcw, ScanSearch, TriangleAlert, X } from 'lucide-react';
import { Link } from 'react-router';
import { KEY_TRAIT_IDS, KEY_TRAITS, type KeyTrait } from '@shared/constants';
import type { KeyCandidate, KeyResult, PhotoIdSuggestion } from '@shared/types';
import { SpeciesThumb } from '@/components/domain/SpeciesCard';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { ChipGroup } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { api } from '@/services/api';
import { useAuth } from '@/hooks/auth';
import { useDebounced } from '@/hooks';
import { fmt } from '@/lib/format';
import { photoFormData } from '@/lib/images';
import { usePublicConfig } from '@/services/queries';

type Answers = Partial<Record<KeyTrait, string[]>>;

export default function IdentifyPage() {
  const config = usePublicConfig();
  const [tab, setTab] = useState<'key' | 'photo'>('key');
  return (
    <Page wide>
      <PageHeader
        title="Identify a tree"
        description="Answer the questions you can – in any order. Each answer narrows the list of matching Philippine species."
      />
      {config.data?.photoIdEnabled && (
        <Tabs
          label="Identification method"
          value={tab}
          onChange={setTab}
          className="mb-5"
          tabs={[
            { value: 'key', label: 'Identification key' },
            { value: 'photo', label: 'Photo identification' },
          ]}
        />
      )}
      {tab === 'key' || !config.data?.photoIdEnabled ? <KeyTool /> : <PhotoTool />}
    </Page>
  );
}

/** "Opposite (in pairs)" → "Opposite": the short form of an option, for badges. */
const shortOption = (trait: KeyTrait, value: string) =>
  ((KEY_TRAITS[trait].options as Record<string, string>)[value] ?? value).split(/ – | \(/)[0]!;

function KeyTool() {
  const { user } = useAuth();
  const [answers, setAnswers] = useState<Answers>({});
  const debounced = useDebounced(answers, 200);
  const results = useRef<HTMLElement>(null);
  const answeredCount = Object.values(answers).filter((v) => v && v.length).length;
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['identify-key', debounced],
    queryFn: () => api.post<KeyResult>('/api/identify/key', { answers: debounced }),
    placeholderData: keepPreviousData,
  });
  const candidates = data?.candidates ?? [];
  const matches = candidates.filter((c) => c.conflicts === 0 && c.unknown === 0);
  const possible = candidates.filter((c) => c.conflicts === 0 && c.unknown > 0);
  const near = candidates.filter((c) => c.conflicts > 0);
  // Counts belong to the answers the server last saw; while it catches up they are shown dimmed.
  const settled = !isFetching && debounced === answers;
  const showResults = () =>
    results.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-9rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13.5px] text-ink-2">
            {answeredCount === 0 ? 'Start with the features you can see clearly.' : `${answeredCount} feature${answeredCount === 1 ? '' : 's'} answered`}
          </p>
          {answeredCount > 0 && (
            <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={() => setAnswers({})}>
              Start over
            </Button>
          )}
        </div>
        <p className="flex gap-2 rounded-lg bg-subtle px-3 py-2 text-[12.5px] leading-snug text-ink-2">
          <Info className="mt-px size-4 shrink-0 text-ink-3" aria-hidden />
          <span>
            The number on each choice is how many matching species it leaves. Greyed-out choices fit none of them – if your tree has one, check
            your other answers.
          </span>
        </p>
        {KEY_TRAIT_IDS.map((trait) => {
          const counts = data?.optionCounts[trait];
          const chosen = answers[trait] ?? [];
          return (
            <Card key={trait} className="animate-fade-in">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[14.5px] font-semibold text-ink">{KEY_TRAITS[trait].question}</h2>
                  <p className="text-[12.5px] text-ink-3">{KEY_TRAITS[trait].label} · choose any that apply</p>
                </div>
                {chosen.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setAnswers((a) => ({ ...a, [trait]: [] }))}>
                    Clear
                  </Button>
                )}
              </div>
              <div className={cn('transition-opacity', !settled && 'opacity-70')}>
                <ChipGroup
                  label={KEY_TRAITS[trait].question}
                  size="sm"
                  options={Object.entries(KEY_TRAITS[trait].options as Record<string, string>).map(([value, label]) => {
                    const n = counts?.[value];
                    return {
                      value,
                      label,
                      count: n,
                      countLabel: n === undefined ? undefined : fmt.plural(n, 'species', 'species'),
                      disabled: settled && n === 0,
                      title: settled && n === 0 ? 'None of the remaining species has this' : undefined,
                    };
                  })}
                  value={chosen}
                  onChange={(v) => setAnswers((a) => ({ ...a, [trait]: v }))}
                />
              </div>
            </Card>
          );
        })}
      </div>

      <section
        ref={results}
        aria-label="Matching species"
        aria-live="polite"
        className={cn('min-w-0 scroll-mt-4 space-y-3', isFetching && 'opacity-70 transition-opacity')}
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-ink">{answeredCount === 0 ? 'All species' : `${data?.matching ?? 0} matching species`}</h2>
          {data && <span className="text-[12.5px] text-ink-3">of {data.totalSpecies} in the catalog</span>}
        </div>
        {answeredCount > 0 && data && (
          <p className="-mt-1 text-[12.5px] text-ink-3">Known to have every feature you chose.</p>
        )}
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-24" />)
        ) : candidates.length === 0 ? (
          <EmptyState
            icon={<CircleHelp />}
            title="No species match your answers"
            description="Double-check the features you are unsure of, or record the tree as unidentified with clear photos – an expert will help."
            action={user ? <LinkButton to="/contribute">Record as unidentified</LinkButton> : undefined}
          />
        ) : (
          <>
            {matches.length === 0 && answeredCount > 0 && (
              <p className="rounded-lg border border-dashed border-line-strong px-4 py-3 text-[13.5px] text-ink-2">
                No species is known to have all of these features.
                {possible.length + near.length > 0 ? ' The species below come closest.' : ''}
              </p>
            )}
            {matches.map((c) => (
              <CandidateCard key={c.species.id} c={c} />
            ))}
            {possible.length > 0 && (
              <ResultGroup
                title={`Possible matches · ${possible.length}`}
                description="Nothing contradicts your answers, but ArborGIS has no information yet on the features marked ?."
              >
                {possible.map((c) => (
                  <CandidateCard key={c.species.id} c={c} />
                ))}
              </ResultGroup>
            )}
            {near.length > 0 && (
              <ResultGroup title={`Close matches · ${near.length}`} description="One of your answers differs – worth a look if you are unsure of it.">
                {near.map((c) => (
                  <CandidateCard key={c.species.id} c={c} />
                ))}
              </ResultGroup>
            )}
          </>
        )}
      </section>

      {/* Phones: the list sits below ten questions – keep the count in view and jump to it. */}
      {answeredCount > 0 && data && (
        <div className="pointer-events-none sticky bottom-3 z-10 flex justify-center lg:hidden">
          <Button variant="primary" className="pointer-events-auto shadow-lg" iconRight={<ArrowDown />} onClick={showResults}>
            {fmt.plural(data.matching, 'matching species', 'matching species')}
          </Button>
        </div>
      )}
    </div>
  );
}

function ResultGroup({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="space-y-3 pt-3">
      <div>
        <h3 className="text-[13.5px] font-semibold text-ink-2">{title}</h3>
        <p className="text-[12.5px] text-ink-3">{description}</p>
      </div>
      {children}
    </div>
  );
}

function CandidateCard({ c }: { c: KeyCandidate }) {
  const { user } = useAuth();
  const s = c.species;
  // Every answered feature, in the order of the questions: matches, unknowns and differences alike.
  const answeredTraits = KEY_TRAIT_IDS.filter((t) => c.matchedTraits.includes(t) || c.unknownTraits.includes(t) || c.conflictTraits.includes(t));
  return (
    <article className="flex gap-4 rounded-lg border border-line bg-surface p-3 shadow-xs">
      <Link to={`/species/${s.id}`} className="size-20 shrink-0 overflow-hidden rounded-md bg-subtle sm:size-24" tabIndex={-1} aria-hidden>
        <SpeciesThumb species={s} />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <Link to={`/species/${s.id}`} className="-mx-1.5 -my-1.5 px-1.5 py-1.5 text-[15px] font-semibold text-ink hover:text-accent-ink">
            {s.commonName}
          </Link>
          {c.answered > 0 && (
            <span className="tabular text-[12.5px] text-ink-3">
              {c.matched} of {c.answered} match
            </span>
          )}
        </div>
        <p className="text-[13px] italic text-ink-2">{s.scientificName}</p>
        {answeredTraits.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Your answers compared">
            {answeredTraits.map((t) => {
              const label = KEY_TRAITS[t].label;
              if (c.matchedTraits.includes(t))
                return (
                  <li key={t}>
                    <Badge tone="success" icon={<Check />}>
                      {label}
                    </Badge>
                  </li>
                );
              if (c.unknownTraits.includes(t))
                return (
                  <li key={t}>
                    <Badge icon={<CircleHelp />} title={`No information on ${label.toLowerCase()} for ${s.commonName} yet`}>
                      {label}?
                    </Badge>
                  </li>
                );
              const has = (c.conflictValues[t] ?? []).map((v) => shortOption(t, v)).join(' or ');
              return (
                <li key={t}>
                  <Badge tone="danger" icon={<X />} title={`${s.commonName}: ${has}`}>
                    {label}: {has}
                  </Badge>
                </li>
              );
            })}
          </ul>
        )}
        {user && (
          <Link to={`/contribute?speciesId=${s.id}&idMethod=key`} className="-mb-2 inline-block py-2 text-[12.5px] font-medium text-accent-ink hover:underline">
            Record a tree as {s.commonName} →
          </Link>
        )}
      </div>
    </article>
  );
}

/** Below this score the best photo match is shown as uncertain. */
const CONFIDENT_SCORE = 0.3;

function PhotoTool() {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const results = useRef<HTMLElement>(null);
  const organOf = (part: string) => (part === 'leaf' || part === 'flower' || part === 'fruit' || part === 'bark' ? part : 'auto');
  const identify = useMutation({
    mutationFn: () =>
      api.upload<{ suggestions: PhotoIdSuggestion[]; remaining: number | null; message?: string }>(
        '/api/identify/photo',
        photoFormData({ organs: photos.map((p) => organOf(p.part)) }, photos.map((p) => ({ blob: p.blob, name: p.name }))),
      ),
    // On phones the results sit below the photos – bring them into view (no-op when already visible).
    onSettled: () =>
      requestAnimationFrame(() =>
        results.current?.scrollIntoView({
          block: 'nearest',
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        }),
      ),
  });
  const best = identify.data?.suggestions[0];
  if (!user) {
    return (
      <EmptyState
        icon={<ScanSearch />}
        title="Log in to use photo identification"
        description="Photo identification uses a limited daily quota, so it is available to contributors who are logged in."
        action={<LinkButton to="/login?next=/identify" variant="primary">Login</LinkButton>}
      />
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Your photos" description="Use up to 5 sharp photos of a single leaf, flower, fruit or the bark. Set what each photo shows.">
        <PhotoPicker photos={photos} onChange={setPhotos} max={5} defaultPart="leaf" />
        <Button className="mt-4" variant="primary" block disabled={photos.length === 0} loading={identify.isPending} onClick={() => identify.mutate()}>
          Identify
        </Button>
        <p className="mt-2 text-[12px] text-ink-3">Photos are sent to the Pl@ntNet service after location data is removed. Results are suggestions – confirm with the key or an expert.</p>
      </Card>
      <section ref={results} aria-live="polite" aria-label="Photo identification results" className="scroll-mt-4 space-y-3">
        {identify.error && <ErrorState error={identify.error} />}
        {identify.data?.message && <p className="text-[14px] text-ink-2">{identify.data.message}</p>}
        {best && best.score < CONFIDENT_SCORE && (
          <div className="flex gap-3 rounded-lg border border-warning-ink/25 bg-warning-soft px-4 py-3 text-[13.5px] text-warning-ink" role="note">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <strong className="font-semibold">Uncertain result</strong> – the best match is only {Math.round(best.score * 100)}%. Retake a close,
              sharp photo of a single leaf, flower or fruit, or use the identification key.
            </p>
          </div>
        )}
        {identify.data?.suggestions.map((s) => (
          <article key={s.scientificName} className="rounded-lg border border-line bg-surface p-4 shadow-xs">
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold text-ink">{s.species?.commonName ?? s.commonNames[0] ?? s.scientificName}</p>
                <p className="text-[13px] italic text-ink-2">
                  {s.scientificName}
                  {s.family && <span className="not-italic text-ink-3"> · {s.family}</span>}
                </p>
              </div>
              <span className="tabular text-[14px] font-semibold text-ink">{Math.round(s.score * 100)}%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--series-1)_18%,var(--surface))]" aria-hidden>
              <div className="h-full rounded-full bg-series-1" style={{ width: `${Math.max(2, Math.round(s.score * 100))}%` }} />
            </div>
            {s.species ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <LinkButton size="sm" to={`/species/${s.species.id}`}>
                  View species
                </LinkButton>
                <LinkButton size="sm" variant="soft" to={`/contribute?speciesId=${s.species.id}&idMethod=photo`}>
                  Record as this species
                </LinkButton>
              </div>
            ) : (
              <p className="mt-2 text-[12.5px] text-ink-3">Not in the ArborGIS catalog yet.</p>
            )}
          </article>
        ))}
        {identify.data && (
          <p className="text-[12px] text-ink-3">
            Suggestions by{' '}
            <a href="https://plantnet.org" target="_blank" rel="noopener noreferrer" className="font-medium text-accent-ink hover:underline">
              Pl@ntNet
            </a>
            {identify.data.remaining != null && ` · ${identify.data.remaining.toLocaleString('en-PH')} identifications left today on this server`}
          </p>
        )}
      </section>
    </div>
  );
}
