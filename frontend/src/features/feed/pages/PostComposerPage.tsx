import { Link } from 'react-router-dom';
import { Avatar, FormField } from '@/components/ui';
import { useAuth } from '@features/account';

export function PostComposerPage() {
  const { user } = useAuth();

  return (
    <section className="aic-reading-width mx-auto">
      <div className="mb-3">
        <Link to="/" className="small text-secondary text-decoration-none">
          &larr; Back to feed
        </Link>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h1 className="h3 mb-1">Create a post</h1>
          <p className="text-secondary mb-0">Share an idea with your community.</p>
        </div>
        <span className="badge bg-secondary-subtle text-secondary-emphasis">
          D-06 · WBS-5.5 Placeholder (07 / Post composer)
        </span>
      </div>

      <div className="card shadow-sm border-0">
        <div className="card-body p-4">
          <div className="d-flex align-items-center gap-2 mb-3">
            <Avatar
              name={user?.displayName ?? 'Alperen KARA'}
              initials={user?.initials ?? 'AK'}
              src={user?.avatarUrl}
            />
            <div>
              <div className="fw-semibold small">{user?.displayName ?? 'Alperen KARA'}</div>
              <div className="text-secondary small">@{user?.username ?? 'alperen'}</div>
            </div>
          </div>

          <FormField
            as="textarea"
            id="composer-body"
            label="Post text"
            rows={4}
            placeholder="Write about an AI experiment, benchmark, or paper..."
          />

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
            <button type="button" className="btn btn-outline-secondary btn-sm" disabled>
              + Add image / video
            </button>
            <span className="small text-secondary">Images and videos supported (WBS-5.1)</span>
          </div>

          <div className="p-3 rounded-2 bg-light border d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
            <div>
              <div className="fw-medium small">Want a second perspective?</div>
              <div className="text-secondary small">
                Uses your draft/media. You review every suggestion before publishing.
              </div>
            </div>
            <Link to="/ai-assistant" className="btn btn-outline-primary btn-sm">
              AI suggestions
            </Link>
          </div>

          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 border-top">
            <span className="small text-secondary">Only you can publish this post.</span>
            <div className="d-flex gap-2">
              <Link to="/" className="btn btn-outline-secondary">
                Cancel
              </Link>
              <Link to="/posts/1" className="btn btn-primary">
                Publish (Placeholder)
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
