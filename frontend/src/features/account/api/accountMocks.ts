import { extractFieldErrors } from '@shared/api/client';
import type {
  ApiErrorEnvelope,
  ApiFieldErrorItem,
  ProfileArticleSummary,
  ProfileCursorPage,
  ProfileIssueSummary,
  ProfilePostSummary,
  UpdateProfileRequest,
  UserProfileResponse,
} from '@/types/account';

export type AccountMockState = 'default' | 'empty' | 'loading' | 'error';

export const AVAILABLE_INTEREST_TAGS: readonly string[] = [
  'Open models',
  'Computer vision',
  'RAG',
  'Fine-tuning',
  'Evaluation',
  'Deployment',
  'Reinforcement learning',
  'Multimodal',
];

const INITIAL_OWN_PROFILE: UserProfileResponse = {
  id: 'bb836d8e-e204-48cc-a120-64b18bedf6e1',
  username: 'alperen',
  email: 'alperen@example.com',
  display_name: 'Alperen KARA',
  role: 'member',
  bio: 'Exploring open models, thoughtful software and practical AI.',
  avatar_url: null,
  interests: ['Open models', 'Computer vision'],
  followers_count: 42,
  following_count: 18,
  created_at: '2026-11-02T10:00:00Z',
  updated_at: '2026-11-08T14:30:00Z',
};

const INITIAL_OTHER_PROFILES: Record<string, UserProfileResponse> = {
  mira: {
    id: '7d13f4c2-91c2-4a89-8a52-2c91a4f7c102',
    username: 'mira',
    display_name: 'Mira Chen',
    role: 'member',
    bio: 'Retrieval evaluation, hybrid search benchmarks and reproducible ML systems.',
    avatar_url: null,
    interests: ['Open models', 'Computer vision', 'RAG'],
    followers_count: 42,
    following_count: 18,
    is_following: false,
    created_at: '2026-11-01T09:15:00Z',
    updated_at: '2026-11-08T12:00:00Z',
  },
  newcomer: {
    id: '4f88c210-1b3a-4e20-9a14-9e7710a3b991',
    username: 'newcomer',
    display_name: 'newcomer',
    role: 'member',
    bio: null,
    avatar_url: null,
    interests: [],
    followers_count: 0,
    following_count: 0,
    is_following: false,
    created_at: '2026-11-10T08:00:00Z',
    updated_at: '2026-11-10T08:00:00Z',
  },
};

const MOCK_POSTS_BY_USERNAME: Record<string, ProfilePostSummary[]> = {
  alperen: [
    {
      id: 'post-alperen-1',
      author_username: 'alperen',
      author_display_name: 'Alperen KARA',
      author_avatar_url: null,
      body: 'A small experiment with open models. Sharing what I learned about evaluation and real-world use.',
      community_name: null,
      ai_assisted: false,
      like_count: 12,
      comment_count: 3,
      created_at: '2026-11-08T14:25:00Z',
      relative_time: '5m',
    },
  ],
  mira: [
    {
      id: 'post-mira-1',
      author_username: 'mira',
      author_display_name: 'Mira Chen',
      author_avatar_url: null,
      body: 'Swapped cosine-only retrieval for BM25 + dense with a bge-m3 reranker on our RAG eval. Recall@5 rose from 0.61 to 0.78.',
      community_name: 'LLM Builders',
      ai_assisted: false,
      like_count: 24,
      comment_count: 6,
      created_at: '2026-11-08T12:30:00Z',
      relative_time: '2h',
    },
  ],
};

const MOCK_ARTICLES_BY_USERNAME: Record<string, ProfileArticleSummary[]> = {
  alperen: [
    {
      id: 'article-alperen-1',
      title: 'Practical Evaluation Checklists for Small Vision Models',
      topic_name: 'Computer Vision',
      tags: ['Computer vision', 'Evaluation'],
      published_at: '2026-11-06T16:00:00Z',
    },
  ],
  mira: [
    {
      id: 'article-mira-1',
      title: 'Hybrid Retrieval with BM25 and Dense Embeddings',
      topic_name: 'Natural Language Processing',
      tags: ['RAG', 'Open models'],
      published_at: '2026-11-05T11:20:00Z',
    },
  ],
};

