import { POST_LIMITS } from '@/config/posts';
import { NEAR_LIMIT_RATIO, numberFormat, textCodePointLength } from '../utils/bodyLimit';

export interface BodyCounterProps {
  /** Referenced from the textarea's `aria-describedby`. */
  id: string;
  body: string;
  /** Character limit in Unicode code points; defaults to `POST_LIMITS.bodyMaxLength`. */
  maxLength?: number | null;
}

/** "1,234 / 2,000" under a text field; turns amber near the limit and red past it. */
export function BodyCounter({ id, body, maxLength = POST_LIMITS.bodyMaxLength }: BodyCounterProps) {
  if (maxLength === null) {
    return null;
  }
  const length = textCodePointLength(body);
  const tone =
    length > maxLength ? 'is-over' : length >= maxLength * NEAR_LIMIT_RATIO ? 'is-near' : '';

  return (
    <span id={id} className={`aic-editor-counter ${tone}`.trim()}>
      {numberFormat.format(length)} / {numberFormat.format(maxLength)}
      <span className="visually-hidden"> characters</span>
    </span>
  );
}
