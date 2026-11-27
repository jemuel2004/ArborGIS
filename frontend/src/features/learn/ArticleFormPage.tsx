import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ARTICLE_CATEGORIES, ARTICLE_CATEGORY_LABELS, type ArticleCategory } from '@shared/constants';
import { articleInputSchema } from '@shared/schemas';
import type { ArticleDetail } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Page, PageHeader, Tabs } from '@/components/ui/Layout';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { PublishNotice } from '@/features/publishing/PublishControls';
import { useManage } from '@/hooks/auth';
import { apiFieldErrors, zodErrors } from '@/lib/forms';
import { api, errorMessage } from '@/services/api';
import { Markdown } from './Markdown';

const isCategory = (v: string | null): v is ArticleCategory => ARTICLE_CATEGORIES.includes(v as ArticleCategory);

/** Admin Panel: write or edit an article or announcement (saved as a draft; administrators can publish). */
export default function ArticleFormPage() {
  const { slug } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['article', slug],
    queryFn: async () => (await api.get<{ article: ArticleDetail }>(`/api/articles/${encodeURIComponent(slug!)}`)).article,
    enabled: !!slug,
  });
  if (slug && isLoading) return <LoadingPage />;
  if (slug && (error || !data)) return <Page><ErrorState error={error} onRetry={() => void refetch()} /></Page>;
  return <ArticleForm key={data?.id ?? 'new'} article={data} />;
}

function ArticleForm({ article }: { article?: ArticleDetail }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const { canPublish } = useManage();
  const initialCategory = params.get('category');
  const [title, setTitle] = useState(article?.title ?? '');
  const [summary, setSummary] = useState(article?.summary ?? '');
  const [body, setBody] = useState(article?.body ?? '');
  const [category, setCategory] = useState<ArticleCategory>(article?.category ?? (isCategory(initialCategory) ? initialCategory : 'guide'));
  const [view, setView] = useState<'write' | 'preview'>('write');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const published = article?.status === 'published';

  const save = useMutation({
    mutationFn: async ({ input, publish }: { input: unknown; publish: boolean }) => {
      const saved = article
        ? await api.put<{ slug: string; id: number }>(`/api/articles/${article.id}`, input)
        : await api.post<{ slug: string; id: number }>('/api/articles', input);
      if (publish) await api.patch(`/api/articles/${saved.id}/status`, { status: 'published' });
      return { ...saved, publish };
    },
    onSuccess: async ({ publish, id }) => {
      await qc.invalidateQueries({ predicate: (q) => ['articles', 'article', 'admin-articles', 'admin-summary'].includes(String(q.queryKey[0])) });
      toast.success(
        publish ? 'Published – it is now on the public site.' : published ? 'Changes saved and live on the public site.' : canPublish ? 'Draft saved.' : 'Draft saved. An administrator will review and publish it.',
      );
      void navigate('/admin/articles', { state: { highlight: id } });
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      toast.error(errorMessage(err));
    },
  });
  const submit = (publish: boolean) => {
    const input = { title, summary, body, category };
    const parsed = articleInputSchema.safeParse(input);
    if (!parsed.success) return setErrors(zodErrors(parsed.error));
    save.mutate({ input, publish });
  };
  const noun = category === 'announcement' ? 'announcement' : 'article';

  return (
    <Page>
      <PageHeader back={{ to: '/admin/articles', label: 'Articles & announcements' }} title={article ? `Edit ${noun}` : `New ${noun}`} />
      {article && <PublishNotice type="articles" id={article.id} title={article.title} status={article.status} />}
      <div className="space-y-6">
        <Card>
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
              <Field label="Title" htmlFor="art-title" required error={errors.title}>
                <Input id="art-title" value={title} invalid={!!errors.title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
              </Field>
              <Field label="Category" htmlFor="art-cat" hint={category === 'announcement' ? 'Shown on the public home page' : undefined}>
                <Select id="art-cat" value={category} onChange={(e) => setCategory(e.target.value as ArticleCategory)}>
                  {ARTICLE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {ARTICLE_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Summary" htmlFor="art-sum" required error={errors.summary} hint="One or two sentences shown in lists and on the home page">
              <Textarea id="art-sum" rows={2} value={summary} invalid={!!errors.summary} onChange={(e) => setSummary(e.target.value)} maxLength={400} />
            </Field>
          </div>
        </Card>
        <Card padded={false}>
          <Tabs
            label="Editor"
            className="px-4 pt-1"
            value={view}
            onChange={setView}
            tabs={[
              { value: 'write', label: 'Write' },
              { value: 'preview', label: 'Preview' },
            ]}
          />
          <div className="p-5">
            {view === 'write' ? (
              <Field label="Body" htmlFor="art-body" required error={errors.body} hint="Markdown: ## headings, **bold**, - lists, [links](https://…)">
                <Textarea id="art-body" rows={18} className="font-mono text-[13.5px]" value={body} invalid={!!errors.body} onChange={(e) => setBody(e.target.value)} />
              </Field>
            ) : body.trim() ? (
              <Markdown source={body} />
            ) : (
              <p className="text-[14px] text-ink-3">Nothing to preview yet.</p>
            )}
          </div>
        </Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-ink-3">
            {published
              ? 'This item is published – saving updates the public site right away.'
              : canPublish
                ? 'Save as a draft, or publish it now.'
                : 'Your work is saved as a draft. An administrator publishes it.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void navigate('/admin/articles')}>Cancel</Button>
            {published ? (
              <Button variant="primary" loading={save.isPending} onClick={() => submit(false)}>
                Save changes
              </Button>
            ) : (
              <>
                <Button variant={canPublish ? 'secondary' : 'primary'} loading={save.isPending && !save.variables?.publish} onClick={() => submit(false)}>
                  Save draft
                </Button>
                {canPublish && (
                  <Button variant="primary" loading={save.isPending && !!save.variables?.publish} onClick={() => submit(true)}>
                    Save and publish
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}
