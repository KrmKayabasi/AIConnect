import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ErrorAlert } from '@/components/ui';
import {
  ISSUE_BODY_MAX_LENGTH,
  ISSUE_BODY_MIN_LENGTH,
  ISSUE_MAX_TAGS,
  ISSUE_MIN_TAGS,
  ISSUE_TITLE_MAX_LENGTH,
  ISSUE_TITLE_MIN_LENGTH,
} from '@/config/issues';
import { useAuth } from '@features/account';
import { useDocumentImages } from '@features/feed';
import { ApiError } from '@shared/api/client';
import {
  DocumentEditor,
  EditorLoading,
  EditorUnavailable,
  useDocumentEditor,
} from '@shared/editor';
import type { TagResponse } from '@/types/article';
import type { IssueResponse } from '@/types/issue';
import { createIssue, updateIssue } from '../api/issueApi';
import { issueKeys } from '../api/queryKeys';
import { useIssue, useIssueTags } from '../hooks/issueQueries';
import { formatIssueError, issuePath } from '../utils/issueFormat';

export interface IssueEditorPageProps {
  mode: 'create' | 'edit';
}

const LIMITS = {
  title: { min: ISSUE_TITLE_MIN_LENGTH, max: ISSUE_TITLE_MAX_LENGTH },
  body: { min: ISSUE_BODY_MIN_LENGTH, max: ISSUE_BODY_MAX_LENGTH },
  tags: { min: ISSUE_MIN_TAGS, max: ISSUE_MAX_TAGS },
};

interface IssueEditorFormProps {
  mode: 'create' | 'edit';
  initialIssue?: IssueResponse;
  liveStatus?: IssueResponse['status'];
  tags: TagResponse[];
  taxonomyLoading: boolean;
  taxonomyError: boolean;
  taxonomyRefetching: boolean;
  onRetryTaxonomy: () => void;
  onClosedConflict: () => void;
}

function IssueEditorForm({
  mode,
  initialIssue,
  liveStatus,
  tags,
  taxonomyLoading,
  taxonomyError,
  taxonomyRefetching,
  onRetryTaxonomy,
  onClosedConflict,
}: IssueEditorFormProps) {
  const queryClient = useQueryClient();
  const [closedConflict, setClosedConflict] = useState(false);
  const issueClosedNow = closedConflict || liveStatus === 'closed';

  const { user } = useAuth();
  const images = useDocumentImages(initialIssue?.media);
  const editor = useDocumentEditor({
    mode,
    initial: initialIssue,
    limits: LIMITS,
    bodyLabel: 'Description',
    backHref: mode === 'edit' && initialIssue ? issuePath(initialIssue.id) : '/issues',
    submitBlocked: taxonomyLoading || issueClosedNow,
    save: async (payload) => {
      const saved =
        mode === 'edit' && initialIssue
          ? await updateIssue(initialIssue.id, payload)
          : await createIssue(payload);

      images.dropUnused(payload.body_md);
      queryClient.setQueryData(issueKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: issueKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: issueKeys.userIssues(saved.author.id) });
      return issuePath(saved.id);
    },
    onDiscard: images.discard,
    describeError: (caught) => {
      if (!(caught instanceof ApiError) || caught.status !== 409) {
        return formatIssueError(
          caught,
          'The issue was not saved. Your draft text is kept; try again.',
        );
      }
      // Keep the editor mounted and read-only so unsent edits remain visible & copyable.
      setClosedConflict(true);
      onClosedConflict();
      if (mode === 'edit' && initialIssue) {
        void queryClient.invalidateQueries({ queryKey: issueKeys.detail(initialIssue.id) });
      }
      return (
        caught.detail ||
        'This issue is closed and can no longer be edited. Your draft is preserved below so you can copy it before leaving.'
      );
    },
  });
  const { body } = editor;
  const words = body.trim() ? body.trim().split(/\s+/).length : 0;

  return (
    <DocumentEditor
      editor={editor}
      noun="issue"
      heading={mode === 'edit' ? 'Edit issue' : 'New issue'}
      submitLabel={mode === 'edit' ? 'Save changes' : 'Open issue'}
      submitShort={mode === 'edit' ? 'Save' : 'Open'}
      pendingLabel={mode === 'edit' ? 'Saving…' : 'Opening…'}
      submitDisabled={taxonomyLoading || issueClosedNow}
      cancelLabel={issueClosedNow ? 'Back to issue' : 'Cancel'}
      readOnly={issueClosedNow}
      alerts={
        taxonomyError ? (
          <ErrorAlert
            title="Could not load tags"
            message="Tags are needed before saving. Your text is kept."
            onRetry={onRetryTaxonomy}
            isRetrying={taxonomyRefetching}
          />
        ) : null
      }
      tags={tags}
      tagsLoading={taxonomyLoading}
      titlePlaceholder="What goes wrong?"
      bodyLabel="Description in Markdown"
      bodyPlaceholder="What did you see, what is your setup, and what have you tried?"
      stats={`${words.toLocaleString('en')} ${words === 1 ? 'word' : 'words'}`}
      byline={
        <div className="aic-editor-byline">
          <Avatar
            name={user?.displayName ?? ''}
            initials={user?.initials}
            src={user?.avatarUrl}
            size="sm"
            tone="accent"
            decorative
          />
          <strong>{user?.displayName}</strong>
        </div>
      }
      images={images.editorImages}
    />
  );
}

