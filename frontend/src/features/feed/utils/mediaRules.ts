import { formatBytes, POST_LIMITS } from '@/config/posts';
import type { MediaKind, MediaResponse } from '@/types/feed';

export interface MediaRejection {
  fileName: string;
  reason: string;
}

export interface MediaSelectionResult {
  accepted: Array<{ file: File; kind: MediaKind }>;
  rejected: MediaRejection[];
}

/** Kind of a file by its declared MIME type; `null` for anything the backend would refuse. */
export function mediaKindOf(file: File): MediaKind | null {
  const type = file.type.toLowerCase();
  if ((POST_LIMITS.imageTypes as readonly string[]).includes(type)) {
    return 'image';
  }
  if ((POST_LIMITS.videoTypes as readonly string[]).includes(type)) {
    return 'video';
  }
  return null;
}

/** Why this file can't be uploaded as an image, or null when it can. */
export function imageProblem(file: File): string | null {
  if (mediaKindOf(file) !== 'image') {
    return 'This file type is not supported. Use JPEG, PNG or WebP.';
  }
  return file.size > POST_LIMITS.imageMaxBytes
    ? `This image is ${formatBytes(file.size)}. Images can be up to ${formatBytes(POST_LIMITS.imageMaxBytes)}.`
    : null;
}

/** Image target in a Markdown text to the time-limited address the API sent for it. */
export function mediaImageUrls(media: readonly MediaResponse[] = []): Record<string, string> {
  return Object.fromEntries(media.map((item) => [`media:${item.id}`, item.url]));
}

/**
 * Apply the post media rules to newly picked files before anything is uploaded:
 * JPEG/PNG/WebP up to 10 MB and MP4 up to 100 MB; up to four files in all, at most one of them a
 * video. Images and a video can be mixed (FR-11).
 * `existingKinds` are the kinds already attached to the draft (including failed uploads).
 */
export function validateMediaSelection(
  existingKinds: MediaKind[],
  files: File[],
): MediaSelectionResult {
  const accepted: MediaSelectionResult['accepted'] = [];
  const rejected: MediaRejection[] = [];
  const kinds = [...existingKinds];

  for (const file of files) {
    const kind = mediaKindOf(file);
    if (!kind) {
      rejected.push({
        fileName: file.name,
        reason: 'This file type is not supported. Use JPEG, PNG, WebP or MP4.',
      });
      continue;
    }

    const maxBytes = kind === 'image' ? POST_LIMITS.imageMaxBytes : POST_LIMITS.videoMaxBytes;
    if (file.size > maxBytes) {
      rejected.push({
        fileName: file.name,
        reason: `${formatBytes(file.size)}. ${kind === 'image' ? 'Images' : 'Videos'} can be up to ${formatBytes(maxBytes)}.`,
      });
      continue;
    }

    if (kinds.length >= POST_LIMITS.maxAttachments) {
      rejected.push({
        fileName: file.name,
        reason: `A post can have up to ${POST_LIMITS.maxAttachments} files.`,
      });
      continue;
    }
    if (
      kind === 'video' &&
      kinds.filter((existing) => existing === 'video').length >= POST_LIMITS.maxVideos
    ) {
      rejected.push({ fileName: file.name, reason: 'A post can have one video.' });
      continue;
    }

    kinds.push(kind);
    accepted.push({ file, kind });
  }

  return { accepted, rejected };
}
