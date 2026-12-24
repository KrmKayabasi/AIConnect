import { ReadMap } from './ReadMap';
import { QuoteTool } from './QuoteTool';
import { useState, useRef } from 'react';
import { MarkdownContent } from '@/components/ui';
import { StudioDialog } from './StudioDialog';
import { Landscape } from './Landscape';
import { storageGet, storagePut, sceneFor } from './studio';

const sizes = [1, 1.125, 1.25, 1.4, 1.6];
export function Reader({
  title,
  content,
  byline,
  imageUrls,
  progressKey,
  startOpen,
  author,
}: {
  title: string;
  content: string;
  byline: string;
  progressKey?: string;
  startOpen?: boolean;
  author?: string;
  imageUrls?: Readonly<Record<string, string>>;
}) {
  const [visible, show] = useState(!!startOpen);
  const root = useRef<HTMLDivElement>(null);
  const article = useRef<HTMLElement>(null);
  const [serif, setSerif] = useState(() => storageGet('aic.serif') !== 'false');
  const [size, setSize] = useState(() => {
    const i = Number(storageGet('aic.reader.size') ?? 1);
    return sizes[i] ? i : 1;
  });
  function resize(i: number) {
    setSize(i);
    storagePut('aic.reader.size', String(i));
  }
  return (
    <>
      <button type="button" className="reader-open" onClick={() => show(true)}>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        >
          <path d="M12 6C8 3 4 4 2 5v14c3-1 6-2 10 1 4-3 7-2 10-1V5c-2-1-6-2-10 1v14" />
        </svg>{' '}
        Reader
      </button>
      {visible && (
        <StudioDialog label="Reader" className="reader-room" close={() => show(false)}>
          <div className="reader-options">
            <span className="reader-hint">Select text to create a quote</span>
            <button
              type="button"
              aria-label="A− Decrease text size"
              disabled={size === 0}
              onClick={() => resize(size - 1)}
            >
              A−
            </button>
            <button
              type="button"
              aria-label="A+ Increase text size"
              disabled={size === sizes.length - 1}
              onClick={() => resize(size + 1)}
            >
              A+
            </button>
            <button
              type="button"
              aria-pressed={serif}
              onClick={() => {
                setSerif(!serif);
                storagePut('aic.serif', String(!serif));
              }}
            >
              Serif
            </button>
          </div>
          <div
            ref={root}
            className="reader-scroll"
            tabIndex={0}
            aria-label="Article text"
            role="region"
          >
            <div className="reader-horizon">
              <Landscape scene={sceneFor(title)} />
            </div>
            <article
              ref={article}
              className={serif ? 'is-serif' : ''}
              style={{ fontSize: sizes[size] + 'rem' }}
            >
              <h1>{title}</h1>
              <p>{byline}</p>
              <MarkdownContent content={content} imageUrls={imageUrls} />
            </article>
          </div>
          <ReadMap root={root} progressKey={progressKey} />
          <QuoteTool title={title} author={author ?? byline} root={article} />
        </StudioDialog>
      )}
    </>
  );
}
