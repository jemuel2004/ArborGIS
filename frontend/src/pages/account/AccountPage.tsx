import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BadgeCheck, CalendarDays, CloudUpload, Heart, KeyRound, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { AdoptionDTO, EventSummary } from '@shared/types';
import { TreeThumb } from '@/components/domain/Thumbs';
import { Badge } from '@/components/ui/Badge';
import { Button, LinkButton } from '@/components/ui/Button';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { Field } from '@/components/ui/Form';
import { EmptyState, LoadingRows } from '@/components/ui/States';
import { ProfileSection, SecuritySection } from '@/features/account/AccountSections';
import { AccessSection } from '@/features/access/RoleAccess';
import { SettingsCard, SettingsShell, type SettingsSection } from '@/features/settings/SettingsShell';
import { api, errorMessage } from '@/services/api';
import { markLeaving, useAuth, useSetSession } from '@/hooks/auth';
import { useRemoval } from '@/hooks/motion';
import { fmt } from '@/lib/format';
import { useOnline } from '@/hooks';
import { removeQueued, retryQueued, syncQueue, useOfflineQueue } from '@/services/offline';
import { PasswordInput } from '@/pages/account/PasswordInput';

type Tab = 'profile' | 'security' | 'access' | 'adoptions' | 'events' | 'offline' | 'privacy';
const TABS: Tab[] = ['profile', 'security', 'access', 'adoptions', 'events', 'offline', 'privacy'];

/** Public Portal → My account. */
export default function AccountPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const queue = useOfflineQueue();
  const tab = (TABS.includes(params.get('tab') as Tab) ? params.get('tab') : 'profile') as Tab;
  if (!user) return null;
  const sections: SettingsSection<Tab>[] = [
    { id: 'profile', label: 'Profile', icon: UserRound },
    { id: 'security', label: 'Password', icon: KeyRound },
    { id: 'access', label: 'Role & access', icon: BadgeCheck },
    { id: 'adoptions', label: 'Adopted trees', icon: Heart },
    { id: 'events', label: 'My events', icon: CalendarDays },
    { id: 'offline', label: 'Offline uploads', icon: CloudUpload, count: queue.length || undefined },
    { id: 'privacy', label: 'Privacy & data', icon: ShieldCheck },
  ];
  return (
    <SettingsShell title="My account" sections={sections} active={tab} onChange={(t) => setParams(t === 'profile' ? {} : { tab: t }, { replace: true })}>
      {tab === 'profile' && <ProfileSection user={user} />}
      {tab === 'security' && <SecuritySection />}
      {tab === 'access' && <AccessSection role={user.role} />}
      {tab === 'adoptions' && <AdoptionsTab />}
      {tab === 'events' && <EventsTab />}
      {tab === 'offline' && <OfflineTab />}
      {tab === 'privacy' && <PrivacyTab />}
    </SettingsShell>
  );
}

function AdoptionsTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['adoptions'],
    queryFn: async () => (await api.get<{ items: AdoptionDTO[] }>('/api/trees/adoptions')).items,
  });
  if (isLoading) return <LoadingRows />;
  if (!data?.length) {
    return (
      <SettingsCard title="Adopted trees">
        <EmptyState
          className="py-6"
          icon={<Heart />}
          title="No adopted trees yet"
          description="Adopt a tree from its page to follow its growth."
          action={<LinkButton to="/map">Find a tree on the map</LinkButton>}
        />
      </SettingsCard>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {data.map((a, i) => (
        <li key={a.tree.id} className="animate-enter" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
          <Link
            to={`/trees/${a.tree.id}`}
            className="flex gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-line-strong hover:shadow-md"
          >
            <TreeThumb tree={a.tree} className="size-14 rounded-lg" />
            <span className="min-w-0">
              <span className="block font-medium text-ink">{a.nickname ?? a.tree.species?.commonName ?? 'Unidentified tree'}</span>
              <span className="block text-[12.5px] text-ink-3">
                {a.tree.code} · adopted {fmt.date(a.adoptedAt)}
              </span>
              <span className="block text-[12.5px] text-ink-2">
                {a.tree.latestMeasurement ? `Last measured ${fmt.date(a.tree.latestMeasurement.observedOn)}` : 'Not measured yet'}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function EventsTab() {
  const { data, isLoading } = useQuery({
    queryKey: ['events', 'mine'],
    queryFn: () => api.get<{ items: EventSummary[] }>('/api/events', { scope: 'mine' }),
  });
  if (isLoading) return <LoadingRows />;
  if (!data?.items.length) {
    return (
      <SettingsCard title="My events">
        <EmptyState className="py-6" icon={<CalendarDays />} title="No events yet" description="Join a planting event or identification walk." action={<LinkButton to="/events">Browse events</LinkButton>} />
      </SettingsCard>
    );
  }
  return (
    <SettingsCard title="My events">
      <ul className="-my-2 divide-y divide-line">
        {data.items.map((ev, i) => {
          const ended = ev.hasEnded;
          return (
            <li key={ev.id} className="flex animate-enter flex-wrap items-center gap-3 py-3" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
              <div className="min-w-0 flex-1">
                <Link to={`/events/${ev.id}`} className="font-medium text-ink hover:text-accent-ink">
                  {ev.title}
                </Link>
                <p className="text-[12.5px] text-ink-3">
                  {fmt.dateTime(ev.startsAt)} · {ev.locationName}
                </p>
              </div>
              {ev.isCancelled ? (
                <Badge tone="danger">Cancelled</Badge>
              ) : ended && ev.myRegistration?.attended ? (
                <LinkButton size="sm" to={`/events/${ev.id}/certificate`}>
                  Certificate
                </LinkButton>
              ) : (
                <Badge tone={ended ? 'neutral' : 'success'}>{ended ? 'Ended' : 'Registered'}</Badge>
              )}
            </li>
          );
        })}
      </ul>
    </SettingsCard>
  );
}

function OfflineTab() {
  const queue = useOfflineQueue();
  const online = useOnline();
  const toast = useToast();
  const confirm = useConfirm();
  const removal = useRemoval<string>();
  const [syncing, setSyncing] = useState(false);
  const sync = async () => {
    setSyncing(true);
    const { synced, failed } = await syncQueue();
    setSyncing(false);
    if (synced) toast.success(`${fmt.plural(synced, 'record')} uploaded.`);
    if (failed) toast.error(`${fmt.plural(failed, 'record')} could not be uploaded – see below.`);
    if (!synced && !failed) toast.info(online ? 'Nothing to upload right now.' : 'You are offline.');
  };
  return (
    <SettingsCard
      title="Offline uploads"
      description="Records saved without a connection upload automatically when you are back online."
      footer={
        <Button size="sm" icon={<RefreshCw className={syncing ? 'animate-spin' : ''} />} disabled={syncing || !online || queue.length === 0} onClick={() => void sync()}>
          Upload now
        </Button>
      }
    >
      {queue.length === 0 ? (
        <EmptyState className="py-6" icon={<CloudUpload />} title="Everything is uploaded" />
      ) : (
        <ul className="-my-2 divide-y divide-line">
          {queue.map((item) => (
            <li
              key={item.id}
              data-exiting={removal.isExiting(item.id) || undefined}
              className={removal.isExiting(item.id) ? 'animate-exit' : 'animate-enter'}
            >
              <div className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{item.label}</p>
                  <p className="text-[12.5px] text-ink-3">
                    Saved {fmt.relative(item.createdAt)} · {fmt.plural(item.photos.length, 'photo')}
                  </p>
                  {item.lastError && <p className="mt-0.5 text-[12.5px] text-danger-ink">{item.lastError}</p>}
                </div>
                <Badge tone={item.status === 'failed' ? 'danger' : 'warning'}>{item.status === 'failed' ? 'Needs attention' : 'Waiting'}</Badge>
                {item.status === 'failed' && (
                  <Button size="sm" onClick={() => void retryQueued(item.id)}>
                    Retry
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Trash2 />}
                  onClick={async () => {
                    if (await confirm({ title: 'Discard this record?', message: 'It has not been uploaded and will be lost.', confirmLabel: 'Discard' }))
                      await removal.run(item.id, () => removeQueued(item.id));
                  }}
                >
                  Discard
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}

function PrivacyTab() {
  const toast = useToast();
  const setSession = useSetSession();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () => api.del('/api/account', { password }),
    onSuccess: async () => {
      markLeaving();
      await setSession(null);
      toast.info('Your account was deleted. Thank you for contributing to ArborGIS.');
      void navigate('/');
    },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <>
      <SettingsCard title="Your data" description="Under the Data Privacy Act of 2012 you can access, correct and delete your personal data.">
        <ul className="space-y-2 text-[14px] text-ink-2">
          <li>
            <Link to="/account/records" className="font-medium text-accent-ink hover:underline">
              My contributions
            </Link>{' '}
            – view and export your records (CSV, GeoJSON, KML).
          </li>
          <li>
            <Link to="/privacy" className="font-medium text-accent-ink hover:underline">
              Privacy notice
            </Link>{' '}
            – how ArborGIS uses your data.
          </li>
        </ul>
      </SettingsCard>
      <SettingsCard
        danger
        title="Delete account"
        description="Your personal details are erased and you are signed out. Your scientific records stay, without your name."
        footer={
          <Button variant="danger" icon={<Trash2 />} disabled={!password} loading={remove.isPending} onClick={() => remove.mutate()}>
            Delete my account
          </Button>
        }
      >
        <Field label="Confirm with your password" htmlFor="del-pass" error={error ?? undefined} className="max-w-md">
          <PasswordInput id="del-pass" autoComplete="current-password" value={password} invalid={!!error} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      </SettingsCard>
    </>
  );
}
