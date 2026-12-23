import { formatBytes } from '@/config/posts';
import type { MediaResponse } from '@/types/feed';
import type { DraftMedia } from '../hooks/useMediaUploads';
import { CloseIcon, LockIcon, VideoIcon } from '@/components/ui';

function Preview({ item }: { item: DraftMedia }) {
  if (item.kind === 'video') {
    return (
      <div className="aic-tile-video">
        <VideoIcon size={22} />
        <span className="text-truncate">{item.file.name}</span>
      </div>
    );
  }
  // The local copy stays after the upload: switching to the uploaded file would download the same
  // picture again and flash it in.
  const src = item.previewUrl ?? item.media?.url;
  return src ? (
    <img src={src} alt={`Preview of ${item.file.name}`} decoding="async" />
  ) : (
    <span className="aic-tile-name">{item.file.name}</span>
  );
}

export interface MediaStripProps {
  items: DraftMedia[];
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onRemove: (localId: string) => void;
}

/** Draft media tiles: preview with remove, upload progress with cancel, failure with retry/remove. */
export function MediaStrip({ items, onCancel, onRetry, onRemove }: MediaStripProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <ul className="aic-media-strip" aria-label="Attached media">
      {items.map((item) => (
        <li
          key={item.localId}
          className="aic-tile"
          aria-label={`${item.file.name}, ${
            item.status === 'uploading'
              ? `uploading ${item.progress}%`
              : item.status === 'failed'
                ? 'upload failed'
                : 'uploaded'
          }`}
        >
          {item.status === 'failed' ? (
            <div className="aic-tile-failed">
              <span className="fw-semibold">Upload failed</span>
              <span className="aic-tile-name text-truncate">{item.file.name}</span>
              {item.error ? <span className="visually-hidden">{item.error}</span> : null}
              <div className="d-flex gap-1">
                <button
                  type="button"
                  className="aic-tile-btn"
                  onClick={() => onRetry(item.localId)}
                >
                  Retry
                </button>
                <button
                  type="button"
                  className="aic-tile-btn aic-tile-btn-danger"
                  onClick={() => onRemove(item.localId)}
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <>
              <Preview item={item} />
              {item.status === 'uploading' ? (
                <div className="aic-tile-progress">
                  <div className="d-flex justify-content-between align-items-center">
                    <span>{item.progress}%</span>
                    <button
                      type="button"
                      className="aic-tile-link"
                      onClick={() => onCancel(item.localId)}
                      aria-label={`Cancel upload of ${item.file.name}`}
                    >
                      Cancel
                    </button>
                  </div>
                  <div
                    className="aic-progress"
                    role="progressbar"
                    aria-label={`Uploading ${item.file.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.progress}
                  >
                    <span style={{ width: `${item.progress}%` }} />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="aic-tile-remove"
                  onClick={() => onRemove(item.localId)}
                  aria-label={`Remove ${item.file.name}`}
                >
                  <CloseIcon size={10} strokeWidth={3} />
                </button>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Published media in edit mode: shown, not changeable. */
export function LockedMediaStrip({ media }: { media: MediaResponse[] }) {
  if (media.length === 0) {
    return null;
  }
  const label =
    media[0]?.kind === 'video'
      ? '1 video'
      : `${media.length} image${media.length === 1 ? '' : 's'}`;
  return (
    <div className="d-flex flex-column gap-2">
      <div className="aic-locked-note">
        <LockIcon size={13} strokeWidth={2.5} />
        {label} · can&apos;t be changed after posting
      </div>
      <ul className="aic-media-strip is-locked" aria-label="Published media">
        {media.map((item, index) => (
          <li key={item.id} className="aic-tile">
            {item.kind === 'video' ? (
              <div className="aic-tile-video">
                <VideoIcon size={22} />
                <span>{formatBytes(item.size_bytes)}</span>
              </div>
            ) : (
              <img src={item.url} alt={`Published image ${index + 1}`} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
