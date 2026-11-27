import { useState } from 'react';
import { fmt, toDate } from '@/lib/format';
import { niceTicks } from './scale';
import { useWidth } from './useWidth';

/** Small time-scaled line with markers (≥ 8px, 2px surface ring) for a single measured variable. */
export function GrowthChart({
  points,
  unit,
  label,
  height = 160,
}: {
  points: { date: string; value: number }[];
  unit: string;
  label: string;
  height?: number;
}) {
  const [ref, width] = useWidth(320);
  const [active, setActive] = useState<number | null>(null);
  const data = [...points].sort((a, b) => toDate(a.date).getTime() - toDate(b.date).getTime());
  if (data.length === 0) return <p className="text-[13px] text-ink-3">No {label.toLowerCase()} measurements yet.</p>;
  const times = data.map((d) => toDate(d.date).getTime());
  const t0 = times[0]!;
  const t1 = times.at(-1)!;
  const span = Math.max(1, t1 - t0);
  const max = Math.max(...data.map((d) => d.value));
  const ticks = niceTicks(max * 1.1, 3);
  const top = ticks.at(-1)!;
  const m = { l: 36, r: 16, t: 12, b: 24 };
  const pw = Math.max(80, width - m.l - m.r);
  const ph = height - m.t - m.b;
  const x = (t: number) => m.l + (data.length === 1 ? pw / 2 : ((t - t0) / span) * pw);
  const y = (v: number) => m.t + ph - (v / top) * ph;
  return (
    <div ref={ref} className="relative">
      <svg width={Math.max(120, width)} height={height} role="img" aria-label={`${label} over time`} className="block overflow-visible">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + pw} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--chart-axis)' : 'var(--chart-grid)'} />
            <text x={m.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="tabular fill-ink-3 text-[10.5px]">
              {t}
            </text>
          </g>
        ))}
        <text x={m.l} y={height - 5} className="fill-ink-3 text-[10.5px]">
          {fmt.month(data[0]!.date)}
        </text>
        {data.length > 1 && (
          <text x={m.l + pw} y={height - 5} textAnchor="end" className="fill-ink-3 text-[10.5px]">
            {fmt.month(data.at(-1)!.date)}
          </text>
        )}
        <polyline
          points={data.map((d, i) => `${x(times[i]!)},${y(d.value)}`).join(' ')}
          fill="none"
          stroke="var(--series-1)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {data.map((d, i) => (
          <g key={i}>
            <circle
              cx={x(times[i]!)}
              cy={y(d.value)}
              r={active === i ? 5.5 : 4}
              fill="var(--series-1)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
            <circle
              cx={x(times[i]!)}
              cy={y(d.value)}
              r={12}
              fill="transparent"
              tabIndex={0}
              role="button"
              aria-label={`${fmt.date(d.date)}: ${d.value} ${unit}`}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className="cursor-default outline-none"
            />
          </g>
        ))}
      </svg>
      {active != null && data[active] && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[12px] shadow-md"
          style={{ left: Math.min(Math.max(x(times[active]!) - 50, 0), width - 110), top: Math.max(0, y(data[active].value) - 46) }}
        >
          <span className="tabular font-semibold text-ink">
            {data[active].value} {unit}
          </span>
          <span className="ml-1.5 text-ink-3">{fmt.date(data[active].date)}</span>
        </div>
      )}
    </div>
  );
}
