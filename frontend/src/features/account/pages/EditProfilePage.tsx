import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, ConfirmModal, FormField } from '@/components/ui';
import { useAuth } from '../hooks/useAuth';
import { STUB_DEFAULT_USER } from '../context/auth-context';

export function EditProfilePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const activeUser = user ?? STUB_DEFAULT_USER;

  const [displayName, setDisplayName] = useState(activeUser.displayName);
  const [bio, setBio] = useState(activeUser.bio ?? '');
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const isDirty = displayName !== activeUser.displayName || bio !== (activeUser.bio ?? '');

  const handleCancelClick = () => {
    if (isDirty) {
      setShowDiscardModal(true);
      return;
    }
    navigate('/profile');
  };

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
            <Avatar name={activeUser.displayName} initials={activeUser.initials} size="lg" />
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

          <FormField
            id="edit-display-name"
            label="Display name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />

          <FormField
            as="textarea"
            id="edit-bio"
            label="Bio"
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />

          <div className="mb-4">
            <span className="form-label small fw-medium d-block">Interests</span>
            <div className="d-flex flex-wrap gap-2 p-2 border rounded-2">
              {(activeUser.interests ?? []).map((tag) => (
                <span key={tag} className="badge bg-light text-secondary border fw-normal">
                  {tag} &times;
                </span>
              ))}
              <span className="small text-secondary align-self-center ms-1">+ Add tag</span>
            </div>
          </div>

          <div className="d-flex justify-content-end gap-2 pt-3 border-top">
            <button type="button" className="btn btn-outline-secondary" onClick={handleCancelClick}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!displayName.trim()}
              onClick={() => navigate('/profile')}
            >
              Save changes
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={showDiscardModal}
        title="Discard unsaved changes?"
        description="You changed your profile details. Leaving this page will discard your edits."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onConfirm={() => {
          setShowDiscardModal(false);
          navigate('/profile');
        }}
        onCancel={() => setShowDiscardModal(false)}
      />
    </section>
  );
}
