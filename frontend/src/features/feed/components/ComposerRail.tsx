import { POST_LIMITS, formatBytes } from '@/config/posts';

/** Numbered posting rules card (right rail), generated from the provisional limits config. */
export function PostingRulesCard() {
  const rules = [
    'Images or a video, not both',
    `Up to ${POST_LIMITS.maxImages} images · JPEG, PNG, WebP · ${formatBytes(POST_LIMITS.imageMaxBytes)} each`,
    `1 video · MP4 · ${formatBytes(POST_LIMITS.videoMaxBytes)}`,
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
