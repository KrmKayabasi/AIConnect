import { OwnerMenu } from '@/components/ui';
import { postPath } from '../utils/postFormat';

export interface PostOwnerMenuProps {
  postId: string;
  onDelete: () => void;
}

/** The author's ··· menu on a post: Edit post, Copy link, Delete post. */
export function PostOwnerMenu({ postId, onDelete }: PostOwnerMenuProps) {
  const path = postPath(postId);
  return (
    <OwnerMenu
      label="More actions for this post"
      noun="post"
      path={path}
      editPath={`${path}/edit`}
      onDelete={onDelete}
    />
  );
}
