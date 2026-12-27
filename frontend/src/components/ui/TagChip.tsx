import { CloseIcon } from './icons';

export interface TagChipProps {
  name: string;
  onRemove: () => void;
}

/** The tag a list is narrowed to; a click takes it off. */
export function TagChip({ name, onRemove }: TagChipProps) {
  return (
    <button
      type="button"
      className="aic-chip aic-chip-tag"
      aria-label={`Remove tag ${name}`}
      onClick={onRemove}
    >
      <span className="aic-chip-tag-name">#{name}</span>
      <CloseIcon size={14} strokeWidth={2.25} />
    </button>
  );
}
