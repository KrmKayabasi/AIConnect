import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { CheckIcon, CloseIcon } from './icons';
import type { TagOption } from './tagUtils';

export interface TagPickerProps<T extends TagOption> {
  id?: string;
  name?: string;
  label?: string;
  allTags: readonly T[];
  selectedTags: readonly T[];
  minTags: number;
  maxTags: number;
  isLoading?: boolean;
  disabled?: boolean;
  required?: boolean;
  error?: string | null;
  /** Replaces the hint under the box, e.g. for a single-tag filter. */
  hint?: string;
  /** Placeholder of the empty box. */
  placeholder?: string;
  /** A row of pills without a box or a visible label, for the editor. */
  inline?: boolean;
  onAddTag: (tag: T) => void;
  onRemoveTag: (tagId: string) => void;
  /** Called when the person types in the box, e.g. to clear a server error. */
  onSelectChange?: () => void;
}

function matchRank(name: string, query: string): number {
  const index = name.toLowerCase().indexOf(query);
  if (index < 0) {
    return -1;
  }
  return index === 0 ? 0 : 1;
}

function Highlighted({ name, query }: { name: string; query: string }) {
  const index = query ? name.toLowerCase().indexOf(query) : -1;
  if (index < 0) {
    return <>{name}</>;
  }
  return (
    <>
      {name.slice(0, index)}
      <strong>{name.slice(index, index + query.length)}</strong>
      {name.slice(index + query.length)}
    </>
  );
}

/**
 * Shared tag picker of the article and issue editors, profile settings and search (Paper
 * "TagPicker"). One combobox, like GitHub's labels: the chosen tags sit as chips inside the
 * box, typing filters the platform's tags in a list below it, Enter or a click adds the
 * highlighted one, Backspace on an empty box removes the last chip. Tags are managed by
 * admins, so the list only offers existing ones.
 */
export function TagPicker<T extends TagOption>({
  id = 'tag-select',
  name = 'tag_ids',
  label = 'Tags',
  allTags,
  selectedTags,
  minTags,
  maxTags,
  isLoading = false,
  disabled = false,
  required = false,
  error,
  hint,
  inline = false,
  placeholder = inline ? 'Add tag' : 'Add a tag…',
  onAddTag,
  onRemoveTag,
  onSelectChange,
}: TagPickerProps<T>) {
  const listId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const selectedIds = new Set(selectedTags.map((tag) => tag.id));
  const full = selectedTags.length >= maxTags;
  const needle = query.trim().toLowerCase();
  const options = allTags
    .map((tag) => ({ tag, rank: needle ? matchRank(tag.name, needle) : 0 }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map((item) => item.tag);
  const expanded = open && !disabled && !full && options.length > 0;
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));

  const add = (tag: T) => {
    if (selectedIds.has(tag.id)) {
      onRemoveTag(tag.id);
    } else if (!full) {
      onAddTag(tag);
    }
    setQuery('');
    setActive(0);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (!open) {
          setOpen(true);
          return;
        }
        if (options.length > 0) {
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((activeIndex + step + options.length) % options.length);
        }
        return;
      }
      case 'Enter':
        // Never submit the surrounding form from here.
        event.preventDefault();
        if (expanded && options[activeIndex]) {
          add(options[activeIndex]);
        }
        return;
      case 'Escape':
        if (open) {
          event.preventDefault();
          setOpen(false);
        }
        return;
      case 'Backspace':
        if (query === '' && selectedTags.length > 0 && !disabled) {
          onRemoveTag(selectedTags[selectedTags.length - 1].id);
        }
        return;
      default:
    }
  };

  const describedBy = [hintId].join(' ');
  const hintText =
    error ??
    hint ??
    (full
      ? 'Remove a tag to add another.'
      : minTags > 0
        ? `Pick ${minTags}–${maxTags}. Type to search, Enter to add.`
        : `Up to ${maxTags}. Type to search, Enter to add.`);

  return (
    <div
      className={['aic-tag-picker', inline && 'is-inline', disabled && 'is-disabled']
        .filter(Boolean)
        .join(' ')}
    >
      <div className="aic-tag-picker-head">
        <label htmlFor={id} className="aic-tag-picker-label">
          {label}
          {required ? <span className="visually-hidden"> (required)</span> : null}
        </label>
        <span className={`aic-tag-picker-count ${full ? 'is-full' : ''}`.trim()}>
          {selectedTags.length} of {maxTags}
        </span>
      </div>

      <div className="aic-tag-picker-field">
        <div
          className={`aic-tag-picker-box ${error ? 'is-invalid' : ''}`.trim()}
          onClick={() => inputRef.current?.focus()}
        >
          {selectedTags.length > 0 ? (
            <ul className="aic-tag-picker-chips" aria-label="Selected tags">
              {selectedTags.map((tag) => (
                <li key={tag.id} className="aic-tag-picker-chip">
                  <span>#{tag.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag.name}`}
                    disabled={disabled}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemoveTag(tag.id);
                      inputRef.current?.focus();
                    }}
                  >
                    <CloseIcon size={12} strokeWidth={2.5} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="aic-tag-picker-entry">
            <input
              ref={inputRef}
              id={id}
              name={name}
              type="text"
              role="combobox"
              className="aic-tag-picker-input"
              autoComplete="off"
              aria-autocomplete="list"
              aria-expanded={expanded}
              aria-controls={listId}
              aria-activedescendant={expanded ? `${listId}-${activeIndex}` : undefined}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              aria-required={required || undefined}
              placeholder={
                isLoading
                  ? 'Loading tags…'
                  : full
                    ? ''
                    : allTags.length === 0
                      ? 'No tags available'
                      : selectedTags.length > 0 && !inline
                        ? ''
                        : placeholder
              }
              readOnly={full}
              disabled={disabled || isLoading}
              value={query}
              onFocus={() => setOpen(true)}
              onBlur={() => setOpen(false)}
              onKeyDown={handleKeyDown}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
                setOpen(true);
                onSelectChange?.();
              }}
            />
            <ul
              id={listId}
              role="listbox"
              aria-label={`${label} options`}
              className="aic-tag-picker-list"
              hidden={!expanded}
            >
              {options.map((tag, index) => {
                const chosen = selectedIds.has(tag.id);
                return (
                  <li
                    key={tag.id}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={chosen}
                    className={`aic-tag-picker-option ${index === activeIndex ? 'is-active' : ''} ${chosen ? 'is-chosen' : ''}`.trim()}
                    onPointerDown={(event) => event.preventDefault()}
                    onPointerMove={() => setActive(index)}
                    onClick={() => add(tag)}
                  >
                    <span className="aic-tag-picker-option-name">
                      <span aria-hidden="true">#</span>
                      <Highlighted name={tag.name} query={needle} />
                    </span>
                    {chosen ? (
                      <span className="aic-tag-picker-option-added">
                        Added <CheckIcon size={14} strokeWidth={2.5} />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>

      <p id={hintId} className={`aic-tag-picker-hint ${error ? 'is-error' : ''}`.trim()}>
        {hintText}
      </p>
    </div>
  );
}
