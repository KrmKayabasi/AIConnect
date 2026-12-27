export interface TagListProps {
  tags: readonly { id: string; name: string }[];
  /** Accessible name of the list, e.g. "Interests". */
  label: string;
}

/** Read-only tag chips; renders nothing for an empty list. */
export function TagList({ tags, label }: TagListProps) {
  if (tags.length === 0) {
    return null;
  }
  return (
    <ul className="aic-tag-list" aria-label={label}>
      {tags.map((tag) => (
        <li key={tag.id} className="aic-tag">
          {tag.name}
        </li>
      ))}
    </ul>
  );
}
