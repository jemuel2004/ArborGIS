import { useAuth } from '@/hooks/auth';
import { useTheme } from '@/lib/theme';
import { breakLabels, rampIndex, sequentialRamp } from './overlays';

/** The same tree symbol as on the map markers (components/map/treeMarkers.ts). */
function TreeGlyph({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden style={{ width: size, height: size }}>
      <g fill="currentColor">
        <circle cx="12" cy="7.6" r="5" />
        <circle cx="7.6" cy="11.6" r="4.4" />
        <circle cx="16.4" cy="11.6" r="4.4" />
        <rect x="10.8" y="12" width="2.4" height="9.6" rx="1.2" />
      </g>
    </svg>
  );
}

const MARKERS: { label: string; hint?: string; kind: 0 | 1 | 2; state?: string; photo?: boolean; signedIn?: boolean }[] = [
  { label: 'A tree', hint: 'The photo shows its species, so you can recognise it.', kind: 0, photo: true },
  { label: 'Threatened species', hint: 'Red ring.', kind: 1, photo: true },
  { label: 'Not identified yet', kind: 2 },
  { label: 'Waiting for review', hint: 'Dashed ring.', kind: 0, state: 'is-pending', photo: true },
  { label: 'Location hidden to protect the species', kind: 0, state: 'is-masked', photo: true },
  { label: 'Dead, fallen or removed', kind: 0, state: 'is-inactive', photo: true },
  // Visitors never see these; staff, recorders and adopters do.
  { label: 'Unpublished', hint: 'Taken off the public map by an administrator. Faded, dotted ring.', kind: 0, state: 'is-unpublished', photo: true, signedIn: true },
];

/** `samplePhoto`: a species thumbnail to show what the photo markers look like. */
export function MapLegend({ thematic, samplePhoto }: { thematic?: { title: string; breaks: number[] } | null; samplePhoto?: string }) {
  useTheme(); // re-render the ramp when the theme changes
  const { user } = useAuth();
  const ramp = sequentialRamp();
  return (
    <div className="space-y-4 text-[13px]">
      <ul className="space-y-2.5">
        {MARKERS.filter((m) => !m.signedIn || user).map((m) => {
          const photo = m.photo ? samplePhoto : undefined;
          return (
            <li key={m.label} className="flex items-center gap-3 text-ink-2">
              <span className="grid w-[30px] shrink-0 place-items-center">
                <span
                  aria-hidden
                  className={`tree-marker ${photo ? 'has-photo' : ''} ${m.state ?? ''}`}
                  data-kind={m.kind}
                  style={photo ? { width: 24, height: 24 } : { width: 22, height: 22 }}
                >
                  <TreeGlyph size={13} />
                  {photo && <img src={photo} alt="" />}
                </span>
              </span>
              <span>
                {m.label}
                {m.hint && <span className="block text-[12px] text-ink-3">{m.hint}</span>}
              </span>
            </li>
          );
        })}
        <li className="flex items-center gap-3 text-ink-2">
          <span className="grid w-[30px] shrink-0 place-items-center">
            <span aria-hidden className="tree-cluster" style={{ width: 22, height: 22, fontSize: 11 }}>
              3<span className="threat-badge" style={{ width: 9, height: 9 }} />
            </span>
          </span>
          <span>
            A group of trees – tap it to list them
            <span className="block text-[12px] text-ink-3">A red dot means the group includes a threatened species.</span>
          </span>
        </li>
      </ul>
      {thematic && thematic.breaks.length > 0 && (
        <div>
          <p className="mb-1.5 font-medium text-ink">{thematic.title}</p>
          <ul className="space-y-1">
            {breakLabels(thematic.breaks).map((label, i) => (
              <li key={label} className="flex items-center gap-2 text-ink-2">
                <span aria-hidden className="h-3 w-5 rounded-[3px]" style={{ background: ramp[rampIndex(i, thematic.breaks.length)] }} />
                <span className="tabular">{label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
