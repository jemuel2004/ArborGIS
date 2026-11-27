import { Router } from 'express';
import { z } from 'zod';
import { ARTICLE_CATEGORIES, type PublishStatus } from '../../../shared/constants.js';
import { canPublish } from '../../../shared/permissions.js';
import { articleInputSchema, contentStatusParam, idParam, qp } from '../../../shared/schemas.js';
import type { ArticleDetail, ArticleSummary } from '../../../shared/types.js';
import { maybeOne, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../services/audit.js';
import { assertEditable, canView, statusFilter, statusHandler } from '../services/publishing.js';
import { Params } from '../services/tree-queries.js';
import { currentUser, forbidden, likePattern, notFound, requirePermission } from '../utils/http.js';

export const articlesRouter = Router();

const ARTICLE_COLUMNS = `
  a.id, a.slug, a.title, a.summary, a.category, a.status, a.published_at AS "publishedAt",
  a.updated_at AS "updatedAt",
  CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'fullName', u.full_name) END AS author,
  greatest(1, ceil(coalesce(array_length(regexp_split_to_array(trim(a.body), '\\s+'), 1), 0) / 200.0))::int AS "readingMinutes"`;
const ARTICLE_FROM = 'FROM articles a LEFT JOIN users u ON u.id = a.author_id';

/** Published articles and announcements for everyone; staff who edit articles may list drafts with `?status=`. */
articlesRouter.get('/', async (req, res) => {
  const q = z
    .object({
      category: qp(z.enum(ARTICLE_CATEGORIES).optional()),
      q: qp(z.string().trim().max(80).optional()),
      status: contentStatusParam,
      limit: qp(z.coerce.number().int().min(1).max(200).default(200)),
    })
    .parse(req.query);
  const p = new Params();
  const where: string[] = [statusFilter('a.status', 'articles', req.user, q.status, p)];
  if (q.category) where.push(`a.category = ${p.add(q.category)}`);
  if (q.q) {
    const like = p.add(likePattern(q.q));
    where.push(`(a.title ILIKE ${like} OR a.summary ILIKE ${like} OR a.body ILIKE ${like})`);
  }
  const items = await query<ArticleSummary>(
    `SELECT ${ARTICLE_COLUMNS} ${ARTICLE_FROM} WHERE ${where.join(' AND ')}
      ORDER BY (a.status = 'published') DESC, coalesce(a.published_at, a.updated_at) DESC LIMIT ${p.add(q.limit)}`,
    p.values,
  );
  res.json({ items });
});

articlesRouter.get('/:slug', async (req, res) => {
  const slug = z.string().max(140).parse(req.params.slug);
  const article = await maybeOne<ArticleDetail>(`SELECT ${ARTICLE_COLUMNS}, a.body ${ARTICLE_FROM} WHERE a.slug = $1`, [slug]);
  if (!article || !canView(article.status, 'articles', req.user)) throw notFound('Article');
  res.json({ article });
});

function slugify(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'article'
  );
}

async function uniqueSlug(db: Db, title: string, excludeId?: number): Promise<string> {
  const base = slugify(title);
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const taken = await maybeOne('SELECT 1 FROM articles WHERE slug = $1 AND id IS DISTINCT FROM $2', [slug, excludeId ?? null], db);
    if (!taken) return slug;
  }
  return `${base}-${Date.now()}`;
}

/** New articles always start as drafts; an administrator publishes them. */
articlesRouter.post('/', requirePermission('articles.edit'), async (req, res) => {
  const user = currentUser(req);
  const input = articleInputSchema.parse(req.body);
  const article = await tx(async (client) => {
    const slug = await uniqueSlug(client, input.title);
    const row = await one<{ id: number; slug: string }>(
      `INSERT INTO articles (slug, title, summary, body, category, author_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, slug`,
      [slug, input.title, input.summary, input.body, input.category, user.id],
      client,
    );
    await audit(client, req, { action: 'article.create', entity: 'article', entityId: row.id, summary: `Created draft article "${input.title}"` });
    return row;
  });
  res.status(201).json({ slug: article.slug, id: article.id, status: 'draft' satisfies PublishStatus });
});

articlesRouter.put('/:id', requirePermission('articles.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  const input = articleInputSchema.parse(req.body);
  const slug = await tx(async (client) => {
    const current = await maybeOne<{ title: string; slug: string; status: PublishStatus }>(
      'SELECT title, slug, status FROM articles WHERE id = $1 FOR UPDATE',
      [id],
      client,
    );
    if (!current) throw notFound('Article');
    assertEditable(current.status, user);
    // A published article keeps its address so links people shared keep working.
    const newSlug = current.title === input.title || current.status === 'published' ? current.slug : await uniqueSlug(client, input.title, id);
    await query(
      `UPDATE articles SET slug = $2, title = $3, summary = $4, body = $5, category = $6 WHERE id = $1`,
      [id, newSlug, input.title, input.summary, input.body, input.category],
      client,
    );
    await audit(client, req, { action: 'article.update', entity: 'article', entityId: id, summary: `Updated article "${input.title}"` });
    return newSlug;
  });
  res.json({ slug, id });
});

articlesRouter.patch('/:id/status', requirePermission('content.publish'), statusHandler('articles'));

articlesRouter.delete('/:id', requirePermission('articles.edit'), async (req, res) => {
  const user = currentUser(req);
  const id = idParam.parse(req.params.id);
  await tx(async (client) => {
    const current = await maybeOne<{ title: string; status: PublishStatus }>('SELECT title, status FROM articles WHERE id = $1 FOR UPDATE', [id], client);
    if (!current) throw notFound('Article');
    if (current.status === 'published' && !canPublish(user.role)) {
      throw forbidden('Only an administrator can delete a published article. Ask one to unpublish it first.');
    }
    await query('DELETE FROM articles WHERE id = $1', [id], client);
    await audit(client, req, { action: 'article.delete', entity: 'article', entityId: id, summary: `Deleted article "${current.title}"` });
  });
  res.status(204).end();
});
