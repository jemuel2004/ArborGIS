import { Outlet } from 'react-router';
import { BrandingFavicon } from '@/layouts/Logo';
import { PwaUpdater } from '@/layouts/PwaUpdater';

/** Shared by both interfaces: the routes render their own layout (Public Portal or Admin Panel). */
export function Root() {
  return (
    <>
      <Outlet />
      <BrandingFavicon />
      {import.meta.env.PROD && <PwaUpdater />}
    </>
  );
}
