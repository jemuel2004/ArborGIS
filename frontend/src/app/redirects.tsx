import { Navigate, useLocation, useParams, type Params } from 'react-router';
import { isStaff } from '@shared/permissions';
import { LoadingPage } from '@/components/ui/States';
import { useAuth } from '@/hooks/auth';

/**
 * Keeps old addresses working (bookmarks, printed links, links stored in notifications). Staff are sent to the
 * Admin Panel version of a page when `staff` is given.
 */
export function LegacyRedirect({ to, staff }: { to: string | ((p: Params) => string); staff?: string | ((p: Params) => string) }) {
  const params = useParams();
  const { search } = useLocation();
  const { user, loading } = useAuth();
  if (staff && loading) return <LoadingPage />;
  const target = staff && isStaff(user?.role) ? staff : to;
  const path = typeof target === 'function' ? target(params) : target;
  return <Navigate to={`${path}${search}`} replace />;
}
