import { useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { QueryClientContext } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import { formatRetryAfterMinutes, PASSWORD_MAX_LENGTH } from '@shared/utils/validators';
import { deleteAccount } from '../api/accountApi';
import { parseAccountApiError } from '../api/accountErrors';
import { useAuth } from '../hooks/useAuth';

export interface SettingsPageProps {
  /** Optional custom handler for account deletion (used in tests). */
  onDeleteAccount?: (password: string) => Promise<void>;
  /** Optional custom handler for signing out. */
  onSignOut?: () => Promise<void> | void;
}

export function SettingsPage({ onDeleteAccount, onSignOut }: SettingsPageProps = {}) {
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useContext(QueryClientContext);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState<string | null>(null);
  const [deleteDialogError, setDeleteDialogError] = useState<{
    title: string;
    message: string;
    variant: 'danger' | 'warning';
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [passwordFocusTick, setPasswordFocusTick] = useState(0);
  const deletingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!showDeleteModal) {
      return;
    }
    if (deletePasswordError || passwordFocusTick > 0) {
      const input = document.getElementById('delete-account-password');
      if (input && typeof input.focus === 'function') {
        input.focus();
      }
    }
  }, [showDeleteModal, deletePasswordError, passwordFocusTick]);

  const openDeleteModal = () => {
    setDeletePassword('');
    setDeletePasswordError(null);
    setDeleteDialogError(null);
    setPasswordFocusTick(0);
    setShowDeleteModal(true);
  };

  const closeDeleteModal = () => {
    if (isDeleting) {
      return;
    }
    setShowDeleteModal(false);
    setDeletePassword('');
    setDeletePasswordError(null);
    setDeleteDialogError(null);
    setPasswordFocusTick(0);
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
      queryClient?.clear();
      await logout({
        onBeforeStateClear: () => {
          navigate('/login', { replace: true });
        },
      });
    } finally {
      if (isMountedRef.current) {
        setIsSigningOut(false);
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (deletingRef.current) {
      return;
    }

    if (deletePassword.length === 0) {
      setDeletePasswordError('Password is required.');
      setPasswordFocusTick((tick) => tick + 1);
      return;
    }
    if (deletePassword.length > PASSWORD_MAX_LENGTH) {
      setDeletePasswordError(`Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
      setPasswordFocusTick((tick) => tick + 1);
      return;
    }

    deletingRef.current = true;
    setIsDeleting(true);
    setDeletePasswordError(null);
    setDeleteDialogError(null);

    try {
      const handler = onDeleteAccount ?? deleteAccount;
      await handler(deletePassword);
      if (!isMountedRef.current) {
        return;
      }
      setShowDeleteModal(false);
      setDeletePassword('');
      queryClient?.clear();
      await logout({
        localOnly: true,
        onBeforeStateClear: () => {
          navigate('/login', {
            replace: true,
            state: {
              accountDeleted: true,
              message: 'Your account was deleted.',
            },
          });
        },
      });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const parsed = parseAccountApiError(error);
      if (parsed.fieldErrors.password) {
        setDeletePasswordError(parsed.fieldErrors.password);
        setPasswordFocusTick((tick) => tick + 1);
      } else if (parsed.status === 403 || parsed.code === 'invalid_credentials') {
        setDeletePassword('');
        setDeletePasswordError(parsed.detail || 'Invalid password.');
        setPasswordFocusTick((tick) => tick + 1);
      } else if (parsed.status === 429 || parsed.code === 'rate_limited') {
        setDeleteDialogError({
          title: 'Too many password attempts',
          message: formatRetryAfterMinutes(parsed.retryAfterSeconds),
          variant: 'warning',
        });
      } else {
        setDeleteDialogError({
          title: 'Could not delete account',
          message: parsed.detail,
          variant: 'danger',
        });
      }
    } finally {
      deletingRef.current = false;
      if (isMountedRef.current) {
        setIsDeleting(false);
      }
    }
  };

  return (
    <section className="aic-reading-width mx-auto" aria-label="Account settings">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <Link to="/profile" className="small text-body-secondary text-decoration-none">
          &larr; Back to profile
        </Link>
      </div>

      <div className="mb-3">
        <h1 className="h3 mb-1">Account settings</h1>
        <p className="text-body-secondary mb-0">
          Manage your active session and permanent account actions.
        </p>
      </div>

      {isLoading || !user ? (
        <div className="aic-card p-4">
          <LoadingSpinner size="lg" label="Loading account settings..." />
        </div>
      ) : (
        <>
          <div className="aic-card mb-3">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
              <div className="d-flex align-items-center gap-3">
                <Avatar
                  name={user.displayName}
                  initials={user.initials}
                  src={user.avatarUrl}
                  size="md"
                  tone="accent"
                />
                <div>
                  <div className="fw-semibold text-break">{user.displayName}</div>
                  <div className="small text-body-secondary text-break">
                    @{user.username} &middot; {user.email}
                  </div>
                </div>
              </div>
              <Link to="/profile/edit" className="btn aic-btn-surface btn-sm">
                Edit profile
              </Link>
            </div>
          </div>

          <div className="aic-card mb-3">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
              <div>
                <h2 className="h5 mb-1">Session</h2>
                <p className="text-body-secondary small mb-0">
                  Sign out of your current browser session on this device.
                </p>
              </div>
              <button
                type="button"
                className="btn aic-btn-surface"
                disabled={isSigningOut || isDeleting}
                aria-busy={isSigningOut}
                onClick={() => void handleSignOut()}
              >
                Sign out
              </button>
            </div>
          </div>

          <div className="aic-card border border-danger-subtle">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
              <div>
                <h2 className="h5 text-danger mb-1">Danger zone</h2>
                <p className="text-body-secondary small mb-0">
                  Permanently delete your account, profile, and authored content. This action cannot
                  be undone.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-danger"
                disabled={isSigningOut || isDeleting}
                onClick={openDeleteModal}
              >
                Delete account
              </button>
            </div>
          </div>
        </>
      )}

      <ConfirmModal
        isOpen={showDeleteModal}
        title="Delete your account permanently?"
        description="Deleting your account permanently removes your profile, memberships, and authored content from AI Connect. This action cannot be undone."
        confirmLabel="Delete account"
        cancelLabel="Cancel"
        variant="danger"
        isConfirming={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={closeDeleteModal}
      >
        <div>
          {deleteDialogError ? (
            <ErrorAlert
              variant={deleteDialogError.variant}
              title={deleteDialogError.title}
              message={deleteDialogError.message}
              className="mb-3"
            />
          ) : null}

          <FormField
            id="delete-account-password"
            name="password"
            label="Current password"
            type="password"
            enablePasswordToggle
            value={deletePassword}
            onChange={(event) => {
              setDeletePassword(event.target.value);
              if (deletePasswordError) {
                setDeletePasswordError(null);
              }
              if (deleteDialogError) {
                setDeleteDialogError(null);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleConfirmDelete();
              }
            }}
            autoComplete="current-password"
            hint="Enter your current password to confirm permanent deletion."
            error={deletePasswordError}
            wrapperClassName="mb-0"
            disabled={isDeleting}
            required
          />
        </div>
      </ConfirmModal>
    </section>
  );
}
