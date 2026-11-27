import { Globe, LayoutDashboard, LogOut, Settings, TreeDeciduous, TriangleAlert, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { isStaff } from '@shared/permissions';
import { RoleBadge } from '@/components/domain/Badges';
import { Avatar } from '@/components/ui/Badge';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { useAuth, useSignOut } from '@/hooks/auth';
import { useArea } from '@/lib/area';
import { assetUrl } from '@/services/api';

/** Account menu. In the Admin Panel it leads back to the public site; on the portal it lists the user's own areas. */
export function UserMenu() {
  const { user } = useAuth();
  const area = useArea();
  const navigate = useNavigate();
  const signOut = useSignOut();
  if (!user) return null;

  const signOutItem: MenuItem = { key: 'out', label: 'Sign out', icon: <LogOut />, onSelect: () => void signOut(), danger: true };
  const items: (MenuItem | 'divider')[] =
    area === 'admin'
      ? [
          { key: 'settings', label: 'My settings', icon: <Settings />, onSelect: () => void navigate('/admin/settings') },
          { key: 'site', label: 'View public site', icon: <Globe />, onSelect: () => void navigate('/') },
          'divider',
          signOutItem,
        ]
      : [
          ...(isStaff(user.role)
            ? [{ key: 'admin', label: 'Admin Panel', icon: <LayoutDashboard />, onSelect: () => void navigate('/admin') } satisfies MenuItem, 'divider' as const]
            : []),
          { key: 'account', label: 'My account', icon: <UserRound />, onSelect: () => void navigate('/account') },
          { key: 'records', label: 'My contributions', icon: <TreeDeciduous />, onSelect: () => void navigate('/account/records') },
          { key: 'reports', label: 'My incident reports', icon: <TriangleAlert />, onSelect: () => void navigate('/account/reports') },
          'divider',
          signOutItem,
        ];

  return (
    <Menu
      trigger={({ open, toggle, id }) => (
        <button
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={id}
          aria-label="Account menu"
          className="flex items-center rounded-full p-0.5 ring-2 ring-transparent transition-[box-shadow,transform] hover:ring-accent-line active:scale-95"
        >
          <Avatar name={user.fullName} src={assetUrl(user.avatarUrl)} />
        </button>
      )}
      header={
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={user.fullName} src={assetUrl(user.avatarUrl)} className="size-10" />
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-ink">{user.fullName}</p>
            <p className="truncate text-[12.5px] text-ink-3">{user.email}</p>
            <div className="mt-1.5">
              <RoleBadge role={user.role} />
            </div>
          </div>
        </div>
      }
      items={items}
    />
  );
}
