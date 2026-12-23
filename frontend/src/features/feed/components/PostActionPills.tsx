import { SaveButton } from '@/components/studio/SaveButton';
import { useState } from 'react';
import { ActionBar } from '@/components/ui';
import { useLikeToggle } from '../hooks/useLikeToggle';
import { ShareDialog } from './ShareDialog';

export interface PostActionPillsProps {
  postId: string;
  postUrl: string;
  likedByMe: boolean;
  likeCount: number;
  commentCount: number;
  /** Post text, used as the share text on X, Reddit and WhatsApp. */
  shareText?: string;
  /** On the post detail page, clicking Comments focuses the comment composer instead of navigating. */
  onCommentsClick?: () => void;
}

/**
 * Comments · Like · Share for a post (FR-17, FR-18). Like updates optimistically, disables while
 * pending and rolls back on error; Share opens the share sheet.
 */
export function PostActionPills({
  postId,
  postUrl,
  likedByMe,
  likeCount,
  commentCount,
  shareText,
  onCommentsClick,
}: PostActionPillsProps) {
  const [sharing, setSharing] = useState(false);
  const like = useLikeToggle({ postId, liked: likedByMe, likeCount });

  return (
    <div className="aic-post-actions">
      <div className="studio-actions">
        <ActionBar
          comments={commentCount}
          likes={like.likeCount}
          liked={like.liked}
          likePending={like.pending}
          onLike={() => void like.toggle()}
          commentsHref={onCommentsClick ? undefined : `${postUrl}#comments`}
          onComments={onCommentsClick}
          onShare={() => setSharing(true)}
        />
        <SaveButton kind="post" id={postId} />
      </div>

      {like.error ? (
        <div className="aic-like-error" role="alert">
          <span>{like.error}</span>
          <button
            type="button"
            className="btn-close btn-close-sm"
            aria-label="Dismiss like error"
            onClick={like.dismissError}
          />
        </div>
      ) : null}

      <ShareDialog
        isOpen={sharing}
        onClose={() => setSharing(false)}
        path={postUrl}
        text={shareText}
      />
    </div>
  );
}
