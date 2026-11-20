import { POST_LIMITS } from '@/config/posts';
import { NEAR_LIMIT_RATIO, numberFormat, postBodyLength } from '../utils/bodyLimit';

export interface BodyCounterProps {
  /** Referenced from the textarea's `aria-describedby`. */
  id: string;
  body: string;
}

/** "1,234 / 2,000" under the post text field; turns amber near the limit and red past it. */
export function BodyCounter({ id, body }: BodyCounterProps) {
  const max = POST_LIMITS.bodyMaxLength;
  if (max === null) {
    return null;
  }
  const length = postBodyLength(body);
  const tone = length > max ? 'is-over' : length >= max * NEAR_LIMIT_RATIO ? 'is-near' : '';

  return (
    <span id={id} className={`aic-editor-counter ${tone}`.trim()}>
      {numberFormat.format(length)} / {numberFormat.format(max)}
      <span className="visually-hidden"> characters</span>
    </span>
  );
}
