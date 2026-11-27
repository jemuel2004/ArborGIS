import { useId, type CSSProperties } from 'react';
import { cn } from '@/components/ui/cn';

/**
 * The tree on the home page: its crown sways in the breeze, and leaves come loose, drift down in a swinging fall,
 * settle on the ground and fade – over and over. Pure SVG and CSS (styles/index.css, "Hero tree"); colours follow
 * the light and dark themes, and people who prefer less motion see the tree standing still.
 */

/** Crown blobs: [cx, cy, r, shade 1 (deep) … 4 (light)]. Drawn back to front. */
const CROWN: [number, number, number, 1 | 2 | 3 | 4][] = [
  [110, 186, 58, 1],
  [250, 184, 60, 1],
  [180, 132, 76, 1],
  [140, 232, 48, 1],
  [226, 232, 50, 1],
  [88, 160, 42, 2],
  [272, 156, 44, 2],
  [180, 196, 62, 2],
  [130, 114, 46, 2],
  [234, 110, 46, 2],
  [182, 102, 32, 2],
  [150, 92, 38, 3],
  [206, 82, 34, 3],
  [108, 142, 28, 3],
  [258, 128, 26, 3],
  [196, 158, 24, 3],
  [162, 72, 20, 4],
  [120, 112, 14, 4],
  [216, 64, 16, 4],
];

/** Leaves at the edge of the crown that flutter in the breeze. */
const FLUTTER: { x: number; y: number; rotate: number; shade: 3 | 4; delay: number }[] = [
  { x: 56, y: 170, rotate: -60, shade: 3, delay: 0 },
  { x: 312, y: 150, rotate: 55, shade: 3, delay: 1.2 },
  { x: 138, y: 58, rotate: -20, shade: 4, delay: 0.6 },
  { x: 236, y: 60, rotate: 30, shade: 4, delay: 2 },
  { x: 92, y: 238, rotate: -120, shade: 3, delay: 1.6 },
  { x: 272, y: 228, rotate: 120, shade: 3, delay: 0.3 },
];

const GROUND = 382;

/** Falling leaves: where each comes loose, how far it swings, how long it takes and when it starts. */
const FALLING: { x: number; y: number; drift: number; duration: number; delay: number; tone: string }[] = [
  { x: 96, y: 196, drift: 22, duration: 9.5, delay: -1, tone: 'var(--tree-autumn-1)' },
  { x: 262, y: 188, drift: -26, duration: 10.5, delay: 1.5, tone: 'var(--tree-leaf-3)' },
  { x: 146, y: 232, drift: 18, duration: 8.5, delay: 3.8, tone: 'var(--tree-autumn-2)' },
  { x: 232, y: 240, drift: -16, duration: 9, delay: -4.2, tone: 'var(--tree-leaf-2)' },
  { x: 184, y: 236, drift: 24, duration: 10, delay: 6.2, tone: 'var(--tree-autumn-3)' },
  { x: 120, y: 160, drift: -20, duration: 11.5, delay: 8, tone: 'var(--tree-leaf-3)' },
  { x: 290, y: 162, drift: 20, duration: 12, delay: -7, tone: 'var(--tree-autumn-1)' },
  { x: 70, y: 176, drift: 14, duration: 10.8, delay: 10, tone: 'var(--tree-leaf-2)' },
  { x: 206, y: 222, drift: -22, duration: 9.8, delay: 12.5, tone: 'var(--tree-autumn-2)' },
  { x: 250, y: 214, drift: 18, duration: 11, delay: -9.5, tone: 'var(--tree-autumn-3)' },
];

/** Leaves that have already fallen. */
const RESTING: { x: number; rotate: number; tone: string }[] = [
  { x: 118, rotate: 78, tone: 'var(--tree-autumn-1)' },
  { x: 142, rotate: -96, tone: 'var(--tree-leaf-3)' },
  { x: 226, rotate: 104, tone: 'var(--tree-autumn-2)' },
  { x: 248, rotate: -82, tone: 'var(--tree-autumn-3)' },
  { x: 92, rotate: 92, tone: 'var(--tree-leaf-2)' },
];

