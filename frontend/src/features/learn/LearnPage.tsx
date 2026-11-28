import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { ARTICLE_CATEGORIES, ARTICLE_CATEGORY_LABELS, type ArticleCategory } from '@shared/constants';
import type { ArticleSummary } from '@shared/types';
import { SearchInput } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { Reveal } from '@/components/ui/Reveal';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { useDebounced } from '@/hooks';
import { api } from '@/services/api';
import { ArticleCard, FeaturedArticle } from './ArticleCover';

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
  const items = data?.items ?? [];
  const featured = category === 'all' && !debounced && items.length > 1 ? items[0] : undefined;
  const rest = featured ? items.slice(1) : items;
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
        <>
          {/* Browsing everything: the newest story leads, large. */}
          {featured && (
            <Reveal className="mb-4">
              <FeaturedArticle article={featured} />
            </Reveal>
          )}
          {rest.length > 0 && (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {rest.map((a, i) => (
                <Reveal as="li" key={a.id} delay={(i % 3) * 80} className="h-full">
                  <ArticleCard article={a} heading="h2" />
                </Reveal>
              ))}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}
