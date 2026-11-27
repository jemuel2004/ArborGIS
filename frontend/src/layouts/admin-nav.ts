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
import type { Role } from '@shared/constants';
import { can, type Permission } from '@shared/permissions';

export interface AdminNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** The permission that opens the module (shared/permissions.ts). The API enforces the same permissions. */
  permission: Permission;
  badge?: 'review' | 'incidents';
}

/**
 * Admin Panel modules, each opened by one permission – the menu, the route guards (app/router.tsx) and the API all
 * follow the same table, which Users → Roles & permissions shows to administrators.
 */
export const ADMIN_NAV: { section: string; items: AdminNavItem[] }[] = [
  { section: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true, permission: 'panel.access' }] },
  {
    section: 'Records',
    items: [
      { to: '/admin/review', label: 'Review queue', icon: ClipboardList, permission: 'records.verify', badge: 'review' },
      { to: '/admin/trees', label: 'Tree records', icon: TreeDeciduous, permission: 'records.view_all' },
      { to: '/admin/monitoring', label: 'Monitoring', icon: ClipboardCheck, permission: 'monitoring.view' },
      { to: '/admin/incidents', label: 'Incidents', icon: TriangleAlert, permission: 'incidents.view', badge: 'incidents' },
    ],
  },
  {
    section: 'Content',
    items: [
      { to: '/admin/species', label: 'Species', icon: Leaf, permission: 'species.edit' },
      { to: '/admin/articles', label: 'Articles & announcements', icon: Newspaper, permission: 'articles.edit' },
      { to: '/admin/events', label: 'Events', icon: CalendarDays, permission: 'events.edit' },
      { to: '/admin/sites', label: 'Planting sites', icon: Sprout, permission: 'sites.edit' },
      { to: '/admin/layers', label: 'Map layers', icon: Layers, permission: 'layers.edit' },
    ],
  },
  {
    section: 'Insights',
    items: [
      { to: '/admin/map', label: 'Map', icon: Map, permission: 'panel.access' },
      { to: '/admin/reports', label: 'Statistics & reports', icon: FileChartColumn, permission: 'reports.view' },
    ],
  },
  {
    section: 'System',
    items: [
      { to: '/admin/users', label: 'Users & roles', icon: Users, permission: 'users.manage' },
      { to: '/admin/audit', label: 'Audit log', icon: History, permission: 'audit.view' },
      { to: '/admin/settings', label: 'Settings', icon: Settings, permission: 'panel.access' },
    ],
  },
];

export const canOpen = (role: Role | null | undefined, item: Pick<AdminNavItem, 'permission'>): boolean => can(role, item.permission);
