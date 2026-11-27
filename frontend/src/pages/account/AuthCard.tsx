import { useEffect, useRef, type ReactNode } from 'react';
import { CloudOff, Leaf, MapPinned } from 'lucide-react';
import { prefersReducedMotion } from '@/hooks/motion';

const FEATURES = [
  { icon: MapPinned, text: 'Verified tree records on an interactive map' },
  { icon: Leaf, text: 'Species profiles and an identification key' },
  { icon: CloudOff, text: 'Works in the field, even without signal' },
];

const SHAKE: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-7px)' },
  { transform: 'translateX(6px)' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(3px)' },
  { transform: 'translateX(0)' },
];

/**
 * The sign-in / sign-up card: centred on phones, beside a short introduction on wide screens.
 * Bump `shake` after a failed attempt to give the card a short shake.
 */
export function AuthCard({
  title,
  description,
  children,
  footer,
  shake = 0,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  shake?: number;
}) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shake && card.current && !prefersReducedMotion()) card.current.animate(SHAKE, { duration: 420, easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)' });
  }, [shake]);
  return (
    <div className="mx-auto grid min-h-full w-full max-w-6xl items-center gap-12 px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-20">
      <div className="hidden lg:block">
        <p className="animate-intro text-[12.5px] font-semibold uppercase tracking-[0.16em] text-accent-ink">Philippine Tree GIS</p>
        <h2 className="mt-4 max-w-xl animate-intro text-[2.7rem] font-semibold leading-[1.07] tracking-tight text-ink [animation-delay:90ms]">
          Map, monitor and protect the trees of the Philippines.
        </h2>
        <ul className="mt-9 space-y-4">
          {FEATURES.map((f, i) => (
            <li key={f.text} className="flex animate-intro items-center gap-3.5" style={{ animationDelay: `${200 + i * 90}ms` }}>
              <span className="grid size-10 place-items-center rounded-xl bg-surface/75 text-accent-ink shadow-sm ring-1 ring-line backdrop-blur">
                <f.icon className="size-5" aria-hidden />
              </span>
              <span className="text-[15px] text-ink-2">{f.text}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mx-auto w-full max-w-[26rem] animate-intro [animation-delay:60ms]">
        <div
          ref={card}
          className="rounded-2xl border border-white/70 bg-surface/80 p-6 shadow-[0_30px_70px_-24px_rgb(8_40_24/0.45)] backdrop-blur-xl sm:p-8 dark:border-white/10 dark:bg-surface/75 dark:shadow-[0_30px_70px_-24px_rgb(0_0_0/0.7)]"
        >
          <h1 className="text-[1.55rem] font-semibold tracking-tight text-ink">{title}</h1>
          {description && <p className="mt-1 text-[14px] text-ink-2">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <p className="mt-5 text-center text-[14px] text-ink-2">{footer}</p>}
      </div>
    </div>
  );
}
