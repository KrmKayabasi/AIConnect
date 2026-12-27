import { Landscape } from '@/components/studio/Landscape';
import { useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArticleIcon,
  ClosedIssueIcon,
  IssueIcon,
  TextIcon,
  Select,
  isAllowedImageUrl,
} from '@/components/ui';
import { SectionArt } from '@/components/motion/SectionArt';
import { Studio, sceneFor, type Kind, type Entry } from '@/components/studio/studio';
import { SaveButton } from '@/components/studio/SaveButton';
import { getArticle } from '@features/article';
import { getIssue } from '@features/issue';
import { getPost } from '@features/feed';

const kinds = { article: ArticleIcon, issue: IssueIcon, post: TextIcon };
// Written out: CSS capitals follow the page's language, and a browser that translates the page to
// Turkish turned "issues" into "İssues".
const filterLabels = { all: 'All', post: 'Posts', article: 'Articles', issue: 'Issues' };
const kindLabels = { post: 'Post', article: 'Article', issue: 'Issue' };
const filters = ['all', 'post', 'article', 'issue'] as const;
const pageSize = 8;

function SavedItem({ kind, id, shelf }: Entry & { shelf: boolean }) {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['saved', kind, id],
    queryFn: async ({ signal }) => {
      if (kind === 'article') return getArticle(id, signal);
      if (kind === 'issue') return getIssue(id, signal);
      return getPost(id, signal);
    },
    retry: false,
  });
  const isClosed = Boolean(data && 'status' in data && data.status === 'closed');
  const Icon = isClosed ? ClosedIssueIcon : kinds[kind];
  if (shelf && kind === 'article' && data && 'topic' in data) {
    const image =
      data.media?.[0]?.preview_url ??
      data.media?.[0]?.url ??
      /!\[[^\]]*\]\((https?:\/\/[^\s)]+)/.exec(data.body_md)?.[1];
    return (
      <li className="volume">
        <Link className="binding" to={'/articles/' + id} title={data.title}>
          <div aria-hidden="true">
            <Landscape scene={sceneFor(id)} />
            {image && isAllowedImageUrl(image) && (
              <img
                src={image}
                referrerPolicy="no-referrer"
                alt=""
                onError={(e) => (e.currentTarget.hidden = true)}
              />
            )}
          </div>
          <strong>{data.title}</strong>
          <small>{data.author.display_name || data.author.username}</small>
        </Link>
        <div>
          <SaveButton kind={kind} id={id} />
        </div>
      </li>
    );
  }
  return (
    <li className={'page-slip slip-' + kind}>
      <span className={`library-icon is-${kind} ${isClosed ? 'is-closed' : ''}`.trim()}>
        <Icon size={22} />
      </span>
      <div>
        <span>
          {isClosed ? 'Closed issue' : kindLabels[kind]}
          {data && ' · ' + data.author.display_name}
        </span>
        {isPending ? (
          <div className="placeholder-glow">
            <span className="placeholder col-8" />
          </div>
        ) : isError ? (
          <p>
            Unavailable ·{' '}
            <button type="button" onClick={() => void refetch()}>
              Try again
            </button>
          </p>
        ) : (
          <Link to={'/' + kind + 's/' + id}>
            {'title' in data ? data.title : data.body || 'Media post'}
          </Link>
        )}
      </div>
      <SaveButton kind={kind} id={id} />
    </li>
  );
}

export function SavedPage() {
  const { saved, isPending, isError, reload } = useContext(Studio)!;
  const [books, setBooks] = useState(false);
  const [filter, setFilter] = useState<Kind | 'all'>('all');
  const [limit, setLimit] = useState(pageSize);
  const [oldest, setOldest] = useState(false);
  const shelf = books && filter === 'article';
  const items = saved.filter((item) => filter === 'all' || item.kind === filter);
  if (oldest) items.reverse();
  return (
    <section className="library-page">
      <header className="library-banner aic-page-header section-mast">
        <div>
          <h1 className="aic-page-title">Saved</h1>
          <p>Your reading list, on every device you sign in to.</p>
        </div>
        <SectionArt model="pilot" />
      </header>
      <div className="shelf">
        <div className="library-filters" role="group" aria-label="Filter saved items">
          {filters.map((k) => (
            <button
              key={k}
              type="button"
              data-kind={k}
              aria-pressed={filter === k}
              onClick={() => {
                setFilter(k);
                setLimit(pageSize);
              }}
            >
              {filterLabels[k]}{' '}
              <span>
                {k === 'all' ? saved.length : saved.filter((item) => item.kind === k).length}
              </span>
            </button>
          ))}
        </div>
        <div className="shelf-tools">
          {saved.some((s) => s.kind === 'article') && (
            <button
              type="button"
              aria-pressed={shelf}
              onClick={() => {
                setBooks(!shelf);
                setFilter('article');
                setLimit(pageSize);
              }}
            >
              {shelf ? 'List view' : 'Bookshelf'}
            </button>
          )}
          <Select
            aria-label="Sort bookmarks"
            value={oldest ? 'old' : 'new'}
            onChange={(e) => setOldest(e.target.value === 'old')}
          >
            <option value="new">Newest saved</option>
            <option value="old">Oldest saved</option>
          </Select>
        </div>
      </div>
      {isPending ? (
        <ul className="library-list" aria-busy="true" aria-label="Loading saved items">
          {[0, 1, 2].map((n) => (
            <li key={n} className="page-slip">
              <span className="aic-skeleton aic-row-skeleton-tile" />
              <div>
                <span className="aic-skeleton" style={{ width: '30%' }} />
                <span className="aic-skeleton" style={{ width: '65%' }} />
              </div>
            </li>
          ))}
        </ul>
      ) : isError ? (
        <div className="library-empty" role="alert">
          <h2>Your saved items didn’t load</h2>
          <p>They are safe. Check your connection and try again.</p>
          <button type="button" className="btn btn-primary" onClick={reload}>
            Try again
          </button>
        </div>
      ) : items.length ? (
        <ul className={shelf ? 'bookcase' : 'library-list'}>
          {items.slice(0, limit).map((item) => (
            <SavedItem shelf={shelf} key={item.kind + item.id} {...item} />
          ))}
        </ul>
      ) : (
        <div className="library-empty">
          <h2>{filter === 'all' ? 'Start your reading list' : 'No saved ' + filter + 's yet'}</h2>
          <p>Use the bookmark on a post, article or issue to find it here.</p>
          <Link
            className="btn btn-primary"
            to={filter === 'all' ? '/explore' : filter === 'post' ? '/' : '/' + filter + 's'}
          >
            Explore {filter !== 'all' ? filter + 's' : ''}
          </Link>
        </div>
      )}
      {items.length > limit && (
        <button
          type="button"
          className="btn btn-outline-primary"
          onClick={() => setLimit(limit + pageSize)}
        >
          Load more
        </button>
      )}
    </section>
  );
}
