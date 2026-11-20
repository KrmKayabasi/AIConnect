import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, ConfirmModal, ErrorAlert, FormField, LoadingSpinner } from '@/components/ui';
import { getAccessToken } from '@shared/api/client';
import { isAbortError } from '@shared/api/upload';
import { useLeaveGuard } from '@shared/hooks/useLeaveGuard';
import { focusFirstInvalidField } from '@shared/utils/navigation';
import {
  BIO_MAX_LENGTH,
  MAX_INTEREST_TAGS,
  codePointLength,
  validateAvatarFile,
  validateBio,
  validateDisplayName,
} from '@shared/utils/validators';
import type {
  AuthUser,
  InterestTag,
  PublicProfileResponse,
  UpdateProfileRequest,
} from '@/types/account';
import { removeAvatar, sanitizeAvatarUrl, updateMe, uploadAvatar } from '../api/accountApi';
import { parseAccountApiError } from '../api/accountErrors';
import { useAuth } from '../hooks/useAuth';
import { profileQueryKey, useProfile } from '../hooks/useProfile';
import { useTags } from '../hooks/useTags';

export interface EditProfilePageProps {
  /** Optional custom submit handler for saving profile updates. */
  onSubmitProfile?: (payload: UpdateProfileRequest) => Promise<PublicProfileResponse | void>;
}

function isProfile(value: unknown): value is PublicProfileResponse {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as PublicProfileResponse).id === 'string' &&
    typeof (value as PublicProfileResponse).username === 'string',
  );
}

