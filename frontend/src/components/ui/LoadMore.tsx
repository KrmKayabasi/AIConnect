import { ErrorAlert } from './ErrorAlert';
import { PendingLabel } from './PendingLabel';

export interface LoadMoreProps {
  /** An infinite query; only its paging fields are read. */
  query: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => unknown;
  };
  /** Shown with Retry when the next page fails, e.g. "More posts did not load." */
  errorMessage: string;
  errorTitle?: string;
  label?: string;
  /** Classes of the row around the button. */
  className?: string;
  errorClassName?: string;
  buttonClassName?: string;
}

/** The end of a cursor-paged list: "Load more", or the failed page with Retry in its place. */
export function LoadMore({
  query,
  errorMessage,
  errorTitle,
  label = 'Load more',
  className = 'd-flex justify-content-center',
  errorClassName,
  buttonClassName = 'btn aic-btn-surface',
}: LoadMoreProps) {
  const loadNext = () => void query.fetchNextPage();

  if (query.isFetchNextPageError) {
    return (
      <ErrorAlert
        className={errorClassName}
        title={errorTitle}
        message={errorMessage}
        onRetry={loadNext}
        isRetrying={query.isFetchingNextPage}
      />
    );
  }
  if (!query.hasNextPage) {
    return null;
  }
  return (
    <div className={className}>
      <button
        type="button"
        className={buttonClassName}
        onClick={loadNext}
        disabled={query.isFetchingNextPage}
        aria-busy={query.isFetchingNextPage || undefined}
      >
        <PendingLabel pending={query.isFetchingNextPage} pendingLabel="Loading…">
          {label}
        </PendingLabel>
      </button>
    </div>
  );
}
