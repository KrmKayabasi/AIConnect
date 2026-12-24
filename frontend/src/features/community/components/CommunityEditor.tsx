import { useId, useRef } from 'react';
import { ImagePlusIcon } from '@/components/ui';
import { ACCEPTED_IMAGE_INPUT, formatBytes, POST_LIMITS } from '@/config/posts';
import { useFileDrop } from '@shared/hooks/useFileDrop';
import { CommunityForm } from '../components';
import { pathFor, write, type Community } from '../api/community';
import { useCoverDraft } from '../hooks/useCoverDraft';
import { CommunityCover } from './CommunityCover';

export interface CommunityEditorProps {
  community: Community;
  onClose: () => void;
}

/** Edit name, description and cover in place of the community's head (FR-49). */
export function CommunityEditor({ community, onClose }: CommunityEditorProps) {
  const cover = useCoverDraft();
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const drop = useFileDrop({ onFiles: ([file]) => cover.pick(file), pastePage: true });

  const url =
    cover.kind === 'saved' ? community.cover_image_url : (cover.preview ?? cover.media?.url);
  const hasCover = Boolean(url);

  return (
    <section
      className={`aic-community-edit ${drop.dragging ? 'is-dragging' : ''}`.trim()}
      aria-label={`Edit ${community.name}`}
      {...drop.dropProps}
    >
      <CommunityCover name={community.name} url={url} className="is-page" eager>
        <div className="aic-community-cover-actions">
          <button
            type="button"
            className="btn aic-cover-btn"
            aria-describedby={hintId}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlusIcon size={18} aria-hidden="true" />
            {hasCover ? 'Change cover' : 'Add cover'}
          </button>
          {hasCover ? (
            <button type="button" className="btn aic-cover-btn is-dark" onClick={cover.remove}>
              Remove
            </button>
          ) : null}
        </div>
        {cover.uploading ? (
          <div
            className="aic-community-cover-progress"
            role="progressbar"
            aria-label="Uploading cover"
            aria-valuenow={cover.percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ transform: `scaleX(${cover.percent / 100})` }} />
          </div>
        ) : null}
      </CommunityCover>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_IMAGE_INPUT}
        className="d-none"
        aria-label="Cover image"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) cover.pick(file);
        }}
      />
      <p id={hintId} className="aic-community-cover-hint">
        JPEG, PNG or WebP, up to {formatBytes(POST_LIMITS.imageMaxBytes)}. Wide pictures work best.
        You can also drop or paste one here.
      </p>
      {cover.error ? (
        <p className="aic-community-cover-error" role="alert">
          {cover.error}{' '}
          {cover.failed ? (
            <button type="button" className="btn btn-link p-0" onClick={cover.retry}>
              Try again
            </button>
          ) : null}
        </p>
      ) : null}
      <CommunityForm
        initial={community}
        label="Save changes"
        disabled={cover.uploading || cover.failed}
        submit={async (name, description) => {
          await write(pathFor(community.id), 'PATCH', { name, description, ...cover.change });
          cover.keep();
        }}
        onDone={onClose}
        onCancel={onClose}
      />
    </section>
  );
}
