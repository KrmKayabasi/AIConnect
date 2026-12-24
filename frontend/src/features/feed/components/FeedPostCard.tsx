import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { PostCard } from '@/components/ui';
import { useAuth } from '@features/account';
import type { PostResponse } from '@/types/feed';
import { communityPath, profilePath } from '@shared/utils/paths';
import { getPost } from '../api/feedApi';
import { feedKeys } from '../api/queryKeys';
import {
  editedTooltip,
  formatPostAge,
  formatPostDate,
  postPath,
  toPostAuthor,
} from '../utils/postFormat';
import { PostActionPills } from './PostActionPills';
import { PostMedia } from './PostMedia';

export interface FeedPostCardProps {
  post: PostResponse;
  headerActions?: ReactNode;
  className?: string;
  /** Off on the community's own page, where every post is from it. */
  showCommunity?: boolean;
}

/** A `PostResponse` in the v4 feed card (home feed and profile lists). */
export function FeedPostCard({
  post: initialPost,
  headerActions,
  className,
  showCommunity = true,
}: FeedPostCardProps) {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [post, setPost] = useState(initialPost);
  const [lastProp, setLastProp] = useState(initialPost);
  if (lastProp !== initialPost) {
    // A list refetch brought a newer copy of this post.
    setLastProp(initialPost);
    setPost(initialPost);
  }

  const navigate = useNavigate();
  const author = toPostAuthor(post.author);
  const href = postPath(post.id);
  const community = showCommunity ? post.community : null;

  const refreshMedia = async () => {
    if (isAuthenticated) {
      setPost(await getPost(post.id));
    } else {
      // A single post needs a session; the Latest feed the visitor is reading does not.
      await queryClient.invalidateQueries({ queryKey: feedKeys.latest() });
    }
  };

  return (
    <PostCard
      layout="card"
      onOpen={(newTab) => (newTab ? window.open(href, '_blank', 'noopener') : navigate(href))}
      className={className}
      author={author}
      authorHref={profilePath(post.author.username)}
      community={community?.name}
      communityHref={community ? communityPath(community.id) : undefined}
      href={href}
      timestamp={formatPostAge(post.created_at)}
      dateTime={post.created_at}
      timeInActions
      edited={post.edited_at ? (editedTooltip(post) ?? true) : false}
      aiAssisted={post.ai_assisted}
      headerActions={headerActions}
      attachments={
        post.media.length > 0 ? (
          <PostMedia
            media={post.media}
            ownerLabel={`${author.name}'s post`}
            onExpired={refreshMedia}
          />
        ) : undefined
      }
      actions={
        <PostActionPills
          postId={post.id}
          postUrl={href}
          likedByMe={post.liked_by_me}
          likeCount={post.like_count}
          commentCount={post.comment_count}
          shareText={post.body ?? ''}
          time={
            <Link to={href} className="aic-post-link">
              <time dateTime={post.created_at}>{formatPostDate(post.created_at)}</time>
            </Link>
          }
        />
      }
    >
      {post.body ? <p className="aic-post-text-body">{post.body}</p> : null}
    </PostCard>
  );
}
