import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ARTICLE_CATEGORY_LABELS } from '@shared/constants';
import type { ArticleDetail } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { Page, PageHeader } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { fmt } from '@/lib/format';
import { api } from '@/services/api';
import { ArticleFigure } from './ArticleCover';
import { Markdown } from './Markdown';

/** A published article or announcement. Editors previewing a draft see its status; editing happens in the Admin Panel. */
export default function ArticlePage() {
  const slug = useParams().slug ?? '';
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['article', slug],
    queryFn: async () => (await api.get<{ article: ArticleDetail }>(`/api/articles/${encodeURIComponent(slug)}`)).article,
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  const a = data;
  return (
    <Page>
      <article className="mx-auto max-w-3xl">
        <PublishNotice type="articles" id={a.id} title={a.title} status={a.status} adminHref={`/admin/articles/${a.slug}/edit`} />
        <PageHeader
          back={{ to: '/news', label: 'News & guides' }}
          documentTitle={a.title}
          eyebrow={<Badge tone={a.category === 'announcement' ? 'info' : 'accent'}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge>}
          title={a.title}
          description={
            <span className="text-ink-3">
              {a.author?.fullName ?? 'ArborGIS'} · {fmt.date(a.publishedAt ?? a.updatedAt)} · {a.readingMinutes} min read
            </span>
          }
        />
        {a.cover && <ArticleFigure cover={a.cover} />}
        <p className="mb-6 border-l-[3px] border-accent-line pl-4 text-[16px] leading-relaxed text-ink-2">{a.summary}</p>
        <Markdown source={a.body} />
      </article>
    </Page>
  );
}
