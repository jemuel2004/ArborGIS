/** Helpers for thematic map layers (canvas-rendered, so colours must be concrete values). */

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#2a78d6';
}

/** The 5-step ordinal ramp for the current theme (validated light / dark steps). */
export function sequentialRamp(): string[] {
  return [1, 2, 3, 4, 5].map((i) => cssVar(`--seq-${i}`));
}

/** Quantile class breaks (upper bounds) for up to 5 classes over positive values. */
export function quantileBreaks(values: number[], classes = 5): number[] {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const breaks: number[] = [];
  for (let i = 1; i <= classes; i++) {
    const v = sorted[Math.min(sorted.length - 1, Math.ceil((i / classes) * sorted.length) - 1)]!;
    if (breaks.at(-1) !== v) breaks.push(v);
  }
  return breaks;
}

/** Ramp step (0–4) for class `i` of `n`, spreading few classes across the full ramp. */
export const rampIndex = (i: number, n: number): number => (n <= 1 ? 4 : Math.round((i * 4) / (n - 1)));

export function classIndex(value: number, breaks: number[]): number {
  if (value <= 0) return -1;
  const i = breaks.findIndex((b) => value <= b);
  return i === -1 ? breaks.length - 1 : i;
}

/** Legend rows "1–3", "4–10"… for the breaks. */
export function breakLabels(breaks: number[]): string[] {
  return breaks.map((b, i) => {
    const lo = i === 0 ? 1 : Math.floor(breaks[i - 1]!) + 1;
    return lo >= b ? String(b) : `${lo}–${b}`;
  });
}
