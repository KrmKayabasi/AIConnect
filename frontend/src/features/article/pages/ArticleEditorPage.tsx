import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BackIcon,
  ErrorAlert,
  FormField,
  MarkdownSplitEditor,
  SubmitActions,
  TagPicker,
} from '@/components/ui';
import {
  ARTICLE_BODY_MAX_LENGTH,
  ARTICLE_BODY_MIN_LENGTH,
  ARTICLE_MAX_TAGS,
  ARTICLE_MIN_TAGS,
  ARTICLE_TITLE_MAX_LENGTH,
  ARTICLE_TITLE_MIN_LENGTH,
} from '@/config/articles';
import { useAuth } from '@features/account';
import { ApiError } from '@shared/api/client';
import {
  DiscardChangesModal,
  EditorLoading,
  EditorUnavailable,
  useDocumentEditor,
} from '@shared/editor';
import type { ArticleResponse, TagResponse, TopicResponse } from '@/types/article';
import { createArticle, updateArticle } from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { useArticle, useArticleTags, useTopics } from '../hooks/articleQueries';
import { articlePath, readingMinutes } from '../utils/articleFormat';

export interface ArticleEditorPageProps {
  mode: 'create' | 'edit';
}

const LIMITS = {
  title: { min: ARTICLE_TITLE_MIN_LENGTH, max: ARTICLE_TITLE_MAX_LENGTH },
  body: { min: ARTICLE_BODY_MIN_LENGTH, max: ARTICLE_BODY_MAX_LENGTH },
  tags: { min: ARTICLE_MIN_TAGS, max: ARTICLE_MAX_TAGS },
};

interface ArticleEditorFormProps {
  mode: 'create' | 'edit';
  initialArticle?: ArticleResponse;
  topics: TopicResponse[];
  tags: TagResponse[];
  taxonomyLoading: boolean;
  taxonomyError: boolean;
  taxonomyRefetching: boolean;
  onRetryTaxonomy: () => void;
}

