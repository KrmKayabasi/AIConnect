import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { STUB_DEFAULT_USER } from '../context/auth-context';

export function EditProfilePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const activeUser = user ?? STUB_DEFAULT_USER;

  return (
    <section className="aic-reading-width mx-auto">
      <div className="mb-3">
        <Link to="/profile" className="small text-secondary text-decoration-none">
          &larr; Back to profile
        </Link>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <h1 className="h3 mb-1">Edit profile</h1>
          <p className="text-secondary mb-0">Choose how you appear to the community.</p>
        </div>
        <span className="badge bg-secondary-subtle text-secondary-emphasis">
          D-05 · WBS-4.4 Placeholder (05 / Edit profile)
        </span>
      </div>

      <div className="card shadow-sm border-0">
        <div className="card-body p-4">
          <div className="d-flex align-items-center gap-3 pb-3 mb-3 border-bottom">
            <span className="aic-avatar aic-avatar-lg">{activeUser.initials}</span>
            <div>
              <div className="d-flex align-items-center gap-2 mb-1">
                <button type="button" className="btn btn-outline-secondary btn-sm" disabled>
                  Change photo
                </button>
                <span className="small text-secondary">Remove</span>
              </div>
              <div className="small text-secondary">
                Avatar upload to MinIO will be connected in WBS-4.3 / WBS-4.4.
              </div>
            </div>
          </div>

          <div className="mb-3">
            <label htmlFor="edit-display-name" className="form-label small fw-medium">
              Display name
            </label>
            <input
              id="edit-display-name"
              type="text"
              className="form-control"
              defaultValue={activeUser.displayName}
            />
          </div>

          <div className="mb-3">
            <label htmlFor="edit-bio" className="form-label small fw-medium">
              Bio
            </label>
            <textarea
              id="edit-bio"
              rows={3}
              className="form-control"
              defaultValue={activeUser.bio}
            />
          </div>

          <div className="mb-4">
            <label className="form-label small fw-medium d-block">Interests</label>
            <div className="d-flex flex-wrap gap-2 p-2 border rounded">
              {(activeUser.interests ?? []).map((tag) => (
                <span key={tag} className="badge bg-light text-secondary border fw-normal">
                  {tag} &times;
                </span>
              ))}
              <span className="small text-secondary align-self-center ms-1">+ Add tag</span>
            </div>
          </div>

          <div className="d-flex justify-content-end gap-2 pt-3 border-top">
            <Link to="/profile" className="btn btn-outline-secondary">
              Cancel
            </Link>
            <button type="button" className="btn btn-dark" onClick={() => navigate('/profile')}>
              Save changes
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
