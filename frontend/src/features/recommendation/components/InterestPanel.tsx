import type { ReactNode } from 'react';
import { ErrorAlert, RowSkeleton } from '@/components/ui';
import { articleListFilterPath, useArticles } from '@features/article';
import { IssueRow, issueListFilterPath, useIssues } from '@features/issue';
import type { TagResponse } from '@/types/article';
import { flattenPages } from '@shared/utils/pages';
import { ArticleRow, ExploreSection } from './ExploreItems';

const ROWS = 5;

interface ListStateProps {
  query: {
    isPending: boolean;
    isError: boolean;
    isRefetching: boolean;
    data: unknown;
    refetch: () => unknown;
  };
  noun: string;
  tagName: string;
  count: number;
  children: ReactNode;
}

function ListState({ query, noun, tagName, count, children }: ListStateProps) {
  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label={`Loading ${noun}`}>
        <RowSkeleton rows={2} />
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <ErrorAlert
        className="mb-0"
        title={`Could not load ${noun}`}
        message="Check your connection and try again."
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }
  if (count === 0) {
    return (
      <p className="aic-explore-none">
        No {noun} on {tagName} yet.
      </p>
    );
  }
  return children;
}

/** Explore narrowed to one interest: its newest articles and issues, from everyone. */
export function InterestPanel({ tag }: { tag: TagResponse }) {
  const articlesQuery = useArticles({ tagId: tag.id });
  const issuesQuery = useIssues({ tagId: tag.id });
  const articles = flattenPages(articlesQuery.data).slice(0, ROWS);
  const issues = flattenPages(issuesQuery.data).slice(0, ROWS);
  const interestIds = new Set([tag.id]);

  return (
    <>
      <ExploreSection
        id="explore-articles"
        title="Articles"
        linkTo={articleListFilterPath({ tagId: tag.id })}
        linkLabel={`All ${tag.name} articles`}
      >
        <ListState query={articlesQuery} noun="articles" tagName={tag.name} count={articles.length}>
          {articles.map((item) => (
            <ArticleRow key={item.id} item={item} interestIds={interestIds} />
          ))}
        </ListState>
      </ExploreSection>
      <ExploreSection
        id="explore-issues"
        title="Issues"
        linkTo={issueListFilterPath({ tagId: tag.id })}
        linkLabel={`All ${tag.name} issues`}
      >
        <ListState query={issuesQuery} noun="issues" tagName={tag.name} count={issues.length}>
          {issues.map((item) => (
            <IssueRow key={item.id} issue={item} preferredTagIds={interestIds} headingLevel="h3" />
          ))}
        </ListState>
      </ExploreSection>
    </>
  );
}