const MOCK_ISSUES_BY_USERNAME: Record<string, ProfileIssueSummary[]> = {
  alperen: [
    {
      id: 'issue-alperen-1',
      title: 'Stabilizing int8 quantization accuracy on custom vision backbones',
      status: 'open',
      has_accepted_solution: false,
      tags: ['Computer vision', 'Deployment'],
      created_at: '2026-11-07T09:40:00Z',
    },
  ],
  mira: [
    {
      id: 'issue-mira-1',
      title: 'Reducing p95 reranker latency on CPU-only inference nodes',
      status: 'closed',
      has_accepted_solution: true,
      tags: ['RAG', 'Deployment'],
      created_at: '2026-11-04T15:10:00Z',
    },
  ],
};

let currentOwnProfileState: UserProfileResponse = {
  ...INITIAL_OWN_PROFILE,
  interests: [...INITIAL_OWN_PROFILE.interests],
};

export function getMockOwnProfile(mode: AccountMockState = 'default'): UserProfileResponse {
  if (mode === 'empty') {
    return {
      ...currentOwnProfileState,
      bio: null,
      avatar_url: null,
      interests: [],
      followers_count: 0,
      following_count: 0,
    };
  }
  return {
    ...currentOwnProfileState,
    interests: [...currentOwnProfileState.interests],
  };
}

export function getMockProfileByUsername(
  username: string,
  mode: AccountMockState = 'default',
): UserProfileResponse | null {
  const normalized = username.trim().toLowerCase();
  if (normalized === currentOwnProfileState.username.toLowerCase()) {
    return getMockOwnProfile(mode);
  }

  const found = INITIAL_OTHER_PROFILES[normalized];
  if (!found) {
    return null;
  }

  if (mode === 'empty') {
    return {
      ...found,
      bio: null,
      avatar_url: null,
      interests: [],
    };
  }

  return {
    ...found,
    interests: [...found.interests],
  };
}

export function getMockProfilePosts(
  username: string,
  mode: AccountMockState = 'default',
): ProfileCursorPage<ProfilePostSummary> {
  if (mode === 'empty') {
    return { items: [], next_cursor: null };
  }
  const normalized = username.trim().toLowerCase();
  const items = MOCK_POSTS_BY_USERNAME[normalized] ?? [];
  return {
    items: items.map((item) => ({
      ...item,
      author_display_name:
        normalized === currentOwnProfileState.username.toLowerCase()
          ? currentOwnProfileState.display_name
          : item.author_display_name,
    })),
    next_cursor: null,
  };
}

export function getMockProfileArticles(
  username: string,
  mode: AccountMockState = 'default',
): ProfileCursorPage<ProfileArticleSummary> {
  if (mode === 'empty') {
    return { items: [], next_cursor: null };
  }
  const normalized = username.trim().toLowerCase();
  return {
    items: [...(MOCK_ARTICLES_BY_USERNAME[normalized] ?? [])],
    next_cursor: null,
  };
}

export function getMockProfileIssues(
  username: string,
  mode: AccountMockState = 'default',
): ProfileCursorPage<ProfileIssueSummary> {
  if (mode === 'empty') {
    return { items: [], next_cursor: null };
  }
  const normalized = username.trim().toLowerCase();
  return {
    items: [...(MOCK_ISSUES_BY_USERNAME[normalized] ?? [])],
    next_cursor: null,
  };
}

export function updateMockOwnProfile(
  update: UpdateProfileRequest & { avatar_url?: string | null },
): UserProfileResponse {
  currentOwnProfileState = {
    ...currentOwnProfileState,
    display_name: update.display_name.trim(),
    bio: update.bio?.trim() ? update.bio.trim() : null,
    interests: [...update.interests],
    avatar_url:
      update.avatar_url !== undefined ? update.avatar_url : currentOwnProfileState.avatar_url,
    updated_at: new Date().toISOString(),
  };
  return getMockOwnProfile('default');
}

