import { useState, type FormEvent } from 'react';
import { FormField } from '@/components/ui';
import { SEARCH_QUERY_MAX_LENGTH } from '@/config/search';
import { queryLength, validateQuery } from '../utils/searchState';

export interface SearchFormProps {
  /** The keyword in the URL; remount with `key` to reset the box when it changes. */
  initialQuery: string;
  /** An error for the URL's keyword, shown until the member edits it. */
  initialError?: string | null;
  onSubmit: (query: string) => void;
}

/** Keyword box and Search button (board 20); submit by button or Enter. */
export function SearchForm({ initialQuery, initialError = null, onSubmit }: SearchFormProps) {
  const [draft, setDraft] = useState(initialQuery);
  const [edited, setEdited] = useState(false);

  const isBlank = draft.trim().length === 0;
  const lengthError = validateQuery(draft);
  const tooLong = !isBlank && lengthError !== null;
  const error = tooLong ? lengthError : edited ? null : initialError;
  const length = queryLength(draft);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lengthError) {
      return;
    }
    onSubmit(draft.trim());
  };

  return (
    <form role="search" aria-label="Search AI Connect" onSubmit={handleSubmit} noValidate>
      <div className="aic-search-form-row">
        <FormField
          id="search-keywords"
          name="q"
          type="search"
          label="Keywords"
          wrapperClassName="mb-0 aic-search-form-field"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setEdited(true);
          }}
          placeholder="Search posts, articles, issues, communities and people"
          autoComplete="off"
          enterKeyHint="search"
          error={error}
          hint={
            length > SEARCH_QUERY_MAX_LENGTH * 0.8 && !tooLong
              ? `${length} / ${SEARCH_QUERY_MAX_LENGTH} characters`
              : undefined
          }
        />
        <button
          type="submit"
          className="btn btn-primary aic-search-submit"
          disabled={lengthError !== null}
        >
          Search
        </button>
      </div>
    </form>
  );
}
