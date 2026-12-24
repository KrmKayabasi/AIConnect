import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Avatar, ClockIcon, CloseIcon, CommunityIcon, SearchIcon } from '@/components/ui';
import { SEARCH_QUERY_MAX_LENGTH } from '@/config/search';
import type { SearchHit } from '@/types/search';
import { searchContent } from '../api/searchApi';
import {
  buildSearchUrl,
  readSearchUrl,
  searchHitPath,
  validateQuery,
  type SearchUrlState,
} from '../utils/searchState';
import { HighlightedText } from './HighlightedText';
import {
  clearRecentSearches,
  rememberSearch,
  useRecentSearches,
} from '@shared/utils/recentSearches';

export interface TopbarSearchProps {
  icon: ReactNode;
  className?: string;
}

/** Wait this long after the last key before asking for suggestions. */
const TYPEAHEAD_DELAY_MS = 180;
const PEOPLE_LIMIT = 4;
const COMMUNITY_LIMIT = 3;

function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

interface Suggestions {
  people: SearchHit[];
  communities: SearchHit[];
  loading: boolean;
}

const NO_SUGGESTIONS: Suggestions = { people: [], communities: [], loading: false };

/**
 * People and communities for `keyword` ('' asks for nothing). A newer keyword aborts the older
 * request; answers are kept for the session so going back a letter is instant. A failure shows
 * no suggestions: the "Search for" row still works.
 */
function useSuggestions(keyword: string): Suggestions {
  const cache = useRef(new Map<string, Suggestions>());
  const [result, setResult] = useState<{ keyword: string; value: Suggestions }>({
    keyword: '',
    value: NO_SUGGESTIONS,
  });

  useEffect(() => {
    if (!keyword || cache.current.has(keyword)) {
      return;
    }
    const controller = new AbortController();
    const ask = (type: 'user' | 'community', size: number) =>
      searchContent({ q: keyword, type, tagId: null, page: 1, size }, controller.signal).then(
        (page) => page.items,
      );
    Promise.all([ask('user', PEOPLE_LIMIT), ask('community', COMMUNITY_LIMIT)])
      .then(([people, communities]) => {
        const value = { people, communities, loading: false };
        cache.current.set(keyword, value);
        setResult({ keyword, value });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ keyword, value: NO_SUGGESTIONS });
        }
      });
    return () => controller.abort();
  }, [keyword]);

  if (!keyword) {
    return NO_SUGGESTIONS;
  }
  const cached = cache.current.get(keyword);
  if (cached) {
    return cached;
  }
  return result.keyword === keyword ? result.value : { ...NO_SUGGESTIONS, loading: true };
}

/** One row of the list: where it goes and how it reads. */
interface Option {
  key: string;
  href: string;
  /** The keyword to remember when the row is a search, not a page. */
  search?: string;
  node: ReactNode;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

function PersonRow({ hit }: { hit: SearchHit }) {
  const name = hit.highlights.find((h) => h.field === 'display_name');
  const handle = hit.highlights.find((h) => h.field === 'username');
  return (
    <>
      <Avatar size="sm" initials={initialsOf(hit.title_or_excerpt)} alt="" />
      <span className="aic-typeahead-text">
        <span className="aic-typeahead-title">
          {name ? <HighlightedText segments={name.segments} /> : hit.title_or_excerpt}
        </span>
        <span className="aic-typeahead-meta">
          @{handle ? <HighlightedText segments={handle.segments} /> : hit.username}
        </span>
      </span>
    </>
  );
}

function IconRow({ icon, title, meta }: { icon: ReactNode; title: ReactNode; meta?: string }) {
  return (
    <>
      <span className="aic-typeahead-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="aic-typeahead-text">
        <span className="aic-typeahead-title">{title}</span>
        {meta ? <span className="aic-typeahead-meta">{meta}</span> : null}
      </span>
    </>
  );
}

interface TopbarSearchFormProps extends TopbarSearchProps {
  /** The state of the search page, or null on every other page. */
  current: SearchUrlState | null;
}

function TopbarSearchForm({ current, icon, className }: TopbarSearchFormProps) {
  const navigate = useNavigate();
  const initialQuery = current?.q ?? '';
  // `/search` without a keyword lists the recent searches itself, and waits for typing.
  const onStartPage = current !== null && initialQuery === '';
  const listId = useId();
  const rootRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const recent = useRecentSearches();

  const keyword = useDebounced(draft.trim(), TYPEAHEAD_DELAY_MS);
  const suggest = open && keyword.length > 0 && !validateQuery(keyword);

  const suggestions = useSuggestions(suggest ? keyword : '');

  useEffect(() => {
    if (onStartPage) {
      inputRef.current?.focus();
    }
  }, [onStartPage]);

  // Close on a click outside the search.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const trimmed = draft.trim();
  // On the search page a new keyword keeps the type and tag in view; elsewhere it starts from All.
  const searchAll = (q: string) =>
    `/search?${buildSearchUrl({ q, type: current?.type ?? null, tagId: current?.tagId ?? null })}`;
  const recentHref = (q: string) => `/search?${buildSearchUrl({ q, type: null, tagId: null })}`;

  const peopleHits = suggest ? suggestions.people : [];
  const communityHits = suggest ? suggestions.communities : [];
  const loading = suggest && suggestions.loading;

  const groups: { label: string; options: Option[]; action?: ReactNode }[] = [];
  if (trimmed.length === 0) {
    if (recent.length > 0 && !onStartPage) {
      groups.push({
        label: 'Recent',
        action: (
          <button
            type="button"
            className="aic-typeahead-clear"
            onClick={() => {
              clearRecentSearches();
              setActive(-1);
            }}
          >
            Clear all
          </button>
        ),
        options: recent.map((q) => ({
          key: `recent-${q}`,
          href: recentHref(q),
          search: q,
          node: <IconRow icon={<ClockIcon size={16} />} title={q} />,
        })),
      });
    }
  } else {
    if (peopleHits.length > 0) {
      groups.push({
        label: 'People',
        options: peopleHits.map((hit) => ({
          key: `user-${hit.id}`,
          href: searchHitPath(hit),
          node: <PersonRow hit={hit} />,
        })),
      });
    }
    if (communityHits.length > 0) {
      groups.push({
        label: 'Communities',
        options: communityHits.map((hit) => {
          const name = hit.highlights.find((h) => h.field === 'name');
          return {
            key: `community-${hit.id}`,
            href: searchHitPath(hit),
            node: (
              <IconRow
                icon={<CommunityIcon size={16} />}
                title={name ? <HighlightedText segments={name.segments} /> : hit.title_or_excerpt}
                meta="Community"
              />
            ),
          };
        }),
      });
    }
    if (!validateQuery(trimmed)) {
      groups.push({
        label: '',
        options: [
          {
            key: 'search-all',
            href: searchAll(trimmed),
            search: trimmed,
            node: (
              <IconRow
                icon={<SearchIcon size={16} />}
                title={<span className="aic-typeahead-all">Search for “{trimmed}”</span>}
              />
            ),
          },
        ],
      });
    }
  }

  const options = groups.flatMap((group) => group.options);
  const expanded = open && options.length > 0;
  const optionId = (index: number) => `${listId}-option-${index}`;

  const go = (option: Option) => {
    if (option.search) {
      rememberSearch(option.search);
    }
    setOpen(false);
    setActive(-1);
    navigate(option.href);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (expanded && active >= 0 && options[active]) {
      go(options[active]);
      return;
    }
    if (validateQuery(draft)) {
      return;
    }
    rememberSearch(trimmed);
    setOpen(false);
    if (current && trimmed === initialQuery) {
      // The same search again: the page asks the server once more, without a new history entry.
      navigate(searchAll(trimmed), { replace: true, state: { searchAgain: true } });
      return;
    }
    navigate(searchAll(trimmed));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpen(false);
        setActive(-1);
      }
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    event.preventDefault();
    if (!open) {
      setOpen(true);
      return;
    }
    if (options.length === 0) {
      return;
    }
    // -1 is the box itself; moving past either end comes back to it.
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setActive((current) => {
      const next = current + step;
      if (next >= options.length) {
        return -1;
      }
      return next < -1 ? options.length - 1 : next;
    });
  };

