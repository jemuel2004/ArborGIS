import {
  ArrowRight,
  CalendarPlus,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  FilePenLine,
  Leaf,
  Megaphone,
  Newspaper,
  Ruler,
  TreeDeciduous,
  TriangleAlert,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { CONTENT_TYPE_LABELS, type ContentType, type Role } from '@shared/constants';
import { can } from '@shared/permissions';
import type { AdminSummary } from '@shared/types';
import { RoleBadge } from '@/components/domain/Badges';
import { Avatar } from '@/components/ui/Badge';
import { LinkButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { Page, PageHeader } from '@/components/ui/Layout';
import { Skeleton } from '@/components/ui/Spinner';
import { ErrorState } from '@/components/ui/States';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { useAdminSummary } from '@/services/queries';

const CONTENT_PATHS: Record<ContentType, string> = {
  species: '/admin/species',
  articles: '/admin/articles',
  events: '/admin/events',
  sites: '/admin/sites',
  layers: '/admin/layers',
};

/** One line under the greeting: what this person is here to do. */
const ROLE_PURPOSE: Record<Exclude<Role, 'contributor'>, string> = {
  admin: 'You publish what the public sees, manage accounts and keep the records trustworthy.',
  expert: 'You check that every tree and species is identified correctly before the public sees it.',
  monitor: 'You look after the trees in the field: measurements, incidents, planting sites and events.',
};

type Tone = 'danger' | 'warning' | 'accent';
const TONE_CLASS: Record<Tone, string> = {
  danger: 'bg-danger-soft text-danger-ink',
  warning: 'bg-warning-soft text-warning-ink',
  accent: 'bg-accent-soft text-accent-ink',
};

interface Task {
  key: string;
  icon: LucideIcon;
  tone: Tone;
  count: number;
  title: string;
  detail: string;
  to: string;
  action: string;
}

/** Work waiting for this person, most urgent first. Only what is not zero – an empty list means all caught up. */
function tasksFor(s: AdminSummary, role: Role | undefined): Task[] {
  const tasks: Task[] = [];
  if (s.incidents && s.incidents.critical > 0) {
    tasks.push({
      key: 'critical',
      icon: TriangleAlert,
      tone: 'danger',
      count: s.incidents.critical,
      title: s.incidents.critical === 1 ? 'Critical incident' : 'Critical incidents',
      detail: 'A tree may be in danger – act on these first.',
      to: '/admin/incidents',
      action: 'Open',
    });
  }
  if (s.review && s.review.pending > 0) {
    tasks.push({
      key: 'review',
      icon: ClipboardList,
      tone: 'warning',
      count: s.review.pending,
      title: 'Tree records to review',
      detail: 'Check the species and photos, then verify or reject.',
      to: '/admin/review',
      action: 'Review',
    });
  }
  const drafts = s.content.filter((c) => c.draft > 0);
  if (can(role, 'content.publish') && drafts.length > 0) {
    tasks.push({
      key: 'drafts',
      icon: FilePenLine,
      tone: 'warning',
      count: drafts.reduce((n, c) => n + c.draft, 0),
      title: 'Drafts ready to publish',
      detail: drafts.map((c) => `${CONTENT_TYPE_LABELS[c.type]}: ${fmt.number(c.draft)}`).join(' · '),
      to: `${CONTENT_PATHS[drafts[0]!.type]}?status=draft`,
      action: 'Publish',
    });
  }
  const otherIncidents = (s.incidents?.open ?? 0) - (s.incidents?.critical ?? 0);
  if (s.incidents && otherIncidents > 0) {
    tasks.push({
      key: 'incidents',
      icon: TriangleAlert,
      tone: 'warning',
      count: otherIncidents,
      title: 'Open incident reports',
      detail: `${fmt.plural(s.incidents.submittedLast7Days, 'new report')} this week`,
      to: '/admin/incidents',
      action: 'Open',
    });
  }
  if (s.profiles && s.profiles.incomplete > 0) {
    const missing = [
      s.profiles.noDescription && `${fmt.number(s.profiles.noDescription)} without a description`,
      s.profiles.noTraits && `${fmt.number(s.profiles.noTraits)} not yet in the identification key`,
      s.profiles.noPhoto && `${fmt.number(s.profiles.noPhoto)} without a photo`,
    ].filter(Boolean);
    tasks.push({
      key: 'profiles',
      icon: Leaf,
      tone: 'accent',
      count: s.profiles.incomplete,
      title: 'Species profiles to complete',
      detail: missing.join(' · '),
      to: '/admin/species?incomplete=1',
      action: 'Complete',
    });
  }
  if (s.monitoring && s.monitoring.due > 0) {
    tasks.push({
      key: 'monitoring',
      icon: Ruler,
      tone: 'accent',
      count: s.monitoring.due,
      title: 'Trees due for measuring',
      detail:
        s.overview.measurementsTotal === 0
          ? 'No tree has been measured yet – start with the ones nearest you.'
          : `${fmt.number(s.monitoring.overdue)} overdue by more than a month`,
      to: '/admin/monitoring',
      action: 'Measure',
    });
  }
  return tasks;
}

/** The four things each role does most often. */
function actionsFor(role: Role | undefined): { to: string; label: string; icon: LucideIcon }[] {
  if (role === 'admin') {
    return [
      { to: '/admin/review', label: 'Review records', icon: ClipboardList },
      { to: '/admin/articles/new?category=announcement', label: 'Post an announcement', icon: Megaphone },
      { to: '/admin/species/new', label: 'Add a species', icon: Leaf },
      { to: '/admin/users', label: 'Manage users', icon: Users },
    ];
  }
  if (role === 'expert') {
    return [
      { to: '/admin/review', label: 'Review records', icon: ClipboardList },
      { to: '/admin/species/new', label: 'Add a species', icon: Leaf },
      { to: '/admin/articles/new', label: 'Write an article', icon: Newspaper },
      { to: '/admin/trees/new', label: 'Record a tree', icon: TreeDeciduous },
    ];
  }
  return [
    { to: '/admin/trees/new', label: 'Record a tree', icon: TreeDeciduous },
    { to: '/admin/monitoring', label: 'Measure trees', icon: Ruler },
    { to: '/admin/incidents/new', label: 'Report an incident', icon: TriangleAlert },
    { to: '/admin/events/new', label: 'Plan an event', icon: CalendarPlus },
  ];
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** Admin Panel home: what needs doing now, the usual shortcuts and a few numbers – the details live in each module. */
export default function DashboardPage() {
  const { user } = useAuth();
  const summary = useAdminSummary();
  const s = summary.data;
  const role = user?.role;

  return (
    <Page wide>
      <PageHeader
        title={`${greeting()}${user ? `, ${user.fullName.split(' ')[0]}` : ''}`}
        documentTitle="Dashboard"
        description={
          user && user.role !== 'contributor' ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <RoleBadge role={user.role} />
              <span>{ROLE_PURPOSE[user.role]}</span>
            </span>
          ) : undefined
        }
      />

      {summary.error ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : !s ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <TaskList tasks={tasksFor(s, role)} />
            {s.recentActivity && <RecentActivity entries={s.recentActivity.slice(0, 6)} />}
          </div>
          <div className="space-y-6">
            <Card title="Shortcuts" className="animate-enter [animation-delay:80ms]">
              <div className="grid grid-cols-2 gap-2">
                {actionsFor(role).map((a) => (
                  <Link
                    key={a.to}
                    to={a.to}
                    className="group flex min-h-[3.25rem] items-center gap-2.5 rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-[13.5px] font-medium leading-snug text-ink transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-accent-line hover:bg-accent-soft/60 active:scale-[0.98]"
                  >
                    <a.icon className="size-[18px] shrink-0 text-accent-ink transition-transform duration-200 group-hover:scale-110" aria-hidden />
                    <span>{a.label}</span>
                  </Link>
                ))}
              </div>
            </Card>
            <AtAGlance s={s} role={role} />
          </div>
        </div>
      )}
    </Page>
  );
}

function TaskList({ tasks }: { tasks: Task[] }) {
  if (tasks.length === 0) {
    return (
      <Card className="animate-enter">
        <div className="flex items-center gap-4 py-2">
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-success-soft text-success-ink">
            <CircleCheck className="size-6" aria-hidden />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-ink">You are all caught up</h2>
            <p className="text-[13.5px] text-ink-2">Nothing needs your attention right now. New work will show up here.</p>
          </div>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Needs your attention" description="Most urgent first. Click a task to open it." padded={false} className="animate-enter">
      <ul className="divide-y divide-line border-t border-line">
        {tasks.map((t) => (
          <li key={t.key}>
            <Link to={t.to} className="group flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-hover/60">
              <span className={cn('grid size-10 shrink-0 place-items-center rounded-lg [&_svg]:size-5', TONE_CLASS[t.tone])}>
                <t.icon aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium text-ink">{t.title}</span>
                <span className="block text-[12.5px] leading-snug text-ink-3">{t.detail}</span>
              </span>
              <span className="tabular shrink-0 text-[1.35rem] font-semibold leading-none text-ink">{fmt.number(t.count)}</span>
              <span className="hidden shrink-0 items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-[13px] font-medium text-ink-2 transition-colors group-hover:border-accent-line group-hover:text-accent-ink sm:inline-flex">
                {t.action}
                <ArrowRight className="size-3.5" aria-hidden />
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-3 sm:hidden" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AtAGlance({ s, role }: { s: AdminSummary; role: Role | undefined }) {
  const items: { label: string; value: number; to?: string }[] = [
    { label: 'Trees on the public map', value: s.overview.publicTrees, to: '/admin/map' },
    { label: 'Published species', value: s.overview.publishedSpecies, to: can(role, 'species.edit') ? '/admin/species?status=published' : undefined },
    { label: 'New tree records, last 30 days', value: s.overview.newRecordsLast30Days, to: '/admin/trees' },
    { label: 'Measurements, last 30 days', value: s.overview.measurementsLast30Days, to: can(role, 'monitoring.view') ? '/admin/monitoring' : undefined },
  ];
  return (
    <Card
      title="At a glance"
      className="animate-enter [animation-delay:140ms]"
      actions={
        <LinkButton to="/admin/reports" size="sm" variant="ghost" iconRight={<ArrowRight />}>
          Reports
        </LinkButton>
      }
    >
      <ul className="grid grid-cols-2 gap-2">
        {items.map((i) => {
          const body = (
            <>
              <span className="tabular block text-[1.35rem] font-semibold leading-none text-ink">{fmt.number(i.value)}</span>
              <span className="mt-1.5 block text-[12.5px] leading-snug text-ink-3">{i.label}</span>
            </>
          );
          const cls = 'block h-full rounded-lg border border-line px-3 py-2.5';
          return (
            <li key={i.label}>
              {i.to ? (
                <Link to={i.to} className={cn(cls, 'transition-colors hover:border-line-strong hover:bg-hover/50')}>
                  {body}
                </Link>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function RecentActivity({ entries }: { entries: NonNullable<AdminSummary['recentActivity']> }) {
  return (
    <Card
      title="Recent activity"
      className="animate-enter [animation-delay:120ms]"
      actions={
        <LinkButton to="/admin/audit" size="sm" variant="ghost" iconRight={<ArrowRight />}>
          Audit log
        </LinkButton>
      }
      padded={false}
    >
      {entries.length === 0 ? (
        <p className="px-5 pb-5 text-[14px] text-ink-3">Nothing has happened yet.</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {entries.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-5 py-3">
              <Avatar name={a.actor?.fullName ?? 'System'} className="size-7 text-[10.5px]" />
              <span className="min-w-0 flex-1 truncate text-[14px] text-ink" title={a.summary}>
                {a.summary}
              </span>
              <span className="hidden shrink-0 text-[12.5px] text-ink-3 sm:block">{fmt.relative(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
