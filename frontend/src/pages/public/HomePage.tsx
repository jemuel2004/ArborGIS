import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BadgeCheck, CalendarDays, Camera, Map as MapIcon, Search, Sprout } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { ARTICLE_CATEGORY_LABELS, MONTH_NAMES } from '@shared/constants';
import type { ArticleSummary, DashboardStats, EventSummary, Paginated, SpeciesSummary } from '@shared/types';
import { DenrBadge, IucnBadge, OriginBadge } from '@/components/domain/Badges';
import { HeroTree } from '@/components/illustrations/HeroTree';
import { SpeciesThumb } from '@/components/domain/SpeciesCard';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Page } from '@/components/ui/Layout';
import { CountUp, Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { ContourLines } from '@/features/auth/AuthBackground';
import { useTitle } from '@/hooks';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

/** The purpose of ArborGIS in three steps – the first thing a visitor should understand. */
const HOW_IT_WORKS = [
  { icon: Camera, title: 'Someone records a tree', text: 'With a phone: a photo, the location and the species if they know it – even without signal.' },
  { icon: BadgeCheck, title: 'An expert checks it', text: 'A tree expert confirms the species from the photos before anything is published.' },
  { icon: MapIcon, title: 'Everyone can find it', text: 'Verified trees appear on the public map, so they can be studied, monitored and protected.' },
];

function SectionHeader({ title, description, to, linkLabel }: { title: string; description?: string; to?: string; linkLabel?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-[1.25rem] font-semibold tracking-tight text-ink">{title}</h2>
        {description && <p className="mt-1 text-[14px] text-ink-2">{description}</p>}
      </div>
      {to && (
        <LinkButton to={to} size="sm" variant="ghost" iconRight={<ArrowRight />}>
          {linkLabel ?? 'See all'}
        </LinkButton>
      )}
    </div>
  );
}

function HeroSearch() {
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = q.trim();
    void navigate(value ? `/species?q=${encodeURIComponent(value)}` : '/species');
  };
  return (
    <form role="search" onSubmit={submit} className="mt-7 flex max-w-xl gap-2">
      <label htmlFor="home-search" className="sr-only">
        Search for a tree species
      </label>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
        <input
          id="home-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a species – e.g. narra, molave, bakauan"
          className="h-12 w-full rounded-lg border border-line bg-surface pl-11 pr-3 text-[15px] text-ink shadow-xs placeholder:text-ink-3 focus:border-accent focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)]"
        />
      </div>
      <Button type="submit" variant="primary" size="lg" className="h-12 shrink-0 px-5">
        Search
      </Button>
    </form>
  );
}

/**
 * Public Portal home. In order: what ArborGIS is (with its key numbers), how it works, then only the sections that have
 * something in them – announcements, this month's species with upcoming events or planting help, and the latest guides.
 * Full statistics live on /statistics.
 */
