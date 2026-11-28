/**
 * Role-based access control – the single source of truth for who may do what in ArborGIS.
 *
 * Every capability is a named permission, and every role has a fixed set of them (ROLE_PERMISSIONS):
 *  - the API enforces them (requirePermission / can) – hiding a button is never the only protection;
 *  - the Admin Panel shows only the modules and actions a role may use;
 *  - Admin Panel → Users → Roles & permissions displays this very table, so what people read is what is enforced.
 */
import { ROLES, type ContentType, type Role } from './constants.js';

export const PERMISSION_GROUPS = {
  participation: 'Taking part',
  workspace: 'Admin Panel',
  records: 'Tree records',
  field: 'Field work',
  content: 'Content and publishing',
  administration: 'Administration',
} as const;
export type PermissionGroup = keyof typeof PERMISSION_GROUPS;

export const PERMISSIONS = {
  // Taking part – every account
  'records.create': { group: 'participation', label: 'Record trees, with photos, and measure their own trees' },
  'incidents.report': { group: 'participation', label: 'Report threats to trees (incidents), also anonymously' },
  'events.join': { group: 'participation', label: 'Join events, adopt trees and receive attendance certificates' },
  // Admin Panel – staff
  'panel.access': { group: 'workspace', label: 'Open the Admin Panel and its map' },
  'reports.view': { group: 'workspace', label: 'Staff dashboard, statistics and printable reports' },
  // Tree records
  'records.view_all': { group: 'records', label: 'See every tree record, including those waiting for review or rejected' },
  'locations.sensitive': { group: 'records', label: 'See the exact location of sensitive (threatened) species' },
  'records.edit_all': { group: 'records', label: 'Edit any tree record, including site, heritage and mother-tree details' },
  'records.verify': { group: 'records', label: 'Verify or reject identifications (review queue)' },
  'records.publish': { group: 'records', label: 'Publish or unpublish verified tree records on the public map' },
  'records.import': { group: 'records', label: 'Import tree records from CSV or GeoJSON files' },
  'records.delete': { group: 'records', label: 'Delete any tree record, measurement or incident report' },
  // Field work
  'monitoring.view': { group: 'field', label: 'Monitoring lists of trees due for measuring' },
  'records.assess': { group: 'field', label: 'Rapid assessment after a typhoon, on the map' },
  'incidents.view': { group: 'field', label: 'See all incident reports' },
  'incidents.manage': { group: 'field', label: 'Assign, update and resolve incident reports' },
  'incidents.reporter': { group: 'field', label: 'See who filed an anonymous incident report' },
  // Content and publishing – staff prepare drafts; an administrator decides what becomes public
  'species.edit': { group: 'content', label: 'Prepare species profiles' },
  'articles.edit': { group: 'content', label: 'Prepare articles and announcements' },
  'events.edit': { group: 'content', label: 'Prepare events and manage the ones they organise' },
  'events.manage': { group: 'content', label: 'Manage every event: registrations, attendance and cancellation' },
  'sites.edit': { group: 'content', label: 'Prepare planting sites, seedling batches and survival checks' },
  'layers.edit': { group: 'content', label: 'Import and edit map layers' },
  'content.publish': { group: 'content', label: 'Publish and unpublish content, and change published content' },
  'content.delete': { group: 'content', label: 'Delete species, events, planting sites and map layers' },
  // Administration
  'users.manage': { group: 'administration', label: 'Add staff, change roles, deactivate accounts and reset passwords' },
  'audit.view': { group: 'administration', label: 'Read the audit log of every change' },
  'settings.manage': { group: 'administration', label: 'System status and the logo (branding)' },
} as const satisfies Record<string, { group: PermissionGroup; label: string }>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

const TAKING_PART: readonly Permission[] = ['records.create', 'incidents.report', 'events.join'];
/** What every staff role shares: the Admin Panel, all tree records and field data. */
const STAFF: readonly Permission[] = [
  ...TAKING_PART,
  'panel.access',
  'reports.view',
  'records.view_all',
  'locations.sensitive',
  'records.edit_all',
  'records.import',
  'records.assess',
  'incidents.view',
];

/** The permissions of each role. Administrators have all of them. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  contributor: TAKING_PART,
  monitor: [...STAFF, 'monitoring.view', 'incidents.manage', 'events.edit', 'events.manage', 'sites.edit'],
  expert: [...STAFF, 'records.verify', 'species.edit', 'articles.edit', 'events.edit'],
  admin: ALL_PERMISSIONS,
};

const GRANTED = new Map(ROLES.map((role) => [role, new Set<Permission>(ROLE_PERMISSIONS[role])]));

/** Whether a role has a permission. Visitors (no role) have none. */
export function can(role: Role | null | undefined, permission: Permission): boolean {
  return !!role && (GRANTED.get(role)?.has(permission) ?? false);
}

/** Staff open the Admin Panel; contributors stay on the Public Portal. */
export const isStaff = (role: Role | null | undefined): boolean => can(role, 'panel.access');
export const STAFF_ROLES: readonly Role[] = ROLES.filter(isStaff);

/** The permission that lets a role prepare (create and edit drafts of) each content type. */
export const CONTENT_EDIT_PERMISSION: Record<ContentType, Permission> = {
  species: 'species.edit',
  articles: 'articles.edit',
  events: 'events.edit',
  sites: 'sites.edit',
  layers: 'layers.edit',
};
export const canEditContent = (role: Role | null | undefined, type: ContentType): boolean => can(role, CONTENT_EDIT_PERMISSION[type]);
/** Only administrators decide what becomes public (publish / unpublish, and changes to published content). */
export const canPublish = (role: Role | null | undefined): boolean => can(role, 'content.publish');

/** What a person gains and loses when their role changes – shown before an administrator confirms. */
export function roleChange(from: Role, to: Role): { gains: Permission[]; loses: Permission[] } {
  return {
    gains: ALL_PERMISSIONS.filter((p) => can(to, p) && !can(from, p)),
    loses: ALL_PERMISSIONS.filter((p) => can(from, p) && !can(to, p)),
  };
}
