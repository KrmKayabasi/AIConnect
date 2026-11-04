import { Link, useParams } from 'react-router-dom';
import { Avatar } from '@/components/ui';

export function PostDetailPage() {
  const { postId } = useParams<{ postId: string }>();

  return (
    <section className="aic-reading-width mx-auto">
      <div className="d-flex justify-content-between align-items-center mb-3">
        <Link to="/" className="small text-secondary text-decoration-none">
          &larr; Back to feed
        </Link>
        <span className="badge bg-secondary-subtle text-secondary-emphasis">
          D-06 · WBS-5.5 Placeholder (08 / Post #{postId ?? '1'})
        </span>
      </div>

      <div className="card shadow-sm border-0 mb-4">
        <div className="card-body p-4">
          <div className="d-flex justify-content-between align-items-start mb-3">
            <div className="d-flex align-items-center gap-2">
              <Link to="/profile" className="text-decoration-none d-inline-flex">
                <Avatar name="Alperen KARA" initials="AK" decorative />
              </Link>
              <div>
                <Link to="/profile" className="fw-semibold small text-dark text-decoration-none">
                  Alperen KARA
                </Link>
                <div className="text-secondary small">@alperen &middot; 5 min ago</div>
              </div>
            </div>
            <span className="small text-secondary">Edit &middot; Delete</span>
          </div>

          <h1 className="h5 mb-2">A small experiment with open models.</h1>
          <p className="text-secondary mb-3">
            Sharing what I learned about evaluation and real-world use. Full post detail and comment
            threads will be connected in WBS-5.3 and WBS-5.5.
          </p>

          <div className="pt-2 border-top small text-secondary">Like 12 &middot; Comments 1</div>
        </div>
      </div>

      <h2 className="h6 mb-3">Comments</h2>
      <div className="card shadow-sm border-0">
        <div className="card-body p-4">
          <div className="d-flex align-items-center gap-2 mb-2">
            <Link to="/u/mira" className="text-decoration-none d-inline-flex">
              <Avatar name="Mira Chen" initials="MC" decorative />
            </Link>
            <div>
              <Link to="/u/mira" className="fw-semibold small text-dark text-decoration-none">
                Mira Chen
              </Link>
              <div className="text-secondary small">Just now</div>
            </div>
          </div>
          <p className="small mb-0">Would love to see the evaluation setup!</p>
        </div>
      </div>
    </section>
  );
}