  let index = -1;
  return (
    <form
      ref={rootRef}
      role="search"
      aria-label="Site search"
      className={className}
      onSubmit={handleSubmit}
      onBlur={(event) => {
        // Tab moved on. Clicks are handled above: Safari gives a clicked button no focus, so
        // without a next element the focus may still be going to a control in the list.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) {
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      {icon}
      <input
        ref={inputRef}
        type="search"
        name="q"
        role="combobox"
        className="aic-topbar-search-input"
        aria-label="Search"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        placeholder="Search posts, people, communities"
        autoComplete="off"
        enterKeyHint="search"
        maxLength={SEARCH_QUERY_MAX_LENGTH}
        value={draft}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        onChange={(event) => {
          setDraft(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
      />
      {draft ? (
        <button
          type="button"
          className="aic-topbar-search-clear"
          aria-label="Clear search"
          onClick={() => {
            setDraft('');
            setActive(-1);
            inputRef.current?.focus();
          }}
        >
          <CloseIcon size={16} />
        </button>
      ) : null}
      <div className="aic-typeahead" hidden={!expanded}>
        <ul
          id={listId}
          role="listbox"
          aria-label="Search suggestions"
          className="aic-typeahead-list"
        >
          {groups.map((group) => (
            <li key={group.label || 'all'} role="presentation" className="aic-typeahead-group">
              {group.label ? (
                <div className="aic-typeahead-heading" role="presentation">
                  <span>{group.label}</span>
                  {group.action}
                </div>
              ) : (
                <hr className="aic-typeahead-rule" aria-hidden="true" />
              )}
              <ul role="group" aria-label={group.label || undefined} className="aic-typeahead-list">
                {group.options.map((option) => {
                  index += 1;
                  const own = index;
                  return (
                    <li
                      key={option.key}
                      id={optionId(own)}
                      role="option"
                      aria-selected={own === active}
                      className={`aic-typeahead-option${own === active ? ' is-active' : ''}`}
                      onPointerMove={() => setActive(own)}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => go(option)}
                    >
                      {option.node}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
        {loading ? (
          <p className="aic-typeahead-status" role="status">
            Searching…
          </p>
        ) : null}
      </div>
    </form>
  );
}

/**
 * The top-bar search (Paper "Search typeahead"). Suggestions appear while you type, as on X
 * and Reddit: people first (a partial name matches), then communities, then a row that
 * opens every result. With an empty box it lists recent searches. Arrow keys move, Enter
 * opens, Esc closes; Enter with no row picked opens `/search?q=…`. On the search page it
 * shows the current keyword, and follows it on back and forward.
 */
export function TopbarSearch(props: TopbarSearchProps) {
  const location = useLocation();
  const current =
    location.pathname === '/search' ? readSearchUrl(new URLSearchParams(location.search)) : null;
  return <TopbarSearchForm key={current?.q ?? ''} current={current} {...props} />;
}
