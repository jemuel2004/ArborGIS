import { MONTHS, MONTH_NAMES } from '@shared/constants';
import { LegendItem } from './ChartFrame';
import { cn } from '@/components/ui/cn';

/** 12-month strip showing flowering (series 1) and fruiting (series 2) months, with letters as a second channel. */
export function PhenologyStrip({ flowering, fruiting, compact }: { flowering: number[]; fruiting: number[]; compact?: boolean }) {
  if (flowering.length === 0 && fruiting.length === 0) {
    return <p className="text-[13px] text-ink-3">No flowering or fruiting months recorded yet.</p>;
  }
  return (
    <div>
      <div className="grid grid-cols-12 gap-[2px]" role="table" aria-label="Flowering and fruiting calendar">
        <div className="contents" role="row">
          {MONTHS.map((m) => (
            <div key={m} role="columnheader" className={cn('text-center text-ink-3', compact ? 'text-[10px]' : 'text-[11px]')}>
              {compact ? m[0] : m}
            </div>
          ))}
        </div>
        {(
          [
            ['Flowering', flowering, 'var(--series-1)', 'F'],
            ['Fruiting', fruiting, 'var(--series-2)', 'Fr'],
          ] as const
        ).map(([label, months, color, letter]) => (
          <div key={label} className="contents" role="row">
            {MONTHS.map((_, i) => {
              const on = months.includes(i + 1);
              return (
                <div
                  key={i}
                  role="cell"
                  title={`${MONTH_NAMES[i]}: ${on ? label.toLowerCase() : `not ${label.toLowerCase()}`}`}
                  aria-label={`${MONTH_NAMES[i]} ${label}: ${on ? 'yes' : 'no'}`}
                  className={cn('grid place-items-center rounded-[4px] font-semibold', compact ? 'h-4 text-[9px]' : 'h-6 text-[10.5px]')}
                  style={on ? { background: color, color: '#ffffff' } : { background: 'var(--subtle)' }}
                >
                  {on && !compact ? letter : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!compact && (
        <div className="mt-2.5 flex gap-4">
          <LegendItem color="var(--series-1)" label="Flowering (F)" />
          <LegendItem color="var(--series-2)" label="Fruiting (Fr)" />
        </div>
      )}
    </div>
  );
}
