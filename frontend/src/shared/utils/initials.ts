/** Splits a name into words on whitespace and the separators usernames use (`.`, `_`, `-`). */
const NAME_SEPARATORS = /[\s._-]+/;

/**
 * Derive up to two uppercase avatar initials from a display name or username.
 *
 * Several words give the first letters of the first and last word
 * ("Kerem Kayabaş" and "kerem_kayabas" both give "KK"); one word gives its
 * first two letters. A leading "@" is ignored. An empty name gives "?".
 */
export function getInitials(name?: string | null): string {
  const cleanedName = name?.trim().replace(/^@+/, '') ?? '';
  const parts = cleanedName.split(NAME_SEPARATORS).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
