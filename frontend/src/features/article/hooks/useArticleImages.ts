import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACCEPTED_IMAGE_INPUT, formatBytes, POST_LIMITS } from '@/config/posts';
import type { MediaResponse } from '@/types/feed';
import { deleteMedia, uploadMedia } from '@features/feed';
import { isAbortError } from '@shared/api/upload';
import type { EditorImages, ReplaceTarget } from '@shared/editor';
import { articleImageUrls } from '../utils/articleFormat';

interface Upload {
  target: string;
  file: File;
  /** Local copy, shown at once and for as long as the editor is open. */
  preview: string | null;
  percent: number;
  error: string | null;
  media: MediaResponse | null;
}

const MAX_SIZE = formatBytes(POST_LIMITS.imageMaxBytes);
let counter = 0;

function checkImage(file: File): string | null {
  if (!(POST_LIMITS.imageTypes as readonly string[]).includes(file.type.toLowerCase())) {
    return 'This file type is not supported. Use JPEG, PNG or WebP.';
  }
  return file.size > POST_LIMITS.imageMaxBytes
    ? `This image is ${formatBytes(file.size)}. Images can be up to ${MAX_SIZE}.`
    : null;
}

const removeUpload = (media: MediaResponse) => void deleteMedia(media.id).catch(() => undefined);

/**
 * Images uploaded while writing an article. The text holds `media:<id>`; the article takes the
 * uploads it shows when it is saved, and the ones it doesn't are deleted again.
 */
export function useArticleImages(saved: MediaResponse[] | undefined) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const uploadsRef = useRef<Upload[]>([]);
  const controllers = useRef(new Map<string, AbortController>());

  const change = useCallback((update: (current: Upload[]) => Upload[]) => {
    uploadsRef.current = update(uploadsRef.current);
    setUploads(uploadsRef.current);
  }, []);
  const patch = useCallback(
    (target: string, changes: Partial<Upload>) =>
      change((all) => all.map((item) => (item.target === target ? { ...item, ...changes } : item))),
    [change],
  );

  useEffect(() => {
    const active = controllers.current;
    return () => {
      active.forEach((controller) => controller.abort());
      active.clear();
      uploadsRef.current.forEach((item) => item.preview && URL.revokeObjectURL(item.preview));
    };
  }, []);

  const send = useCallback(
    (target: string, file: File, replace: ReplaceTarget) => {
      const controller = new AbortController();
      controllers.current.set(target, controller);
      uploadMedia(file, {
        signal: controller.signal,
        onProgress: ({ percent }) => patch(target, { percent }),
      })
        .then((media) => {
          if (controller.signal.aborted) {
            removeUpload(media);
            return;
          }
          patch(target, { media });
          if (!replace(target, `media:${media.id}`)) {
            // The writer took the image out while it was uploading.
            removeUpload(media);
            change((all) => all.filter((item) => item.target !== target));
          }
        })
        .catch((caught: unknown) => {
          if (!isAbortError(caught)) {
            patch(target, {
              error:
                caught instanceof Error && caught.message
                  ? caught.message
                  : 'Check your connection.',
            });
          }
        })
        .finally(() => controllers.current.delete(target));
    },
    [change, patch],
  );

  const start = useCallback(
    (file: File, replace: ReplaceTarget) => {
      counter += 1;
      const target = `uploading:${counter}`;
      const preview = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
      change((all) => [...all, { target, file, preview, percent: 0, error: null, media: null }]);
      send(target, file, replace);
      return target;
    },
    [change, send],
  );

  const retry = useCallback(
    (target: string, replace: ReplaceTarget) => {
      const item = uploadsRef.current.find((candidate) => candidate.target === target);
      if (item) {
        patch(target, { error: null, percent: 0 });
        send(target, item.file, replace);
      }
    },
    [patch, send],
  );

  /** After saving: delete uploads that did not end up in the text. */
  const dropUnused = useCallback((body: string) => {
    uploadsRef.current.forEach(({ media }) => {
      if (media && !body.includes(media.id)) {
        removeUpload(media);
      }
    });
  }, []);

  /** The writer left without saving: no upload is needed any more. */
  const discard = useCallback(() => {
    controllers.current.forEach((controller) => controller.abort());
    uploadsRef.current.forEach(({ media }) => media && removeUpload(media));
  }, []);

  const editorImages = useMemo<EditorImages>(() => {
    const urls = articleImageUrls(saved);
    for (const { target, preview, media } of uploads) {
      if (preview) {
        urls[target] = preview;
      }
      if (media) {
        urls[`media:${media.id}`] = preview ?? media.url;
      }
    }
    return {
      urls,
      pending: uploads
        .filter((item) => !item.media)
        .map(({ target, file, percent, error }) => ({
          target,
          fileName: file.name,
          percent,
          error,
        })),
      accept: ACCEPTED_IMAGE_INPUT,
      rules: `JPEG, PNG or WebP, up to ${MAX_SIZE}`,
      check: checkImage,
      start,
      retry,
    };
  }, [retry, saved, start, uploads]);

  return { editorImages, dropUnused, discard };
}
