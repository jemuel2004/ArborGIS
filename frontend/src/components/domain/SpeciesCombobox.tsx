import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ShieldAlert, X } from 'lucide-react';
import type { SpeciesOption } from '@shared/types';
import { useSpeciesOptions } from '@/services/queries';
import { cn } from '@/components/ui/cn';
import { SpeciesMiniThumb } from './Thumbs';

const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Searchable species picker (WAI-ARIA combobox pattern). */
export function SpeciesCombobox({
  value,
  onChange,
  id,
  invalid,
  placeholder = 'Type a common or scientific name…',
  allowClear = true,
}: {
  value: number | null | undefined;
  onChange: (id: number | null, option?: SpeciesOption) => void;
  id?: string;
  invalid?: boolean;
  placeholder?: string;
  allowClear?: boolean;
}) {
  const { data: options = [] } = useSpeciesOptions();
  const auto = useId();
  const inputId = id ?? auto;
  const listId = `${inputId}-list`;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.id === value);

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    if (!q) return options;
    return options.filter((o) => norm(o.commonName).includes(q) || norm(o.scientificName).includes(q));
  }, [options, query]);

  const choose = (o: SpeciesOption) => {
    onChange(o.id, o);
    setQuery('');
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(filtered.length - 1, a + 1));
      listRef.current?.children[Math.min(filtered.length - 1, active + 1)]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
      listRef.current?.children[Math.max(0, active - 1)]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && open && filtered[active]) {
      e.preventDefault();
      choose(filtered[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  // The chosen species' photo sits inside the field, so people can check at a glance that they picked the right tree.
  const showChosen = !open && !!selected;
  return (
    <div className="relative">
      {showChosen && <SpeciesMiniThumb url={selected.thumbUrl} className="pointer-events-none absolute left-1.5 top-1/2 size-7 -translate-y-1/2 rounded" />}
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        value={open ? query : selected ? `${selected.commonName} — ${selected.scientificName}` : query}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'h-10 w-full rounded-md border border-line bg-surface pl-3 pr-16 text-[14px] text-ink shadow-xs placeholder:text-ink-3 hover:border-line-strong focus:border-accent focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)]',
          showChosen && 'pl-10',
          invalid && 'border-danger',
        )}
      />
      <div className="absolute inset-y-0 right-2 flex items-center gap-1">
        {allowClear && value != null && (
          <button
            type="button"
            aria-label="Clear species"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange(null)}
            className="grid size-7 place-items-center rounded text-ink-3 hover:bg-hover hover:text-ink pointer-coarse:size-8"
          >
            <X className="size-4" />
          </button>
        )}
        <ChevronDown className="size-4 text-ink-3" aria-hidden />
      </div>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg"
        >
          {filtered.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-3">No species match “{query}”.</li>}
          {filtered.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${o.id}`}
              role="option"
              aria-selected={o.id === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(o)}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-center justify-between gap-2 px-2 py-1.5 text-[14px]', i === active ? 'bg-hover' : '', o.id === value && 'font-medium')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <SpeciesMiniThumb url={o.thumbUrl} className="size-8" />
                <span className="min-w-0">
                  <span className="text-ink">{o.commonName}</span> <em className="text-[13px] text-ink-3">{o.scientificName}</em>
                </span>
              </span>
              {o.isThreatened && <ShieldAlert className="size-4 shrink-0 text-danger-ink" aria-label="Threatened" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