export default function HomePage() {
  useTitle(null);
  const { user } = useAuth();
  const stats = useQuery({ queryKey: ['stats', 'public', {}], queryFn: () => api.get<DashboardStats>('/api/stats/public') });
  const announcements = useQuery({
    queryKey: ['articles', 'home-announcements'],
    queryFn: () => api.get<{ items: ArticleSummary[] }>('/api/articles', { category: 'announcement', limit: 3 }),
  });
  const articles = useQuery({
    queryKey: ['articles', 'home-latest'],
    queryFn: () => api.get<{ items: ArticleSummary[] }>('/api/articles', { limit: 12 }),
  });
  const events = useQuery({ queryKey: ['events', 'upcoming'], queryFn: () => api.get<{ items: EventSummary[] }>('/api/events', { scope: 'upcoming' }) });
  const natives = useQuery({
    queryKey: ['species', 'home-natives'],
    queryFn: () => api.get<Paginated<SpeciesSummary>>('/api/species', { sort: 'records', pageSize: 40 }),
  });

  const now = new Date();
  const candidates = (natives.data?.items ?? []).filter((s) => s.origin === 'native' || s.origin === 'endemic');
  const featured = candidates.length ? candidates[(now.getFullYear() * 12 + now.getMonth()) % candidates.length] : undefined;
  const guides = (articles.data?.items ?? []).filter((a) => a.category !== 'announcement').slice(0, 3);
  const upcoming = (events.data?.items ?? []).filter((ev) => !ev.isCancelled).slice(0, 4);
  const t = stats.data?.totals;
  const facts = t
    ? [
        { label: 'verified trees on the map', value: t.trees, to: '/map' },
        { label: 'species recorded', value: t.species, to: '/species' },
        { label: 'threatened species', value: t.threatenedSpecies, to: '/conservation' },
      ]
    : null;

  return (
    <div>
      {/* What ArborGIS is */}
      <section className="relative overflow-hidden border-b border-line bg-surface">
        <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 size-[30rem] rounded-full bg-accent-soft opacity-80 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 hidden w-[58%] [mask-image:linear-gradient(to_left,black_35%,transparent)] md:block">
          <ContourLines className="absolute -inset-[8%] h-[116%] w-[116%]" />
        </div>
        {/*
          The empty right side on wide screens: a tree standing on the hero's bottom edge, shedding leaves. It grows with
          the screen (up to 30rem) and may use the page margin beyond the content column, so it is large without ever
          coming closer than about 4rem to the text (which is at most 42rem wide).
        */}
        <HeroTree className="pointer-events-none absolute bottom-0 right-[max(0.5rem,calc((100vw_-_72rem)/2_-_6rem))] hidden w-[clamp(18rem,calc(63vw_-_22rem),30rem)] animate-intro [animation-delay:240ms] lg:block" />
        <div className="relative mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <p className="animate-intro text-[13px] font-semibold uppercase tracking-[0.1em] text-accent-ink">Philippine Tree Species GIS</p>
          <h1 className="mt-3 max-w-3xl animate-intro text-[2.1rem] font-semibold leading-[1.1] tracking-tight text-ink [animation-delay:80ms] sm:text-[3rem]">
            Discover, map and protect the trees of the Philippines.
          </h1>
          <p className="mt-4 max-w-2xl animate-intro text-[16px] leading-relaxed text-ink-2 [animation-delay:160ms]">
            One shared map of the country&apos;s trees: find where each species grows, learn to identify it, and help record and
            protect it.
          </p>
          <div className="animate-intro [animation-delay:240ms]">
            <HeroSearch />
          </div>
          <div className="mt-5 flex animate-intro flex-wrap gap-2.5 [animation-delay:320ms]">
            <LinkButton to="/map" size="lg" icon={<MapIcon />}>
              Explore the map
            </LinkButton>
            <LinkButton to="/identify" size="lg" variant="ghost">
              Identify a tree
            </LinkButton>
          </div>
          <div className="mt-9 min-h-[3.25rem] animate-intro [animation-delay:400ms]">
            {facts ? (
              <ul className="flex flex-wrap items-end gap-x-8 gap-y-3">
                {facts.map((f) => (
                  <li key={f.label}>
                    <Link to={f.to} className="group block">
                      <span className="block text-[1.6rem] font-semibold leading-none text-ink group-hover:text-accent-ink">
                        <CountUp value={f.value} format={fmt.number} />
                      </span>
                      <span className="mt-1 block text-[13px] text-ink-3 group-hover:text-ink-2">{f.label}</span>
                    </Link>
                  </li>
                ))}
                <li>
                  <Link to="/statistics" className="inline-flex items-center gap-1 pb-0.5 text-[13px] font-medium text-accent-ink hover:underline">
                    More statistics
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </li>
              </ul>
            ) : stats.isLoading ? (
              <Skeleton className="h-[3.25rem] w-full max-w-md" />
            ) : null}
          </div>
        </div>
      </section>

      <Page wide>
        <div className="space-y-12 py-2 lg:py-4">
          {/* How it works */}
          <Reveal as="section">
            <SectionHeader title="How ArborGIS works" />
            <ol className="grid gap-4 md:grid-cols-3">
              {HOW_IT_WORKS.map((step, i) => (
                <Reveal as="li" key={step.title} delay={i * 90} className="flex gap-4 rounded-xl border border-line bg-surface p-5 shadow-xs">
                  <span className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink">
                    <step.icon className="size-5" aria-hidden />
                    <span className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-semibold text-on-accent">
                      {i + 1}
                    </span>
                  </span>
                  <span>
                    <span className="block text-[15.5px] font-semibold text-ink">{step.title}</span>
                    <span className="mt-1 block text-[14px] leading-relaxed text-ink-2">{step.text}</span>
                  </span>
                </Reveal>
              ))}
            </ol>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              {user ? (
                <>
                  <LinkButton to="/contribute" variant="primary">
                    Record a tree
                  </LinkButton>
                  <LinkButton to="/report">Report a threat to a tree</LinkButton>
                </>
              ) : (
                <>
                  <LinkButton to="/register" variant="primary">
                    Join and record trees
                  </LinkButton>
                  <LinkButton to="/about" variant="ghost" iconRight={<ArrowRight />}>
                    About ArborGIS
                  </LinkButton>
                </>
              )}
            </div>
          </Reveal>

          {/* Announcements */}
          {(announcements.data?.items.length ?? 0) > 0 && (
            <Reveal as="section">
              <SectionHeader title="Announcements" to="/news?category=announcement" />
              <div className="grid gap-4 md:grid-cols-3">
                {announcements.data!.items.map((a, i) => (
                  <Reveal key={a.id} delay={i * 90}>
                    <Link
                      to={`/news/${a.slug}`}
                      className="group flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-accent-line hover:shadow-md"
                    >
                      <span className="text-[12.5px] text-ink-3">{fmt.date(a.publishedAt ?? a.updatedAt)}</span>
                      <span className="mt-1.5 text-[16px] font-semibold leading-snug text-ink group-hover:text-accent-ink">{a.title}</span>
                      <span className="mt-2 line-clamp-3 text-[14px] text-ink-2">{a.summary}</span>
                    </Link>
                  </Reveal>
                ))}
              </div>
            </Reveal>
          )}

          {/* This month: a species to know, and either events to join or help with planting */}
          <Reveal className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            {featured ? (
              <Card title={`Species of ${MONTH_NAMES[now.getMonth()]}`} padded={false}>
                <Link to={`/species/${featured.id}`} className="group block">
                  <div className="aspect-[16/9] overflow-hidden bg-subtle">
                    <SpeciesThumb species={featured} className="transition-transform duration-300 group-hover:scale-[1.03]" />
                  </div>
                  <div className="space-y-2 p-5">
                    <div>
                      <h3 className="text-[16px] font-semibold text-ink group-hover:text-accent-ink">{featured.commonName}</h3>
                      <p className="text-[13px] italic text-ink-2">{featured.scientificName}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <OriginBadge origin={featured.origin} />
                      <DenrBadge status={featured.denrStatus} />
                      <IucnBadge status={featured.iucnStatus} />
                    </div>
                  </div>
                </Link>
              </Card>
            ) : (
              <Skeleton className="h-80" />
            )}

            {upcoming.length > 0 ? (
              <Card title="Upcoming events" actions={<LinkButton to="/events" size="sm" variant="ghost" iconRight={<ArrowRight />}>All events</LinkButton>}>
                <ul className="divide-y divide-line">
                  {upcoming.map((ev) => (
                    <li key={ev.id} className="py-3 first:pt-0 last:pb-0">
                      <Link to={`/events/${ev.id}`} className="group flex gap-4">
                        <span className="grid w-14 shrink-0 place-items-center rounded-md border border-line bg-subtle py-1.5 text-center leading-tight">
                          <span className="text-[11px] font-medium uppercase text-ink-3">{new Date(ev.startsAt).toLocaleString('en-PH', { month: 'short' })}</span>
                          <span className="text-[18px] font-semibold text-ink">{new Date(ev.startsAt).getDate()}</span>
                        </span>
                        <span className="min-w-0">
                          <span className="line-clamp-2 text-[14.5px] font-medium text-ink group-hover:text-accent-ink">{ev.title}</span>
                          <span className="mt-0.5 block truncate text-[13px] text-ink-3">
                            {fmt.time(ev.startsAt)} · {ev.locationName}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : events.isLoading ? (
              <Skeleton className="h-80" />
            ) : (
              <Card title="Planting a tree?">
                <p className="text-[14.5px] leading-relaxed text-ink-2">
                  Native trees grow best and support local wildlife. Find the species that suit your place, and see which ones
                  are flowering or have seeds to collect this month.
                </p>
                <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  {[
                    { to: '/conservation?tab=recommend', icon: Sprout, title: 'What should I plant?', text: 'Native species for your area' },
                    { to: '/conservation?tab=calendar', icon: CalendarDays, title: 'Seed calendar', text: 'Flowering and fruiting by month' },
                  ].map((item) => (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className="group flex h-full items-center gap-3 rounded-lg border border-line bg-subtle/50 p-3.5 transition-[border-color,background-color] hover:border-accent-line hover:bg-accent-soft/60"
                      >
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                          <item.icon className="size-5" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[14.5px] font-semibold text-ink group-hover:text-accent-ink">{item.title}</span>
                          <span className="block text-[13px] text-ink-3">{item.text}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </Reveal>

          {/* News & guides */}
          {guides.length > 0 && (
            <Reveal as="section">
              <SectionHeader title="News & guides" description="Field guides, conservation stories and laws on Philippine trees." to="/news" />
              <div className="grid gap-4 md:grid-cols-3">
                {guides.map((a, i) => (
                  <Reveal key={a.id} delay={i * 90}>
                    <Link
                      to={`/news/${a.slug}`}
                      className="group flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-accent-line hover:shadow-md"
                    >
                      <span className="text-[12.5px] font-medium text-accent-ink">{ARTICLE_CATEGORY_LABELS[a.category]}</span>
                      <span className="mt-1.5 text-[16px] font-semibold leading-snug text-ink group-hover:text-accent-ink">{a.title}</span>
                      <span className="mt-2 line-clamp-3 flex-1 text-[14px] text-ink-2">{a.summary}</span>
                      <span className="mt-3 text-[12.5px] text-ink-3">{a.readingMinutes} min read</span>
                    </Link>
                  </Reveal>
                ))}
              </div>
            </Reveal>
          )}
        </div>
      </Page>
    </div>
  );
}
