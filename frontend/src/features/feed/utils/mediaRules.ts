import { formatBytes, POST_LIMITS } from '@/config/posts';
import type { MediaKind } from '@/types/feed';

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

/**
 * Apply the post media rules to newly picked files before anything is uploaded:
 * JPEG/PNG/WebP up to 10 MB or MP4 up to 100 MB, up to four images or one video, never mixed.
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

    const otherKind: MediaKind = kind === 'image' ? 'video' : 'image';
    if (kinds.includes(otherKind)) {
      rejected.push({
        fileName: file.name,
        reason: 'A post can have images or a video, not both.',
      });
      continue;
    }

    const sameKindCount = kinds.filter((existing) => existing === kind).length;
    if (kind === 'image' && sameKindCount >= POST_LIMITS.maxImages) {
      rejected.push({
        fileName: file.name,
        reason: `A post can have up to ${POST_LIMITS.maxImages} images.`,
      });
      continue;
    }
    if (kind === 'video' && sameKindCount >= POST_LIMITS.maxVideos) {
      rejected.push({ fileName: file.name, reason: 'A post can have one video.' });
      continue;
    }

    kinds.push(kind);
    accepted.push({ file, kind });
  }

  return { accepted, rejected };
}