export function resetMockOwnProfile(): void {
  currentOwnProfileState = {
    ...INITIAL_OWN_PROFILE,
    interests: [...INITIAL_OWN_PROFILE.interests],
  };
}

export function parseMockStateParam(value: string | null | undefined): AccountMockState {
  if (value === 'empty' || value === 'loading' || value === 'error' || value === 'default') {
    return value;
  }
  return 'default';
}

export interface ParsedAccountError {
  code: string;
  status: number;
  detail: string;
  fieldErrors: Record<string, string>;
  retryAfterSeconds?: number;
}

export function parseAccountApiError(error: unknown): ParsedAccountError {
  const fieldErrors: Record<string, string> = {};
  let status = 500;
  let code = 'service_unavailable';
  let detail = 'Service is temporarily unavailable. Please try again later.';
  let retryAfterSeconds: number | undefined;

  if (error && typeof error === 'object') {
    const errObj = error as {
      status?: number;
      code?: string;
      message?: string;
      detail?: string;
      errors?: ApiFieldErrorItem[] | null;
      fieldErrors?: Record<string, string>;
      retryAfter?: number;
      retryAfterSeconds?: number;
      retry_after?: number;
      rawBody?: unknown;
    };

    if (typeof errObj.status === 'number') {
      status = errObj.status;
    }
    if (typeof errObj.code === 'string' && errObj.code) {
      code = errObj.code.toLowerCase();
    }
    if (typeof errObj.retryAfterSeconds === 'number') {
      retryAfterSeconds = errObj.retryAfterSeconds;
    } else if (typeof errObj.retryAfter === 'number') {
      retryAfterSeconds = errObj.retryAfter;
    } else if (typeof errObj.retry_after === 'number') {
      retryAfterSeconds = errObj.retry_after;
    }

    if (errObj.fieldErrors && typeof errObj.fieldErrors === 'object') {
      for (const [key, value] of Object.entries(errObj.fieldErrors)) {
        if (typeof value === 'string' && value.trim()) {
          const normalized = key.split('.').pop() || key;
          fieldErrors[normalized] = value;
        }
      }
    }

    const envelope: ApiErrorEnvelope | null =
      errObj.rawBody && typeof errObj.rawBody === 'object'
        ? (errObj.rawBody as ApiErrorEnvelope)
        : (errObj as ApiErrorEnvelope);

    if (envelope) {
      if (typeof envelope.code === 'string' && envelope.code) {
        code = envelope.code.toLowerCase();
      }
      if (typeof envelope.detail === 'string' && envelope.detail.trim()) {
        detail = envelope.detail.trim();
      } else if (typeof errObj.detail === 'string' && errObj.detail.trim()) {
        detail = errObj.detail.trim();
      } else if (typeof errObj.message === 'string' && errObj.message.trim()) {
        detail = errObj.message.trim();
      }
      if (typeof envelope.retry_after === 'number' && retryAfterSeconds === undefined) {
        retryAfterSeconds = envelope.retry_after;
      }

      const envelopeFields = extractFieldErrors(envelope.errors);
      for (const [key, value] of Object.entries(envelopeFields)) {
        const normalizedField = key.split('.').pop() || key;
        if (!fieldErrors[normalizedField]) {
          fieldErrors[normalizedField] = value;
        }
      }

      if (Object.keys(fieldErrors).length === 0 && (status === 409 || code === 'conflict')) {
        const lowerDetail = detail.toLowerCase();
        if (lowerDetail.includes('username')) {
          fieldErrors.username = detail;
        } else if (lowerDetail.includes('email') || lowerDetail.includes('e-mail')) {
          fieldErrors.email = detail;
        }
      }
    }
  }

  return {
    code,
    status,
    detail,
    fieldErrors,
    retryAfterSeconds,
  };
}
