import { useContext, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArticleIcon, IssueIcon, HomeIcon } from '@/components/ui';
import { SectionArt } from '@/components/motion/SectionArt';
import { Studio, type Kind, type Entry } from '@/components/studio/studio';
import { SaveButton } from '@/components/studio/SaveButton';
import { getArticle } from '@features/article';
import { getIssue } from '@features/issue';
import { getPost } from '@features/feed';

const kinds = { article: ArticleIcon, issue: IssueIcon, post: HomeIcon };
const filters = ['all', 'post', 'article', 'issue'] as const;
const pageSize = 8;

function SavedItem({ kind, id }: Entry) {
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
  return (
    <li>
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
      <SaveButton kind={kind} id={id} />
    </li>
  );
}

export function SavedPage() {
  const { saved } = useContext(Studio)!;
  const [filter, setFilter] = useState<Kind | 'all'>('all');
  const [limit, setLimit] = useState(pageSize);
  const items = saved.filter((item) => filter === 'all' || item.kind === filter);
  return (
    <section className="library-page">
      <header className="library-banner aic-page-header section-mast">
        <div>
          <h1 className="aic-page-title">Saved</h1>
          <p>Your reading list on this device.</p>
        </div>
        <SectionArt model="pilot" />
      </header>
      <div className="library-filters" role="group" aria-label="Filter saved items">
        {filters.map((k) => (
          <button
            key={k}
            type="button"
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
      {items.length ? (
        <ul className="library-list">
          {items.slice(0, limit).map((item) => (
            <SavedItem key={item.kind + item.id} {...item} />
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
