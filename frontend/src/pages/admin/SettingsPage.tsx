import { useQuery } from '@tanstack/react-query';
import { Activity, BadgeCheck, CircleCheck, CircleX, KeyRound, Palette, UserRound } from 'lucide-react';
import { useSearchParams } from 'react-router';
import type { SystemStatus } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { DescriptionList } from '@/components/ui/Layout';
import { ErrorState, LoadingRows } from '@/components/ui/States';
import { ProfileSection, SecuritySection } from '@/features/account/AccountSections';
import { AccessSection } from '@/features/access/RoleAccess';
import { LogoEditor } from '@/features/settings/ImageEditors';
import { SettingsCard, SettingsShell, type SettingsSection } from '@/features/settings/SettingsShell';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

type Section = 'profile' | 'security' | 'access' | 'branding' | 'system';

function SystemSection() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['system-status'], queryFn: () => api.get<SystemStatus>('/api/system') });
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isLoading || !data) return <LoadingRows rows={6} />;
  const pending = data.migrations.filter((m) => !m.applied).length;
  return (
    <>
      <SettingsCard title="Database">
        <DescriptionList
          items={[
            {
              label: 'Status',
              value: data.database.ok ? (
                <Badge tone="success" icon={<CircleCheck />}>
                  Connected · {data.database.latencyMs ?? '–'} ms
                </Badge>
              ) : (
                <Badge tone="danger" icon={<CircleX />}>
                  Unreachable
                </Badge>
              ),
            },
            { label: 'Server', value: data.database.server ?? '–' },
            { label: 'Database', value: data.database.name },
            {
              label: 'Migrations',
              value: pending ? <Badge tone="warning">{fmt.plural(pending, 'migration')} pending – run npm run db:migrate</Badge> : `All ${data.migrations.length} applied`,
            },
          ]}
        />
      </SettingsCard>
      <SettingsCard title="Application">
        <DescriptionList
          items={[
            { label: 'Version', value: `${data.version} · ${data.environment} · Node.js ${data.node}` },
            { label: 'Photo identification', value: data.photoIdEnabled ? 'On (Pl@ntNet)' : 'Off' },
            { label: 'Upload limit', value: `${data.maxUploadMb} MB per photo` },
            { label: 'Frontend addresses', value: data.allowedOrigins.join(', ') || '–' },
            { label: 'Session cookie', value: `${data.cookie.secure ? 'HTTPS only' : 'HTTP allowed'} · SameSite=${data.cookie.sameSite}` },
          ]}
        />
      </SettingsCard>
    </>
  );
}

/** Admin Panel → Settings. */
export default function SettingsPage() {
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const isAdmin = can('settings.manage');
  const raw = params.get('section');
  const section: Section = raw === 'security' || raw === 'access' || ((raw === 'branding' || raw === 'system') && isAdmin) ? raw : 'profile';
  if (!user) return null;
  const sections: SettingsSection<Section>[] = [
    { id: 'profile', label: 'Profile', icon: UserRound },
    { id: 'security', label: 'Password', icon: KeyRound },
    { id: 'access', label: 'Role & access', icon: BadgeCheck },
    ...(isAdmin
      ? ([
          { id: 'branding', label: 'Branding', icon: Palette },
          { id: 'system', label: 'System status', icon: Activity },
        ] satisfies SettingsSection<Section>[])
      : []),
  ];
  return (
    <SettingsShell title="Settings" sections={sections} active={section} onChange={(s) => setParams(s === 'profile' ? {} : { section: s }, { replace: true })}>
      {section === 'profile' && <ProfileSection user={user} />}
      {section === 'security' && <SecuritySection />}
      {section === 'access' && <AccessSection role={user.role} />}
      {section === 'branding' && (
        <SettingsCard title="System logo" description="Shown in the header of the public site, in the Admin Panel and as the browser tab icon.">
          <LogoEditor />
        </SettingsCard>
      )}
      {section === 'system' && <SystemSection />}
    </SettingsShell>
  );
}
