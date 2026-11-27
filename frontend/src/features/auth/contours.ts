/**
 * Procedural topographic contour lines for the sign-in background: smooth, nested rings around a few "hills",
 * generated once with a fixed seed (same picture every time, no image files to download).
 */

type Point = [number, number];

/** Small deterministic random number generator (mulberry32). */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Closed Catmull-Rom spline through the points, as an SVG path of cubic Béziers. */
function smoothPath(points: Point[]): string {
  const n = points.length;
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(points[0]![0])},${f(points[0]![1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
  }
  return `${d}Z`;
}

interface Hill {
  x: number;
  y: number;
  radius: number;
  rings: number;
}

// Positions in a 1600 × 1000 view box.
const HILLS: Hill[] = [
  { x: 250, y: 210, radius: 360, rings: 9 },
  { x: 1360, y: 150, radius: 320, rings: 8 },
  { x: 1200, y: 830, radius: 420, rings: 10 },
  { x: 170, y: 900, radius: 290, rings: 7 },
  { x: 780, y: 500, radius: 200, rings: 5 },
];

export interface ContourLine {
  d: string;
  /** Every fourth line is an "index contour", drawn a little stronger like on a printed topographic map. */
  major: boolean;
}

function buildContours(): ContourLine[] {
  const rand = random(20260517);
  const lines: ContourLine[] = [];
  for (const hill of HILLS) {
    // One shape per hill, so its rings nest like real contours; outer rings get a little more irregular.
    const harmonics = [2, 3, 4, 5, 7].map((k) => ({ k, a: (0.35 + rand() * 0.65) / k, phase: rand() * Math.PI * 2 }));
    for (let ring = 1; ring <= hill.rings; ring++) {
      const r = (hill.radius * ring) / hill.rings;
      const wobble = 0.1 + 0.16 * (ring / hill.rings);
      const jitter = harmonics.map((h) => h.phase + (rand() - 0.5) * 0.35);
      const points: Point[] = [];
      const n = 56;
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        let rr = r;
        harmonics.forEach((h, j) => {
          rr += r * wobble * h.a * Math.sin(h.k * t + jitter[j]!);
        });
        points.push([hill.x + rr * Math.cos(t), hill.y + rr * Math.sin(t) * 0.78]);
      }
      lines.push({ d: smoothPath(points), major: ring % 4 === 0 });
    }
  }
  return lines;
}

export const CONTOURS: ContourLine[] = buildContours();

/** Map pins with a soft pulse (percent positions). */
export const PINS: { left: string; top: string; delay: number }[] = [
  { left: '16%', top: '28%', delay: 0 },
  { left: '82%', top: '18%', delay: 700 },
  { left: '72%', top: '74%', delay: 1400 },
  { left: '30%', top: '82%', delay: 2100 },
  { left: '52%', top: '46%', delay: 1000 },
];
