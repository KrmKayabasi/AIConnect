const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROFILE_ROUTE_PATTERN = /^\/u\/([a-zA-Z0-9_.-]+)\/?$/;

export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,30}$/;
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const DISPLAY_NAME_MAX_LENGTH = 50;
export const BIO_MAX_LENGTH = 300;
export const MAX_INTEREST_TAGS = 10;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const ALLOWED_AVATAR_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(trimmed);
}

export function normalizeProfilePath(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  // Accept every form the UI shows or people paste: "@mira", "mira", "u/mira" (how handles are
  // displayed) and "/u/mira".
  const handle = trimmed.replace(/^@/, '').replace(/^\/?u\//, '');
  const match = PROFILE_ROUTE_PATTERN.exec(`/u/${handle}`);
  if (!match) {
    return null;
  }

  return `/u/${match[1]}`;
}

export function validateUsername(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'Username is required.';
  }
  if (
    trimmed.length < USERNAME_MIN_LENGTH ||
    trimmed.length > USERNAME_MAX_LENGTH ||
    !USERNAME_PATTERN.test(trimmed)
  ) {
    return 'Username must be 3–30 characters using only letters, numbers, and underscores.';
  }
  return null;
}

export function validateEmailField(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'E-mail address is required.';
  }
  if (!isValidEmail(trimmed)) {
    return 'Enter a valid e-mail address.';
  }
  return null;
}

export function validateRegistrationPassword(
  password: string,
  username: string,
  email: string,
): string | null {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    return 'Password must be between 8 and 128 characters.';
  }
  const normalizedPassword = password.toLowerCase();
  const normalizedUsername = username.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();
  if (
    (normalizedUsername && normalizedPassword === normalizedUsername) ||
    (normalizedEmail && normalizedPassword === normalizedEmail)
  ) {
    return 'Password must differ from the username and e-mail.';
  }
  return null;
}

export function validatePasswordConfirmation(
  password: string,
  confirmPassword: string,
): string | null {
  if (!confirmPassword) {
    return 'Password confirmation is required.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

export function validateLoginIdentifier(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'Username or e-mail is required.';
  }
  if (trimmed.length > EMAIL_MAX_LENGTH) {
    return 'Username or e-mail must be at most 254 characters.';
  }
  return null;
}

export function validateLoginPassword(password: string): string | null {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return 'Password must be at most 128 characters.';
  }
  return null;
}

export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function validateDisplayName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'Display name is required.';
  }
  if (codePointLength(trimmed) > DISPLAY_NAME_MAX_LENGTH) {
    return 'Display name must be at most 50 characters.';
  }
  return null;
}

export function validateBio(value: string): string | null {
  if (codePointLength(value) > BIO_MAX_LENGTH) {
    return `Bio must be at most ${BIO_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateAvatarFile(file: { type: string; size: number }): string | null {
  const normalizedType = file.type.trim().toLowerCase();
  if (
    !ALLOWED_AVATAR_MIME_TYPES.includes(
      normalizedType as (typeof ALLOWED_AVATAR_MIME_TYPES)[number],
    )
  ) {
    return 'Avatar must be a PNG, JPEG, or WebP image (max 5 MB).';
  }
  if (file.size <= 0) {
    return 'Avatar file cannot be empty (PNG, JPEG, or WebP, max 5 MB).';
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return 'Avatar file size must not exceed 5 MB (PNG, JPEG, or WebP).';
  }
  return null;
}

export function formatRetryAfterMinutes(retryAfterSeconds?: number | string | null): string {
  const parsed =
    typeof retryAfterSeconds === 'number'
      ? retryAfterSeconds
      : typeof retryAfterSeconds === 'string'
        ? Number.parseInt(retryAfterSeconds, 10)
        : Number.NaN;

  const seconds = Number.isFinite(parsed) && parsed > 0 ? parsed : 900;
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const unit = minutes === 1 ? 'minute' : 'minutes';
  return `Please try again in ${minutes} ${unit}.`;
}
