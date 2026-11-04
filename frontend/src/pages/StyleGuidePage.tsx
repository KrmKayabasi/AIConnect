import { useEffect, useRef, useState } from 'react';
import {
  Avatar,
  ConfirmModal,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
  NEUTRAL_COLOR_TOKENS,
  RADIUS_TOKENS,
  SEMANTIC_COLOR_TOKENS,
  SPACING_TOKENS,
} from '@/components/ui';

const SAMPLE_AVATAR_DATA_URI =
  "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2080%2080'%3E%3Crect%20width='80'%20height='80'%20fill='%231f4fd8'/%3E%3Ccircle%20cx='40'%20cy='31'%20r='14'%20fill='%23ffffff'/%3E%3Cpath%20d='M16%2068c4-13%2015-20%2024-20s20%207%2024%2020'%20fill='%23ffffff'/%3E%3C/svg%3E";

type ActiveModalDemo = 'delete' | 'discard' | null;

export function StyleGuidePage() {
  const [sampleEmail, setSampleEmail] = useState('alperen@example.com');
  const [samplePassword, setSamplePassword] = useState('correct-horse-battery');
  const [invalidUsername, setInvalidUsername] = useState('alperen kara!');
  const [sampleTopic, setSampleTopic] = useState('open-models');
  const [sampleBio, setSampleBio] = useState(
    'Exploring open models, reproducible benchmarks, and practical AI tooling.',
  );

  const [useAvatarPhoto, setUseAvatarPhoto] = useState(true);
  const [isButtonLoading, setIsButtonLoading] = useState(false);

  const [retryCount, setRetryCount] = useState(0);
  const [isRetryingAlert, setIsRetryingAlert] = useState(false);
  const [showDismissibleAlert, setShowDismissibleAlert] = useState(true);

  const [activeModal, setActiveModal] = useState<ActiveModalDemo>(null);
  const [isModalConfirming, setIsModalConfirming] = useState(false);
  const [lastModalOutcome, setLastModalOutcome] = useState<string>('No modal action recorded yet.');

  const timerRefs = useRef<number[]>([]);

  useEffect(() => {
    const timers = timerRefs.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const scheduleTimeout = (callback: () => void, delayMs: number) => {
    const id = window.setTimeout(callback, delayMs);
    timerRefs.current.push(id);
  };

  const handleSimulateButtonLoad = () => {
    setIsButtonLoading(true);
    scheduleTimeout(() => {
      setIsButtonLoading(false);
    }, 700);
  };

  const handleRetryDemo = () => {
    setIsRetryingAlert(true);
    scheduleTimeout(() => {
      setIsRetryingAlert(false);
      setRetryCount((prev) => prev + 1);
    }, 600);
  };

  const handleConfirmModal = () => {
    const mode = activeModal;
    setIsModalConfirming(true);
    scheduleTimeout(() => {
      setIsModalConfirming(false);
      setActiveModal(null);
      setLastModalOutcome(
        mode === 'delete'
          ? 'Confirmed destructive action ("Delete post").'
          : 'Confirmed dirty-navigation action ("Discard changes").',
      );
    }, 500);
  };

  const handleCancelModal = () => {
    const mode = activeModal;
    setActiveModal(null);
    setLastModalOutcome(
      mode === 'delete'
        ? 'Cancelled destructive dialog — item kept.'
        : 'Kept editing draft — changes preserved.',
    );
  };

  return (
    <div className="pb-4">
      <header className="card shadow-sm border-0 mb-4">
        <div className="card-body p-4">
          <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
            <span className="badge text-bg-primary">DEV ONLY</span>
            <span className="badge bg-secondary-subtle text-secondary-emphasis">
              WBS-3.1a &middot; Design System
            </span>
          </div>
          <h1 className="h2 mb-2">AI Connect Style Guide</h1>
          <p className="text-secondary mb-3">
            Live reference for Bootstrap SCSS theme overrides (<code>src/styles/theme.scss</code>)
            and shared base components imported from <code>@/components/ui</code> (
            <code>src/components/ui/</code>). Excluded from production builds.
          </p>

          <nav aria-label="Style guide sections" className="d-flex flex-wrap gap-2">
            <a href="#palette" className="btn btn-outline-secondary btn-sm">
              Color Palette
            </a>
            <a href="#tokens" className="btn btn-outline-secondary btn-sm">
              Typography &amp; Tokens
            </a>
            <a href="#form-field" className="btn btn-outline-secondary btn-sm">
              FormField
            </a>
            <a href="#avatar" className="btn btn-outline-secondary btn-sm">
              Avatar
            </a>
            <a href="#spinner" className="btn btn-outline-secondary btn-sm">
              LoadingSpinner
            </a>
            <a href="#empty-state" className="btn btn-outline-secondary btn-sm">
              EmptyState
            </a>
            <a href="#error-alert" className="btn btn-outline-secondary btn-sm">
              ErrorAlert
            </a>
            <a href="#confirm-modal" className="btn btn-outline-secondary btn-sm">
              ConfirmModal
            </a>
          </nav>
        </div>
      </header>

      {/* 1. Color Palette */}
      <section id="palette" className="mb-5">
        <div className="mb-3">
          <h2 className="h4 mb-1">1. Color Palette</h2>
          <p className="text-secondary small mb-0">
            Semantic brand/feedback tokens (all &ge; 5.45:1 WCAG AA contrast with white) and the
            neutral surface scale defined in <code>src/styles/theme.scss</code>.
          </p>
        </div>

        <h3 className="h6 text-uppercase text-secondary mb-2">Semantic Colors</h3>
        <div className="row g-3 mb-4">
          {SEMANTIC_COLOR_TOKENS.map((token) => (
            <div key={token.scssVar} className="col-12 col-sm-6 col-xl-3">
              <div className="card shadow-sm border-0 h-100">
                <div className="card-body p-3 d-flex flex-column">
                  <div
                    className={`aic-token-swatch d-flex align-items-end justify-content-between px-3 py-2 mb-3 ${token.textClass}`}
                    style={{ backgroundColor: token.hex }}
                  >
                    <span className="fw-semibold small">{token.name}</span>
                    <code className={`small ${token.textClass}`}>{token.hex}</code>
                  </div>
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-2">
                    <code className="small">{token.scssVar}</code>
                    <span className={`badge text-bg-${token.bootstrapUtility}`}>
                      .{token.bootstrapUtility}
                    </span>
                  </div>
                  <p className="small text-secondary mb-3 flex-grow-1">{token.usage}</p>
                  <div className="d-flex flex-wrap gap-2">
                    <button type="button" className={`btn btn-sm btn-${token.bootstrapUtility}`}>
                      Solid
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm btn-outline-${token.bootstrapUtility}`}
                    >
                      Outline
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <h3 className="h6 text-uppercase text-secondary mb-2">Neutral Scale</h3>
        <div className="row g-3">
          {NEUTRAL_COLOR_TOKENS.map((token) => (
            <div key={token.scssVar} className="col-12 col-sm-6 col-xl-3">
              <div className="card shadow-sm border-0 h-100">
                <div className="card-body p-3">
                  <div
                    className={`aic-token-swatch border d-flex align-items-end justify-content-between px-3 py-2 mb-2 ${token.textClass}`}
                    style={{ backgroundColor: token.hex }}
                  >
                    <span className="small fw-semibold">{token.name}</span>
                    <code className={`small ${token.textClass}`}>{token.hex}</code>
                  </div>
                  <div className="mb-1">
                    <code className="small text-break">{token.scssVar}</code>
                  </div>
                  <p className="small text-secondary mb-0">{token.usage}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Typography, Spacing & Radius */}
      <section id="tokens" className="mb-5">
        <div className="mb-3">
          <h2 className="h4 mb-1">2. Typography, Spacing &amp; Border Radius</h2>
          <p className="text-secondary small mb-0">
            Restrained type hierarchy (16px base, 1.5 line-height), 4px/8px spacing rhythm, 40px
            standard controls, and consistent corner radii.
          </p>
        </div>

        <div className="row g-4">
          <div className="col-12 col-lg-6">
            <div className="card shadow-sm border-0 h-100">
              <div className="card-body p-4">
                <h3 className="h5 mb-3">Typography Hierarchy</h3>
                <div className="d-flex flex-column gap-3">
                  <div className="pb-2 border-bottom">
                    <span className="small text-secondary d-block mb-1">
                      h1 &middot; 1.875rem (30px) &middot; weight 600
                    </span>
                    <div className="h1 mb-0">Page Title Heading</div>
                  </div>
                  <div className="pb-2 border-bottom">
                    <span className="small text-secondary d-block mb-1">
                      h2 &middot; 1.5rem (24px) &middot; weight 600
                    </span>
                    <div className="h2 mb-0">Section Heading</div>
                  </div>
                  <div className="pb-2 border-bottom">
                    <span className="small text-secondary d-block mb-1">
                      h3 &middot; 1.25rem (20px) &middot; weight 600
                    </span>
                    <div className="h3 mb-0">Card Group Heading</div>
                  </div>
                  <div className="pb-2 border-bottom">
                    <span className="small text-secondary d-block mb-1">
                      h4 / h5 / h6 &middot; 18px / 16px / 14px
                    </span>
                    <div className="h4 mb-1">Profile &amp; Modal Title (h4)</div>
                    <div className="h5 mb-1">Post Card Title (h5)</div>
                    <div className="h6 mb-0">Compact Subsection Label (h6)</div>
                  </div>
                  <div>
                    <span className="small text-secondary d-block mb-1">
                      Body (1rem / 16px) &middot; Small (0.875rem / 14px) &middot; Monospace
                    </span>
                    <p className="mb-1">
                      Standard body copy keeps comfortable contrast and line height across feed,
                      article, issue, and group views.
                    </p>
                    <p className="small text-secondary mb-1">
                      Secondary metadata line &middot; @alperen &middot; 5 min ago
                    </p>
                    <code className="small">GET /api/v1/posts?limit=20</code>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-12 col-lg-6">
            <div className="card shadow-sm border-0 h-100">
              <div className="card-body p-4">
                <h3 className="h5 mb-3">Spacing Scale ($spacers)</h3>
                <div className="d-flex flex-column gap-2 mb-4">
                  {SPACING_TOKENS.map((item) => (
                    <div key={item.key} className="small">
                      <div className="d-flex flex-wrap justify-content-between gap-2 mb-1">
                        <span>
                          <code>spacer-{item.scssKey}</code> ({item.rem} / {item.px}px)
                        </span>
                        <span className="text-secondary">{item.usage}</span>
                      </div>
                      <div className="bg-light rounded-1 p-1 border">
                        <div
                          className="bg-primary rounded-1"
                          style={{
                            height: '8px',
                            width: item.px === 0 ? '2px' : `${Math.round((item.px / 64) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <h3 className="h5 mb-3">Border Radius</h3>
                <div className="row g-2">
                  {RADIUS_TOKENS.map((radius) => (
                    <div key={radius.scssVar} className="col-12 col-sm-6">
                      <div className={`border bg-light p-3 h-100 ${radius.utilityClass}`}>
                        <div className="fw-semibold small">{radius.name}</div>
                        <code className="small d-block mb-1">
                          {radius.scssVar} = {radius.value}
                        </code>
                        <div className="small text-secondary">{radius.usage}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Base UI Components */}
      <section aria-labelledby="base-components-heading">
        <div className="mb-3">
          <h2 id="base-components-heading" className="h4 mb-1">
            3. Base UI Components (<code>src/components/ui/</code>)
          </h2>
          <p className="text-secondary small mb-0">
            Reusable primitives shared across Account, Feed, Article, Issue, and Group screens.
          </p>
        </div>

        <div className="row g-4">
          {/* FormField */}
          <div id="form-field" className="col-12 col-xl-6">
            <div className="card shadow-sm border-0 h-100">
              <div className="card-body p-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <h3 className="h5 mb-0">FormField</h3>
                  <code className="small">
                    import &#123; FormField &#125; from &apos;@/components/ui&apos;
                  </code>
                </div>

                <FormField
                  label="Email address"
                  type="email"
                  value={sampleEmail}
                  onChange={(e) => setSampleEmail(e.target.value)}
                  hint="Used for account sign-in and security notices."
                  required
                />

                <FormField
                  label="Password"
                  type="password"
                  enablePasswordToggle
                  value={samplePassword}
                  onChange={(e) => setSamplePassword(e.target.value)}
                  hint="Includes the 56x40px Show/Hide visibility toggle."
                  required
                />

                <FormField
                  label="Username (validation error state)"
                  type="text"
                  value={invalidUsername}
                  onChange={(e) => setInvalidUsername(e.target.value)}
                  error={
                    /^[a-z0-9_]+$/i.test(invalidUsername)
                      ? null
                      : 'Username can only contain letters, numbers, and underscores.'
                  }
                  required
                />

                <FormField
                  as="select"
                  label="Primary topic"
                  value={sampleTopic}
                  onChange={(e) => setSampleTopic(e.target.value)}
                >
                  <option value="open-models">Open models</option>
                  <option value="computer-vision">Computer vision</option>
                  <option value="reinforcement-learning">Reinforcement learning</option>
                </FormField>

                <FormField
                  as="textarea"
                  label="Bio"
                  rows={2}
                  value={sampleBio}
                  onChange={(e) => setSampleBio(e.target.value)}
                  wrapperClassName="mb-0"
                />
              </div>
            </div>
          </div>

          {/* Avatar & LoadingSpinner */}
          <div className="col-12 col-xl-6 d-flex flex-column gap-4">
            <div id="avatar" className="card shadow-sm border-0">
              <div className="card-body p-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <h3 className="h5 mb-0">Avatar</h3>
                  <code className="small">
                    import &#123; Avatar &#125; from &apos;@/components/ui&apos;
                  </code>
                </div>

                <p className="small text-secondary mb-3">
                  Renders circular member photos in three sizes (<code>sm</code> 28px,{' '}
                  <code>md</code> 36px, <code>lg</code> 64px) and falls back to derived initials
                  when no photo is set or an image fails to load.
                </p>

                <div className="d-flex flex-wrap align-items-end gap-4 mb-3">
                  <div className="text-center">
                    <Avatar name="Alperen KARA" size="sm" />
                    <div className="small text-secondary mt-1">sm (28px)</div>
                  </div>
                  <div className="text-center">
                    <Avatar name="Mira Chen" size="md" />
                    <div className="small text-secondary mt-1">md (36px)</div>
                  </div>
                  <div className="text-center">
                    <Avatar name="Alperen KARA" size="lg" />
                    <div className="small text-secondary mt-1">lg (64px)</div>
                  </div>
                  <div className="text-center">
                    <Avatar
                      name="Alperen KARA"
                      src={useAvatarPhoto ? SAMPLE_AVATAR_DATA_URI : null}
                      size="lg"
                    />
                    <div className="small text-secondary mt-1">
                      {useAvatarPhoto ? 'Photo' : 'Fallback'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={() => setUseAvatarPhoto((prev) => !prev)}
                >
                  {useAvatarPhoto ? 'Preview initials fallback' : 'Preview uploaded photo'}
                </button>
              </div>
            </div>

            <div id="spinner" className="card shadow-sm border-0 flex-grow-1">
              <div className="card-body p-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <h3 className="h5 mb-0">LoadingSpinner</h3>
                  <code className="small">
                    import &#123; LoadingSpinner &#125; from &apos;@/components/ui&apos;
                  </code>
                </div>

                <div className="row g-3 align-items-center mb-3">
                  <div className="col-12 col-sm-6">
                    <div className="border rounded-3 bg-light">
                      <LoadingSpinner size="md" label="Loading community feed..." />
                    </div>
                  </div>
                  <div className="col-12 col-sm-6 d-flex flex-column gap-3">
                    <div className="d-flex flex-wrap align-items-center gap-3">
                      <LoadingSpinner size="sm" inline showLabel label="sm" />
                      <LoadingSpinner size="md" variant="secondary" inline showLabel label="md" />
                      <LoadingSpinner size="lg" variant="dark" inline showLabel label="lg" />
                    </div>
                    <div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleSimulateButtonLoad}
                        disabled={isButtonLoading}
                      >
                        {isButtonLoading ? (
                          <LoadingSpinner
                            size="sm"
                            variant="light"
                            label="Publishing..."
                            showLabel
                            inline
                          />
                        ) : (
                          'Simulate submit spinner'
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* EmptyState */}
          <div id="empty-state" className="col-12 col-xl-6">
            <div className="card shadow-sm border-0 h-100">
              <div className="card-body p-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <h3 className="h5 mb-0">EmptyState</h3>
                  <code className="small">
                    import &#123; EmptyState &#125; from &apos;@/components/ui&apos;
                  </code>
                </div>

                <EmptyState
                  icon="+"
                  title="Your feed is quiet right now"
                  description="Follow people who share your AI interests or publish your first post to start the conversation."
                  action={
                    <>
                      <button type="button" className="btn btn-primary btn-sm">
                        Create your first post
                      </button>
                      <button type="button" className="btn btn-outline-secondary btn-sm">
                        Browse groups
                      </button>
                    </>
                  }
                  compact
                  className="mb-3"
                />

                <EmptyState
                  title="No comments yet"
                  description="Invite the first reply on this post."
                  compact
                />
              </div>
            </div>
          </div>

          {/* ErrorAlert & ConfirmModal */}
          <div className="col-12 col-xl-6 d-flex flex-column gap-4">
            <div id="error-alert" className="card shadow-sm border-0">
              <div className="card-body p-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <h3 className="h5 mb-0">ErrorAlert</h3>
                  <code className="small">
                    import &#123; ErrorAlert &#125; from &apos;@/components/ui&apos;
                  </code>
                </div>

                <ErrorAlert
                  title="Could not load latest posts"
                  message={`Temporary network failure while reaching the feed service. Retried ${retryCount} time(s).`}
                  onRetry={handleRetryDemo}
                  isRetrying={isRetryingAlert}
                  className="mb-3"
                />

                {showDismissibleAlert ? (
                  <ErrorAlert
                    variant="warning"
                    title="AI assistant unavailable"
                    message="Draft suggestions timed out. Your post text is preserved and you can still publish manually."
                    onDismiss={() => setShowDismissibleAlert(false)}
                  />
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => setShowDismissibleAlert(true)}
                  >
                    Restore dismissible alert
                  </button>
                )}
              </div>
            </div>

            <div id="confirm-modal" className="card shadow-sm border-0 flex-grow-1">
              <div className="card-body p-4">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                  <h3 className="h5 mb-0">ConfirmModal</h3>
                  <code className="small">
                    import &#123; ConfirmModal &#125; from &apos;@/components/ui&apos;
                  </code>
                </div>

                <p className="small text-secondary mb-3">
                  Traps keyboard focus, closes on <kbd>Esc</kbd> or backdrop click, prevents
                  duplicate submits while pending, and returns focus to its trigger button.
                </p>

                <div className="p-3 bg-light border rounded-3 mb-3">
                  <ConfirmModal
                    isOpen
                    inlinePreview
                    title="Delete this post?"
                    description="This post and its comment thread will be permanently removed from AI Connect."
                    confirmLabel="Delete post"
                    cancelLabel="Cancel"
                    variant="danger"
                    onConfirm={() =>
                      setLastModalOutcome('Confirmed inline preview ("Delete post").')
                    }
                    onCancel={() => setLastModalOutcome('Cancelled inline preview.')}
                  />
                </div>

                <div className="d-flex flex-wrap gap-2 mb-3">
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setActiveModal('delete')}
                  >
                    Open destructive modal...
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm"
                    onClick={() => setActiveModal('discard')}
                  >
                    Open discard-changes modal...
                  </button>
                </div>

                <div className="small text-secondary bg-light border rounded-2 px-3 py-2">
                  Last outcome: <strong className="text-dark">{lastModalOutcome}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <ConfirmModal
        isOpen={activeModal === 'delete'}
        title="Delete this post?"
        description="This post and its comment thread will be permanently removed from AI Connect. This action cannot be undone."
        confirmLabel="Delete post"
        cancelLabel="Cancel"
        variant="danger"
        isConfirming={isModalConfirming}
        onConfirm={handleConfirmModal}
        onCancel={handleCancelModal}
      />

      <ConfirmModal
        isOpen={activeModal === 'discard'}
        title="Discard unsaved changes?"
        description="You have unsaved edits in your draft. Leaving now will discard those changes."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="primary"
        isConfirming={isModalConfirming}
        onConfirm={handleConfirmModal}
        onCancel={handleCancelModal}
      />
    </div>
  );
}
