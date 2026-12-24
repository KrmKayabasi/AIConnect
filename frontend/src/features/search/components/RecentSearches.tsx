import { Link } from 'react-router-dom';
import { ClockIcon } from '@/components/ui';
import { clearRecentSearches, rememberSearch } from '@shared/utils/recentSearches';
import { buildSearchUrl } from '../utils/searchState';

/** The searches made in this browser, each a link that runs it again. */
export function RecentSearches({ searches }: { searches: readonly string[] }) {
  if (searches.length === 0) {
    return null;
  }
  return (
    <section className="aic-card" aria-labelledby="recent-searches-title">
      <div className="aic-rec-widget-header">
        <h2 id="recent-searches-title" className="aic-card-title mb-0">
          Recent searches
        </h2>
        <button type="button" className="aic-search-text-button" onClick={clearRecentSearches}>
          Clear all
        </button>
      </div>
      <ul className="aic-recent-searches">
        {searches.map((search) => (
          <li key={search}>
            <Link
              to={`/search?${buildSearchUrl({ q: search, type: null, tagId: null })}`}
              onClick={() => rememberSearch(search)}
            >
              <ClockIcon size={18} aria-hidden="true" />
              <span>{search}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
