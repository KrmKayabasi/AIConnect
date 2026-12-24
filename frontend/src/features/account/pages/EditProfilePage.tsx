import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Avatar,
  ConfirmModal,
  ErrorAlert,
  FormField,
  ImagePlusIcon,
  LoadingSpinner,
  PendingLabel,
} from '@/components/ui';
import { getAccessToken } from '@shared/api/client';
import { isAbortError } from '@shared/api/upload';
import { useFileDrop } from '@shared/hooks/useFileDrop';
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

type PendingAvatarState =
  { kind: 'none' } | { kind: 'upload'; file: File; previewUrl: string | null } | { kind: 'remove' };

function createAvatarPreviewUrl(file: File): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  try {
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

function revokeAvatarPreviewUrl(url: string | null) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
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

  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string | null>(() =>
    sanitizeAvatarUrl(profile.avatar_url),
  );
  const [pendingAvatar, setPendingAvatar] = useState<PendingAvatarState>({ kind: 'none' });
  const [avatarStatus, setAvatarStatus] = useState<'idle' | 'uploading' | 'removing'>('idle');
  const [avatarUploadProgress, setAvatarUploadProgress] = useState(0);
  const [uploadingFileName, setUploadingFileName] = useState('');
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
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
  const submitSeqRef = useRef(0);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadSeqRef = useRef(0);
  const pendingPreviewUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const formRef = useRef<HTMLFormElement>(null);
  const pendingFocusFieldsRef = useRef<string[]>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
      revokeAvatarPreviewUrl(pendingPreviewUrlRef.current);
      pendingPreviewUrlRef.current = null;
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
  const hasPendingAvatarChange = pendingAvatar.kind !== 'none';

  const displayedAvatarUrl =
    pendingAvatar.kind === 'upload'
      ? (pendingAvatar.previewUrl ?? savedAvatarUrl)
      : pendingAvatar.kind === 'remove'
        ? null
        : savedAvatarUrl;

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
    !sameTagIds(selectedTags, initialTags) ||
    hasPendingAvatarChange;

  const guard = useLeaveGuard(
    (isDirty || hasPendingAvatarTransfer) && (!isSubmitting || hasPendingAvatarTransfer),
  );

  const allTags = tagsQuery.data ?? [];
  const selectedTagIds = new Set(selectedTags.map((tag) => tag.id));
  const availableTagChoices = allTags.filter((tag) => !selectedTagIds.has(tag.id));
  const atTagLimit = selectedTags.length >= MAX_INTEREST_TAGS;

  const clearPendingAvatar = () => {
    revokeAvatarPreviewUrl(pendingPreviewUrlRef.current);
    pendingPreviewUrlRef.current = null;
    setPendingAvatar((prev) => (prev.kind === 'none' ? prev : { kind: 'none' }));
  };

  const syncCachesAfterProfileChange = async (updatedProfile?: PublicProfileResponse) => {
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
    }

    if (getAccessToken()) {
      await refreshUser().catch(() => undefined);
    }
    void queryClient.invalidateQueries({ queryKey: ['posts'] });
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['feed'] });
    void queryClient.invalidateQueries({ queryKey: ['latest'] });
  };

  const pickAvatar = (file: File | undefined) => {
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

    revokeAvatarPreviewUrl(pendingPreviewUrlRef.current);
    const previewUrl = createAvatarPreviewUrl(file);
    pendingPreviewUrlRef.current = previewUrl;
    setPendingAvatar({ kind: 'upload', file, previewUrl });
    setAvatarError(null);
    setAvatarNotice(null);
  };

  const handleAvatarFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    pickAvatar(file);
  };
  const avatarDrop = useFileDrop({
    onFiles: ([file]) => pickAvatar(file),
    disabled: avatarBusy || isSubmitting,
    pastePage: true,
  });

  const handleCancelAvatarUpload = () => {
    ++submitSeqRef.current;
    ++uploadSeqRef.current;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    submittingRef.current = false;
    setIsSubmitting(false);
    clearPendingAvatar();
    setAvatarStatus('idle');
    setAvatarUploadProgress(0);
    setUploadingFileName('');
    setAvatarError(null);
    setAvatarNotice(null);
  };

  const handleRemoveAvatar = () => {
    if (avatarBusy || isSubmitting || (!displayedAvatarUrl && pendingAvatar.kind !== 'upload')) {
      return;
    }
    setAvatarError(null);
    setAvatarNotice(null);
    if (pendingAvatar.kind === 'upload') {
      revokeAvatarPreviewUrl(pendingPreviewUrlRef.current);
      pendingPreviewUrlRef.current = null;
    }
    if (savedAvatarUrl) {
      setPendingAvatar({ kind: 'remove' });
    } else {
      setPendingAvatar({ kind: 'none' });
    }
  };

  const handleKeepCurrentAvatar = () => {
    if (avatarBusy || isSubmitting) {
      return;
    }
    setAvatarError(null);
    setAvatarNotice(null);
    setPendingAvatar({ kind: 'none' });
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
    clearPendingAvatar();
    navigate('/profile');
  };

  const submitProfile = async () => {
    if (submittingRef.current || avatarBusy) {
      return;
    }

    setHasAttemptedSubmit(true);
    setSaveError(null);
    setAvatarError(null);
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

    const submitId = ++submitSeqRef.current;
    submittingRef.current = true;
    setIsSubmitting(true);

    let latestSavedAvatarUrl = savedAvatarUrl;
    let didNavigate = false;

    try {
      if (pendingAvatar.kind === 'upload') {
        const fileToUpload = pendingAvatar.file;
        const uploadId = ++uploadSeqRef.current;
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        setUploadingFileName(fileToUpload.name);
        setAvatarUploadProgress(0);
        setAvatarStatus('uploading');

        try {
          const result = await uploadAvatar(fileToUpload, {
            signal: controller.signal,
            onProgress: ({ percent }) => {
              if (!controller.signal.aborted && uploadSeqRef.current === uploadId) {
                setAvatarUploadProgress(percent);
              }
            },
          });
          if (
            controller.signal.aborted ||
            uploadSeqRef.current !== uploadId ||
            submitSeqRef.current !== submitId
          ) {
            return;
          }
          const safeAvatarUrl = sanitizeAvatarUrl(result.avatar_url);
          if (!safeAvatarUrl) {
            if (isMountedRef.current) {
              clearPendingAvatar();
              setAvatarError('The uploaded photo URL is invalid.');
            }
            return;
          }
          uploadAbortRef.current = null;
          latestSavedAvatarUrl = safeAvatarUrl;
          if (isMountedRef.current) {
            clearPendingAvatar();
            setSavedAvatarUrl(safeAvatarUrl);
            setAvatarStatus('idle');
            setAvatarUploadProgress(0);
            setUploadingFileName('');
            setAvatarNotice('Profile photo updated.');
          }
          updateCurrentUser({ avatarUrl: safeAvatarUrl });
          queryClient.setQueryData<PublicProfileResponse | undefined>(
            profileQueryKey(profile.username),
            (cached) => (cached ? { ...cached, avatar_url: safeAvatarUrl } : cached),
          );
        } catch (error) {
          if (
            isAbortError(error) ||
            controller.signal.aborted ||
            uploadSeqRef.current !== uploadId ||
            submitSeqRef.current !== submitId ||
            !isMountedRef.current
          ) {
            return;
          }
          clearPendingAvatar();
          const parsed = parseAccountApiError(error);
          setAvatarError(parsed.fieldErrors.file ?? parsed.detail);
          return;
        } finally {
          if (uploadSeqRef.current === uploadId && isMountedRef.current) {
            uploadAbortRef.current = null;
            setAvatarStatus('idle');
            setAvatarUploadProgress(0);
            setUploadingFileName('');
          }
        }
      } else if (pendingAvatar.kind === 'remove') {
        setAvatarStatus('removing');
        try {
          await removeAvatar();
          if (submitSeqRef.current !== submitId) {
            return;
          }
          latestSavedAvatarUrl = null;
          if (isMountedRef.current) {
            clearPendingAvatar();
            setSavedAvatarUrl(null);
            setAvatarStatus('idle');
            setAvatarNotice('Profile photo removed.');
          }
          updateCurrentUser({ avatarUrl: null });
          queryClient.setQueryData<PublicProfileResponse | undefined>(
            profileQueryKey(profile.username),
            (cached) => (cached ? { ...cached, avatar_url: null } : cached),
          );
        } catch (error) {
          if (submitSeqRef.current !== submitId || !isMountedRef.current) {
            return;
          }
          clearPendingAvatar();
          const parsed = parseAccountApiError(error);
          setAvatarError(parsed.detail);
          return;
        } finally {
          if (submitSeqRef.current === submitId && isMountedRef.current) {
            setAvatarStatus('idle');
          }
        }
      }

      const payload: UpdateProfileRequest = {
        display_name: displayName.trim(),
        bio: bio.trim() ? bio.trim() : null,
        interest_tag_ids: selectedTags.map((tag) => tag.id),
      };

      const saved = onSubmitProfile ? await onSubmitProfile(payload) : await updateMe(payload);
      if (submitSeqRef.current !== submitId) {
        return;
      }
      if (saved && isProfile(saved)) {
        await syncCachesAfterProfileChange(saved);
      } else {
        updateCurrentUser({
          displayName: payload.display_name ?? displayName.trim(),
          avatarUrl: sanitizeAvatarUrl(latestSavedAvatarUrl),
        });
        if (getAccessToken()) {
          await refreshUser().catch(() => undefined);
        }
        void queryClient.invalidateQueries({ queryKey: ['profiles'] });
        void queryClient.invalidateQueries({ queryKey: ['posts'] });
        void queryClient.invalidateQueries({ queryKey: ['users'] });
        void queryClient.invalidateQueries({ queryKey: ['feed'] });
        void queryClient.invalidateQueries({ queryKey: ['latest'] });
      }
      if (!isMountedRef.current || submitSeqRef.current !== submitId) {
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
      didNavigate = true;
    } catch (error) {
      if (!isMountedRef.current || submitSeqRef.current !== submitId) {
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
      if (submitSeqRef.current === submitId && !didNavigate) {
        submittingRef.current = false;
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitProfile();
  };

  const discardOpen = showDiscardModal || guard.isBlocked;

  const handleConfirmDiscard = () => {
    ++submitSeqRef.current;
    ++uploadSeqRef.current;
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    submittingRef.current = false;
    clearPendingAvatar();
    setAvatarStatus('idle');
    setAvatarUploadProgress(0);
    setUploadingFileName('');
    setIsSubmitting(false);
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
          <div
            className={`aic-drop-zone d-flex flex-wrap align-items-start gap-3 mb-4 ${avatarDrop.dragging ? 'is-dragging' : ''}`.trim()}
            {...avatarDrop.dropProps}
          >
            <Avatar
              name={displayName || user.username}
              src={displayedAvatarUrl}
              size="lg"
              tone="accent"
            />
            <div className="flex-grow-1" style={{ minWidth: 0 }}>
              <label
                htmlFor="edit-avatar-file"
                className="form-label small fw-medium mb-1 d-inline-flex align-items-center gap-1"
              >
                Profile photo
              </label>
              {/* The browser's own field says "No file chosen" even after a drop or a paste. */}
              <input
                ref={avatarInputRef}
                id="edit-avatar-file"
                name="avatar"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="d-none"
                onChange={handleAvatarFileChange}
                disabled={avatarBusy || isSubmitting}
              />
              <div className="input-group mb-2">
                <button
                  type="button"
                  className="btn aic-btn-surface d-inline-flex align-items-center gap-2"
                  aria-describedby={`edit-avatar-hint${avatarError ? ' edit-avatar-error' : ''}`}
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarBusy || isSubmitting}
                >
                  <ImagePlusIcon size={16} aria-hidden="true" />
                  {displayedAvatarUrl || pendingAvatar.kind === 'upload'
                    ? 'Change photo'
                    : 'Choose photo'}
                </button>
                <label htmlFor="edit-avatar-file" className="form-control text-truncate mb-0">
                  <span
                    role="status"
                    className={pendingAvatar.kind === 'upload' ? undefined : 'text-body-secondary'}
                    title={pendingAvatar.kind === 'upload' ? pendingAvatar.file.name : undefined}
                  >
                    {pendingAvatar.kind === 'upload'
                      ? pendingAvatar.file.name
                      : displayedAvatarUrl
                        ? 'Current photo'
                        : 'No photo chosen'}
                  </span>
                </label>
              </div>
              <div id="edit-avatar-hint" className="form-text mb-2">
                Accepted formats: PNG, JPEG, or WebP (max 5 MB). You can also drop or paste one.
              </div>
              {avatarError ? (
                <div id="edit-avatar-error" className="invalid-feedback d-block mb-2">
                  {avatarError}
                </div>
              ) : null}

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

              {pendingAvatar.kind === 'remove' && !isRemovingAvatar ? (
                <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                  <span className="small text-body-secondary" role="status">
                    Photo will be removed when you save changes.
                  </span>
                  <button
                    type="button"
                    className="btn aic-btn-surface btn-sm"
                    onClick={handleKeepCurrentAvatar}
                    disabled={avatarBusy || isSubmitting}
                  >
                    Keep current photo
                  </button>
                </div>
              ) : null}

              {avatarNotice && !avatarError && !isUploadingAvatar && !hasPendingAvatarChange ? (
                <div className="small text-success-emphasis mb-2" role="status">
                  {avatarNotice}
                </div>
              ) : null}

              {displayedAvatarUrl || pendingAvatar.kind === 'upload' || isRemovingAvatar ? (
                <button
                  type="button"
                  className="btn aic-btn-surface btn-sm"
                  onClick={handleRemoveAvatar}
                  disabled={avatarBusy || isSubmitting}
                  aria-busy={isRemovingAvatar || undefined}
                >
                  <PendingLabel pending={isRemovingAvatar} pendingLabel="Removing...">
                    Remove photo
                  </PendingLabel>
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
              <PendingLabel pending={isSubmitting} pendingLabel="Saving changes...">
                Save changes
              </PendingLabel>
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
            : isRemovingAvatar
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
