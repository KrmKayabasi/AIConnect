import { useState } from 'react';
import { FormField } from './FormField';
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
  /** Replaces the selection-count hint, e.g. for a single-tag filter. */
  hint?: string;
  /** Shown when nothing is selected. */
  emptySelectionText?: string;
  onAddTag: (tag: T) => void;
  onRemoveTag: (tagId: string) => void;
  onSelectChange?: () => void;
}

/**
 * Shared bounded tag picker (select + "+ Add tag" + removable chips)
 * used by the article and issue editors.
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
  emptySelectionText = 'No tags selected yet.',
  onAddTag,
  onRemoveTag,
  onSelectChange,
}: TagPickerProps<T>) {
  const [selectedTagIdToAdd, setSelectedTagIdToAdd] = useState('');

  const selectedTagIds = new Set(selectedTags.map((tag) => tag.id));
  const availableTags = allTags.filter((tag) => !selectedTagIds.has(tag.id));
  const atTagLimit = selectedTags.length >= maxTags;

  const handleAdd = () => {
    if (!selectedTagIdToAdd || atTagLimit || disabled) {
      return;
    }
    const found = allTags.find((tag) => tag.id === selectedTagIdToAdd);
    if (!found || selectedTagIds.has(found.id)) {
      return;
    }
    onAddTag(found);
    setSelectedTagIdToAdd('');
  };

  return (
    <div>
      <FormField
        as="select"
        id={id}
        name={name}
        label={label}
        value={selectedTagIdToAdd}
        onChange={(event) => {
          setSelectedTagIdToAdd(event.target.value);
          onSelectChange?.();
        }}
        hint={
          hint ??
          (atTagLimit
            ? `${selectedTags.length} / ${maxTags} selected · Remove a tag to add another.`
            : `${selectedTags.length} / ${maxTags} selected · Choose ${minTags}–${maxTags} tags.`)
        }
        error={error}
        wrapperClassName="mb-2"
        disabled={disabled || isLoading || atTagLimit || availableTags.length === 0}
        required={required}
      >
        <option value="">
          {isLoading
            ? 'Loading tags…'
            : allTags.length === 0
              ? 'No tags available'
              : atTagLimit
                ? `Maximum of ${maxTags} ${maxTags === 1 ? 'tag' : 'tags'} reached`
                : availableTags.length === 0
                  ? 'All available tags selected'
                  : 'Choose a tag to add...'}
        </option>
        {availableTags.map((tag) => (
          <option key={tag.id} value={tag.id}>
            {tag.name}
          </option>
        ))}
      </FormField>

      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <button
          type="button"
          className="btn aic-btn-surface btn-sm"
          onClick={handleAdd}
          disabled={!selectedTagIdToAdd || atTagLimit || disabled}
        >
          + Add tag
        </button>
      </div>

      <div className="aic-article-selected-tags" aria-label="Selected tags">
        {selectedTags.length > 0 ? (
          selectedTags.map((tag) => (
            <span key={tag.id} className="aic-tag aic-tag-removable">
              <span>{tag.name}</span>
              <button
                type="button"
                className="aic-tag-remove"
                aria-label={`Remove tag ${tag.name}`}
                onClick={() => onRemoveTag(tag.id)}
                disabled={disabled}
              >
                &times;
              </button>
            </span>
          ))
        ) : (
          <span className="small text-body-secondary">{emptySelectionText}</span>
        )}
      </div>
    </div>
  );
}