/** Create (`/issues/new`) and edit (`/issues/:issueId/edit`) issue editor (boards 12 & 14). */
export function IssueEditorPage({ mode }: IssueEditorPageProps) {
  const { issueId } = useParams<{ issueId: string }>();
  const { user } = useAuth();
  const issueQuery = useIssue(mode === 'edit' ? issueId : undefined);
  const tagsQuery = useIssueTags();
  const [preservedIssueId, setPreservedIssueId] = useState<string | null>(null);

  if (mode === 'edit') {
    if (issueQuery.isPending) {
      return <EditorLoading noun="issue" />;
    }

    const notFound =
      issueQuery.isError && issueQuery.error instanceof ApiError && issueQuery.error.status === 404;

    if (notFound) {
      return (
        <EditorUnavailable
          title="This issue isn't available"
          description="It may have been deleted by its author."
          linkTo="/issues"
          linkLabel="Back to issues"
        />
      );
    }

    if (!issueQuery.data) {
      return (
        <div className="aic-page-main aic-reading-width">
          <ErrorAlert
            title="Could not load the issue"
            message={formatIssueError(issueQuery.error, 'Check your connection and try again.')}
            onRetry={() => void issueQuery.refetch()}
            isRetrying={issueQuery.isRefetching}
          />
        </div>
      );
    }

    if (user && issueQuery.data.author.id !== user.id) {
      return (
        <EditorUnavailable
          title="Editing is limited to the author"
          description="Only the member who opened this issue can edit it."
          linkTo={issuePath(issueQuery.data.id)}
          linkLabel="Back to issue"
        />
      );
    }

    if (issueQuery.data.status === 'closed' && preservedIssueId !== issueQuery.data.id) {
      return (
        <EditorUnavailable
          title="This issue is closed"
          description="Closed issues are read-only. Reopen the issue first if you want to edit its title, description, or tags."
          linkTo={issuePath(issueQuery.data.id)}
          linkLabel="Back to issue"
        />
      );
    }
  }

  return (
    <IssueEditorForm
      key={mode === 'edit' && issueQuery.data ? issueQuery.data.id : 'new'}
      mode={mode}
      initialIssue={mode === 'edit' ? issueQuery.data : undefined}
      liveStatus={mode === 'edit' ? issueQuery.data?.status : undefined}
      tags={tagsQuery.data ?? []}
      taxonomyLoading={tagsQuery.isPending}
      taxonomyError={tagsQuery.isError}
      taxonomyRefetching={tagsQuery.isRefetching}
      onRetryTaxonomy={() => void tagsQuery.refetch()}
      onClosedConflict={() => setPreservedIssueId(issueQuery.data?.id ?? null)}
    />
  );
}
