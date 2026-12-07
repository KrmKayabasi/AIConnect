/**
 * Issue limits mirroring `backend/app/core/config.py` and
 * `backend/app/modules/issue/schemas.py`. Keep both in sync.
 */
export const ISSUE_TITLE_MIN_LENGTH = 1;
export const ISSUE_TITLE_MAX_LENGTH = 200;
export const ISSUE_BODY_MIN_LENGTH = 1;
export const ISSUE_BODY_MAX_LENGTH = 50_000;
export const ISSUE_SOLUTION_MIN_LENGTH = 1;
export const ISSUE_SOLUTION_MAX_LENGTH = 20_000;
export const ISSUE_REPLY_MIN_LENGTH = 1;
export const ISSUE_REPLY_MAX_LENGTH = 10_000;
export const ISSUE_MIN_TAGS = 1;
export const ISSUE_MAX_TAGS = 5;

export const ISSUE_PAGE_SIZE = 20;

export const ISSUE_LIMITS = {
  titleMinLength: ISSUE_TITLE_MIN_LENGTH,
  titleMaxLength: ISSUE_TITLE_MAX_LENGTH,
  bodyMinLength: ISSUE_BODY_MIN_LENGTH,
  bodyMaxLength: ISSUE_BODY_MAX_LENGTH,
  solutionMinLength: ISSUE_SOLUTION_MIN_LENGTH,
  solutionMaxLength: ISSUE_SOLUTION_MAX_LENGTH,
  replyMinLength: ISSUE_REPLY_MIN_LENGTH,
  replyMaxLength: ISSUE_REPLY_MAX_LENGTH,
  minTags: ISSUE_MIN_TAGS,
  maxTags: ISSUE_MAX_TAGS,
  pageSize: ISSUE_PAGE_SIZE,
} as const;
