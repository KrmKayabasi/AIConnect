import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ChevronDownIcon, ErrorAlert } from '@/components/ui';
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
  DocumentEditor,
  EditorLoading,
  EditorUnavailable,
  useDocumentEditor,
} from '@shared/editor';
import type { ArticleResponse, TagResponse, TopicResponse } from '@/types/article';
import { createArticle, updateArticle } from '../api/articleApi';
import { articleKeys } from '../api/queryKeys';
import { ArticleListPreview } from '../components/ArticleListPreview';
import { useArticle, useArticleTags, useTopics } from '../hooks/articleQueries';
import { useArticleImages } from '../hooks/useArticleImages';
import { articlePath, draftCard, readingMinutes } from '../utils/articleFormat';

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

  const { user } = useAuth();
  const images = useArticleImages(initialArticle?.media);

  const editor = useDocumentEditor({
    mode,
    initial: initialArticle,
    limits: LIMITS,
    bodyLabel: 'Article body',
    extra: {
      name: 'topic_id',
      error: topicId ? null : 'Choose a topic.',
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

      images.dropUnused(base.body_md);
      queryClient.setQueryData(articleKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: articleKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: articleKeys.userArticles(saved.author.id) });
      return articlePath(saved.id);
    },
    onDiscard: images.discard,
    describeError: (caught) =>
      caught instanceof ApiError && caught.status === 403
        ? caught.detail || 'Only the author can edit this article.'
        : 'The article was not saved. Your draft text is kept; try again.',
  });
  const { body, isSubmitting } = editor;
  const topicError = editor.errorOf('topic_id');

  const topicChoices =
    initialArticle?.topic && !topics.some((topic) => topic.id === initialArticle.topic?.id)
      ? [initialArticle.topic, ...topics]
      : topics;
  const topicName = topicChoices.find((topic) => topic.id === topicId)?.name;

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;
  const readTime = `${readingMinutes(body)} min read`;
  const title = editor.titleProps.value;

  return (
    <DocumentEditor
      editor={editor}
      noun="article"
      heading={mode === 'edit' ? 'Edit article' : 'New article'}
      submitLabel={mode === 'edit' ? 'Save changes' : 'Publish article'}
      submitShort={mode === 'edit' ? 'Save' : 'Publish'}
      pendingLabel={mode === 'edit' ? 'Saving…' : 'Publishing…'}
      submitDisabled={taxonomyLoading}
      alerts={
        taxonomyError ? (
          <ErrorAlert
            title="Could not load topics or tags"
            message="Topics and tags are needed before saving. Your draft text is kept."
            onRetry={onRetryTaxonomy}
            isRetrying={taxonomyRefetching}
          />
        ) : null
      }
      topic={
        <div className={`aic-editor-topic ${topicError ? 'is-invalid' : ''}`.trim()}>
          <label htmlFor="article-topic" className="visually-hidden">
            Topic (required)
          </label>
          {/* The pill shows the choice; the real select lies over it, invisible. */}
          <span aria-hidden="true" className={topicName ? undefined : 'is-empty'}>
            {taxonomyLoading ? 'Loading topics…' : (topicName ?? 'Choose a topic')}
          </span>
          <ChevronDownIcon />
          <select
            id="article-topic"
            name="topic_id"
            value={topicId}
            required
            disabled={isSubmitting || taxonomyLoading}
            aria-invalid={topicError ? true : undefined}
            aria-describedby="article-topic-error"
            onChange={(event) => {
              setTopicId(event.target.value);
              editor.touch('topic_id');
              editor.clearApiError('topic_id');
            }}
            onBlur={() => editor.touch('topic_id')}
          >
            <option value="">Choose a topic</option>
            {topicChoices.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </select>
        </div>
      }
      topicError={
        <p id="article-topic-error" className="aic-editor-topic-error">
          {topicError}
        </p>
      }
      tags={tags}
      tagsLoading={taxonomyLoading}
      titlePlaceholder="Title"
      bodyLabel="Article text in Markdown"
      bodyPlaceholder="Write your article…"
      stats={`${words.toLocaleString('en')} ${words === 1 ? 'word' : 'words'}`}
      readTime={words ? readTime : undefined}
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
          <span>
            <strong>{user?.displayName}</strong>
            {topicName ? ` in ${topicName}` : ''}, {readTime}
          </span>
        </div>
      }
      aside={
        <ArticleListPreview
          title={title}
          tag={editor.tagProps.selectedTags[0]?.name}
          {...draftCard(body, images.editorImages.urls)}
        />
      }
      guideNote="The first image in your article is also its cover in lists."
      images={images.editorImages}
    />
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
