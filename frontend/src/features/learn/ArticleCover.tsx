import { BookOpen, Clock, ExternalLink, Leaf, Megaphone, Newspaper, Scale, Sprout, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { ARTICLE_CATEGORY_LABELS, type ArticleCategory } from '@shared/constants';
import type { ArticleCover, ArticleSummary } from '@shared/types';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { fmt } from '@/lib/format';
import { assetUrl } from '@/services/api';

const CATEGORY_ICONS: Record<ArticleCategory, LucideIcon> = {
  announcement: Megaphone,
  news: Newspaper,
  guide: BookOpen,
  law: Scale,
  species: Leaf,
  conservation: Sprout,
};

/** Width of the small copy the server keeps for cards (at most 480 px on the long side – services/photos.ts). */
const thumbWidth = (c: ArticleCover) => Math.round(c.width * Math.min(1, 480 / Math.max(c.width, c.height)));

/**
 * Card picture of an article: its cover (the small copy, or the large one on wide or sharp screens), or the
 * category's icon on a soft background so cards with and without a picture line up.
 */
export function ArticleThumb({
  article,
  sizes = '(min-width: 1280px) 400px, (min-width: 768px) 50vw, 100vw',
  compact = false,
  className,
}: {
  article: Pick<ArticleSummary, 'cover' | 'category'>;
  sizes?: string;
  /** A small square (lists in the Admin Panel): a smaller icon. */
  compact?: boolean;
  className?: string;
}) {
  const cover = article.cover;
  if (cover) {
    const small = thumbWidth(cover);
    return (
      <img
        src={assetUrl(cover.thumbUrl)}
        srcSet={small < cover.width ? `${assetUrl(cover.thumbUrl)} ${small}w, ${assetUrl(cover.url)} ${cover.width}w` : undefined}
        sizes={small < cover.width ? sizes : undefined}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn('size-full object-cover', className)}
      />
    );
  }
  const Icon = CATEGORY_ICONS[article.category];
  return (
    <div
      className={cn(
        'grid size-full place-items-center',
        article.category === 'announcement' ? 'bg-info-soft text-info-ink' : 'bg-accent-soft text-accent-ink',
        className,
      )}
      aria-hidden
    >
      <Icon className={cn('opacity-60', compact ? 'size-5' : 'size-9')} />
    </div>
  );
}

/** Credit line of a picture: who made it and the licence, linked to the page it came from. */
export function CoverCredit({ cover, className }: { cover: Pick<ArticleCover, 'credit' | 'sourceUrl'>; className?: string }) {
  if (!cover.credit && !cover.sourceUrl) return null;
  return (
    <p className={cn('text-[12.5px] leading-snug text-ink-3', className)}>
      {cover.credit}
      {cover.sourceUrl && (
        <>
          {cover.credit && ' · '}
          <a href={cover.sourceUrl} target="_blank" rel="noopener noreferrer" className="-my-2 inline-flex items-center gap-0.5 py-2 font-medium text-accent-ink hover:underline">
            Source
            <ExternalLink className="size-3" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </>
      )}
    </p>
  );
}

/** The cover at the top of an article, with its credit. */
export function ArticleFigure({ cover }: { cover: ArticleCover }) {
  return (
    <figure className="mb-6">
      <div className="overflow-hidden rounded-xl border border-line bg-subtle">
        <img
          src={assetUrl(cover.url)}
          alt={cover.alt ?? ''}
          width={cover.width}
          height={cover.height}
          decoding="async"
          className="h-auto max-h-[min(70vh,520px)] w-full object-cover"
        />
      </div>
      {(cover.credit || cover.sourceUrl) && (
        <figcaption className="mt-2">
          <CoverCredit cover={cover} />
        </figcaption>
      )}
    </figure>
  );
}

const categoryTone = (c: ArticleCategory) => (c === 'announcement' ? 'info' : 'accent');

/** A news card – picture, category, title, summary, date – the same on the news page and the home page. */
export function ArticleCard({ article: a, heading: Heading = 'h3' }: { article: ArticleSummary; heading?: 'h2' | 'h3' }) {
  return (
    <Link
      to={`/news/${a.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-1 hover:border-line-strong hover:shadow-md"
    >
      <div className="aspect-[16/9] overflow-hidden bg-subtle">
        <ArticleThumb article={a} className="transition-transform duration-500 ease-out group-hover:scale-[1.04]" />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="mb-2 flex flex-wrap gap-1.5">
          <Badge tone={categoryTone(a.category)}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge>
        </div>
        <Heading className="text-[16px] font-semibold leading-snug text-ink group-hover:text-accent-ink">{a.title}</Heading>
        <p className="mt-1.5 line-clamp-3 text-[14px] text-ink-2">{a.summary}</p>
        <p className="mt-auto flex items-center gap-1.5 pt-4 text-[12.5px] text-ink-3">
          <Clock className="size-3.5" aria-hidden /> {fmt.date(a.publishedAt ?? a.updatedAt)} · {a.readingMinutes} min read
        </p>
      </div>
    </Link>
  );
}

/** The newest story, large, above the other cards on the news page. */
export function FeaturedArticle({ article: a }: { article: ArticleSummary }) {
  return (
    <Link
      to={`/news/${a.slug}`}
      className="group grid overflow-hidden rounded-xl border border-line bg-surface shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-md md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
    >
      {/* On wide screens the picture fills the card beside the text instead of setting the card's height. */}
      <div className="relative aspect-[16/9] overflow-hidden bg-subtle md:aspect-auto md:min-h-[320px]">
        <ArticleThumb
          article={a}
          sizes="(min-width: 768px) 60vw, 100vw"
          className="transition-transform duration-500 ease-out group-hover:scale-[1.03] md:absolute md:inset-0"
        />
      </div>
      <div className="flex flex-col justify-center gap-3 p-6 md:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={categoryTone(a.category)}>{ARTICLE_CATEGORY_LABELS[a.category]}</Badge>
          <span className="text-[12.5px] font-medium text-ink-3">Latest</span>
        </div>
        <h2 className="text-[clamp(1.25rem,2.2vw,1.6rem)] font-semibold leading-tight text-ink group-hover:text-accent-ink">{a.title}</h2>
        <p className="line-clamp-4 text-[15px] leading-relaxed text-ink-2">{a.summary}</p>
        <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
          <Clock className="size-3.5" aria-hidden /> {fmt.date(a.publishedAt ?? a.updatedAt)} · {a.readingMinutes} min read
        </p>
      </div>
    </Link>
  );
}
