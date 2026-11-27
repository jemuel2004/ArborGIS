import {
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileChartColumn,
  History,
  LayoutDashboard,
  Layers,
  Leaf,
  Map,
  Newspaper,
  Settings,
  Sprout,
  TreeDeciduous,
  TriangleAlert,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { hasRole, isStaff, type Role } from '@shared/constants';

export interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Roles that see the module (administrators always do). Omitted = every staff role. */
  roles?: readonly Role[];
  badge?: 'review' | 'incidents';
}

/**
 * Admin Panel modules. The same role lists guard the routes (app/router.tsx); the API checks them again.
 * Field monitors: records, monitoring, incidents, events, sites. Expert validators: review, records, species,
 * articles, events. Administrators: everything, including publishing, layers, users and the audit log.
 */
export const ADMIN_NAV: { section: string; items: AdminNavItem[] }[] = [
  { section: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  {
    section: 'Records',
    items: [
      { to: '/admin/review', label: 'Review queue', icon: ClipboardList, roles: ['expert'], badge: 'review' },
      { to: '/admin/trees', label: 'Tree records', icon: TreeDeciduous },
      { to: '/admin/monitoring', label: 'Monitoring', icon: ClipboardCheck, roles: ['monitor'] },
      { to: '/admin/incidents', label: 'Incidents', icon: TriangleAlert, roles: ['monitor'], badge: 'incidents' },
    ],
  },
  {
    section: 'Content',
    items: [
      { to: '/admin/species', label: 'Species', icon: Leaf, roles: ['expert'] },
      { to: '/admin/articles', label: 'Articles & announcements', icon: Newspaper, roles: ['expert'] },
      { to: '/admin/events', label: 'Events', icon: CalendarDays, roles: ['monitor', 'expert'] },
      { to: '/admin/sites', label: 'Planting sites', icon: Sprout, roles: ['monitor'] },
      { to: '/admin/layers', label: 'Map layers', icon: Layers, roles: [] },
    ],
  },
  {
    section: 'Insights',
    items: [
      { to: '/admin/map', label: 'Map', icon: Map },
      { to: '/admin/reports', label: 'Statistics & reports', icon: FileChartColumn },
    ],
  },
  {
    section: 'System',
    items: [
      { to: '/admin/users', label: 'Users', icon: Users, roles: [] },
      { to: '/admin/audit', label: 'Audit log', icon: History, roles: [] },
      { to: '/admin/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const canOpen = (role: Role | null | undefined, item: Pick<AdminNavItem, 'roles'>): boolean =>
  item.roles ? hasRole(role, ...item.roles) : isStaff(role);
