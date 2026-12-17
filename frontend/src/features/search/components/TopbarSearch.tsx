import { useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { SEARCH_QUERY_MAX_LENGTH } from '@/config/search';
import { buildSearchUrl, validateQuery } from '../utils/searchState';

export interface TopbarSearchProps {
  icon: ReactNode;
  className?: string;
}

function TopbarSearchForm({
  initialQuery,
  icon,
  className,
}: TopbarSearchProps & { initialQuery: string }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initialQuery);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (validateQuery(draft)) {
      return;
    }
    // A new search from the top bar starts from All, without a tag.
    navigate({
      pathname: '/search',
      search: `?${buildSearchUrl({ q: draft.trim(), type: null, tagId: null })}`,
    });
  };

  return (
    <form role="search" aria-label="Site search" className={className} onSubmit={handleSubmit}>
      {icon}
      <input
        type="search"
        name="q"
        className="aic-topbar-search-input"
        aria-label="Search"
        placeholder="Search posts, people, communities"
        autoComplete="off"
        enterKeyHint="search"
        maxLength={SEARCH_QUERY_MAX_LENGTH}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    </form>
  );
}

/**
 * The top-bar search control: Enter opens `/search?q=…`. On the search page it shows the
 * current keyword, and follows it on back and forward.
 */
export function TopbarSearch(props: TopbarSearchProps) {
  const location = useLocation();
  const currentQuery =
    location.pathname === '/search'
      ? (new URLSearchParams(location.search).get('q') ?? '').trim()
      : '';
  return <TopbarSearchForm key={currentQuery} initialQuery={currentQuery} {...props} />;
}
