import { BadgeCheck, Binoculars, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Page, PageHeader } from '@/components/ui/Layout';

/** Who keeps ArborGIS running – the four kinds of accounts, in the order a record passes through them. */
const ROLES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: UserRound,
    title: 'Contributors',
    text: 'Anyone with a free account. They record trees with their phone, report threats such as illegal cutting, join events and adopt trees.',
  },
  {
    icon: Binoculars,
    title: 'Field monitors',
    text: 'Measure trees over time, look after planting sites and seedlings, follow up incident reports and organise events.',
  },
  {
    icon: BadgeCheck,
    title: 'Expert validators',
    text: 'Confirm the species of every new record from its photos, and keep the species profiles and guides accurate.',
  },
  {
    icon: ShieldCheck,
    title: 'Administrators',
    text: 'Publish what the public sees – species, articles, events, sites and map layers – and manage the accounts.',
  },
];

/** Open data in ArborGIS and the credit each source asks for. */
const SOURCES: { what: string; source: string }[] = [
  {
    what: 'Tree observations and plant observation layers',
    source: 'GBIF.org – iNaturalist research-grade and Pl@ntNet observations (CC BY-NC 4.0, CC BY 4.0, CC0). Each record names its observer.',
  },
  { what: 'Species photos', source: 'Wikimedia Commons and iNaturalist. The photographer and license are shown with every photo.' },
  {
    what: 'Species descriptions',
    source: 'Adapted from English Wikipedia (CC BY-SA 4.0) where an expert has not written one yet. Each species page names its article.',
  },
  { what: 'Flowering and fruiting months', source: 'iNaturalist observations in the Philippines annotated with flowers or fruits.' },
  { what: 'Conservation status', source: 'DENR administrative order on threatened Philippine plants and the IUCN Red List.' },
  { what: 'Province boundaries', source: 'NAMRIA / PSA via OCHA Philippines and geoBoundaries (CC BY 3.0 IGO).' },
  { what: 'Base maps', source: '© OpenStreetMap contributors, Esri and OpenTopoMap.' },
];

export default function AboutPage() {
  return (
    <Page>
      <PageHeader
        title="About ArborGIS"
        description="A geographic information system for identifying, mapping, monitoring and conserving Philippine tree species."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card reveal title="Why ArborGIS?">
            <div className="space-y-3 text-[14.5px] leading-relaxed text-ink-2">
              <p>
                The Philippines is home to thousands of tree species, many found nowhere else and several threatened by logging,
                land conversion and typhoons. Knowing where these trees grow – and how they are doing – is the first step to
                protecting them.
              </p>
              <p>
                ArborGIS brings that knowledge together on one map: individual trees with their measurements over time,
                planting sites with seedling survival, and species profiles with conservation status from the DENR national list
                and the IUCN Red List. Only records an expert has checked are shown to the public.
              </p>
            </div>
          </Card>

          <Card reveal title="Who does what">
            <ul className="grid gap-4 sm:grid-cols-2">
              {ROLES.map((r) => (
                <li key={r.title} className="flex gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                    <r.icon className="size-[18px]" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-[15px] font-semibold text-ink">{r.title}</span>
                    <span className="mt-0.5 block text-[13.5px] leading-relaxed text-ink-2">{r.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card reveal title="Protecting sensitive species">
            <p className="text-[14.5px] leading-relaxed text-ink-2">
              The exact locations of trees from species that are at risk of poaching are never shown publicly. On the map and in
              downloads they are generalised to a grid of about 5 km; only the person who recorded the tree and ArborGIS staff
              can see the exact spot.
            </p>
          </Card>
        </div>

        <div className="space-y-6">
          <Card reveal title="Take part">
            <p className="text-[14px] text-ink-2">
              Anyone can browse this site. With a free account you can record trees, report threats such as illegal cutting or
              fire, join planting events and adopt a tree to follow its growth.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <LinkButton to="/register" variant="primary">
                Join ArborGIS
              </LinkButton>
              <LinkButton to="/events">See events</LinkButton>
            </div>
          </Card>
          <Card reveal title="Where the data comes from">
            <dl className="space-y-3 text-[13.5px]">
              {SOURCES.map((s) => (
                <div key={s.what}>
                  <dt className="font-medium text-ink">{s.what}</dt>
                  <dd className="text-ink-2">{s.source}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card reveal title="Data & privacy">
            <p className="text-[14px] text-ink-2">
              ArborGIS follows the Data Privacy Act of 2012 (RA 10173). Read how we handle personal information, and how to correct
              or delete your account.
            </p>
            <div className="mt-4">
              <LinkButton to="/privacy">Privacy notice</LinkButton>
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
