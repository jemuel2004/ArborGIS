import { Check, Circle, Pentagon, Ruler, Trash2, Undo2 } from 'lucide-react';
import { formatArea } from '@shared/geo';
import type { AreaAnalysis } from '@shared/types';
import { BarList } from '@/components/charts/BarList';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { fmt } from '@/lib/format';
import type { DrawMode } from './drawTools';

export function AnalysisPanel({
  mode,
  onMode,
  summary,
  canFinish,
  canAnalyze,
  onUndo,
  onFinish,
  onAnalyze,
  onClear,
  radius,
  onRadius,
  analyzing,
  result,
}: {
  mode: DrawMode | null;
  onMode: (m: DrawMode) => void;
  summary: string;
  canFinish: boolean;
  canAnalyze: boolean;
  onUndo: () => void;
  onFinish: () => void;
  onAnalyze: () => void;
  onClear: () => void;
  radius: number;
  onRadius: (m: number) => void;
  analyzing: boolean;
  result: AreaAnalysis | null;
}) {
  const tools: { id: DrawMode; label: string; icon: React.ReactNode; hint: string }[] = [
    { id: 'polygon', label: 'Draw area', icon: <Pentagon />, hint: 'Analyse trees inside a shape' },
    { id: 'circle', label: 'Radius', icon: <Circle />, hint: 'Trees within a distance' },
    { id: 'measure', label: 'Measure', icon: <Ruler />, hint: 'Distance and area' },
  ];
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Spatial tool" className="grid grid-cols-3 gap-2">
        {tools.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={mode === t.id}
            title={t.hint}
            onClick={() => onMode(t.id)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-[12.5px] font-medium transition-colors [&_svg]:size-5',
              mode === t.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line text-ink-2 hover:bg-hover hover:text-ink',
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {mode && (
        <div className="rounded-lg border border-line bg-subtle p-3">
          <p className="text-[13px] text-ink" aria-live="polite">
            {summary}
          </p>
          {mode === 'circle' && (
            <label className="mt-3 block text-[12.5px] text-ink-2">
              Radius: <span className="tabular font-semibold text-ink">{radius >= 1000 ? `${radius / 1000} km` : `${radius} m`}</span>
              <input
                type="range"
                min={50}
                max={10_000}
                step={50}
                value={radius}
                onChange={(e) => onRadius(Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--accent)]"
              />
            </label>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {mode !== 'circle' && (
              <Button size="sm" icon={<Undo2 />} onClick={onUndo}>
                Undo
              </Button>
            )}
            {mode === 'polygon' && (
              <Button size="sm" icon={<Check />} onClick={onFinish} disabled={!canFinish}>
                Finish shape
              </Button>
            )}
            {mode !== 'measure' && (
              <Button size="sm" variant="primary" onClick={onAnalyze} disabled={!canAnalyze} loading={analyzing}>
                Analyse
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={<Trash2 />} onClick={onClear}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-4" aria-live="polite">
          <div className="grid grid-cols-2 gap-2.5">
            {[
              ['Area', formatArea(result.areaM2)],
              ['Living trees', fmt.number(result.alive)],
              ['Species richness', fmt.number(result.diversity.richness)],
              ['Threatened trees', fmt.number(result.threatenedTrees)],
              ['Shannon H′', result.diversity.shannon.toFixed(2)],
              ['Simpson (1−D)', result.diversity.simpson.toFixed(2)],
              ['Evenness J′', result.diversity.evenness?.toFixed(2) ?? '–'],
              ['CO₂ stored', fmt.mass(result.carbon.co2eKg)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md bg-subtle p-2.5">
                <div className="text-[11.5px] text-ink-3">{label}</div>
                <div className="tabular text-[15px] font-semibold text-ink">{value}</div>
              </div>
            ))}
          </div>
          {result.topSpecies.length > 0 && (
            <div>
              <h4 className="mb-2 text-[13px] font-semibold text-ink">Most common species</h4>
              <BarList
                ariaLabel="Most common species in the area"
                items={result.topSpecies.slice(0, 6).map((s) => ({ key: s.species.id, label: s.species.commonName, value: s.count, href: `/species/${s.species.id}` }))}
              />
            </div>
          )}
          <p className="text-[12px] text-ink-3">
            {result.unidentified > 0 && `${fmt.plural(result.unidentified, 'unidentified tree')} not included in diversity. `}
            Carbon from {fmt.plural(result.carbon.treesMeasured, 'measured tree')}.
          </p>
        </div>
      )}
    </div>
  );
}
