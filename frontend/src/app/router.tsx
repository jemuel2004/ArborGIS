import { lazy, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import type { Permission } from '@shared/permissions';
import { RouteError } from '@/features/misc/RouteError';
import { AdminLayout } from '@/layouts/AdminLayout';
import { AuthLayout } from '@/layouts/AuthLayout';
import { PublicLayout } from '@/layouts/PublicLayout';
import { RequireAuth, RequirePermission, RequireStaff } from '@/layouts/RequireAuth';
import { LegacyRedirect } from './redirects';
import { Root } from './Root';

const page = (loader: () => Promise<{ default: React.ComponentType }>) => lazy(loader);

// ── Public Portal ────────────────────────────────────────────────────────────
const HomePage = page(() => import('@/pages/public/HomePage'));
const AboutPage = page(() => import('@/pages/public/AboutPage'));
const StatisticsPage = page(() => import('@/pages/public/StatisticsPage'));
const PrivacyPage = page(() => import('@/pages/public/PrivacyPage'));
const MapPage = page(() => import('@/features/map/MapPage'));
const SpeciesListPage = page(() => import('@/features/species/SpeciesListPage'));
const SpeciesDetailPage = page(() => import('@/features/species/SpeciesDetailPage'));
const ComparePage = page(() => import('@/features/species/ComparePage'));
const IdentifyPage = page(() => import('@/features/identify/IdentifyPage'));
const ConservationPage = page(() => import('@/features/conservation/ConservationPage'));
const SitesPage = page(() => import('@/features/sites/SitesPage'));
const SiteDetailPage = page(() => import('@/features/sites/SiteDetailPage'));
const LearnPage = page(() => import('@/features/learn/LearnPage'));
const ArticlePage = page(() => import('@/features/learn/ArticlePage'));
const EventsPage = page(() => import('@/features/events/EventsPage'));
const EventDetailPage = page(() => import('@/features/events/EventDetailPage'));
const CertificatePage = page(() => import('@/features/events/CertificatePage'));
const TreeDetailPage = page(() => import('@/features/trees/TreeDetailPage'));
const TagRedirect = page(() => import('@/features/trees/TagRedirect'));
const NotFoundPage = page(() => import('@/features/misc/NotFoundPage'));

// ── Account (signed-in people on the Public Portal) ───────────────────────────
const LoginPage = page(() => import('@/pages/account/LoginPage'));
const RegisterPage = page(() => import('@/pages/account/RegisterPage'));
const AccountSetupPage = page(() => import('@/pages/account/AccountSetupPage'));
const AccountPage = page(() => import('@/pages/account/AccountPage'));
const MyRecordsPage = page(() => import('@/pages/account/MyRecordsPage'));
const TreeFormPage = page(() => import('@/features/trees/TreeFormPage'));
const TreeEditPage = page(() => import('@/features/trees/TreeEditPage'));
const IncidentsPage = page(() => import('@/features/incidents/IncidentsPage'));
const IncidentFormPage = page(() => import('@/features/incidents/IncidentFormPage'));
const IncidentDetailPage = page(() => import('@/features/incidents/IncidentDetailPage'));

// ── Admin Panel ──────────────────────────────────────────────────────────────
const DashboardPage = page(() => import('@/pages/admin/DashboardPage'));
const ReviewPage = page(() => import('@/pages/admin/ReviewPage'));
const TreesPage = page(() => import('@/features/trees/TreesPage'));
const MonitoringPage = page(() => import('@/pages/admin/MonitoringPage'));
const SpeciesAdminPage = page(() => import('@/pages/admin/SpeciesAdminPage'));
const SpeciesFormPage = page(() => import('@/features/species/SpeciesFormPage'));
const ArticlesAdminPage = page(() => import('@/pages/admin/ArticlesAdminPage'));
const ArticleFormPage = page(() => import('@/features/learn/ArticleFormPage'));
const EventsAdminPage = page(() => import('@/pages/admin/EventsAdminPage'));
const EventFormPage = page(() => import('@/features/events/EventFormPage'));
const SitesAdminPage = page(() => import('@/pages/admin/SitesAdminPage'));
const SiteFormPage = page(() => import('@/features/sites/SiteFormPage'));
const LayersPage = page(() => import('@/pages/admin/LayersPage'));
const ReportsPage = page(() => import('@/pages/admin/ReportsPage'));
const UsersPage = page(() => import('@/pages/admin/UsersPage'));
const AuditPage = page(() => import('@/pages/admin/AuditPage'));
const SettingsPage = page(() => import('@/pages/admin/SettingsPage'));

const signedIn = (el: ReactNode) => <RequireAuth>{el}</RequireAuth>;
/** An Admin Panel page that needs a permission (the same one as its menu item; the API enforces it too). */
const only = (permission: Permission, el: ReactNode) => <RequirePermission permission={permission}>{el}</RequirePermission>;

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      { path: '/events/:id/certificate', element: signedIn(<CertificatePage />) },

      // Signing in and creating an account: full-screen pages of the Public Portal.
      {
        element: <AuthLayout />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          // First sign-in with a temporary password: choose your own (and accept the privacy notice).
          { path: '/account/setup', element: signedIn(<AccountSetupPage />) },
        ],
      },

      // The Admin Panel – staff only, its own layout and navigation.
      {
        path: '/admin',
        element: (
          <RequireStaff>
            <AdminLayout />
          </RequireStaff>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'review', element: only('records.verify', <ReviewPage />) },
          { path: 'trees', element: only('records.view_all', <TreesPage />) },
          { path: 'trees/new', element: only('records.create', <TreeFormPage />) },
          { path: 'trees/:id', element: <TreeDetailPage /> },
          { path: 'trees/:id/edit', element: only('records.edit_all', <TreeEditPage />) },
          { path: 'monitoring', element: only('monitoring.view', <MonitoringPage />) },
          { path: 'incidents', element: only('incidents.view', <IncidentsPage />) },
          { path: 'incidents/new', element: only('incidents.report', <IncidentFormPage />) },
          { path: 'incidents/:id', element: only('incidents.view', <IncidentDetailPage />) },
          { path: 'species', element: only('species.edit', <SpeciesAdminPage />) },
          { path: 'species/new', element: only('species.edit', <SpeciesFormPage />) },
          // Detail pages are open to all staff (linked from tree records); editing needs the module's permission.
          { path: 'species/:id', element: <SpeciesDetailPage /> },
          { path: 'species/:id/edit', element: only('species.edit', <SpeciesFormPage />) },
          { path: 'articles', element: only('articles.edit', <ArticlesAdminPage />) },
          { path: 'articles/new', element: only('articles.edit', <ArticleFormPage />) },
          { path: 'articles/:slug/edit', element: only('articles.edit', <ArticleFormPage />) },
          { path: 'events', element: only('events.edit', <EventsAdminPage />) },
          { path: 'events/new', element: only('events.edit', <EventFormPage />) },
          { path: 'events/:id', element: only('events.edit', <EventDetailPage />) },
          { path: 'events/:id/edit', element: only('events.edit', <EventFormPage />) },
          { path: 'sites', element: only('sites.edit', <SitesAdminPage />) },
          { path: 'sites/new', element: only('sites.edit', <SiteFormPage />) },
          { path: 'sites/:id', element: <SiteDetailPage /> },
          { path: 'sites/:id/edit', element: only('sites.edit', <SiteFormPage />) },
          { path: 'layers', element: only('layers.edit', <LayersPage />) },
          { path: 'map', element: <MapPage /> },
          { path: 'reports', element: only('reports.view', <ReportsPage />) },
          { path: 'users', element: only('users.manage', <UsersPage />) },
          { path: 'audit', element: only('audit.view', <AuditPage />) },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },

      // The Public Portal – published information for everyone.
      {
        path: '/',
        element: <PublicLayout />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'map', element: <MapPage /> },
          { path: 'species', element: <SpeciesListPage /> },
          { path: 'species/compare', element: <ComparePage /> },
          { path: 'species/:id', element: <SpeciesDetailPage /> },
          { path: 'identify', element: <IdentifyPage /> },
          { path: 'conservation', element: <ConservationPage /> },
          { path: 'sites', element: <SitesPage /> },
          { path: 'sites/:id', element: <SiteDetailPage /> },
          { path: 'news', element: <LearnPage /> },
          { path: 'news/:slug', element: <ArticlePage /> },
          { path: 'events', element: <EventsPage /> },
          { path: 'events/:id', element: <EventDetailPage /> },
          { path: 'statistics', element: <StatisticsPage /> },
          { path: 'trees/:id', element: <TreeDetailPage /> },
          { path: 't/:code', element: <TagRedirect /> },
          { path: 'about', element: <AboutPage /> },
          { path: 'privacy', element: <PrivacyPage /> },

          // Taking part (signed in): still the public site, never the Admin Panel.
          { path: 'account', element: signedIn(<AccountPage />) },
          { path: 'account/records', element: signedIn(<MyRecordsPage />) },
          { path: 'account/reports', element: signedIn(<IncidentsPage />) },
          { path: 'account/reports/:id', element: signedIn(<IncidentDetailPage />) },
          { path: 'contribute', element: signedIn(<TreeFormPage />) },
          { path: 'trees/:id/edit', element: signedIn(<TreeEditPage />) },
          { path: 'report', element: signedIn(<IncidentFormPage />) },

          // Earlier addresses.
          { path: 'learn', element: <Navigate to="/news" replace /> },
          { path: 'learn/:slug', element: <LegacyRedirect to={(p) => `/news/${p.slug}`} /> },
          { path: 'dashboard', element: <LegacyRedirect to="/statistics" staff="/admin" /> },
          { path: 'trees', element: <LegacyRedirect to="/account/records" staff="/admin/trees" /> },
          { path: 'trees/new', element: <LegacyRedirect to="/contribute" staff="/admin/trees/new" /> },
          { path: 'incidents', element: <LegacyRedirect to="/account/reports" staff="/admin/incidents" /> },
          { path: 'incidents/new', element: <Navigate to="/report" replace /> },
          { path: 'incidents/:id', element: <LegacyRedirect to={(p) => `/account/reports/${p.id}`} staff={(p) => `/admin/incidents/${p.id}`} /> },
          { path: 'review', element: <Navigate to="/admin/review" replace /> },
          { path: 'monitoring', element: <Navigate to="/admin/monitoring" replace /> },
          { path: 'reports', element: <Navigate to="/admin/reports" replace /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
