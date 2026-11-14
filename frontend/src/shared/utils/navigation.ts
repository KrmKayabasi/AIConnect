export interface RedirectLocationLike {
  pathname?: string;
  search?: string;
  hash?: string;
}

/**
 * Return true when `pathname` points to an auth route (`/login` or `/register`),
 * normalizing trailing slashes and letter case so redirect guards cannot loop.
 */
export function isAuthRoutePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return normalized === '/login' || normalized === '/register';
}

/**
 * Validate and normalize an internal post-login redirect path, rejecting external URLs,
 * protocol-relative paths, backslashes, or auth routes that would cause redirect loops.
 */
export function sanitizeNextPath(candidate: string | null | undefined, fallback = '/'): string {
  if (!candidate) {
    return fallback;
  }

  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    /[\r\n\0]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return fallback;
    }
    if (isAuthRoutePath(parsed.pathname)) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/** Build a `/login?next=<path>` redirect target from the current router location. */
export function buildLoginRedirectUrl(
  location: RedirectLocationLike,
  options?: { sessionExpired?: boolean },
): string {
  const rawPath = `${location.pathname ?? '/'}${location.search ?? ''}${location.hash ?? ''}`;
  const safeNext = sanitizeNextPath(rawPath, '/');
  const params = new URLSearchParams();
  params.set('next', safeNext);
  if (options?.sessionExpired) {
    params.set('reason', 'session-expired');
  }
  return `/login?${params.toString()}`;
}

/** Move keyboard focus to the first named field in `orderedFieldNames` inside a form. */
export function focusFirstInvalidField(
  form: HTMLFormElement | null,
  orderedFieldNames: string[],
): void {
  if (!form) {
    return;
  }
  for (const name of orderedFieldNames) {
    const control = form.elements.namedItem(name);
    if (control && 'focus' in control && typeof control.focus === 'function') {
      (control as HTMLElement).focus();
      return;
    }
  }
}
