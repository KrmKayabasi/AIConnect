import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAbortError } from '@shared/api/upload';
import type { MediaKind, MediaResponse } from '@/types/feed';
import { deleteMedia, uploadMedia } from '../api/feedApi';
import { validateMediaSelection, type MediaRejection } from '../utils/mediaRules';

export type DraftMediaStatus = 'uploading' | 'done' | 'failed';

export interface DraftMedia {
  localId: string;
  file: File;
  kind: MediaKind;
  /** Object URL for an instant local preview; null where the browser cannot create one. */
  previewUrl: string | null;
  status: DraftMediaStatus;
  progress: number;
  media: MediaResponse | null;
  error: string | null;
}

let localIdCounter = 0;
const nextLocalId = () => {
  localIdCounter += 1;
  return `draft-media-${localIdCounter}`;
};

function createPreviewUrl(file: File): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function revokePreviewUrl(url: string | null) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

function uploadErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Upload failed. Check your connection and try again.';
}

/**
 * Draft media for the post composer: validates picked files against the post rules before any
 * upload starts, uploads each file with progress, and supports cancel, retry and remove.
 * Uploads are unattached until the post is published; `discardAll` deletes them again.
 */
export function useMediaUploads() {
  const [items, setItems] = useState<DraftMedia[]>([]);
  const itemsRef = useRef<DraftMedia[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const mounted = useRef(true);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    mounted.current = true;
    const activeControllers = controllers.current;
    return () => {
      mounted.current = false;
      activeControllers.forEach((controller) => controller.abort());
      activeControllers.clear();
      itemsRef.current.forEach((item) => revokePreviewUrl(item.previewUrl));
    };
  }, []);

  const patch = useCallback((localId: string, changes: Partial<DraftMedia>) => {
    if (!mounted.current) {
      return;
    }
    setItems((current) =>
      current.map((item) => (item.localId === localId ? { ...item, ...changes } : item)),
    );
  }, []);

  const startUpload = useCallback(
    (localId: string, file: File) => {
      const controller = new AbortController();
      controllers.current.set(localId, controller);

      uploadMedia(file, {
        signal: controller.signal,
        onProgress: ({ percent }) => patch(localId, { progress: percent }),
      })
        .then((media) => {
          if (controller.signal.aborted) {
            // Finished just as it was cancelled: remove the orphaned upload again.
            void deleteMedia(media.id).catch(() => undefined);
            return;
          }
          patch(localId, { status: 'done', progress: 100, media, error: null });
        })
        .catch((error: unknown) => {
          if (isAbortError(error)) {
            return;
          }
          patch(localId, { status: 'failed', error: uploadErrorMessage(error) });
        })
        .finally(() => {
          if (controllers.current.get(localId) === controller) {
            controllers.current.delete(localId);
          }
        });
    },
    [patch],
  );

  /** Validate and start uploading newly picked files. Returns the files that were refused. */
  const addFiles = useCallback(
    (files: File[]): MediaRejection[] => {
      const existingKinds = itemsRef.current.map((item) => item.kind);
      const { accepted, rejected } = validateMediaSelection(existingKinds, files);
      if (accepted.length === 0) {
        return rejected;
      }

      const added: DraftMedia[] = accepted.map(({ file, kind }) => ({
        localId: nextLocalId(),
        file,
        kind,
        previewUrl: createPreviewUrl(file),
        status: 'uploading',
        progress: 0,
        media: null,
        error: null,
      }));
      itemsRef.current = [...itemsRef.current, ...added];
      setItems(itemsRef.current);
      added.forEach((item) => startUpload(item.localId, item.file));
      return rejected;
    },
    [startUpload],
  );

  const removeItem = useCallback((localId: string) => {
    const item = itemsRef.current.find((candidate) => candidate.localId === localId);
    if (!item) {
      return;
    }
    controllers.current.get(localId)?.abort();
    controllers.current.delete(localId);
    if (item.media) {
      void deleteMedia(item.media.id).catch(() => undefined);
    }
    revokePreviewUrl(item.previewUrl);
    itemsRef.current = itemsRef.current.filter((candidate) => candidate.localId !== localId);
    setItems(itemsRef.current);
  }, []);

  const retry = useCallback(
    (localId: string) => {
      const item = itemsRef.current.find((candidate) => candidate.localId === localId);
      if (!item || item.status !== 'failed') {
        return;
      }
      patch(localId, { status: 'uploading', progress: 0, error: null });
      startUpload(localId, item.file);
    },
    [patch, startUpload],
  );

  /** Cancel in-flight uploads and delete finished ones; used when the draft is discarded. */
  const discardAll = useCallback(() => {
    itemsRef.current.forEach((item) => removeItem(item.localId));
  }, [removeItem]);

  /** Forget the draft without deleting uploads (they now belong to the published post). */
  const releaseAll = useCallback(() => {
    itemsRef.current.forEach((item) => revokePreviewUrl(item.previewUrl));
    itemsRef.current = [];
    setItems([]);
  }, []);

  const summary = useMemo(() => {
    const uploadingCount = items.filter((item) => item.status === 'uploading').length;
    const failedCount = items.filter((item) => item.status === 'failed').length;
    const mediaIds = items.flatMap((item) =>
      item.status === 'done' && item.media ? [item.media.id] : [],
    );
    return {
      uploadingCount,
      failedCount,
      mediaIds,
      imageCount: items.filter((item) => item.kind === 'image').length,
      hasVideo: items.some((item) => item.kind === 'video'),
    };
  }, [items]);

  return {
    items,
    reorder: (id: string, to: number) => {
      // Base the move on the latest upload progress, including updates in the same batch.
      setItems((current) => {
        const from = current.findIndex((i) => i.localId === id);
        if (from === -1 || to < 0 || to >= current.length || to === from) return current;
        const order = [...current];
        order.splice(to, 0, order.splice(from, 1)[0]);
        return order;
      });
    },
    addFiles,
    cancel: removeItem,
    remove: removeItem,
    retry,
    discardAll,
    releaseAll,
    ...summary,
  };
}
