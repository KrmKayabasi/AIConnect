import { PilotBadge } from '@/components/motion/Mascot';
import { launchPost } from '@/components/motion/journeys';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { SendIcon, Avatar, ImagePlusIcon, LoadingSpinner } from '@/components/ui';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import { useFileDrop } from '@shared/hooks/useFileDrop';
import { createPost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import { BodyCounter } from './BodyCounter';
import { isPostBodyTooLong } from '../utils/bodyLimit';
import { prependPostToFeedCache } from '../utils/cacheHelpers';
import { handOffFiles } from '../utils/composerHandoff';

/**
 * The composer at the top of the home feed, as on X: type and post without leaving the feed.
 * Media, Ask AI and a dropped or pasted picture open the full composer and carry the draft over,
 * since uploads and the AI assistant live there.
 */
export function InlineComposer({ community }: { community?: { id: string; name: string } }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fieldId = useId();
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState(false);
  const submittingRef = useRef(false);

  const openFullComposer = () =>
    navigate(
      community ? '/communities/' + encodeURIComponent(community.id) + '/new' : '/posts/new',
      { state: { body } },
    );
  const drop = useFileDrop({
    disabled: submitting,
    onFiles: (files) => {
      handOffFiles(files);
      openFullComposer();
    },
  });

  if (!user) {
    return null;
  }

  const tooLong = isPostBodyTooLong(body);
  const canPost = body.trim().length > 0 && !tooLong && !submitting;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canPost || submittingRef.current) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    setPosted(false);
    try {
      const post = await createPost({ body, media_ids: [], community_id: community?.id });
      queryClient.setQueryData(feedKeys.post(post.id), post);
      launchPost(post.id);
      if (community) {
        void queryClient.invalidateQueries({
          queryKey: [
            'communities',
            user.id,
            '/communities/' + encodeURIComponent(community.id) + '/posts',
          ],
        });
      }
      prependPostToFeedCache(queryClient, post);
      void queryClient.invalidateQueries({ queryKey: feedKeys.userPosts(post.author.id) });
      setBody('');
      setPosted(true);
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.fieldErrors.body
          ? caught.fieldErrors.body
          : 'Your post was not published. Your text is kept; try again.',
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form
      className={`aic-card aic-inline-composer ${drop.dragging ? 'is-dragging' : ''}`.trim()}
      {...drop.dropProps}
      onPaste={drop.onPaste}
      onSubmit={(event) => void handleSubmit(event)}
      aria-label="Write a post"
      noValidate
    >
      <Avatar
        name={user.displayName}
        initials={user.initials}
        src={user.avatarUrl}
        tone="accent"
        decorative
      />
      <div className="aic-inline-composer-main">
        <label htmlFor={fieldId} className="visually-hidden">
          Post text
        </label>
        {/* The wrapper mirrors the text so the field grows line by line with it. */}
        <div className="aic-inline-composer-grow" data-value={body}>
          <textarea
            id={fieldId}
            className="aic-inline-composer-field"
            rows={1}
            value={body}
            placeholder={
              community ? 'Post to ' + community.name : 'What did you build, measure or break?'
            }
            onChange={(event) => {
              setBody(event.target.value);
              setPosted(false);
            }}
            aria-invalid={tooLong || Boolean(error) || undefined}
            aria-describedby={`${fieldId}-counter ${fieldId}-status`}
          />
        </div>
        <div className="aic-inline-composer-bar">
          <button type="button" className="aic-composer-tool" onClick={openFullComposer}>
            <ImagePlusIcon size={18} />
            Media
          </button>
          <button
            type="button"
            className="aic-composer-tool aic-composer-tool-ai"
            onClick={openFullComposer}
          >
            <PilotBadge />
            Ask AI
          </button>
          <span id={`${fieldId}-status`} className="aic-inline-composer-status" role="status">
            {error ? (
              <span className="text-danger">{error}</span>
            ) : posted ? (
              <span className="studio-sent">
                <SendIcon />
                Posted.
              </span>
            ) : null}
          </span>
          {body.length > 0 ? <BodyCounter id={`${fieldId}-counter`} body={body} /> : null}
          <button
            type="submit"
            className="btn btn-primary btn-sm px-3"
            disabled={!canPost}
            aria-busy={submitting || undefined}
          >
            {submitting ? (
              <LoadingSpinner size="sm" variant="inherit" label="Posting…" showLabel inline />
            ) : (
              'Post'
            )}
          </button>
        </div>
      </div>
    </form>
  );
}
