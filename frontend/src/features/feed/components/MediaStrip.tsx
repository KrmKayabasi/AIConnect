import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { formatBytes } from '@/config/posts';
import type { MediaResponse } from '@/types/feed';
import type { DraftMedia } from '../hooks/useMediaUploads';

function CloseIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M6 6l12 12M18 6L6 18"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function VideoGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect
        x="3"
        y="5"
        width="13"
        height="14"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M16 10l5-3v10l-5-3z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Preview({ item }: { item: DraftMedia }) {
  if (item.kind === 'video') {
    return (
      <div className="aic-tile-video">
        <VideoGlyph />
        <span className="text-truncate">{item.file.name}</span>
      </div>
    );
  }
  const src = item.media?.url ?? item.previewUrl;
  return src ? (
    <img src={src} alt={`Preview of ${item.file.name}`} />
  ) : (
    <span className="aic-tile-name">{item.file.name}</span>
  );
}

export interface MediaStripProps {
  items: DraftMedia[];
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onRemove: (localId: string) => void;
  /** Shows the dashed "Add" tile when more files can be added. */
  addTile?: {
    label: string;
    accept: string;
    multiple: boolean;
    onFiles: (files: File[]) => void;
  } | null;
}

/** Draft media tiles: preview with remove, upload progress with cancel, failure with retry/remove. */
export function MediaStrip({ items, onCancel, onRetry, onRemove, addTile }: MediaStripProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) {
      addTile?.onFiles(files);
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) {
      addTile?.onFiles(files);
    }
  };

  if (items.length === 0 && !addTile) {
    return null;
  }

  return (
    <ul className="aic-media-strip" aria-label="Attached media">
      {items.map((item) => (
        <li
          key={item.localId}
          className={`aic-tile aic-tile-${item.status}`}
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
                  <CloseIcon />
                </button>
              )}
            </>
          )}
        </li>
      ))}

      {addTile ? (
        <li className="aic-tile aic-tile-add-wrapper">
          <button
            type="button"
            className={`aic-tile-add ${dragging ? 'is-dragging' : ''}`.trim()}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M12 5v14M5 12h14"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <span className="fw-semibold">{addTile.label}</span>
            <span className="aic-tile-hint">or drop here</span>
          </button>
          <input
            ref={inputRef}
            type="file"
            className="visually-hidden"
            accept={addTile.accept}
            multiple={addTile.multiple}
            onChange={handleInput}
            aria-label={addTile.label}
            tabIndex={-1}
          />
        </li>
      ) : null}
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
        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect
            x="5"
            y="10"
            width="14"
            height="10"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2.2" />
        </svg>
        {label} · can&apos;t be changed after posting
      </div>
      <ul className="aic-media-strip is-locked" aria-label="Published media">
        {media.map((item, index) => (
          <li key={item.id} className="aic-tile aic-tile-done">
            {item.kind === 'video' ? (
              <div className="aic-tile-video">
                <VideoGlyph />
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
