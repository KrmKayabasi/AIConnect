import type { InterestTag } from '@/types/account';
import { SectionArt } from '@/components/motion/SectionArt';
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { EditIcon, EmptyState, ErrorAlert, LoadMore, RowSkeleton } from '@/components/ui';
import {
  RECOMMENDATION_CONTENT_PAGE_SIZE,
  RECOMMENDATION_USERS_PAGE_SIZE,
} from '@/config/recommendations';
import { InterestPicker, useAuth, useProfile } from '@features/account';
import { NewCommunitiesWidget } from '@features/community';
import { issueListFilterPath } from '@features/issue';
import type { ArticleRecommendation, IssueRecommendation } from '@/types/recommendation';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { flattenPages } from '@shared/utils/pages';
import { ArticleRow, ExploreSection, IssueRow, LeadArticle } from '../components/ExploreItems';
import { InterestPanel } from '../components/InterestPanel';
import { WhoToFollowWidget } from '../components/WhoToFollowWidget';
import { useInfiniteContentRecommendations } from '../hooks/recommendationQueries';

const LEAD_ARTICLES = 2;
const OPEN_ISSUE_ROWS = 3;

/**
 * Explore (`/explore`, WBS-9.4, FR-54 to FR-56). Source: Paper > AIConnect > "Explore — yeni
 * yorum". One list of suggestions, laid out by use: the two newest articles side by side, open
 * issues the member could answer, then the rest in order. The member's interests narrow the page to one
 * topic (`?tag=`) and can be edited in place.
 */
