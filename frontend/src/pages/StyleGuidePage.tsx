import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActionBar,
  ArtifactChip,
  ArtifactList,
  Avatar,
  ConfirmModal,
  DARK_SURFACE_TOKENS,
  EmptyState,
  ErrorAlert,
  FormField,
  LoadingSpinner,
  NEUTRAL_COLOR_TOKENS,
  PostCard,
  RADIUS_TOKENS,
  ResultDelta,
  SEMANTIC_COLOR_TOKENS,
  SPACING_TOKENS,
  SparkleIcon,
  TYPE_SCALE_TOKENS,
  type ColorToken,
} from '@/components/ui';

const SAMPLE_AVATAR_DATA_URI =
  "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2080%2080'%3E%3Crect%20width='80'%20height='80'%20fill='%232a3fe5'/%3E%3Ccircle%20cx='40'%20cy='31'%20r='14'%20fill='%23ffffff'/%3E%3Cpath%20d='M16%2068c4-13%2015-20%2024-20s20%207%2024%2020'%20fill='%23ffffff'/%3E%3C/svg%3E";

type ThemeMode = 'light' | 'dark';
type ActiveModalDemo = 'delete' | 'discard' | null;

const SECTIONS = [
  { id: 'palette', label: 'Color' },
  { id: 'tokens', label: 'Type & tokens' },
  { id: 'buttons', label: 'Buttons' },
  { id: 'post-card', label: 'PostCard' },
  { id: 'feed-parts', label: 'ActionBar · ResultDelta · ArtifactChip' },
  { id: 'form-field', label: 'FormField' },
  { id: 'avatar', label: 'Avatar' },
  { id: 'feedback', label: 'Spinner · Empty · Alert' },
  { id: 'confirm-modal', label: 'ConfirmModal' },
];

function SectionHeading({
  index,
  title,
  children,
}: {
  index: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-4">
      <div className="small text-body-secondary fw-medium mb-1">{index}</div>
      <h2 className="h3 mb-1">{title}</h2>
      {children ? <p className="text-body-secondary small mb-0">{children}</p> : null}
    </div>
  );
}

function SpecimenLabel({ children }: { children: ReactNode }) {
  return (
    <div
      className="text-uppercase text-body-secondary fw-semibold mb-3"
      style={{ fontSize: '0.75rem', letterSpacing: '0.08em' }}
    >
      {children}
    </div>
  );
}

function ImportLine({ names }: { names: string }) {
  return (
    <code className="small d-block mb-3">
      import &#123; {names} &#125; from &apos;@/components/ui&apos;
    </code>
  );
}

function Swatch({ token }: { token: ColorToken }) {
  return (
    <div className="d-flex flex-column gap-2">
      <div
        className={`aic-token-swatch d-flex align-items-end justify-content-between px-3 py-2 ${token.textClass}`}
        style={{
          backgroundColor: token.hex,
          boxShadow: 'inset 0 0 0 1px rgba(127, 127, 127, 0.18)',
        }}
      >
        <span className="small fw-semibold">{token.name}</span>
        <code className={`small ${token.textClass}`}>{token.hex}</code>
      </div>
      <code className="small text-break">{token.scssVar}</code>
      <p className="small text-body-secondary mb-0">{token.usage}</p>
    </div>
  );
}

