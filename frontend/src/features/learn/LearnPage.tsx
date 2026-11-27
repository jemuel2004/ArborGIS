import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpen, Clock } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { ARTICLE_CATEGORIES, ARTICLE_CATEGORY_LABELS, type ArticleCategory } from '@shared/constants';
import type { ArticleSummary } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';

const isCategory = (v: string | null): v is ArticleCategory => ARTICLE_CATEGORIES.includes(v as ArticleCategory);

/** Public Portal → News & guides: published announcements, news, field guides and conservation articles. */
export default function LearnPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('category');
  const category: ArticleCategory | 'all' = isCategory(raw) ? raw : 'all';
  const [q, setQ] = useState('');
  const debounced = useDebounced(q, 300);
  const query = { category: category === 'all' ? undefined : category, q: debounced || undefined };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['articles', query],
    queryFn: () => api.get<{ items: ArticleSummary[] }>('/api/articles', query),
    placeholderData: keepPreviousData,
  });
  return (
    <Page wide>
      <PageHeader title="News & guides" description="Announcements, field guides, laws that protect trees, species spotlights and conservation know-how." />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <Tabs<ArticleCategory | 'all'>
          label="Categories"
          className="border-b-0"
          value={category}
          onChange={(c) => setParams(c === 'all' ? {} : { category: c }, { replace: true })}
          tabs={[{ value: 'all', label: 'All' }, ...ARTICLE_CATEGORIES.map((c) => ({ value: c, label: ARTICLE_CATEGORY_LABELS[c] }))]}
        />
        <SearchInput value={q} onChange={setQ} placeholder="Search articles" label="Search articles" className="sm:w-72" />
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-44" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState icon={<BookOpen />} title="Nothing published here yet" description="Try another category or search." />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.items.map((a, i) => (
            <Reveal as="li" key={a.id} delay={(i % 3) * 80} className="h-full">
              <Link
                to={`/news/${a.slug}`}
                className="flex h-full flex-col rounded-xl border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-line-strong hover:shadow-md"
              >
                <div className="mb-2 flex flex-wrap gap-1.5">
                  <Badge tone={a.category === 'announcement' ? 'info' : 'accent'}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge>
                </div>
                <h2 className="text-[16px] font-semibold leading-snug text-ink">{a.title}</h2>
                <p className="mt-1.5 line-clamp-3 text-[14px] text-ink-2">{a.summary}</p>
                <p className="mt-auto flex items-center gap-1.5 pt-4 text-[12.5px] text-ink-3">
                  <Clock className="size-3.5" aria-hidden /> {a.readingMinutes} min read · {fmt.date(a.publishedAt ?? a.updatedAt)}
                </p>
              </Link>
            </Reveal>
          ))}
        </ul>
      )}
    </Page>
  );
}
