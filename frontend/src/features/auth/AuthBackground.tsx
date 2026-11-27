import { cn } from '@/components/ui/cn';
import { CONTOURS, PINS } from './contours';

/** Just the drifting contour lines – a quiet brand texture for hero sections. */
export function ContourLines({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      className={cn('pointer-events-none animate-drift text-[#1c7a4e] dark:text-[#5fd59b]', className)}
    >
      {CONTOURS.map((c, i) => (
        <path key={i} d={c.d} stroke="currentColor" strokeOpacity={c.major ? 0.22 : 0.1} strokeWidth={c.major ? 1.4 : 0.9} />
      ))}
    </svg>
  );
}

/**
 * Background of the sign-in and registration screens: a soft forest gradient with a slowly drifting
 * topographic map (contour lines, map grid and pulsing tree pins). Decorative only.
 */
export function AuthBackground() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-[linear-gradient(155deg,#f2f8f3_0%,#e6f1ea_48%,#d9ebe1_100%)] dark:bg-[linear-gradient(155deg,#060f0a_0%,#0a1912_52%,#0e2419_100%)]" />
      <div className="absolute -left-48 -top-56 size-[46rem] rounded-full bg-[radial-gradient(closest-side,rgb(34_160_104/0.3),transparent)] dark:bg-[radial-gradient(closest-side,rgb(52_199_128/0.2),transparent)]" />
      <div className="absolute -bottom-64 -right-40 size-[52rem] rounded-full bg-[radial-gradient(closest-side,rgb(42_140_190/0.16),transparent)] dark:bg-[radial-gradient(closest-side,rgb(42_140_190/0.12),transparent)]" />
      <ContourLines className="absolute -inset-[6%] h-[112%] w-[112%]" />
      <div className="absolute inset-0 [background-image:linear-gradient(to_right,rgb(22_90_58/0.07)_1px,transparent_1px),linear-gradient(to_bottom,rgb(22_90_58/0.07)_1px,transparent_1px)] [background-size:72px_72px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_45%,black,transparent)] dark:[background-image:linear-gradient(to_right,rgb(140_230_180/0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgb(140_230_180/0.06)_1px,transparent_1px)]" />
      {PINS.map((p) => (
        <span key={`${p.left}-${p.top}`} className="absolute" style={{ left: p.left, top: p.top }}>
          <span className="absolute -inset-3 animate-pulse-ring rounded-full bg-accent/35" style={{ animationDelay: `${p.delay}ms` }} />
          <span className="relative block size-2.5 rounded-full bg-accent shadow-[0_0_0_4px_rgb(24_121_78/0.18)]" />
        </span>
      ))}
    </div>
  );
}
