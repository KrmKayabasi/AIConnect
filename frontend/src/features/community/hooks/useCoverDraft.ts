import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteMedia, imageProblem, uploadMedia } from '@features/feed';
import { isAbortError } from '@shared/api/upload';
import type { MediaResponse } from '@/types/feed';

interface CoverDraft {
  /** `saved` keeps the cover the community has. */
  kind: 'saved' | 'removed' | 'new';
  file: File | null;
  preview: string | null;
  percent: number;
  media: MediaResponse | null;
  error: string | null;
}

const SAVED: CoverDraft = {
  kind: 'saved',
  file: null,
  preview: null,
  percent: 0,
  media: null,
  error: null,
};

/**
 * The cover while a community is edited. A picked image uploads at once and shows its local copy,
 * but the community changes only on save; an upload that is not saved is deleted again.
 */
export function useCoverDraft() {
  const [draft, setDraft] = useState<CoverDraft>(SAVED);
  const current = useRef<{ controller?: AbortController; preview?: string; mediaId?: string }>({});

  const drop = useCallback(() => {
    const { controller, preview, mediaId } = current.current;
    controller?.abort();
    if (preview) URL.revokeObjectURL(preview);
    if (mediaId) void deleteMedia(mediaId).catch(() => undefined);
    current.current = {};
  }, []);
  useEffect(() => drop, [drop]);

  const pick = (file: File) => {
    const problem = imageProblem(file);
    if (problem) {
      setDraft((previous) => ({ ...previous, error: problem }));
      return;
    }
    drop();
    const controller = new AbortController();
    const preview = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
    current.current = { controller, preview: preview ?? undefined };
    setDraft({ ...SAVED, kind: 'new', file, preview });
    uploadMedia(file, {
      signal: controller.signal,
      onProgress: ({ percent }) => setDraft((previous) => ({ ...previous, percent })),
    })
      .then((media) => {
        if (controller.signal.aborted) {
          void deleteMedia(media.id).catch(() => undefined);
          return;
        }
        current.current.mediaId = media.id;
        setDraft((previous) => ({ ...previous, media }));
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught) || controller.signal.aborted) return;
        const reason = caught instanceof Error && caught.message ? caught.message : '';
        setDraft((previous) => ({
          ...previous,
          error: `The cover was not uploaded. ${reason || 'Check your connection.'}`,
        }));
      });
  };

  const remove = () => {
    drop();
    setDraft({ ...SAVED, kind: 'removed' });
  };

  return {
    ...draft,
    uploading: draft.kind === 'new' && !draft.media && !draft.error,
    failed: draft.kind === 'new' && !draft.media && Boolean(draft.error),
    pick,
    remove,
    retry: () => draft.file && pick(draft.file),
    /** What to send with the edit; nothing when the cover stays. */
    change:
      draft.kind === 'removed'
        ? { cover_media_id: null }
        : draft.media
          ? { cover_media_id: draft.media.id }
          : {},
    /** The community has the upload now, so leaving the editor must not delete it. */
    keep: () => {
      current.current.mediaId = undefined;
    },
  };
}
