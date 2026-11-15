import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
} from '@/components/ui';
import { validateAvatarFile, validateBio, validateDisplayName } from '@shared/utils/validators';
import type { UpdateProfileRequest } from '@/types/account';
import {
  AVAILABLE_INTEREST_TAGS,
  getMockOwnProfile,
  parseAccountApiError,
  parseMockStateParam,
  updateMockOwnProfile,
  type AccountMockState,
} from '../api/accountMocks';
import { useAuth } from '../hooks/useAuth';

export interface EditProfilePageProps {
  /** Optional initial mock state ('default' | 'empty' | 'loading' | 'error'). */
  initialMockState?: AccountMockState;
  /** Optional custom submit handler for saving profile updates. */
  onSubmitProfile?: (payload: UpdateProfileRequest) => Promise<void>;
}

const MOCK_STATES: AccountMockState[] = ['default', 'empty', 'loading', 'error'];

export function EditProfilePage({ initialMockState, onSubmitProfile }: EditProfilePageProps = {}) {
  const { user, updateCurrentUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryState = searchParams.get('state');
  const [mockState, setMockState] = useState<AccountMockState>(
    initialMockState ?? parseMockStateParam(queryState),
  );

  const ownProfile = getMockOwnProfile();
  const initialUsername = user?.username ?? ownProfile.username;
  const initialEmail = user?.email ?? ownProfile.email ?? `${initialUsername}@example.com`;
  const initialDisplayName =
    mockState === 'empty' ? initialUsername : (user?.displayName ?? ownProfile.display_name);
  const initialBio = mockState === 'empty' ? '' : (ownProfile.bio ?? '');
  const initialInterests = mockState === 'empty' ? [] : [...ownProfile.interests];
  const initialAvatarUrl =
    mockState === 'empty' ? null : user ? (user.avatarUrl ?? null) : ownProfile.avatar_url;

  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [bio, setBio] = useState(initialBio);
  const [interests, setInterests] = useState<string[]>(initialInterests);
  const [selectedInterestToAdd, setSelectedInterestToAdd] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [touchedDisplayName, setTouchedDisplayName] = useState(false);
  const [touchedBio, setTouchedBio] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [apiFieldErrors, setApiFieldErrors] = useState<{
    displayName?: string | null;
    bio?: string | null;
  }>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);

  const handleStateChange = (nextState: AccountMockState) => {
    setMockState(nextState);
    const nextParams = new URLSearchParams(searchParams);
    if (nextState === 'default') {
      nextParams.delete('state');
      setDisplayName(user?.displayName ?? ownProfile.display_name);
      setBio(ownProfile.bio ?? '');
      setInterests([...ownProfile.interests]);
      setAvatarUrl(user ? (user.avatarUrl ?? null) : ownProfile.avatar_url);
    } else {
      nextParams.set('state', nextState);
      if (nextState === 'empty') {
        setDisplayName(initialUsername);
        setBio('');
        setInterests([]);
        setAvatarUrl(null);
      }
    }
    setSearchParams(nextParams, { replace: true });
  };

  const displayNameClientError = validateDisplayName(displayName);
  const bioClientError = validateBio(bio);

  const displayNameError =
    apiFieldErrors.displayName ??
    (hasAttemptedSubmit || touchedDisplayName ? displayNameClientError : null);
  const bioError = apiFieldErrors.bio ?? (hasAttemptedSubmit || touchedBio ? bioClientError : null);

  const isDirty =
    displayName !== initialDisplayName ||
    bio !== initialBio ||
    avatarUrl !== initialAvatarUrl ||
    interests.join('|') !== initialInterests.join('|');

  const availableTagChoices = AVAILABLE_INTEREST_TAGS.filter((tag) => !interests.includes(tag));

  const handleAvatarFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) {
      return;
    }

    const validationError = validateAvatarFile(file);
    if (validationError) {
      // US-07 / UC-03 3a: reject invalid file or > 2 MB and keep the previous avatar
      setAvatarError(validationError);
      event.target.value = '';
      return;
    }

    setAvatarError(null);
    const previewUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : `mock-avatar://${encodeURIComponent(file.name)}`;
    setAvatarUrl(previewUrl);
  };

  const handleRemoveAvatar = () => {
    setAvatarError(null);
    setAvatarUrl(null);
  };

  const handleAddInterest = () => {
    const tag = selectedInterestToAdd.trim();
    if (!tag || interests.includes(tag)) {
      return;
    }
    setInterests((prev) => [...prev, tag]);
    setSelectedInterestToAdd('');
  };

  const handleRemoveInterest = (tagToRemove: string) => {
    setInterests((prev) => prev.filter((tag) => tag !== tagToRemove));
  };

  const handleCancelClick = () => {
    if (isDirty) {
      setShowDiscardModal(true);
      return;
    }
    navigate('/profile');
  };

  const defaultSaveHandler = async (payload: UpdateProfileRequest) => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
    updateMockOwnProfile(payload);
    updateCurrentUser({
      displayName: payload.display_name,
      avatarUrl: payload.avatar_url ?? null,
    });
  };

  const submitProfile = async () => {
    if (submittingRef.current) {
      return;
    }

    setHasAttemptedSubmit(true);
    setSaveError(null);
    setApiFieldErrors({});

    if (displayNameClientError || bioClientError) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    const payload: UpdateProfileRequest = {
      display_name: displayName.trim(),
      bio: bio.trim() ? bio.trim() : null,
      interests,
      avatar_url: avatarUrl,
    };

    try {
      const handler = onSubmitProfile ?? defaultSaveHandler;
      await handler(payload);
      navigate('/profile', {
        replace: true,
        state: {
          profileUpdated: true,
          message: 'Your profile changes have been saved.',
        },
      });
    } catch (error) {
      const parsed = parseAccountApiError(error);
      const nextFieldErrors: { displayName?: string | null; bio?: string | null } = {};
      if (parsed.fieldErrors.display_name || parsed.fieldErrors.displayName) {
        nextFieldErrors.displayName =
          parsed.fieldErrors.display_name ?? parsed.fieldErrors.displayName;
      }
      if (parsed.fieldErrors.bio) {
        nextFieldErrors.bio = parsed.fieldErrors.bio;
      }

      if (Object.keys(nextFieldErrors).length > 0) {
        setApiFieldErrors(nextFieldErrors);
      } else {
        setSaveError(parsed.detail);
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitProfile();
  };

  return (
    <section className="aic-reading-width mx-auto" aria-label="Edit profile">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <Link to="/profile" className="small text-secondary text-decoration-none">
          &larr; Back to profile
        </Link>

        <div
          className="btn-group btn-group-sm"
          role="group"
          aria-label="Edit profile mock state preview"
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
        <h1 className="h3 mb-1">Edit profile</h1>
        <p className="text-secondary mb-0">Choose how you appear to the community.</p>
      </div>

      {mockState === 'loading' ? (
        <div className="card shadow-sm border-0 p-4">
          <LoadingSpinner size="lg" label="Loading profile editor..." />
        </div>
      ) : null}

      {mockState === 'error' ? (
        <ErrorAlert
          title="Could not load profile editor"
          message="We could not load your profile details from the account service. Please try again."
          onRetry={() => handleStateChange('default')}
        />
      ) : null}

      {mockState !== 'loading' && mockState !== 'error' ? (
        <>
          {mockState === 'empty' ? (
            <EmptyState
              compact
              className="mb-3"
              title="Complete your profile"
              description="You have not added a bio, avatar, or interest tags yet. Fill in the fields below to personalize your profile."
            />
          ) : null}

          {saveError ? (
            <ErrorAlert
              title="Could not save profile changes"
              message={saveError}
              className="mb-3"
              retryLabel="Dismiss"
              onRetry={() => setSaveError(null)}
            />
          ) : null}

          <div className="card shadow-sm border-0">
            <div className="card-body p-3 p-sm-4">
              <form onSubmit={handleSubmit} noValidate aria-label="Edit profile form">
                <div className="d-flex flex-wrap align-items-center gap-3 pb-3 mb-3 border-bottom">
                  <Avatar name={displayName || initialUsername} src={avatarUrl} size="lg" />
                  <div className="flex-grow-1">
                    <FormField
                      id="edit-avatar-file"
                      name="avatar"
                      label="Profile photo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAvatarFileChange}
                      hint="Accepted formats: PNG, JPEG, WebP (up to 5 MB)."
                      error={avatarError}
                      wrapperClassName="mb-2"
                      disabled={isSubmitting}
                    />
                    {avatarUrl ? (
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm"
                        onClick={handleRemoveAvatar}
                        disabled={isSubmitting}
                      >
                        Remove photo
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
                      value={initialUsername}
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
                      value={initialEmail}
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
                  hint={`${bio.length}/500 characters.`}
                  error={bioError}
                  disabled={isSubmitting}
                />

                <div className="mb-4">
                  <FormField
                    as="select"
                    id="edit-interest-select"
                    name="interestSelect"
                    label="Interests"
                    value={selectedInterestToAdd}
                    onChange={(event) => setSelectedInterestToAdd(event.target.value)}
                    hint="Choose AI topics that describe your work and interests."
                    wrapperClassName="mb-2"
                    disabled={isSubmitting || availableTagChoices.length === 0}
                  >
                    <option value="">Select an interest tag to add...</option>
                    {availableTagChoices.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </FormField>

                  <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                    <button
                      type="button"
                      className="btn btn-outline-secondary btn-sm"
                      onClick={handleAddInterest}
                      disabled={!selectedInterestToAdd || isSubmitting}
                    >
                      + Add tag
                    </button>
                  </div>

                  <div
                    className="d-flex flex-wrap gap-2 p-2 border rounded-2"
                    aria-label="Selected interests"
                  >
                    {interests.length > 0 ? (
                      interests.map((tag) => (
                        <span
                          key={tag}
                          className="badge bg-light text-secondary border fw-normal d-inline-flex align-items-center gap-1"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            className="btn btn-link btn-sm p-0 text-secondary text-decoration-none"
                            aria-label={`Remove interest ${tag}`}
                            onClick={() => handleRemoveInterest(tag)}
                            disabled={isSubmitting}
                          >
                            &times;
                          </button>
                        </span>
                      ))
                    ) : (
                      <span className="small text-secondary">No interest tags selected.</span>
                    )}
                  </div>
                </div>

                <div className="d-flex flex-wrap justify-content-end gap-2 pt-3 border-top">
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={handleCancelClick}
                    disabled={isSubmitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isSubmitting}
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
          </div>
        </>
      ) : null}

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