function sameTagIds(left: readonly InterestTag[], right: readonly InterestTag[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const leftSorted = left.map((tag) => tag.id).sort();
  const rightSorted = right.map((tag) => tag.id).sort();
  return leftSorted.every((id, index) => id === rightSorted[index]);
}

interface EditProfileFormProps {
  profile: PublicProfileResponse;
  user: AuthUser;
  onSubmitProfile?: (payload: UpdateProfileRequest) => Promise<PublicProfileResponse | void>;
}

function EditProfileForm({ profile, user, onSubmitProfile }: EditProfileFormProps) {
  const { refreshUser, updateCurrentUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tagsQuery = useTags(true);

  const initialDisplayName = profile.display_name || user.displayName || user.username;
  const initialBio = profile.bio ?? '';
  const initialTags = profile.interest_tags ?? [];

  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [bio, setBio] = useState(initialBio);
  const [selectedTags, setSelectedTags] = useState<InterestTag[]>(initialTags);
  const [selectedTagIdToAdd, setSelectedTagIdToAdd] = useState('');

  const [avatarUrl, setAvatarUrl] = useState<string | null>(sanitizeAvatarUrl(profile.avatar_url));
  const [avatarStatus, setAvatarStatus] = useState<'idle' | 'uploading' | 'syncing' | 'removing'>(
    'idle',
  );
  const [avatarUploadProgress, setAvatarUploadProgress] = useState(0);
  const [uploadingFileName, setUploadingFileName] = useState('');
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);

  const [touchedDisplayName, setTouchedDisplayName] = useState(false);
  const [touchedBio, setTouchedBio] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<{
    displayName?: string | null;
    bio?: string | null;
    interestTagIds?: string | null;
  }>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const submittingRef = useRef(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadSeqRef = useRef(0);
  const isMountedRef = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const pendingFocusFieldsRef = useRef<string[]>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (isSubmitting || pendingFocusFieldsRef.current.length === 0) {
      return;
    }
    const fields = pendingFocusFieldsRef.current;
    pendingFocusFieldsRef.current = [];
    focusFirstInvalidField(formRef.current, fields);
  }, [isSubmitting, apiFieldErrors]);

  const isUploadingAvatar = avatarStatus === 'uploading';
  const isRemovingAvatar = avatarStatus === 'removing';
  const hasPendingAvatarTransfer = isUploadingAvatar || isRemovingAvatar;
  const avatarBusy = avatarStatus !== 'idle';

  const displayNameClientError = validateDisplayName(displayName);
  const bioClientError = validateBio(bio);

  const displayNameError =
    apiFieldErrors.displayName ??
    (hasAttemptedSubmit || touchedDisplayName ? displayNameClientError : null);
  const bioError = apiFieldErrors.bio ?? (hasAttemptedSubmit || touchedBio ? bioClientError : null);
  const interestError = apiFieldErrors.interestTagIds ?? null;

  const isDirty =
    displayName !== initialDisplayName ||
    bio !== initialBio ||
    !sameTagIds(selectedTags, initialTags);

  const guard = useLeaveGuard((isDirty || hasPendingAvatarTransfer) && !isSubmitting);

  const allTags = tagsQuery.data ?? [];
  const selectedTagIds = new Set(selectedTags.map((tag) => tag.id));
  const availableTagChoices = allTags.filter((tag) => !selectedTagIds.has(tag.id));
  const atTagLimit = selectedTags.length >= MAX_INTEREST_TAGS;

  const syncCachesAfterProfileChange = async (
    updatedProfile?: PublicProfileResponse,
    avatarPatch?: string | null,
  ) => {
    if (updatedProfile) {
      const safeAvatar = sanitizeAvatarUrl(updatedProfile.avatar_url);
      updateCurrentUser({
        displayName: updatedProfile.display_name,
        avatarUrl: safeAvatar,
      });
      queryClient.setQueryData(profileQueryKey(updatedProfile.username), {
        ...updatedProfile,
        avatar_url: safeAvatar,
      });
    } else if (avatarPatch !== undefined) {
      const safeAvatar = sanitizeAvatarUrl(avatarPatch);
      updateCurrentUser({ avatarUrl: safeAvatar });
      queryClient.setQueryData<PublicProfileResponse | undefined>(
        profileQueryKey(profile.username),
        (cached) => (cached ? { ...cached, avatar_url: safeAvatar } : cached),
      );
    }

    if (getAccessToken()) {
      await refreshUser().catch(() => undefined);
    }
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const handleAvatarFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file || avatarBusy || isSubmitting) {
      return;
    }

    const validationError = validateAvatarFile(file);
    if (validationError) {
      // Keep the existing avatar intact when client-side validation rejects the file.
      setAvatarError(validationError);
      setAvatarNotice(null);
      return;
    }

    const uploadId = ++uploadSeqRef.current;
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setAvatarError(null);
    setAvatarNotice(null);
    setUploadingFileName(file.name);
    setAvatarUploadProgress(0);
    setAvatarStatus('uploading');

    try {
      const result = await uploadAvatar(file, {
        signal: controller.signal,
        onProgress: ({ percent }) => {
          if (!controller.signal.aborted && uploadSeqRef.current === uploadId) {
            setAvatarUploadProgress(percent);
          }
        },
      });
      if (controller.signal.aborted || uploadSeqRef.current !== uploadId) {
        return;
      }
      const safeAvatarUrl = sanitizeAvatarUrl(result.avatar_url);
      if (!safeAvatarUrl) {
        if (isMountedRef.current) {
          setAvatarError('The uploaded photo URL is invalid.');
        }
        return;
      }
      uploadAbortRef.current = null;
      if (isMountedRef.current) {
        setAvatarStatus('syncing');
        setAvatarUploadProgress(0);
        setUploadingFileName('');
        setAvatarUrl(safeAvatarUrl);
        setAvatarNotice('Profile photo updated.');
      }
      await syncCachesAfterProfileChange(undefined, safeAvatarUrl);
    } catch (error) {
      if (
        isAbortError(error) ||
        controller.signal.aborted ||
        uploadSeqRef.current !== uploadId ||
        !isMountedRef.current
      ) {
        return;
      }
      const parsed = parseAccountApiError(error);
      setAvatarError(parsed.fieldErrors.file ?? parsed.detail);
    } finally {
      if (uploadSeqRef.current === uploadId && isMountedRef.current) {
        uploadAbortRef.current = null;
        setAvatarStatus('idle');
        setAvatarUploadProgress(0);
        setUploadingFileName('');
      }
    }
  };

  const handleCancelAvatarUpload = () => {
    ++uploadSeqRef.current;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setAvatarStatus('idle');
    setAvatarUploadProgress(0);
    setUploadingFileName('');
    setAvatarError(null);
  };

  const handleRemoveAvatar = async () => {
    if (avatarBusy || isSubmitting || !avatarUrl) {
      return;
    }
    setAvatarError(null);
    setAvatarNotice(null);
    setAvatarStatus('removing');

    try {
      await removeAvatar();
      if (isMountedRef.current) {
        setAvatarUrl(null);
        setAvatarNotice('Profile photo removed.');
      }
      await syncCachesAfterProfileChange(undefined, null);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const parsed = parseAccountApiError(error);
      setAvatarError(parsed.detail);
    } finally {
      if (isMountedRef.current) {
        setAvatarStatus('idle');
      }
    }
  };

  const handleAddInterest = () => {
    const tagId = selectedTagIdToAdd.trim();
    if (!tagId || selectedTagIds.has(tagId) || atTagLimit) {
      return;
    }
    const tag = allTags.find((candidate) => candidate.id === tagId);
    if (!tag) {
      return;
    }
    setSelectedTags((prev) => [...prev, tag]);
    setSelectedTagIdToAdd('');
    if (apiFieldErrors.interestTagIds) {
      setApiFieldErrors((prev) => ({ ...prev, interestTagIds: null }));
    }
  };

  const handleRemoveInterest = (tagIdToRemove: string) => {
    setSelectedTags((prev) => prev.filter((tag) => tag.id !== tagIdToRemove));
    if (apiFieldErrors.interestTagIds) {
      setApiFieldErrors((prev) => ({ ...prev, interestTagIds: null }));
    }
  };

  const handleCancelClick = () => {
    if (isDirty || hasPendingAvatarTransfer) {
      setShowDiscardModal(true);
      return;
    }
    navigate('/profile');
  };

  const submitProfile = async () => {
    if (submittingRef.current || avatarBusy) {
      return;
    }

    setHasAttemptedSubmit(true);
    setSaveError(null);
    setApiFieldErrors({});

    const invalidClientFields: string[] = [];
    if (displayNameClientError) {
      invalidClientFields.push('displayName');
    }
    if (bioClientError) {
      invalidClientFields.push('bio');
    }
    if (invalidClientFields.length > 0) {
      focusFirstInvalidField(formRef.current, invalidClientFields);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    const payload: UpdateProfileRequest = {
      display_name: displayName.trim(),
      bio: bio.trim() ? bio.trim() : null,
      interest_tag_ids: selectedTags.map((tag) => tag.id),
    };

    try {
      const saved = onSubmitProfile ? await onSubmitProfile(payload) : await updateMe(payload);
      if (saved && isProfile(saved)) {
        await syncCachesAfterProfileChange(saved);
      } else {
        updateCurrentUser({
          displayName: payload.display_name ?? displayName.trim(),
          avatarUrl: sanitizeAvatarUrl(avatarUrl),
        });
        if (getAccessToken()) {
          await refreshUser().catch(() => undefined);
        }
        void queryClient.invalidateQueries({ queryKey: ['profiles'] });
        void queryClient.invalidateQueries({ queryKey: ['posts'] });
        void queryClient.invalidateQueries({ queryKey: ['users'] });
      }
      if (!isMountedRef.current) {
        return;
      }
      guard.allowNextNavigation();
      navigate('/profile', {
        replace: true,
        state: {
          profileUpdated: true,
          message: 'Your profile changes have been saved.',
        },
      });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const parsed = parseAccountApiError(error);
      const nextFieldErrors: {
        displayName?: string | null;
        bio?: string | null;
        interestTagIds?: string | null;
      } = {};
      if (parsed.fieldErrors.display_name || parsed.fieldErrors.displayName) {
        nextFieldErrors.displayName =
          parsed.fieldErrors.display_name ?? parsed.fieldErrors.displayName;
      }
      if (parsed.fieldErrors.bio) {
        nextFieldErrors.bio = parsed.fieldErrors.bio;
      }
      if (parsed.fieldErrors.interest_tag_ids || parsed.fieldErrors.interestTagIds) {
        nextFieldErrors.interestTagIds =
          parsed.fieldErrors.interest_tag_ids ?? parsed.fieldErrors.interestTagIds;
      }
      if (parsed.fieldErrors.file) {
        setAvatarError(parsed.fieldErrors.file);
      }

      if (Object.keys(nextFieldErrors).length > 0) {
        setApiFieldErrors(nextFieldErrors);
        const focusTargets: string[] = [];
        if (nextFieldErrors.displayName) {
          focusTargets.push('displayName');
        }
        if (nextFieldErrors.bio) {
          focusTargets.push('bio');
        }
        if (nextFieldErrors.interestTagIds) {
          focusTargets.push('interestSelect');
        }
        pendingFocusFieldsRef.current = focusTargets;
      } else if (!parsed.fieldErrors.file) {
        const unmappedFieldMessage = Object.entries(parsed.fieldErrors).find(
          ([key]) =>
            ![
              'display_name',
              'displayName',
              'bio',
              'interest_tag_ids',
              'interestTagIds',
              'file',
            ].includes(key),
        )?.[1];
        setSaveError(unmappedFieldMessage ?? parsed.detail);
      }
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitProfile();
  };

  const discardOpen = showDiscardModal || guard.isBlocked;

  const handleConfirmDiscard = () => {
    ++uploadSeqRef.current;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    if (guard.isBlocked) {
      setShowDiscardModal(false);
      guard.proceed();
      return;
    }
    guard.allowNextNavigation();
    setShowDiscardModal(false);
    navigate('/profile');
  };

  const handleKeepEditing = () => {
    if (showDiscardModal) {
      setShowDiscardModal(false);
    }
    if (guard.isBlocked) {
      guard.stay();
    }
  };

  return (
    <>
      {saveError ? (
        <ErrorAlert
          title="Could not save profile changes"
          message={saveError}
          className="mb-3"
          onRetry={() => void submitProfile()}
          isRetrying={isSubmitting}
          onDismiss={() => setSaveError(null)}
        />
      ) : null}

      <div className="aic-card">
        <form ref={formRef} onSubmit={handleSubmit} noValidate aria-label="Edit profile form">
          <div className="d-flex flex-wrap align-items-start gap-3 mb-4">
            <Avatar name={displayName || user.username} src={avatarUrl} size="lg" tone="accent" />
            <div className="flex-grow-1" style={{ minWidth: 0 }}>
              <FormField
                id="edit-avatar-file"
                name="avatar"
                label="Profile photo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => void handleAvatarFileChange(event)}
                hint="Accepted formats: PNG, JPEG, or WebP (max 5 MB)."
                error={avatarError}
                wrapperClassName="mb-2"
                disabled={avatarBusy || isSubmitting}
              />

              {isUploadingAvatar ? (
                <div className="mb-2">
                  <div className="d-flex justify-content-between align-items-center small mb-1 gap-2">
                    <span className="text-truncate">
                      Uploading {uploadingFileName}… {avatarUploadProgress}%
                    </span>
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-decoration-none flex-shrink-0"
                      onClick={handleCancelAvatarUpload}
                    >
                      Cancel upload
                    </button>
                  </div>
                  <div
                    className="aic-progress"
                    role="progressbar"
                    aria-label="Uploading profile photo"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={avatarUploadProgress}
                  >
                    <span style={{ width: `${avatarUploadProgress}%` }} />
                  </div>
                </div>
              ) : null}

              {avatarNotice && !avatarError && !isUploadingAvatar ? (
                <div className="small text-success-emphasis mb-2" role="status">
                  {avatarNotice}
                </div>
              ) : null}

              {avatarUrl ? (
                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm"
                  onClick={() => void handleRemoveAvatar()}
                  disabled={avatarBusy || isSubmitting}
                  aria-busy={isRemovingAvatar || undefined}
                >
                  {isRemovingAvatar ? (
                    <LoadingSpinner
                      size="sm"
                      variant="inherit"
                      label="Removing..."
                      showLabel
                      inline
                    />
                  ) : (
                    'Remove photo'
                  )}
                </button>
              ) : null}
            </div>
          </div>

          <div className="row g-3 mb-1">
            <div className="col-12 col-sm-6">
              <FormField
                id="edit-username"
                name="username"
                label="Username"
                type="text"
                value={user.username}
                readOnly
                hint="Username is permanent and read-only."
              />
            </div>
            <div className="col-12 col-sm-6">
              <FormField
                id="edit-email"
                name="email"
                label="E-mail"
                type="email"
                value={user.email}
                readOnly
                hint="Account e-mail is read-only."
              />
            </div>
          </div>

          <FormField
            id="edit-display-name"
            name="displayName"
            label="Display name"
            type="text"
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value);
              if (apiFieldErrors.displayName) {
                setApiFieldErrors((prev) => ({ ...prev, displayName: null }));
              }
            }}
            onBlur={() => setTouchedDisplayName(true)}
            hint="Shown on your profile, posts, and comments (1–50 characters)."
            error={displayNameError}
            disabled={isSubmitting}
            required
          />

          <FormField
            as="textarea"
            id="edit-bio"
            name="bio"
            label="Bio"
            rows={3}
            value={bio}
            onChange={(event) => {
              setBio(event.target.value);
              if (apiFieldErrors.bio) {
                setApiFieldErrors((prev) => ({ ...prev, bio: null }));
              }
            }}
            onBlur={() => setTouchedBio(true)}
            placeholder="Share what you are building or researching in AI."
            hint={`${codePointLength(bio)}/${BIO_MAX_LENGTH} characters.`}
            error={bioError}
            disabled={isSubmitting}
          />

          <div className="mb-4">
            <FormField
              as="select"
              id="edit-interest-select"
              name="interestSelect"
              label="Interests"
              value={selectedTagIdToAdd}
              onChange={(event) => {
                setSelectedTagIdToAdd(event.target.value);
                if (apiFieldErrors.interestTagIds) {
                  setApiFieldErrors((prev) => ({ ...prev, interestTagIds: null }));
                }
              }}
              hint={
                atTagLimit
                  ? `Maximum of ${MAX_INTEREST_TAGS} interest tags selected.`
                  : `Choose up to ${MAX_INTEREST_TAGS} AI topics that describe your work and interests.`
              }
              error={interestError}
              wrapperClassName="mb-2"
              disabled={
                isSubmitting ||
                tagsQuery.isPending ||
                tagsQuery.isError ||
                atTagLimit ||
                availableTagChoices.length === 0
              }
            >
              <option value="">
                {tagsQuery.isPending
                  ? 'Loading interest tags...'
                  : tagsQuery.isError
                    ? 'Interest tags unavailable'
                    : allTags.length === 0
                      ? 'No interest tags available'
                      : availableTagChoices.length === 0
                        ? 'All available tags selected'
                        : 'Select an interest tag to add...'}
              </option>
              {availableTagChoices.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </FormField>

            {tagsQuery.isError ? (
              <ErrorAlert
                title="Could not load interest tags"
                message="You can keep editing other fields or retry loading available tags."
                onRetry={() => void tagsQuery.refetch()}
                isRetrying={tagsQuery.isRefetching}
                className="mb-2"
              />
            ) : null}

            <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
              <button
                type="button"
                className="btn aic-btn-surface btn-sm"
                onClick={handleAddInterest}
                disabled={!selectedTagIdToAdd || atTagLimit || isSubmitting}
              >
                + Add tag
              </button>
            </div>

            <div
              className="d-flex flex-wrap gap-2 p-2 bg-body-tertiary rounded-3"
              aria-label="Selected tags"
            >
              {selectedTags.length > 0 ? (
                selectedTags.map((tag) => (
                  <span key={tag.id} className="aic-tag aic-tag-removable">
                    <span>{tag.name}</span>
                    <button
                      type="button"
                      className="aic-tag-remove"
                      aria-label={`Remove interest ${tag.name}`}
                      onClick={() => handleRemoveInterest(tag.id)}
                      disabled={isSubmitting}
                    >
                      &times;
                    </button>
                  </span>
                ))
              ) : (
                <span className="small text-body-secondary">No interest tags selected.</span>
              )}
            </div>
          </div>

          <div className="d-flex flex-wrap justify-content-end gap-2 pt-2">
            <button
              type="button"
              className="btn aic-btn-surface"
              onClick={handleCancelClick}
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting || avatarBusy}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? (
                <LoadingSpinner
                  size="sm"
                  variant="inherit"
                  label="Saving changes..."
                  showLabel
                  inline
                />
              ) : (
                'Save changes'
              )}
            </button>
          </div>
        </form>
      </div>

      <ConfirmModal
        isOpen={discardOpen}
        title="Discard unsaved changes?"
        description={
          isUploadingAvatar
            ? 'You have an avatar upload in progress or unsaved edits. Leaving this page will cancel the upload and discard your edits.'
            : isRemovingAvatar && !isDirty
              ? 'Your profile photo removal is still in progress. Leave this page anyway?'
              : 'You changed your profile details. Leaving this page will discard your edits.'
        }
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onConfirm={handleConfirmDiscard}
        onCancel={handleKeepEditing}
      />
    </>
  );
}