/** A leaf centred on 0,0, pointing down: blade and midrib. */
function Leaf({ fill, className, style }: { fill: string; className?: string; style?: CSSProperties }) {
  return (
    <g className={className} style={style}>
      <path d="M0 -7.5 C5.5 -5.5 7 1 0 8.5 C-7 1 -5.5 -5.5 0 -7.5 Z" style={{ fill }} />
      <path d="M0 -6 L0 7.5" style={{ stroke: 'var(--tree-vein)' }} strokeWidth="0.8" strokeLinecap="round" />
    </g>
  );
}

export function HeroTree({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  const glow = `${id}-glow`;
  const crownShape = `${id}-crown`;
  return (
    <div className={cn('hero-tree', className)} aria-hidden>
      <svg viewBox="0 0 360 400" className="block h-auto w-full overflow-visible" focusable="false">
        <defs>
          <radialGradient id={glow} cx="38%" cy="28%" r="70%">
            <stop offset="0%" style={{ stopColor: 'var(--tree-glow)', stopOpacity: 'var(--tree-glow-opacity)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--tree-glow)', stopOpacity: 0 }} />
          </radialGradient>
          {/* The highlight lights the leaves only – no halo around the crown. */}
          <clipPath id={crownShape}>
            {CROWN.map(([cx, cy, r]) => (
              <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />
            ))}
          </clipPath>
        </defs>

        {/* Ground: shadow, a line of soil and tufts of grass */}
        <ellipse cx="182" cy={GROUND + 2} rx="128" ry="9" style={{ fill: 'var(--tree-shadow)' }} />
        <path d={`M24 ${GROUND + 2} Q180 ${GROUND - 5} 336 ${GROUND + 2}`} fill="none" style={{ stroke: 'var(--tree-grass)' }} strokeWidth="2" strokeLinecap="round" opacity="0.55" />
        {[64, 96, 268, 300, 168].map((x) => (
          <path
            key={x}
            d={`M${x} ${GROUND} l-3.5 -9 M${x} ${GROUND} l0.5 -12 M${x} ${GROUND} l4.5 -8`}
            style={{ stroke: 'var(--tree-grass)' }}
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
        ))}
        {RESTING.map((l) => (
          <g key={l.x} transform={`translate(${l.x} ${GROUND - 4}) rotate(${l.rotate}) scale(0.95)`}>
            <Leaf fill={l.tone} />
          </g>
        ))}

        {/* The tree – trunk and crown sway together from the roots */}
        <g className="hero-tree__sway">
          <path
            d="M154 386 C163 352 166 320 167 294 C168 272 160 254 143 238 L153 230 C166 243 175 257 179 270 C183 255 194 239 213 223 L222 231 C204 246 193 264 193 292 C193 320 197 352 208 386 Z"
            style={{ fill: 'var(--tree-bark)' }}
          />
          <path d="M175 380 C176 340 176 310 177 286" fill="none" style={{ stroke: 'var(--tree-bark-light)' }} strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
          <path d="M154 386 C159 379 167 377 174 380 M208 386 C202 379 193 377 186 381" fill="none" style={{ stroke: 'var(--tree-bark-dark)' }} strokeWidth="2" strokeLinecap="round" />

          <g className="hero-tree__crown">
            {CROWN.map(([cx, cy, r, shade]) => (
              <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} style={{ fill: `var(--tree-leaf-${shade})` }} />
            ))}
            <circle cx="180" cy="160" r="150" fill={`url(#${glow})`} clipPath={`url(#${crownShape})`} />
            {FLUTTER.map((f) => (
              <g key={`${f.x}-${f.y}`} transform={`translate(${f.x} ${f.y}) rotate(${f.rotate})`}>
                <Leaf fill={`var(--tree-leaf-${f.shade})`} className="hero-tree__flutter" style={{ animationDelay: `${f.delay}s` }} />
              </g>
            ))}
          </g>
        </g>

        {/* Leaves coming loose and falling to the ground */}
        {FALLING.map((l) => (
          <g key={`${l.x}-${l.y}`} transform={`translate(${l.x} ${l.y})`}>
            <Leaf
              fill={l.tone}
              className="hero-tree__leaf"
              style={
                {
                  // Lying flat, a leaf's centre rests a few units above the ground line.
                  '--fall': `${GROUND - 5 - l.y}px`,
                  '--drift': `${l.drift}px`,
                  animationDuration: `${l.duration}s`,
                  animationDelay: `${l.delay}s`,
                } as CSSProperties
              }
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
