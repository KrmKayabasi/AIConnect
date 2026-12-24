import type { AIRequestCreate, AIRequestKind } from '@/types/ai';
import type { MediaResponse } from '@/types/feed';

/**
 * The ready-made jobs behind "Ask AI". Each one is a preset prompt on top of the three request
 * kinds the API offers (FR-57–59), so nobody has to pick a kind and then explain it.
 */
export type AiTaskId = 'tighten' | 'notes' | 'charts' | 'custom';

export const TIGHTEN_PROMPT =
  'Make this post shorter and clearer. Keep the meaning, the tone, every number and unit, and all links, mentions and hashtags. Do not add anything new.';

export const CHARTS_PROMPT =
  'Read the charts, tables and figures in the attached media and write the main results as short plain sentences for a post. Give numbers and units only where they can be read. If there are no figures, say in one sentence what is shown.';

export const NOTES_PROMPT_PREFIX =
  'Turn these rough notes into one clear post. Use only facts from the notes and keep every number as written.\n\nNotes:\n';

/** Title for a request whose inputs this browser no longer has, or a free instruction. */
export const TASK_TITLES: Record<AiTaskId, string> = {
  tighten: 'Tighten my text',
  notes: 'Turn notes into a post',
  charts: 'Pull numbers from my charts',
  custom: 'Your request',
};

/** Which task a request belongs to, from its saved inputs when this browser session sent it. */
export function taskForRequest(kind: AIRequestKind, input: AIRequestCreate | null): AiTaskId {
  if (kind === 'media_inference') {
    return 'charts';
  }
  if (kind === 'post_draft') {
    return 'notes';
  }
  if (input?.prompt === TIGHTEN_PROMPT) {
    return 'tighten';
  }
  return 'custom';
}

/** "Reads the results in your 2 images"; with images and a video attached, the images are read. */
export function chartsTaskDetail(media: readonly MediaResponse[]): string {
  const images = media.filter((item) => item.kind === 'image').length;
  if (images === 0) {
    return 'Reads the results in your video';
  }
  return `Reads the results in your ${images === 1 ? 'image' : `${images} images`}`;
}
