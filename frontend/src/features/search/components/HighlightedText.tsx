import { Fragment } from 'react';
import type { SearchHighlightSegment } from '@/types/search';

export interface HighlightedTextProps {
  segments: readonly SearchHighlightSegment[];
}

/**
 * Renders highlight segments as React text and wraps the matching runs in `<mark>` (NFR-04).
 * The segments are plain text: a tag typed by a user stays visible text, never markup.
 */
export function HighlightedText({ segments }: HighlightedTextProps) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark key={index} className="aic-search-mark">
            {segment.text}
          </mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}