export function EditProfilePage({ onSubmitProfile }: EditProfilePageProps = {}) {
  const { user } = useAuth();
  const profileQuery = useProfile(user?.username);
  const profile = isProfile(profileQuery.data) ? profileQuery.data : null;
  const loadFailed = profileQuery.isError || (profileQuery.isSuccess && !profile);
  const isLoading = !profile && !loadFailed;

  if (!user) {
    return null;
  }

  return (
    <section className="aic-reading-width mx-auto" aria-label="Edit profile">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <Link to="/profile" className="small text-body-secondary text-decoration-none">
          &larr; Back to profile
        </Link>
      </div>

      <div className="mb-3">
        <h1 className="h3 mb-1">Edit profile</h1>
        <p className="text-body-secondary mb-0">Choose how you appear to the community.</p>
      </div>

      {isLoading ? (
        <div className="aic-card p-4">
          <LoadingSpinner size="lg" label="Loading profile editor..." />
        </div>
      ) : null}

      {loadFailed ? (
        <ErrorAlert
          title="Could not load profile editor"
          message="We could not load your profile details from the account service. Please try again."
          onRetry={() => void profileQuery.refetch()}
          isRetrying={profileQuery.isRefetching}
        />
      ) : null}

      {profile ? (
        <EditProfileForm
          key={profile.id}
          profile={profile}
          user={user}
          onSubmitProfile={onSubmitProfile}
        />
      ) : null}
    </section>
  );
}
