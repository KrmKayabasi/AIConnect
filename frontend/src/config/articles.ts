/**
 * Article and taxonomy limits mirroring `backend/app/core/config.py` and
 * `backend/app/modules/article/schemas.py`. Keep both in sync.
 */
export const ARTICLE_TITLE_MIN_LENGTH = 1;
export const ARTICLE_TITLE_MAX_LENGTH = 200;
export const ARTICLE_BODY_MIN_LENGTH = 1;
export const ARTICLE_BODY_MAX_LENGTH = 50_000;
export const ARTICLE_MIN_TAGS = 1;
export const ARTICLE_MAX_TAGS = 5;
export const ARTICLE_EXCERPT_LENGTH = 200;

export const TOPIC_NAME_MIN_LENGTH = 1;
export const TOPIC_NAME_MAX_LENGTH = 50;
export const TAG_NAME_MIN_LENGTH = 1;
export const TAG_NAME_MAX_LENGTH = 40;

export const ARTICLE_PAGE_SIZE = 20;

export const ARTICLE_LIMITS = {
  titleMinLength: ARTICLE_TITLE_MIN_LENGTH,
  titleMaxLength: ARTICLE_TITLE_MAX_LENGTH,
  bodyMinLength: ARTICLE_BODY_MIN_LENGTH,
  bodyMaxLength: ARTICLE_BODY_MAX_LENGTH,
  minTags: ARTICLE_MIN_TAGS,
  maxTags: ARTICLE_MAX_TAGS,
  excerptLength: ARTICLE_EXCERPT_LENGTH,
  topicNameMinLength: TOPIC_NAME_MIN_LENGTH,
  topicNameMaxLength: TOPIC_NAME_MAX_LENGTH,
  tagNameMinLength: TAG_NAME_MIN_LENGTH,
  tagNameMaxLength: TAG_NAME_MAX_LENGTH,
  pageSize: ARTICLE_PAGE_SIZE,
} as const;