export function StyleGuidePage() {
  const [theme, setTheme] = useState<ThemeMode>('light');

  const [sampleEmail, setSampleEmail] = useState('alperen@example.com');
  const [samplePassword, setSamplePassword] = useState('correct-horse-battery');
  const [invalidUsername, setInvalidUsername] = useState('alperen kara!');
  const [sampleTopic, setSampleTopic] = useState('rag');
  const [sampleBio, setSampleBio] = useState(
    'Exploring open models, reproducible benchmarks, and practical AI tooling.',
  );

  const [useAvatarPhoto, setUseAvatarPhoto] = useState(true);
  const [isButtonLoading, setIsButtonLoading] = useState(false);

  const [liked, setLiked] = useState(false);
  const [reposted, setReposted] = useState(false);
  const [bookmarked, setBookmarked] = useState(false);
  const [lastAction, setLastAction] = useState('No post action yet.');

  const [retryCount, setRetryCount] = useState(0);
  const [isRetryingAlert, setIsRetryingAlert] = useState(false);
  const [showDismissibleAlert, setShowDismissibleAlert] = useState(true);

  const [activeModal, setActiveModal] = useState<ActiveModalDemo>(null);
  const [isModalConfirming, setIsModalConfirming] = useState(false);
  const [lastModalOutcome, setLastModalOutcome] = useState('No modal action recorded yet.');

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
    scheduleTimeout(() => setIsButtonLoading(false), 900);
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
        ? 'Cancelled destructive dialog — post kept.'
        : 'Kept editing draft — changes preserved.',
    );
  };

  return (
    <div
      data-bs-theme={theme}
      className="bg-body text-body rounded-4 px-3 px-md-4 py-4 py-md-5"
      style={{ transition: 'background-color 0.2s ease, color 0.2s ease' }}
    >
      {/* Header */}
      <header className="mb-5">
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          <span className="badge text-bg-primary">DEV ONLY</span>
          <span className="badge bg-body-secondary text-body-secondary">
            WBS-3.1a &middot; Editorial / Notebook
          </span>
        </div>

        <div className="d-flex flex-wrap justify-content-between align-items-end gap-4 mb-4">
          <div style={{ maxWidth: '640px' }}>
            <h1 className="display-5 fw-semibold mb-2" style={{ letterSpacing: '-0.04em' }}>
              Style guide<span className="text-primary">.</span>
            </h1>
            <p className="text-body-secondary mb-0">
              Live reference for the style language (<code>src/styles/_palette.scss</code>, bridged
              to Bootstrap 5.3) and the shared components in <code>@/components/ui</code>. White
              paper, one cobalt accent, no hairlines: sections are separated by space and surface
              tints. Excluded from production builds.
            </p>
          </div>

          <div className="d-flex flex-column align-items-start gap-2">
            <span className="small text-body-secondary">
              Preview theme (<code>data-bs-theme</code>)
            </span>
            <div className="btn-group" role="group" aria-label="Preview color mode">
              <button
                type="button"
                className={`btn btn-sm ${theme === 'light' ? 'btn-ink' : 'btn-quiet'}`}
                aria-pressed={theme === 'light'}
                onClick={() => setTheme('light')}
              >
                Light
              </button>
              <button
                type="button"
                className={`btn btn-sm ${theme === 'dark' ? 'btn-ink' : 'btn-quiet'}`}
                aria-pressed={theme === 'dark'}
                onClick={() => setTheme('dark')}
              >
                Dark
              </button>
            </div>
          </div>
        </div>

        <nav aria-label="Style guide sections" className="d-flex flex-wrap gap-2">
          {SECTIONS.map((section) => (
            <a key={section.id} href={`#${section.id}`} className="btn btn-quiet btn-sm">
              {section.label}
            </a>
          ))}
        </nav>
      </header>

      {/* 01 Color */}
      <section id="palette" className="mb-5 pb-4">
        <SectionHeading index="01" title="Color">
          One accent, everything else is ink and paper. Every text color passes WCAG AA (&ge; 4.5:1)
          in both color modes.
        </SectionHeading>

        <SpecimenLabel>Brand &amp; semantic</SpecimenLabel>
        <div className="row g-4 mb-5">
          {SEMANTIC_COLOR_TOKENS.map((token) => (
            <div key={token.scssVar} className="col-12 col-sm-6 col-xl-3">
              <Swatch token={token} />
              <div className="d-flex flex-wrap gap-2 mt-3">
                <button type="button" className={`btn btn-sm btn-${token.bootstrapUtility}`}>
                  Solid
                </button>
                <span
                  className={`badge bg-${token.bootstrapUtility}-subtle text-${token.bootstrapUtility}-emphasis align-self-center`}
                >
                  Subtle
                </span>
              </div>
            </div>
          ))}
        </div>

        <SpecimenLabel>Neutrals · light</SpecimenLabel>
        <div className="row g-4 mb-5">
          {NEUTRAL_COLOR_TOKENS.map((token) => (
            <div key={token.name} className="col-6 col-md-4 col-xl-2">
              <Swatch token={token} />
            </div>
          ))}
        </div>

        <SpecimenLabel>Surfaces · dark mode</SpecimenLabel>
        <div className="row g-4">
          {DARK_SURFACE_TOKENS.map((token) => (
            <div key={token.scssVar} className="col-6 col-md-4 col-xl-2">
              <Swatch token={token} />
            </div>
          ))}
        </div>
      </section>

      {/* 02 Type & tokens */}
      <section id="tokens" className="mb-5 pb-4">
        <SectionHeading index="02" title="Type, spacing & shape">
          Instrument Sans for the interface, JetBrains Mono for code, metrics and IDs. Both are
          self-hosted. 4px spacing rhythm, 40px controls, pill buttons.
        </SectionHeading>

        <div className="row g-5">
          <div className="col-12 col-xl-7">
            <SpecimenLabel>Type scale</SpecimenLabel>
            <div className="d-flex flex-column gap-3">
              {TYPE_SCALE_TOKENS.map((token) => (
                <div key={token.name} className="d-flex flex-wrap align-items-baseline gap-3">
                  <code
                    className="small text-body-secondary flex-shrink-0"
                    style={{ width: '9rem' }}
                  >
                    {token.spec}
                  </code>
                  <div className={`${token.className} mb-0 flex-grow-1`} style={{ minWidth: 0 }}>
                    {token.sample}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="col-12 col-xl-5">
            <SpecimenLabel>Spacing ($spacers)</SpecimenLabel>
            <div className="d-flex flex-column gap-2 mb-5">
              {SPACING_TOKENS.map((item) => (
                <div key={item.key} className="d-flex align-items-center gap-3 small">
                  <code className="flex-shrink-0" style={{ width: '4.5rem' }}>
                    {item.scssKey} · {item.px}
                  </code>
                  <div
                    className="bg-primary rounded-1 flex-shrink-0"
                    style={{ height: '8px', width: item.px === 0 ? '2px' : `${item.px * 1.5}px` }}
                  />
                  <span className="text-body-secondary">{item.usage}</span>
                </div>
              ))}
            </div>

            <SpecimenLabel>Radius</SpecimenLabel>
            <div className="d-flex flex-wrap gap-3">
              {RADIUS_TOKENS.map((radius) => (
                <div
                  key={radius.scssVar}
                  className="d-flex flex-column gap-2"
                  style={{ width: '6.5rem' }}
                >
                  <div
                    className={`bg-body-secondary ${radius.utilityClass}`}
                    style={{ height: '56px' }}
                  />
                  <div className="small fw-semibold">{radius.name}</div>
                  <code className="small">{radius.value}</code>
                  <div className="small text-body-secondary">{radius.usage}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 03 Buttons */}
      <section id="buttons" className="mb-5 pb-4">
        <SectionHeading index="03" title="Buttons">
          Bootstrap <code>.btn</code> with pill radius and 600 weight. <code>.btn-ink</code>,{' '}
          <code>.btn-quiet</code> and <code>.btn-ai</code> are theme-aware variants defined in{' '}
          <code>styles/components/_buttons.scss</code>; they invert automatically in dark mode.
        </SectionHeading>

        <div className="row g-5">
          <div className="col-12 col-lg-6">
            <SpecimenLabel>Variants</SpecimenLabel>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
              <button type="button" className="btn btn-ink">
                Post
              </button>
              <button type="button" className="btn btn-primary">
                Join community
              </button>
              <button type="button" className="btn btn-quiet">
                Cancel
              </button>
              <button type="button" className="btn btn-ai">
                <SparkleIcon />
                AI assist
              </button>
              <button type="button" className="btn btn-danger">
                Delete post
              </button>
            </div>
            <ul className="small text-body-secondary mb-0 ps-3">
              <li>
                <code>.btn-ink</code> — the main content action (Post, Follow). One per view.
              </li>
              <li>
                <code>.btn-primary</code> — cobalt for joining and confirming non-destructive flows.
              </li>
              <li>
                <code>.btn-quiet</code> — neutral secondary action (Cancel, Following, Show).
              </li>
              <li>
                <code>.btn-ai</code> — the entry point to AI suggestions. Never auto-publishes.
              </li>
            </ul>
          </div>

          <div className="col-12 col-lg-6">
            <SpecimenLabel>Sizes &amp; states</SpecimenLabel>
            <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
              <button type="button" className="btn btn-ink btn-sm">
                Follow
              </button>
              <button type="button" className="btn btn-quiet btn-sm">
                Following
              </button>
              <button type="button" className="btn btn-ink" disabled>
                Post
              </button>
              <button
                type="button"
                className="btn btn-ink"
                onClick={handleSimulateButtonLoad}
                disabled={isButtonLoading}
              >
                {isButtonLoading ? (
                  <LoadingSpinner
                    size="sm"
                    variant="inherit"
                    label="Publishing..."
                    showLabel
                    inline
                  />
                ) : (
                  'Simulate publish'
                )}
              </button>
            </div>
            <p className="small text-body-secondary mb-0">
              Controls are 40px tall (32px with <code>.btn-sm</code>). Disabled Post uses 40%
              opacity until the draft is valid.
            </p>
          </div>
        </div>
      </section>

      {/* 04 PostCard */}
      <section id="post-card" className="mb-5 pb-4">
        <SectionHeading index="04" title="PostCard">
          The feed post follows the X layout: a 40px avatar column, one “Name @handle · time” row,
          the text right under it, attachments, then the ActionBar. Posts are separated by space,
          never by dividers. The feed only contains posts; articles and issues have their own pages.
        </SectionHeading>

        <div className="row g-5">
          <div className="col-12 col-xl-7">
            <ImportLine names="PostCard, ActionBar, ResultDelta, ArtifactChip, ArtifactList" />
            <div className="d-flex flex-column gap-4">
              <PostCard
                author={{ name: 'Mira Chen', handle: 'mira', initials: 'MC', avatarTone: 'ink' }}
                timestamp="2h"
                dateTime="2026-11-04T12:32:00Z"
                community="LLM Builders"
                onMore={() => setLastAction('Opened post menu.')}
                attachments={
                  <>
                    <ResultDelta
                      source="eval · MS MARCO dev · n=6,980"
                      metrics={[
                        { label: 'Recall@5', before: 0.61, after: 0.78, trend: 'better' },
                        {
                          label: 'p95 latency',
                          before: '140ms',
                          after: '152ms',
                          delta: '+8.6%',
                          trend: 'worse',
                        },
                      ]}
                    />
                    <ArtifactList>
                      <ArtifactChip kind="model" label="bge-m3" />
                      <ArtifactChip kind="data" label="ms-marco/dev" />
                      <ArtifactChip
                        kind="paper"
                        label="arXiv 2402.03216"
                        href="https://arxiv.org/abs/2402.03216"
                      />
                      <ArtifactChip kind="repo" label="mira/hybrid-rag" />
                    </ArtifactList>
                  </>
                }
                actions={
                  <ActionBar
                    replies={24}
                    reposts={8 + (reposted ? 1 : 0)}
                    likes={112 + (liked ? 1 : 0)}
                    views={4210}
                    liked={liked}
                    reposted={reposted}
                    bookmarked={bookmarked}
                    onReply={() => setLastAction('Reply composer opened.')}
                    onRepost={() => {
                      setReposted((prev) => !prev);
                      setLastAction(reposted ? 'Removed community share.' : 'Shared to community.');
                    }}
                    onLike={() => {
                      setLiked((prev) => !prev);
                      setLastAction(liked ? 'Removed like.' : 'Liked post.');
                    }}
                    onBookmark={() => {
                      setBookmarked((prev) => !prev);
                      setLastAction(bookmarked ? 'Removed from saved.' : 'Saved post.');
                    }}
                  />
                }
              >
                Swapped cosine-only retrieval for BM25 + dense with a bge-m3 reranker on our RAG
                eval. Recall went up a lot, no extra GPU. Latency went up a little; I&apos;m okay
                with that.
              </PostCard>

              <PostCard
                author={{ name: 'Kerem Kayabaş', handle: 'kerem', initials: 'KK' }}
                timestamp="7h"
                onMore={() => setLastAction('Opened post menu.')}
                attachments={
                  <pre className="aic-code-block">
                    <code>uv venv &amp;&amp; uv pip install -r requirements.txt</code>
                  </pre>
                }
                actions={<ActionBar replies={6} reposts={2} likes={38} views={980} />}
              >
                Moved the whole team&apos;s notebooks to uv. A clean install of the training env
                went from 4 minutes to 20 seconds.
              </PostCard>
            </div>
            <div className="small text-body-secondary bg-body-tertiary rounded-3 px-3 py-2 mt-3">
              Last action: <strong className="text-body">{lastAction}</strong>
            </div>
          </div>

          <div className="col-12 col-xl-5">
            <SpecimenLabel>Anatomy</SpecimenLabel>
            <ol className="small text-body-secondary ps-3 d-flex flex-column gap-2 mb-0">
              <li>
                <strong className="text-body">Avatar</strong> — 40px, decorative (the name is the
                accessible label).
              </li>
              <li>
                <strong className="text-body">Meta row</strong> — name (600), @handle and{' '}
                <code>&lt;time&gt;</code> in muted text, optional “in Community”, “···” menu at the
                right edge.
              </li>
              <li>
                <strong className="text-body">Body</strong> — 15px / 22px, directly under the meta
                row.
              </li>
              <li>
                <strong className="text-body">Attachments</strong> — media, ResultDelta,
                ArtifactList, code blocks. 12px gap.
              </li>
              <li>
                <strong className="text-body">ActionBar</strong> — reply · share to community · like
                · views · save, evenly spread.
              </li>
            </ol>
          </div>
        </div>
      </section>

      {/* 05 Feed parts */}
      <section id="feed-parts" className="mb-5 pb-4">
        <SectionHeading index="05" title="ActionBar · ResultDelta · ArtifactChip">
          The building blocks of a post. They also work on their own in community feeds, profiles
          and the post detail page.
        </SectionHeading>

        <div className="row g-5">
          <div className="col-12 col-lg-6">
            <SpecimenLabel>ActionBar · default / active</SpecimenLabel>
            <ImportLine names="ActionBar" />
            <div className="d-flex flex-column gap-3 mb-3">
              <ActionBar replies={24} reposts={8} likes={112} views={4210} />
              <ActionBar
                replies={9}
                reposts={3}
                likes={57}
                views={1600}
                liked
                reposted
                bookmarked
              />
            </div>
            <p className="small text-body-secondary mb-0">
              Toggles expose <code>aria-pressed</code>; counts are compacted with{' '}
              <code>formatCompactCount</code> (4210 → 4.2k). Like turns red, share-to-community
              turns green, everything else turns cobalt.
            </p>
          </div>

          <div className="col-12 col-lg-6">
            <SpecimenLabel>ResultDelta · compact</SpecimenLabel>
            <ImportLine names="ResultDelta" />
            <ResultDelta
              compact
              metrics={[
                { label: 'Recall@5', before: 0.61, after: 0.78, trend: 'better' },
                { label: 'p95 lat.', before: 140, after: 152, trend: 'worse' },
                { label: 'Cost / 1k', before: '$0.42', after: '$0.42', delta: '±0%' },
              ]}
            />
            <p className="small text-body-secondary mt-3 mb-0">
              <code>trend</code> is explicit because direction depends on the metric. Deltas are
              computed from numbers when <code>delta</code> is omitted.
            </p>
          </div>

          <div className="col-12">
            <SpecimenLabel>ArtifactChip · kinds</SpecimenLabel>
            <ArtifactList>
              <ArtifactChip kind="model" label="resnet50" />
              <ArtifactChip kind="data" label="plantvillage" />
              <ArtifactChip kind="paper" label="arXiv 2310.06825" />
              <ArtifactChip kind="repo" label="oguzhan/leaf-cam" />
            </ArtifactList>
          </div>
        </div>
      </section>

      {/* 06 FormField */}
      <section id="form-field" className="mb-5 pb-4">
        <SectionHeading index="06" title="FormField">
          Persistent label, hint and error linked through <code>aria-describedby</code>, 40px
          controls, and a 56&times;40px Show/Hide toggle for passwords.
        </SectionHeading>
        <ImportLine names="FormField" />

        <div className="row g-4">
          <div className="col-12 col-lg-6">
            <FormField
              label="Email address"
              type="email"
              value={sampleEmail}
              onChange={(e) => setSampleEmail(e.target.value)}
              hint="Used for sign-in and security notices."
              required
            />
            <FormField
              label="Password"
              type="password"
              enablePasswordToggle
              value={samplePassword}
              onChange={(e) => setSamplePassword(e.target.value)}
              required
            />
            <FormField
              label="Username (validation error)"
              value={invalidUsername}
              onChange={(e) => setInvalidUsername(e.target.value)}
              error={
                /^[a-z0-9_]+$/i.test(invalidUsername)
                  ? null
                  : 'Username can only contain letters, numbers, and underscores.'
              }
              required
              wrapperClassName="mb-0"
            />
          </div>
          <div className="col-12 col-lg-6">
            <FormField
              as="select"
              label="Primary topic"
              value={sampleTopic}
              onChange={(e) => setSampleTopic(e.target.value)}
            >
              <option value="rag">#rag</option>
              <option value="fine-tuning">#fine-tuning</option>
              <option value="vision">#vision</option>
            </FormField>
            <FormField
              as="textarea"
              label="Bio"
              rows={3}
              value={sampleBio}
              onChange={(e) => setSampleBio(e.target.value)}
              wrapperClassName="mb-0"
            />
          </div>
        </div>
      </section>

      {/* 07 Avatar */}
      <section id="avatar" className="mb-5 pb-4">
        <SectionHeading index="07" title="Avatar">
          Circular photo with a two-letter initials fallback. Sizes <code>sm</code> 32px (nav),{' '}
          <code>md</code> 40px (posts, default), <code>lg</code> 64px (profile header). The{' '}
          <code>tone</code> prop picks the fallback fill.
        </SectionHeading>
        <ImportLine names="Avatar" />

        <div className="d-flex flex-wrap align-items-end gap-4 mb-4">
          {(['sm', 'md', 'lg'] as const).map((size) => (
            <div key={size} className="text-center">
              <Avatar name="Alperen Kara" size={size} tone="accent" />
              <div className="small text-body-secondary mt-1">{size}</div>
            </div>
          ))}
          <div className="text-center">
            <Avatar name="Mira Chen" tone="ink" />
            <div className="small text-body-secondary mt-1">tone=ink</div>
          </div>
          <div className="text-center">
            <Avatar name="Oğuzhan Gündoğdu" />
            <div className="small text-body-secondary mt-1">tone=neutral</div>
          </div>
          <div className="text-center">
            <Avatar
              name="Sami Kaan Tamer"
              size="lg"
              src={useAvatarPhoto ? SAMPLE_AVATAR_DATA_URI : null}
            />
            <div className="small text-body-secondary mt-1">photo</div>
          </div>
        </div>

        <div className="form-check form-switch">
          <input
            id="sg-avatar-photo"
            className="form-check-input"
            type="checkbox"
            role="switch"
            checked={useAvatarPhoto}
            onChange={(e) => setUseAvatarPhoto(e.target.checked)}
          />
          <label className="form-check-label small" htmlFor="sg-avatar-photo">
            Show photo (turn off to see the initials fallback)
          </label>
        </div>
      </section>

      {/* 08 Feedback */}
      <section id="feedback" className="mb-5 pb-4">
        <SectionHeading index="08" title="LoadingSpinner · EmptyState · ErrorAlert">
          Feedback states keep the layout stable and never discard what the user typed.
        </SectionHeading>

        <div className="row g-5">
          <div className="col-12 col-lg-4">
            <SpecimenLabel>LoadingSpinner</SpecimenLabel>
            <ImportLine names="LoadingSpinner" />
            <div className="d-flex flex-wrap align-items-center gap-4 mb-2">
              <LoadingSpinner size="sm" inline label="Loading posts..." showLabel />
              <LoadingSpinner size="md" inline label="Loading" />
              <LoadingSpinner size="lg" inline label="Loading" />
            </div>
            <LoadingSpinner label="Loading feed..." />
          </div>

          <div className="col-12 col-lg-4">
            <SpecimenLabel>EmptyState</SpecimenLabel>
            <ImportLine names="EmptyState" />
            <EmptyState
              compact
              icon="#"
              title="No posts in #evaluation yet"
              description="Share a result and it shows up here for everyone following the topic."
              action={
                <button type="button" className="btn btn-ink btn-sm">
                  Write a post
                </button>
              }
            />
          </div>

          <div className="col-12 col-lg-4">
            <SpecimenLabel>ErrorAlert</SpecimenLabel>
            <ImportLine names="ErrorAlert" />
            <ErrorAlert
              title="Feed couldn’t load"
              message={`Your draft is kept. Retried ${retryCount} time(s).`}
              onRetry={handleRetryDemo}
              isRetrying={isRetryingAlert}
              className="mb-3"
            />
            {showDismissibleAlert ? (
              <ErrorAlert
                variant="warning"
                title="AI assistant is busy"
                message="You can keep writing and publish manually."
                onDismiss={() => setShowDismissibleAlert(false)}
              />
            ) : (
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setShowDismissibleAlert(true)}
              >
                Restore dismissible alert
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 09 ConfirmModal */}
      <section id="confirm-modal">
        <SectionHeading index="09" title="ConfirmModal">
          Traps focus, closes on <kbd>Esc</kbd> or backdrop click, locks duplicate submits and
          returns focus to its trigger. The only elevated (shadowed) surface in the system.
        </SectionHeading>
        <ImportLine names="ConfirmModal" />

        <div className="row g-5">
          <div className="col-12 col-lg-6">
            <div className="bg-body-tertiary rounded-4 p-4">
              <ConfirmModal
                isOpen
                inlinePreview
                title="Delete this post?"
                description="Its 24 comments and 112 likes will be removed. This can’t be undone."
                confirmLabel="Delete"
                cancelLabel="Keep post"
                variant="danger"
                onConfirm={() => setLastModalOutcome('Confirmed inline preview ("Delete").')}
                onCancel={() => setLastModalOutcome('Cancelled inline preview.')}
              />
            </div>
          </div>
          <div className="col-12 col-lg-6">
            <div className="d-flex flex-wrap gap-2 mb-3">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setActiveModal('delete')}
              >
                Open destructive modal
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={() => setActiveModal('discard')}
              >
                Open discard-changes modal
              </button>
            </div>
            <div className="small text-body-secondary bg-body-tertiary rounded-3 px-3 py-2">
              Last outcome: <strong className="text-body">{lastModalOutcome}</strong>
            </div>
          </div>
        </div>
      </section>

      <ConfirmModal
        isOpen={activeModal === 'delete'}
        title="Delete this post?"
        description="Its 24 comments and 112 likes will be removed. This can’t be undone."
        confirmLabel="Delete"
        cancelLabel="Keep post"
        variant="danger"
        isConfirming={isModalConfirming}
        onConfirm={handleConfirmModal}
        onCancel={handleCancelModal}
      />

      <ConfirmModal
        isOpen={activeModal === 'discard'}
        title="Discard unsaved changes?"
        description="You have unsaved edits in your draft. Leaving now will discard them."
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