function ArticleEditorForm({
  mode,
  initialArticle,
  topics,
  tags,
  taxonomyLoading,
  taxonomyError,
  taxonomyRefetching,
  onRetryTaxonomy,
}: ArticleEditorFormProps) {
  const queryClient = useQueryClient();
  const initialTopicId = initialArticle?.topic?.id ?? '';
  const [topicId, setTopicId] = useState(initialTopicId);

  const editor = useDocumentEditor({
    mode,
    initial: initialArticle,
    limits: LIMITS,
    bodyLabel: 'Article body',
    extra: {
      name: 'topic_id',
      error: topicId ? null : 'Select a topic.',
      isDirty: topicId !== initialTopicId,
    },
    backHref: mode === 'edit' && initialArticle ? articlePath(initialArticle.id) : '/articles',
    submitBlocked: taxonomyLoading,
    save: async (base) => {
      const payload = { ...base, topic_id: topicId };
      const saved =
        mode === 'edit' && initialArticle
          ? await updateArticle(initialArticle.id, payload)
          : await createArticle(payload);

      queryClient.setQueryData(articleKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: articleKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: articleKeys.userArticles(saved.author.id) });
      return articlePath(saved.id);
    },
    describeError: (caught) =>
      caught instanceof ApiError && caught.status === 403
        ? caught.detail || 'Only the author can edit this article.'
        : 'The article was not saved. Your draft text is kept; try again.',
  });
  const { body: bodyMd, isSubmitting } = editor;

  const topicChoices =
    initialArticle?.topic && !topics.some((topic) => topic.id === initialArticle.topic?.id)
      ? [initialArticle.topic, ...topics]
      : topics;

  const words = bodyMd.trim() ? bodyMd.trim().split(/\s+/).length : 0;

  return (
    <div className="aic-article-editor-shell">
      <form ref={editor.formRef} onSubmit={editor.handleSubmit} noValidate>
        <header className="aic-article-editor-bar">
          <button
            type="button"
            className="aic-icon-button"
            aria-label="Back"
            onClick={editor.cancel}
            disabled={isSubmitting}
          >
            <BackIcon size={18} aria-hidden="true" />
          </button>
          <div className="aic-article-editor-bar-title">
            <h1>{mode === 'edit' ? 'Edit article' : 'New article'}</h1>
            <span>{mode === 'edit' ? 'Published' : 'Not published yet'}</span>
          </div>
          <div className="aic-article-editor-header-actions">
            <SubmitActions
              submitLabel={mode === 'edit' ? 'Save changes' : 'Publish article'}
              pendingLabel={mode === 'edit' ? 'Saving…' : 'Publishing…'}
              pending={isSubmitting}
              submitDisabled={taxonomyLoading}
              onCancel={editor.cancel}
            />
          </div>
        </header>

        {taxonomyError ? (
          <ErrorAlert
            className="mb-3"
            title="Could not load topics or tags"
            message="Topics and tags are needed before saving. Your draft text is kept."
            onRetry={onRetryTaxonomy}
            isRetrying={taxonomyRefetching}
          />
        ) : null}

        {editor.submitError ? (
          <ErrorAlert
            className="mb-3"
            message={editor.submitError}
            onDismiss={editor.dismissSubmitError}
          />
        ) : null}

        <div className="aic-article-editor-grid">
          <div className="aic-article-sheet aic-article-editor-sheet">
            <FormField
              {...editor.titleProps}
              id="article-title"
              wrapperClassName="aic-article-editor-title"
              disabled={isSubmitting}
              placeholder="Title"
            />

            <p className="aic-article-editor-stats" aria-live="polite">
              Markdown · {words.toLocaleString('en')} {words === 1 ? 'word' : 'words'} ·{' '}
              {readingMinutes(bodyMd)} min read
            </p>

            <MarkdownSplitEditor
              {...editor.bodyProps}
              label="Markdown"
              placeholder="Write your article in Markdown..."
              disabled={isSubmitting}
              rows={14}
            />
          </div>

          <aside className="aic-card aic-article-settings" aria-labelledby="article-settings-title">
            <h2 id="article-settings-title" className="aic-article-settings-title">
              Article settings
            </h2>
            <FormField
              as="select"
              id="article-topic"
              name="topic_id"
              label="Topic"
              wrapperClassName="mb-0"
              value={topicId}
              onChange={(event) => {
                setTopicId(event.target.value);
                editor.touch('topic_id');
                editor.clearApiError('topic_id');
              }}
              onBlur={() => editor.touch('topic_id')}
              error={editor.errorOf('topic_id')}
              disabled={isSubmitting || taxonomyLoading}
              required
            >
              <option value="">{taxonomyLoading ? 'Loading topics…' : 'Select a topic...'}</option>
              {topicChoices.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </FormField>

            <TagPicker
              {...editor.tagProps}
              id="article-tag-select"
              allTags={tags}
              isLoading={taxonomyLoading}
              disabled={isSubmitting}
            />
            <p className="aic-article-settings-hint">
              The first image in your text is also the cover:{' '}
              <code>![What it shows](https://…)</code>
            </p>
          </aside>
        </div>
      </form>

      <DiscardChangesModal noun="article" {...editor.discardProps} />
    </div>
  );
}

/** Create (`/articles/new`) and edit (`/articles/:articleId/edit`) article editor (board 12). */
export function ArticleEditorPage({ mode }: ArticleEditorPageProps) {
  const { articleId } = useParams<{ articleId: string }>();
  const { user } = useAuth();
  const articleQuery = useArticle(mode === 'edit' ? articleId : undefined);
  const topicsQuery = useTopics();
  const tagsQuery = useArticleTags();

  const taxonomyLoading = topicsQuery.isPending || tagsQuery.isPending;
  const taxonomyError = topicsQuery.isError || tagsQuery.isError;
  const retryTaxonomy = () => {
    if (topicsQuery.isError) {
      void topicsQuery.refetch();
    }
    if (tagsQuery.isError) {
      void tagsQuery.refetch();
    }
  };

  if (mode === 'edit') {
    if (articleQuery.isPending) {
      return <EditorLoading noun="article" />;
    }

    const notFound =
      articleQuery.isError &&
      articleQuery.error instanceof ApiError &&
      articleQuery.error.status === 404;

    if (notFound) {
      return (
        <EditorUnavailable
          title="This article isn't available"
          description="It may have been deleted by its author."
          linkTo="/articles"
          linkLabel="Back to articles"
        />
      );
    }

    if (!articleQuery.data) {
      return (
        <div className="aic-page-main aic-reading-width">
          <ErrorAlert
            title="Could not load the article"
            message="Check your connection and try again."
            onRetry={() => void articleQuery.refetch()}
            isRetrying={articleQuery.isRefetching}
          />
        </div>
      );
    }

    if (user && articleQuery.data.author.id !== user.id) {
      return (
        <EditorUnavailable
          title="Editing is limited to the author"
          description="Only the member who published this article can edit it."
          linkTo={articlePath(articleQuery.data.id)}
          linkLabel="Back to article"
        />
      );
    }
  }

  return (
    <ArticleEditorForm
      key={mode === 'edit' && articleQuery.data ? articleQuery.data.id : 'new'}
      mode={mode}
      initialArticle={mode === 'edit' ? articleQuery.data : undefined}
      topics={topicsQuery.data ?? []}
      tags={tagsQuery.data ?? []}
      taxonomyLoading={taxonomyLoading}
      taxonomyError={taxonomyError}
      taxonomyRefetching={topicsQuery.isRefetching || tagsQuery.isRefetching}
      onRetryTaxonomy={retryTaxonomy}
    />
  );
}
