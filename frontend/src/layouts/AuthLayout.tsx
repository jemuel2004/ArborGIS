import { Suspense } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Outlet } from 'react-router';
import { LinkButton } from '@/components/ui/Button';
import { LoadingPage } from '@/components/ui/States';
import { AuthBackground } from '@/features/auth/AuthBackground';
import { AreaContext } from '@/lib/area';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

/**
 * Full-screen layout for signing in and creating an account (part of the Public Portal): the form is centred
 * over an animated map background. Sign-in fits on one screen; longer forms scroll inside.
 */
export function AuthLayout() {
  return (
    <AreaContext.Provider value="public">
      <div data-app-shell className="relative isolate flex h-dvh flex-col overflow-hidden">
        <AuthBackground />
        <header className="relative z-10 flex h-16 shrink-0 items-center justify-between gap-3 px-4 sm:px-8">
          <Logo />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <LinkButton to="/" size="sm" variant="ghost" icon={<ArrowLeft />}>
              <span className="hidden sm:inline">Back to site</span>
              <span className="sm:hidden">Site</span>
            </LinkButton>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="relative z-10 min-h-0 flex-1 overflow-y-auto outline-none">
          <Suspense fallback={<LoadingPage />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </AreaContext.Provider>
  );
}
