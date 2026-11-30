import { Suspense, useEffect, useState } from 'react';
import { Menu as MenuIcon, Plus, X } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { IconButton, LinkButton } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { Drawer } from '@/components/ui/Modal';
import { LoadingPage } from '@/components/ui/States';
import { useAuth, useSignOut } from '@/hooks/auth';
import { AreaContext } from '@/lib/area';
import { Logo } from './Logo';
import { NotificationsMenu } from './NotificationsMenu';
import { QuickSearch } from './QuickSearch';
import { SyncStatus } from './SyncStatus';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

/** Main sections of the Public Portal (published information only). */
const PUBLIC_NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Home', end: true },
  { to: '/map', label: 'Map' },
  { to: '/species', label: 'Species' },
  { to: '/identify', label: 'Identify' },
  { to: '/conservation', label: 'Conservation' },
  { to: '/news', label: 'News' },
  { to: '/events', label: 'Events' },
];

const FOOTER_GROUPS: { title: string; links: { to: string; label: string }[] }[] = [
  {
    title: 'Explore',
    links: [
      { to: '/map', label: 'Tree map' },
      { to: '/species', label: 'Species catalog' },
      { to: '/identify', label: 'Identify a tree' },
      { to: '/statistics', label: 'Statistics' },
    ],
  },
  {
    title: 'Conservation',
    links: [
      { to: '/conservation', label: 'Threatened species & planting guide' },
      { to: '/sites', label: 'Planting sites' },
      { to: '/events', label: 'Events' },
      { to: '/news', label: 'News & guides' },
    ],
  },
  {
    title: 'About',
    links: [
      { to: '/about', label: 'About ArborGIS' },
      { to: '/privacy', label: 'Privacy notice' },
    ],
  },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-md px-3 py-2 text-[14px] font-medium transition-colors pointer-coarse:py-2.5',
    isActive ? 'bg-accent-soft text-accent-ink' : 'text-ink-2 hover:bg-hover hover:text-ink',
  );

