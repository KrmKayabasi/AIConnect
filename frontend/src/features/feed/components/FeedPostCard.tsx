import { useState, type ReactNode } from 'react';
import { PostCard } from '@/components/ui';
import type { PostResponse } from '@/types/feed';
import { getPost } from '../api/feedApi';
import {
  editedTooltip,
  formatPostAge,
  postPath,
  profilePath,
  toPostAuthor,
} from '../utils/postFormat';
import { PostActionPills } from './PostActionPills';
import { PostMedia } from './PostMedia';

export interface FeedPostCardProps {
  post: PostResponse;
  headerActions?: ReactNode;
  className?: string;
}

/** A `PostResponse` in the v4 feed card (profile lists; the home feed in part 2). */
export function FeedPostCard({ post: initialPost, headerActions, className }: FeedPostCardProps) {
  const [post, setPost] = useState(initialPost);
  const [lastProp, setLastProp] = useState(initialPost);
  if (lastProp !== initialPost) {
    // A list refetch brought a newer copy of this post.
    setLastProp(initialPost);
    setPost(initialPost);
  }

  const author = toPostAuthor(post.author);
  const href = postPath(post.id);

  return (
    <PostCard
      layout="card"
      className={className}
      author={author}
      authorHref={profilePath(post.author.username)}
      href={href}
      timestamp={formatPostAge(post.created_at)}
      dateTime={post.created_at}
      edited={post.edited_at ? (editedTooltip(post) ?? true) : false}
      aiAssisted={post.ai_assisted}
      headerActions={headerActions}
      attachments={
        post.media.length > 0 ? (
          <PostMedia
            media={post.media}
            ownerLabel={`${author.name}'s post`}
            onExpired={async () => setPost(await getPost(post.id))}
          />
        ) : undefined
      }
      actions={<PostActionPills postUrl={href} />}
    >
      {post.body ? <p className="aic-post-text-body">{post.body}</p> : null}
    </PostCard>
  );
}
