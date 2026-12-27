import { CommunityCover } from './CommunityCover';
import { Link } from 'react-router-dom';
import { flattenPages } from '@shared/utils/pages';
import { memberLabel, pathFor, useCollection, type Community } from '../api/community';

export interface NewCommunitiesWidgetProps {
  enabled?: boolean;
  limit?: number;
}

/** The newest communities the member is not in yet. An extra: hidden while loading or on error. */
export function NewCommunitiesWidget({ enabled = true, limit = 3 }: NewCommunitiesWidgetProps) {
  const query = useCollection<Community>('/communities', enabled);
  const communities = flattenPages(query.data)
    .filter((community) => !community.joined_by_me)
    .slice(0, limit);

  if (communities.length === 0) {
    return null;
  }
  return (
    <section className="aic-card" aria-labelledby="new-communities-heading">
      <div className="aic-rec-widget-header mb-3">
        <h2 id="new-communities-heading" className="aic-card-title mb-0">
          New communities
        </h2>
        <Link to="/communities" className="aic-rec-see-all">
          See all
        </Link>
      </div>
      <ul className="aic-new-communities">
        {communities.map((community) => (
          <li key={community.id}>
            <CommunityCover
              joined={community.joined_by_me}
              name={community.name}
              url={community.cover_image_url}
            />
            <div>
              <Link to={pathFor(community.id)} className="aic-new-community-name">
                {community.name}
              </Link>
              {community.description ? (
                <p className="aic-new-community-text">{community.description}</p>
              ) : null}
              <span className="aic-new-community-count">{memberLabel(community.member_count)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