function PublicFooter() {
  return (
    <footer className="no-print border-t border-line bg-surface">
      <div className="mx-auto grid max-w-[1400px] gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-3 text-[13.5px] leading-relaxed text-ink-2">
            An open map of Philippine trees – identified, monitored and protected together with students, volunteers, LGUs and
            DENR. Every record is reviewed by an expert before it is published.
          </p>
        </div>
        {FOOTER_GROUPS.map((group) => (
          <div key={group.title}>
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-3">{group.title}</h2>
            <ul className="mt-2 space-y-0.5">
              {group.links.map((link) => (
                <li key={link.to}>
                  <Link to={link.to} className="inline-block py-1 text-[13.5px] text-ink-2 underline-offset-2 hover:text-ink hover:underline pointer-coarse:py-2">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line pb-[env(safe-area-inset-bottom)]">
        <p className="mx-auto max-w-[1400px] px-4 py-4 text-[12.5px] text-ink-3 sm:px-6 lg:px-8">
          © {new Date().getFullYear()} ArborGIS contributors · Map data © OpenStreetMap contributors
        </p>
      </div>
    </footer>
  );
}

function MobileMenu({ onClose }: { onClose: () => void }) {
  const { user, isStaff } = useAuth();
  const signOut = useSignOut();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 pl-5 pr-3">
        <Logo onClick={onClose} />
        <IconButton label="Close menu" icon={<X />} onClick={onClose} />
      </div>
      <div className="px-4 pb-3">
        <QuickSearch onDone={onClose} />
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <ul className="space-y-0.5">
          {PUBLIC_NAV.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.end} onClick={onClose} className={({ isActive }) => cn(navLinkClass({ isActive }), 'block')}>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-line pt-4">
          {user ? (
            <ul className="space-y-0.5">
              {isStaff && (
                <li>
                  <NavLink to="/admin" onClick={onClose} className={({ isActive }) => cn(navLinkClass({ isActive }), 'block')}>
                    Admin Panel
                  </NavLink>
                </li>
              )}
              {[
                { to: '/contribute', label: 'Record a tree' },
                { to: '/account/records', label: 'My contributions' },
                { to: '/account/reports', label: 'My incident reports' },
                { to: '/account', label: 'My account' },
              ].map((item) => (
                <li key={item.to}>
                  <NavLink to={item.to} end onClick={onClose} className={({ isActive }) => cn(navLinkClass({ isActive }), 'block')}>
                    {item.label}
                  </NavLink>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void signOut();
                  }}
                  className="block w-full rounded-md px-3 py-2 text-left text-[14px] font-medium text-danger-ink hover:bg-danger-soft"
                >
                  Logout
                </button>
              </li>
            </ul>
          ) : (
            <div className="grid gap-2 px-1">
              <LinkButton to="/register" variant="primary" block onClick={onClose}>
                Join ArborGIS
              </LinkButton>
              <LinkButton to="/login" block onClick={onClose}>
                Login
              </LinkButton>
            </div>
          )}
        </div>
      </nav>
    </div>
  );
}

/**
 * The Public Portal: the website anyone can visit without an account. It only receives published information
 * from the API and never shows management tools – staff reach those through the separate Admin Panel.
 */
export function PublicLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, isStaff } = useAuth();
  const { pathname } = useLocation();
  // The map fills the screen; every other page scrolls and ends with the footer.
  const fullScreen = pathname === '/map';
  useEffect(() => {
    document.getElementById('main')?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <AreaContext.Provider value="public">
      {/* The side padding keeps everything clear of the notch on phones held sideways (the viewport uses viewport-fit=cover). */}
      <div data-public-portal data-app-shell className="flex h-dvh flex-col overflow-hidden bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
        <a href="#main" className="sr-only z-[1100] rounded-md bg-accent px-3 py-2 text-on-accent focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Skip to content
        </a>
        <header className="no-print z-40 shrink-0 border-b border-line bg-surface/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-3 sm:h-16 sm:px-6 lg:px-8 short:h-12">
            <Logo compact />
            <nav aria-label="Main" className="ml-6 hidden items-center gap-0.5 lg:flex">
              {PUBLIC_NAV.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={navLinkClass}>
                  {item.label}
                </NavLink>
              ))}
            </nav>
            {/* Nothing in this row may shrink: squeezed, the menu button would become too narrow to tap. */}
            <div className="ml-auto flex items-center gap-1 sm:gap-1.5 [&>*]:shrink-0">
              <QuickSearch className="hidden w-60 xl:block" />
              <ThemeToggle />
              {user ? (
                <>
                  <SyncStatus />
                  <NotificationsMenu />
                  {isStaff ? (
                    <LinkButton to="/admin" size="sm" className="max-sm:hidden">
                      Admin Panel
                    </LinkButton>
                  ) : (
                    <LinkButton to="/contribute" size="sm" variant="primary" icon={<Plus />} className="max-sm:hidden">
                      Record a tree
                    </LinkButton>
                  )}
                  <UserMenu />
                </>
              ) : (
                <>
                  <LinkButton to="/login" size="sm" variant="ghost">
                    Login
                  </LinkButton>
                  <LinkButton to="/register" size="sm" variant="primary" className="max-sm:hidden">
                    Join
                  </LinkButton>
                </>
              )}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
                className="grid size-10 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink lg:hidden"
              >
                <MenuIcon className="size-5" />
              </button>
            </div>
          </div>
        </header>
        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} label="Menu">
          <MobileMenu onClose={() => setMenuOpen(false)} />
        </Drawer>

        <main id="main" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto outline-none">
          {fullScreen ? (
            <Suspense fallback={<LoadingPage />}>
              <Outlet />
            </Suspense>
          ) : (
            <div className="flex min-h-full flex-col">
              <div className="flex-1">
                <Suspense fallback={<LoadingPage />}>
                  <Outlet />
                </Suspense>
              </div>
              <PublicFooter />
            </div>
          )}
        </main>
      </div>
    </AreaContext.Provider>
  );
}
