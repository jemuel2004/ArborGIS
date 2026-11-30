import { useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/components/ui/cn';
import { useArea } from '@/lib/area';

const TREE_CODE = /^arb-?\d{1,6}$/i;

/** Header search: species by name, or a tree by its tag code (ARB-000123). Stays inside the current area. */
export function QuickSearch({ className, onDone }: { className?: string; onDone?: () => void }) {
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const admin = useArea() === 'admin';
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const value = q.trim();
    if (!value) return;
    if (TREE_CODE.test(value)) {
      const code = `ARB-${value.replace(/\D/g, '').padStart(6, '0')}`;
      void navigate(admin ? `/admin/trees?q=${code}` : `/t/${code}`);
    } else {
      void navigate(`${admin ? '/admin/species' : '/species'}?q=${encodeURIComponent(value)}`);
    }
    setQ('');
    onDone?.();
  };
  return (
    <form role="search" onSubmit={onSubmit} className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      <input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={admin ? 'Find species or tree code' : 'Search species or tree code'}
        aria-label="Search species or tree code"
        className="h-9 w-full rounded-md border border-line bg-subtle pl-9 pr-3 text-[13.5px] text-ink placeholder:text-ink-3 transition-[border-color,box-shadow,background-color] focus:border-accent focus:bg-surface focus:outline-none focus:ring-3 focus:ring-[color:var(--ring)] pointer-coarse:h-10"
      />
    </form>
  );
}
