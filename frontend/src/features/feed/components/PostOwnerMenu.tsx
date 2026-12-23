import { OwnerMenu } from '@/components/ui';
import { postPath } from '../utils/postFormat';

export interface PostOwnerMenuProps {
  postId: string;
  /** A community admin can delete a member's post but not edit it (FR-85). */
  canEdit?: boolean;
  onDelete: () => void;
}

/** The ··· menu on a post: Edit post, Copy link, Delete post. */
export function PostOwnerMenu({ postId, canEdit = true, onDelete }: PostOwnerMenuProps) {
  const path = postPath(postId);
  return (
    <OwnerMenu
      label="More actions for this post"
      noun="post"
      path={path}
      editPath={canEdit ? `${path}/edit` : undefined}
      onDelete={onDelete}
    />
  );
}