export function RecommendationsPage() {
  const { isAuthenticated, user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const isDesktop = useMediaQuery('(min-width: 1200px)');
  const [preview, previewTag] = useState<InterestTag>();
  const [space, setSpace] = useState(false);
  const [editing, setEditing] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const profileQuery = useProfile(user?.username);
  const interests = profileQuery.data?.interest_tags;
  const interestIds = useMemo(() => new Set(interests?.map((tag) => tag.id)), [interests]);
  const tagId = searchParams.get('tag');
  const activeTag = interests?.find((tag) => tag.id === tagId);
  // A shared or reloaded `?tag=` waits for the interests instead of flashing "For you".
  const resolvingTag = Boolean(tagId) && profileQuery.isPending;

  const contentQuery = useInfiniteContentRecommendations(
    isAuthenticated,
    RECOMMENDATION_CONTENT_PAGE_SIZE,
  );
  const items = flattenPages(contentQuery.data);
  // Both come from the first page, so "Load more" only ever adds rows at the end.
  const firstPage = contentQuery.data?.pages[0]?.items ?? [];
  const leads = firstPage
    .filter((item): item is ArticleRecommendation => item.type === 'article')
    .slice(0, LEAD_ARTICLES);
  const openIssues = firstPage
    .filter((item): item is IssueRecommendation => item.type === 'issue' && item.status === 'open')
    .slice(0, OPEN_ISSUE_ROWS);
  const placed = new Set([...leads, ...openIssues].map((item) => item.id));
  const rest = items.filter((item) => !placed.has(item.id));

  const selectTag = (id: string | null) => setSearchParams(id ? { tag: id } : {});
  const closePicker = () => {
    setEditing(false);
    previewTag(undefined);
    setSpace(false);
    titleRef.current?.focus();
  };

  const people = (
    <WhoToFollowWidget
      enabled={isAuthenticated}
      limit={RECOMMENDATION_USERS_PAGE_SIZE}
      expandable
    />
  );
  const inlineWidgets = isDesktop ? null : (
    <div className="aic-home-inline-widgets">
      {people}
      <div>
        <NewCommunitiesWidget enabled={isAuthenticated} />
      </div>
    </div>
  );

  const chip = (id: string | null, name: string) => (
    <button
      key={id ?? 'for-you'}
      type="button"
      className="aic-chip"
      aria-pressed={(activeTag?.id ?? null) === id}
      onClick={() => selectTag(id)}
    >
      {name}
    </button>
  );

  const forYou = (
    <>
      {contentQuery.isPending ? (
        <div aria-busy="true" aria-label="Loading recommendations">
          <RowSkeleton rows={4} />
        </div>
      ) : null}

      {contentQuery.isError && !contentQuery.data ? (
        <ErrorAlert
          title="Could not load recommendations"
          message="Check your connection and try again."
          onRetry={() => void contentQuery.refetch()}
          isRetrying={contentQuery.isRefetching}
        />
      ) : null}

      {contentQuery.data && items.length === 0 && !contentQuery.hasNextPage ? (
        <EmptyState
          title="Nothing to suggest yet"
          description="Articles and issues from other members will show up here."
          action={
            <div className="d-flex gap-2 flex-wrap justify-content-center">
              <Link to="/articles" className="btn aic-btn-surface btn-sm">
                Browse articles
              </Link>
              <Link to="/issues" className="btn btn-primary btn-sm">
                Browse issues
              </Link>
            </div>
          }
        />
      ) : null}

      {leads.length > 0 ? (
        <div className="aic-explore-leads">
          {leads.map((item) => (
            <LeadArticle key={item.id} item={item} interestIds={interestIds} />
          ))}
        </div>
      ) : null}

      {openIssues.length > 0 ? (
        <ExploreSection
          id="explore-open-issues"
          title={interestIds.size > 0 ? 'Open issues you could answer' : 'New open issues'}
          linkTo={issueListFilterPath({ status: 'open' })}
          linkLabel={isDesktop ? 'All open issues' : 'See all'}
        >
          {openIssues.map((item) => (
            <IssueRow key={item.id} item={item} interestIds={interestIds} />
          ))}
        </ExploreSection>
      ) : null}

      {inlineWidgets}

      {rest.length > 0 ? (
        <ExploreSection
          id="explore-more"
          title={interestIds.size > 0 ? 'More for you' : 'More that is new'}
        >
          {rest.map((item) =>
            item.type === 'article' ? (
              <ArticleRow key={item.id} item={item} interestIds={interestIds} />
            ) : (
              <IssueRow key={item.id} item={item} interestIds={interestIds} />
            ),
          )}
        </ExploreSection>
      ) : null}

      <LoadMore
        query={contentQuery}
        errorMessage="More recommendations did not load."
        className="aic-home-more"
      />
    </>
  );

  const showPicker = Boolean(interests) && (editing || interests?.length === 0);

  return (
    <div className="aic-page-grid aic-home aic-explore">
      <div className="aic-page-main">
        <header className="aic-explore-head">
          <div className="aic-page-header section-mast">
            <h1 ref={titleRef} tabIndex={-1} className="aic-explore-heading">
              Explore
            </h1>
            <SectionArt model="compass" />
          </div>
          {interests && interests.length > 0 && !editing ? (
            <>
              <div className="aic-explore-chips" role="group" aria-label="Interests">
                {chip(null, 'For you')}
                {interests.map((tag) => chip(tag.id, tag.name))}
              </div>
              <button
                type="button"
                className="orbit-tool"
                onClick={() => {
                  setSpace(true);
                  setEditing(true);
                }}
              >
                ✧ Galaxy view
              </button>
              <button type="button" className="aic-explore-edit" onClick={() => setEditing(true)}>
                <EditIcon size={16} aria-hidden="true" />
                Edit interests
              </button>
            </>
          ) : null}
        </header>

        {showPicker && user && interests ? (
          <InterestPicker
            galaxy={space}
            onExplore={previewTag}
            username={user.username}
            interests={interests}
            onSaved={closePicker}
            onCancel={interests.length > 0 ? closePicker : undefined}
          />
        ) : null}

        {preview ? (
          <InterestPanel tag={preview} />
        ) : resolvingTag ? (
          <div aria-busy="true" aria-label="Loading recommendations">
            <RowSkeleton rows={4} />
          </div>
        ) : activeTag ? (
          <>
            <InterestPanel tag={activeTag} />
            {inlineWidgets}
          </>
        ) : (
          forYou
        )}
      </div>

      {isDesktop ? (
        <aside className="aic-page-rail" aria-label="People and communities">
          {people}
          <NewCommunitiesWidget enabled={isAuthenticated} />
        </aside>
      ) : null}
    </div>
  );
}
