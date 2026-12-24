import { Landscape } from '@/components/studio/Landscape';
import { useAuth } from '@features/account';
import { useContext, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArticleIcon, IssueIcon, TextIcon, CheckIcon, isAllowedImageUrl } from '@/components/ui';
import { SectionArt } from '@/components/motion/SectionArt';
import {
  Studio,
  sceneFor,
  readKey,
  readRatio,
  type Kind,
  type Entry,
} from '@/components/studio/studio';
import { SaveButton } from '@/components/studio/SaveButton';
import { getArticle } from '@features/article';
import { getIssue } from '@features/issue';
import { getPost } from '@features/feed';

const kinds = { article: ArticleIcon, issue: IssueIcon, post: TextIcon };
const filters = ['all', 'post', 'article', 'issue'] as const;
const pageSize = 8;

function SavedItem({ kind, id, read, shelf, viewer }: Entry & { shelf: boolean; viewer?: string }) {
  const { markRead } = useContext(Studio)!;
  const Icon = kinds[kind];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['saved', kind, id],
    queryFn: async ({ signal }) => {
      if (kind === 'article') return getArticle(id, signal);
      if (kind === 'issue') return getIssue(id, signal);
      return getPost(id, signal);
    },
    retry: false,
  });
  if (shelf && kind === 'article' && data && 'topic' in data) {
    const ratio = viewer ? readRatio(readKey(viewer, id)) : 0;
    const image =
      data.media?.[0]?.url ?? /!\[[^\]]*\]\((https?:\/\/[^\s)]+)/.exec(data.body_md)?.[1];
    return (
      <li className="volume">
        <Link
          className="binding"
          to={'/articles/' + id + '?reader=1'}
          title={data.title}
          style={{ '--ribbon': 15 + ratio * 55 + '%' } as CSSProperties}
        >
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
          <button
            className="read-switch"
            type="button"
            aria-label="Read article"
            aria-pressed={!!read}
            onClick={() => markRead({ kind, id })}
          >
            <CheckIcon />
          </button>
          <span>{read ? 'Read' : ratio ? Math.round(ratio * 100) + '%' : 'New'}</span>
          <SaveButton kind={kind} id={id} />
        </div>
      </li>
    );
  }
  return (
    <li className={'page-slip slip-' + kind} data-read={Boolean(read)}>
      <span className={'library-icon is-' + kind}>
        <Icon size={22} />
      </span>
      <div>
        <span>
          {kind}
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
      <button
        className="read-switch"
        type="button"
        aria-pressed={!!read}
        onClick={() => markRead({ kind, id })}
        aria-label={'Read ' + kind}
        title={read ? 'Mark unread' : 'Mark as read'}
      >
        <CheckIcon />
      </button>
      <SaveButton kind={kind} id={id} />
    </li>
  );
}

export function SavedPage() {
  const { saved } = useContext(Studio)!;
  const { user } = useAuth();
  const [books, setBooks] = useState(false);
  const [filter, setFilter] = useState<Kind | 'all'>('all');
  const [limit, setLimit] = useState(pageSize);
  const [unread, setUnread] = useState(false);
  const [oldest, setOldest] = useState(false);
  const shelf = books && filter === 'article';
  const completed = saved.filter((item) => item.read).length;
  const items = saved.filter(
    (item) => (filter === 'all' || item.kind === filter) && (!unread || !item.read),
  );
  if (oldest) items.reverse();
  return (
    <section className="library-page">
      <header className="library-banner aic-page-header section-mast">
        <div>
          <h1 className="aic-page-title">Saved</h1>
          <p>
            {saved.length
              ? completed + ' of ' + saved.length + ' read on this device'
              : 'Your reading list on this device.'}
          </p>
          {saved.length > 0 && (
            <progress value={completed} max={saved.length} aria-label="Reading progress" />
          )}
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
              {k === 'all' ? 'All' : k + 's'}{' '}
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
          <button
            type="button"
            aria-pressed={unread}
            onClick={() => {
              setUnread(!unread);
              setLimit(pageSize);
            }}
          >
            Unread only
          </button>
          <select
            aria-label="Sort bookmarks"
            value={oldest ? 'old' : 'new'}
            onChange={(e) => setOldest(e.target.value === 'old')}
          >
            <option value="new">Newest saved</option>
            <option value="old">Oldest saved</option>
          </select>
        </div>
      </div>
      {items.length ? (
        <ul className={shelf ? 'bookcase' : 'library-list'}>
          {items.slice(0, limit).map((item) => (
            <SavedItem viewer={user?.id} shelf={shelf} key={item.kind + item.id} {...item} />
          ))}
        </ul>
      ) : unread && saved.length ? (
        <div className="library-empty">
          <h2>You’re all caught up</h2>
          <button className="btn btn-primary" onClick={() => setUnread(false)}>
            Show read items
          </button>
        </div>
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
