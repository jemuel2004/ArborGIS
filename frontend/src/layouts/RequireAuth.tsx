import type { ReactNode } from 'react';
import { Lock, ShieldAlert } from 'lucide-react';
import { Navigate, useLocation } from 'react-router';
import { isStaff, type Role } from '@shared/constants';
import { LinkButton } from '@/components/ui/Button';
import { Page } from '@/components/ui/Layout';
import { EmptyState, LoadingPage } from '@/components/ui/States';
import { isLeaving, useAuth } from '@/hooks/auth';
import { canOpen } from './admin-nav';

function SignInRedirect() {
  const location = useLocation();
  // Someone who just signed out goes to the public home page, not back to the sign-in form.
  if (isLeaving()) return <Navigate to="/" replace />;
  return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
}

/** Public Portal pages for signed-in people (record a tree, my account …). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingPage />;
  if (!user) return <SignInRedirect />;
  return <>{children}</>;
}

/**
 * Gate of the whole Admin Panel: staff only. Visitors are asked to sign in; contributors learn that the
 * area is for staff. (Every admin endpoint is protected by the API as well.)
 */
export function RequireStaff({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingPage />;
  if (!user) return <SignInRedirect />;
  if (!isStaff(user.role)) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas px-4">
        <EmptyState
          icon={<ShieldAlert />}
          title="The Admin Panel is for ArborGIS staff"
          description="Your account can record trees, report incidents and join events on the public site. Ask an administrator if you need staff access."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <LinkButton to="/" variant="primary">
                Go to the public site
              </LinkButton>
              <LinkButton to="/account">My account</LinkButton>
            </div>
          }
        />
      </div>
    );
  }
  return <>{children}</>;
}

/** A single Admin Panel module limited to some roles (administrators always pass). */
export function RequireRole({ roles, children }: { roles: readonly Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!canOpen(user?.role, { roles })) {
    return (
      <Page>
        <EmptyState
          icon={<Lock />}
          title="This module is not part of your role"
          description="Ask an administrator if you need access."
          action={<LinkButton to="/admin">Back to the dashboard</LinkButton>}
        />
      </Page>
    );
  }
  return <>{children}</>;
}
