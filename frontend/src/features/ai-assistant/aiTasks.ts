import type { AIRequestCreate, AIRequestKind } from '@/types/ai';
import type { MediaResponse } from '@/types/feed';

/**
 * The ready-made jobs behind "Ask AI". Each one is a preset prompt on top of the three request
 * kinds the API offers (FR-57–59), so nobody has to pick a kind and then explain it.
 */
export type AiTaskId = 'tighten' | 'notes' | 'describe' | 'custom';

export const TIGHTEN_PROMPT =
  'Make this post shorter and clearer. Keep the meaning, the tone, every number and unit, and all links, mentions and hashtags. Do not add anything new.';

export const DESCRIBE_PROMPT =
  'Describe what the attached media shows in one to three short plain sentences for a post. If it has a chart, a table or figures, include the main results, with numbers and units only where they can be read. Do not add anything that is not shown.';

export const NOTES_PROMPT_PREFIX =
  'Turn these rough notes into one clear post. Use only facts from the notes and keep every number as written.\n\nNotes:\n';

/** Title for a request whose inputs this browser no longer has, or a free instruction. */
export const TASK_TITLES: Record<AiTaskId, string> = {
  tighten: 'Tighten my text',
  notes: 'Turn notes into a post',
  describe: 'Describe my image',
  custom: 'Your request',
};

/** Which task a request belongs to, from its saved inputs when this browser session sent it. */
export function taskForRequest(kind: AIRequestKind, input: AIRequestCreate | null): AiTaskId {
  if (kind === 'media_inference') {
    return 'describe';
  }
  if (kind === 'post_draft') {
    return 'notes';
  }
  if (input?.prompt === TIGHTEN_PROMPT) {
    return 'tighten';
  }
  return 'custom';
}

/** "Writes a short text about your 2 images"; with a video attached too, the images are read. */
export function describeTaskDetail(media: readonly MediaResponse[]): string {
  const images = media.filter((item) => item.kind === 'image').length;
  const subject = images === 0 ? 'video' : images === 1 ? 'image' : `${images} images`;
  return `Writes a short text about your ${subject}`;
}
