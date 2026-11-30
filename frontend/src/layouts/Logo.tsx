import { useEffect, useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/components/ui/cn';
import { assetUrl } from '@/services/api';
import { usePublicConfig } from '@/services/queries';

/** The built-in ArborGIS mark (used until an administrator uploads a logo). */
export function DefaultLogoMark({ className }: { className?: string }) {
  const gradient = `arbor-logo-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 64 64" className={cn('size-8 shrink-0', className)} aria-hidden>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f9461" />
          <stop offset="1" stopColor="#0f5f3c" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradient})`} />
      <path d="M32 9.5c-9.7 0-17.5 7.5-17.5 16.9C14.5 38.9 32 55 32 55s17.5-16.1 17.5-28.6C49.5 17 41.7 9.5 32 9.5z" fill="#fff" />
      <path
        d="M32 17.5c-5.6 4.1-8.6 8.8-8.6 13.7 0 4.1 3.3 7.5 7.4 7.8v6.4h2.4V39c4.1-.3 7.4-3.7 7.4-7.8 0-4.9-3-9.6-8.6-13.7z"
        fill="#137049"
      />
    </svg>
  );
}

/** The system logo: the administrator's uploaded logo (shown as a circle) or the built-in mark. */
export function LogoMark({ className }: { className?: string }) {
  const logoUrl = usePublicConfig().data?.logoUrl;
  if (logoUrl) {
    return <img src={assetUrl(logoUrl)} alt="" aria-hidden className={cn('size-8 shrink-0 rounded-full bg-surface object-cover ring-1 ring-black/5', className)} />;
  }
  return <DefaultLogoMark className={className} />;
}

/** Uses the custom logo as the browser tab icon as well. */
export function BrandingFavicon() {
  const logoUrl = usePublicConfig().data?.logoUrl;
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    link.href = logoUrl ? assetUrl(logoUrl) : '/favicon.svg';
    link.type = logoUrl ? 'image/webp' : 'image/svg+xml';
  }, [logoUrl]);
  return null;
}

export function Logo({
  className,
  onClick,
  compact,
  to = '/',
  tone = 'default',
  badge,
}: {
  className?: string;
  onClick?: () => void;
  compact?: boolean;
  to?: string;
  /** `inverse` for dark surfaces (the Admin Panel sidebar). */
  tone?: 'default' | 'inverse';
  /** Shown right after the name – the signed-in role in the Admin Panel sidebar. */
  badge?: ReactNode;
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={cn('flex shrink-0 items-center gap-2.5 rounded-md', className)}
      aria-label={to === '/' ? 'ArborGIS home' : 'ArborGIS Admin Panel home'}
    >
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="flex items-center gap-1.5">
          {/* On the narrowest phones (under 360px) the compact logo is the mark alone, so the header buttons keep their room. */}
          <span
            className={cn(
              'text-[16px] font-semibold tracking-tight',
              tone === 'inverse' ? 'text-[var(--side-fg)]' : 'text-ink',
              compact && 'max-[360px]:sr-only',
            )}
          >
            ArborGIS
          </span>
          {badge}
        </span>
        <span
          className={cn(
            'mt-0.5 whitespace-nowrap text-[11px]',
            tone === 'inverse' ? 'text-[var(--side-muted)]' : 'text-ink-3',
            compact && 'hidden xs:block',
          )}
        >
          Philippine Tree GIS
        </span>
      </span>
    </Link>
  );
}
