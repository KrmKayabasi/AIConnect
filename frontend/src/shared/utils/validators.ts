const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROFILE_ROUTE_PATTERN = /^\/u\/([a-zA-Z0-9_.-]+)\/?$/;

export function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export function normalizeProfilePath(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  const withoutAt = trimmed.startsWith('@') ? `/u/${trimmed.slice(1)}` : trimmed;
  const candidate = withoutAt.startsWith('/u/') ? withoutAt : `/u/${withoutAt}`;
  const match = PROFILE_ROUTE_PATTERN.exec(candidate);
  if (!match) {
    return null;
  }

  return `/u/${match[1]}`;
}
