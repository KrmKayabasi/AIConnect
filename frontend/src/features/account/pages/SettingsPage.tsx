import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Avatar, ConfirmModal, EmptyState, ErrorAlert, LoadingSpinner } from '@/components/ui';
import {
  getMockOwnProfile,
  parseAccountApiError,
  parseMockStateParam,
  resetMockOwnProfile,
  type AccountMockState,
} from '../api/accountMocks';
import { useAuth } from '../hooks/useAuth';

export interface SettingsPageProps {
  /** Optional initial mock state ('default' | 'empty' | 'loading' | 'error'). */
  initialMockState?: AccountMockState;
  /** Optional custom handler for account deletion (WBS-4.3 / WBS-4.4b). */
  onDeleteAccount?: () => Promise<void>;
  /** Optional custom handler for signing out. */
  onSignOut?: () => Promise<void> | void;
}

const MOCK_STATES: AccountMockState[] = ['default', 'empty', 'loading', 'error'];

async function defaultDeleteAccountHandler(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 25);
  });
}

export function SettingsPage({
  initialMockState,
  onDeleteAccount,
  onSignOut,
}: SettingsPageProps = {}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryState = searchParams.get('state');
  const [mockState, setMockState] = useState<AccountMockState>(
    initialMockState ?? parseMockStateParam(queryState),
  );

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const deletingRef = useRef(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const ownProfile = getMockOwnProfile();
  const activeUsername = user?.username ?? ownProfile.username;
  const activeDisplayName = user?.displayName ?? ownProfile.display_name;
  const activeEmail = user?.email ?? ownProfile.email ?? `${activeUsername}@example.com`;
  const activeAvatarUrl = user ? (user.avatarUrl ?? null) : ownProfile.avatar_url;

  const handleStateChange = (nextState: AccountMockState) => {
    setMockState(nextState);
    const nextParams = new URLSearchParams(searchParams);
    if (nextState === 'default') {
      nextParams.delete('state');
    } else {
      nextParams.set('state', nextState);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleSignOut = async () => {
    if (isSigningOut || isDeleting) {
      return;
    }
    setIsSigningOut(true);
    try {
      if (onSignOut) {
        await onSignOut();
      }
      await logout({
        onBeforeStateClear: () => {
          navigate('/login', { replace: true });
        },
      });
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deletingRef.current) {
      return;
    }

    deletingRef.current = true;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const handler = onDeleteAccount ?? defaultDeleteAccountHandler;
      await handler();
      resetMockOwnProfile();
      setShowDeleteModal(false);
      await logout({
        onBeforeStateClear: () => {
          navigate('/register', {
            replace: true,
            state: {
              accountDeleted: true,
              message: 'Your account has been permanently deleted.',
            },
          });
        },
      });
    } catch (error) {
      const parsed = parseAccountApiError(error);
      setShowDeleteModal(false);
      setDeleteError(parsed.detail);
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <section className="aic-reading-width mx-auto" aria-label="Account settings">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <Link to="/profile" className="small text-secondary text-decoration-none">
          &larr; Back to profile
        </Link>

        <div
          className="btn-group btn-group-sm"
          role="group"
          aria-label="Settings mock state preview"
        >
          {MOCK_STATES.map((stateOption) => (
            <button
              key={stateOption}
              type="button"
              className={
                mockState === stateOption ? 'btn btn-secondary' : 'btn btn-outline-secondary'
              }
              aria-pressed={mockState === stateOption}
              onClick={() => handleStateChange(stateOption)}
            >
              {stateOption.charAt(0).toUpperCase() + stateOption.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-3">
        <h1 className="h3 mb-1">Account settings</h1>
        <p className="text-secondary mb-0">
          Manage your active session and permanent account actions.
        </p>
      </div>

      {mockState === 'loading' ? (
        <div className="card shadow-sm border-0 p-4">
          <LoadingSpinner size="lg" label="Loading account settings..." />
        </div>
      ) : null}

      {mockState === 'error' ? (
        <ErrorAlert
          title="Could not load account settings"
          message="We could not load your account settings from the account service. Please try again."
          onRetry={() => handleStateChange('default')}
        />
      ) : null}

      {mockState !== 'loading' && mockState !== 'error' ? (
        <>
          {deleteError ? (
            <ErrorAlert
              title="Could not delete account"
              message={deleteError}
              className="mb-3"
              retryLabel="Dismiss"
              onRetry={() => setDeleteError(null)}
            />
          ) : null}

          {mockState === 'empty' ? (
            <EmptyState
              compact
              className="mb-3"
              title="No custom account preferences saved"
              description="Your account is using default settings. You can still sign out of this session or permanently delete your account below."
            />
          ) : (
            <div className="card shadow-sm border-0 mb-3">
              <div className="card-body p-3 p-sm-4">
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
                  <div className="d-flex align-items-center gap-3">
                    <Avatar name={activeDisplayName} src={activeAvatarUrl} size="md" />
                    <div>
                      <div className="fw-semibold text-break">{activeDisplayName}</div>
                      <div className="small text-secondary text-break">
                        @{activeUsername} &middot; {activeEmail}
                      </div>
                    </div>
                  </div>
                  <Link to="/profile/edit" className="btn btn-outline-secondary btn-sm">
                    Edit profile
                  </Link>
                </div>
              </div>
            </div>
          )}

          <div className="card shadow-sm border-0 mb-3">
            <div className="card-body p-3 p-sm-4">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
                <div>
                  <h2 className="h5 mb-1">Session</h2>
                  <p className="text-secondary small mb-0">
                    Sign out of your current browser session on this device.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  disabled={isSigningOut || isDeleting}
                  aria-busy={isSigningOut}
                  onClick={() => void handleSignOut()}
                >
                  Sign out
                </button>
              </div>
            </div>
          </div>

          <div className="card shadow-sm border-danger-subtle">
            <div className="card-body p-3 p-sm-4">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
                <div>
                  <h2 className="h5 text-danger mb-1">Danger zone</h2>
                  <p className="text-secondary small mb-0">
                    Permanently delete your account, profile, and authored content. This action
                    cannot be undone.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={isSigningOut || isDeleting}
                  onClick={() => setShowDeleteModal(true)}
                >
                  Delete account
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      <ConfirmModal
        isOpen={showDeleteModal}
        title="Delete your account permanently?"
        description="Deleting your account permanently removes your profile, memberships, and authored content from AI Connect. This action cannot be undone."
        confirmLabel="Delete account"
        cancelLabel="Cancel"
        variant="danger"
        isConfirming={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!isDeleting) {
            setShowDeleteModal(false);
          }
        }}
      />
    </section>
  );
}
