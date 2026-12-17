import { POST_LIMITS, formatBytes } from '@/config/posts';

/** Numbered posting rules card (right rail), generated from the provisional limits config. */
export function PostingRulesCard() {
  const rules = [
    `Up to ${POST_LIMITS.maxAttachments} files · images and one video can be mixed`,
    `Images · JPEG, PNG, WebP · ${formatBytes(POST_LIMITS.imageMaxBytes)} each`,
    `Video · MP4 · ${formatBytes(POST_LIMITS.videoMaxBytes)}`,
    'Media is fixed once posted; text can be edited',
  ];
  return (
    <section className="aic-card aic-rules-card" aria-labelledby="posting-rules-title">
      <h2 id="posting-rules-title" className="aic-card-title">
        Posting to AI Connect
      </h2>
      <ol className="aic-rules-list">
        {rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
    </section>
  );
}
