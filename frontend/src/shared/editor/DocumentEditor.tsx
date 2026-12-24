import {
  useDeferredValue,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { BackIcon, ErrorAlert, MarkdownContent, PendingLabel, TagPicker } from '@/components/ui';
import type { TagResponse } from '@/types/article';
import { useKeyboardInset } from '@shared/hooks/useKeyboardInset';
import { codePointLength } from '@shared/utils/validators';
import type { EditorImages, ReplaceTarget } from './editorImages';
import { EditorGuide } from './EditorGuide';
import { DiscardChangesModal } from './EditorParts';
import { ImagePopover } from './ImagePopover';
import {
  applyEdit,
  bold,
  image,
  italic,
  replaceText,
  type MarkdownCommand,
} from './markdownCommands';
import { MarkdownToolbar } from './MarkdownToolbar';
import type { EditorView, useDocumentEditor } from './useDocumentEditor';

const VIEWS: { view: EditorView; label: string }[] = [
  { view: 'write', label: 'Write' },
  { view: 'split', label: 'Side by side' },
  { view: 'preview', label: 'Preview' },
];

const SHORTCUTS: Record<string, MarkdownCommand> = { b: bold, i: italic };

export interface DocumentEditorProps {
  editor: Omit<ReturnType<typeof useDocumentEditor>, 'errorOf' | 'touch' | 'clearApiError'>;
  /** What is written, e.g. "article"; also the prefix of the field ids. */
  noun: string;
  heading: string;
  submitLabel: string;
  /** The submit label on phones. */
  submitShort: string;
  pendingLabel: string;
  submitDisabled: boolean;
  cancelLabel?: string;
  /** Keeps the text readable and selectable but not editable. */
  readOnly?: boolean;
  alerts?: ReactNode;
  /** Field before the tags, e.g. the topic of an article. */
  topic?: ReactNode;
  topicError?: ReactNode;
  tags: TagResponse[];
  tagsLoading: boolean;
  bodyLabel: string;
  bodyPlaceholder: string;
  titlePlaceholder: string;
  /** Length of the text, e.g. "64 words". */
  stats: string;
  /** Follows the stats where there is room, e.g. "1 min read". */
  readTime?: string;
  byline: ReactNode;
  /** Beside the text in the Write view. */
  aside?: ReactNode;
  guideNote?: string;
  images?: EditorImages;
}

const hasFiles = (data: DataTransfer) => Array.from(data.types).includes('Files');
const imageFiles = (data: DataTransfer) =>
  Array.from(data.files).filter((file) => file.type.startsWith('image/'));

/** "49,120 / 50,000", only once the limit is near. */
function LimitNote({ id, value, max }: { id: string; value: string; max: number }) {
  const length = codePointLength(value);
  return (
    <span id={id} className={`aic-editor-limit ${length > max ? 'is-over' : ''}`.trim()}>
      {length > max * 0.9
        ? `${length.toLocaleString('en')} / ${max.toLocaleString('en')} characters`
        : null}
    </span>
  );
}

/**
 * The page for writing an article or an issue: title, topic, tags and Markdown on the left, the
 * published look on the right. Write and Preview show one of the two; phones only have those.
 */
export function DocumentEditor({
  editor,
  noun,
  heading,
  submitLabel,
  submitShort,
  pendingLabel,
  submitDisabled,
  cancelLabel = 'Cancel',
  readOnly = false,
  alerts,
  topic,
  topicError,
  tags,
  tagsLoading,
  bodyLabel,
  bodyPlaceholder,
  titlePlaceholder,
  stats,
  readTime,
  byline,
  aside,
  guideNote,
  images,
}: DocumentEditorProps) {
  useKeyboardInset();
  const { titleProps, bodyProps, tagProps, view, isDesktop, isSubmitting } = editor;
  const { error: titleError, maxLength: titleMax, ...titleInput } = titleProps;
  const { error: bodyError, maxLength: bodyMax, ...bodyInput } = bodyProps;
  const locked = readOnly || isSubmitting;

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const tabRefs = useRef<Partial<Record<EditorView, HTMLButtonElement | null>>>({});
  const [imageOpen, setImageOpen] = useState(false);
  // Several files can be dropped at once; they are described and added one after the other.
  const [queue, setQueue] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);

  const previewTitle = useDeferredValue(titleInput.value);
  const previewBody = useDeferredValue(editor.body);

  const views = isDesktop ? VIEWS : VIEWS.filter((option) => option.view !== 'split');
  const pending = images?.pending.filter((item) => editor.body.includes(item.target)) ?? [];
  const uploading = pending.some((item) => !item.error);

  const run = (command: MarkdownCommand) => {
    const field = bodyRef.current;
    if (field && !locked) {
      applyEdit(field, command(field.value, field.selectionStart, field.selectionEnd));
    }
  };
  const replace: ReplaceTarget = (from, to) =>
    bodyRef.current ? replaceText(bodyRef.current, `](${from})`, `](${to})`) : false;

  const openImages = (files: File[] = []) => {
    if (!locked) {
      setQueue(files);
      setImageOpen(true);
    }
  };
  const closeImages = () => {
    setImageOpen(false);
    setQueue([]);
    bodyRef.current?.focus();
  };
  const addImage = (target: string, alt: string) => {
    run(image(target, alt));
    if (queue.length > 1) {
      setQueue(queue.slice(1));
    } else {
      closeImages();
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = views.findIndex((option) => option.view === view);
    const next = {
      ArrowRight: (at + 1) % views.length,
      ArrowLeft: (at - 1 + views.length) % views.length,
      Home: 0,
      End: views.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      editor.setView(views[next].view);
      tabRefs.current[views[next].view]?.focus();
    }
  };

  const handleBodyKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const command = SHORTCUTS[event.key.toLowerCase()];
    if (command && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      run(command);
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = images ? imageFiles(event.clipboardData) : [];
    // Office apps put a picture of the text next to the text itself: then paste the text.
    if (files.length > 0 && !event.clipboardData.types.includes('text/plain')) {
      event.preventDefault();
      openImages(files);
    }
  };

  const dropProps = images
    ? {
        onDragOver: (event: DragEvent) => {
          if (hasFiles(event.dataTransfer) && !locked) {
            event.preventDefault();
            setDragging(true);
          }
        },
        onDragLeave: (event: DragEvent) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDragging(false);
          }
        },
        onDrop: (event: DragEvent) => {
          if (hasFiles(event.dataTransfer)) {
            event.preventDefault();
            setDragging(false);
            const files = Array.from(event.dataTransfer.files);
            if (files.length > 0) {
              openImages(files);
            }
          }
        },
      }
    : {};

  const blank = !previewBody.trim();

  return (
    <div className="aic-editor" data-view={view}>
      <form ref={editor.formRef} onSubmit={editor.handleSubmit} noValidate>
        <header className="aic-editor-bar">
          <button
            type="button"
            className="aic-icon-button"
            aria-label="Back"
            onClick={editor.cancel}
            disabled={isSubmitting}
          >
            <BackIcon size={20} />
          </button>
          <h1>{heading}</h1>
          <div role="tablist" aria-label="Editor view" className="aic-editor-views">
            {views.map((option) => (
              <button
                key={option.view}
                ref={(node) => {
                  tabRefs.current[option.view] = node;
                }}
                type="button"
                role="tab"
                aria-selected={view === option.view}
                tabIndex={view === option.view ? 0 : -1}
                onClick={() => editor.setView(option.view)}
                onKeyDown={handleTabKeyDown}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="aic-editor-actions">
            <button
              type="button"
              className="btn aic-editor-cancel"
              onClick={editor.cancel}
              disabled={isSubmitting}
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              aria-label={submitLabel}
              aria-busy={isSubmitting || undefined}
              disabled={isSubmitting || submitDisabled || pending.length > 0}
            >
              <PendingLabel pending={isSubmitting} pendingLabel={pendingLabel}>
                <span className="aic-editor-submit-long">{submitLabel}</span>
                <span className="aic-editor-submit-short">{submitShort}</span>
              </PendingLabel>
            </button>
          </div>
        </header>

        {alerts || editor.submitError ? (
          <div className="aic-editor-alerts">
            {alerts}
            {editor.submitError ? (
              <ErrorAlert
                message={editor.submitError}
                onDismiss={readOnly ? undefined : editor.dismissSubmitError}
              />
            ) : null}
          </div>
        ) : null}

        <div className="aic-editor-panes">
          <div
            className={`aic-editor-write ${dragging ? 'is-dragging' : ''}`.trim()}
            hidden={view === 'preview'}
            {...dropProps}
          >
            <div className="aic-editor-title aic-editor-grow" data-value={titleInput.value}>
              <label htmlFor={`${noun}-title`} className="visually-hidden">
                Title (required)
              </label>
              <textarea
                {...titleInput}
                id={`${noun}-title`}
                rows={1}
                maxLength={titleMax}
                placeholder={titlePlaceholder}
                readOnly={locked}
                aria-invalid={titleError ? true : undefined}
                aria-describedby={`${noun}-title-limit ${noun}-title-error`}
                onChange={(event) =>
                  titleInput.onChange({
                    target: { value: event.target.value.replace(/\s*\n\s*/g, ' ') },
                  })
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    bodyRef.current?.focus();
                  }
                }}
              />
            </div>
            <LimitNote id={`${noun}-title-limit`} value={titleInput.value} max={titleMax} />
            <p id={`${noun}-title-error`} className="aic-editor-error">
              {titleError}
            </p>

            <div className="aic-editor-meta">
              {topic}
              <TagPicker
                {...tagProps}
                inline
                id={`${noun}-tag-select`}
                allTags={tags}
                isLoading={tagsLoading}
                disabled={locked}
              />
              {topicError}
            </div>

            <div className="aic-editor-toolbar">
              <MarkdownToolbar
                disabled={locked}
                imageOpen={imageOpen}
                onCommand={run}
                onImage={() => (imageOpen ? closeImages() : openImages())}
              />
              <span className="aic-editor-stats">
                {stats}
                {readTime ? <span>, {readTime}</span> : null}
              </span>
              {imageOpen ? (
                <ImagePopover
                  images={images}
                  file={queue[0] ?? null}
                  onPick={(files) => {
                    if (files.length > 0) {
                      setQueue(files);
                    }
                  }}
                  onAddFile={(file, alt) => {
                    if (images) {
                      addImage(images.start(file, replace), alt);
                    }
                  }}
                  onAddLink={addImage}
                  onClose={closeImages}
                />
              ) : null}
            </div>

            {pending.map((item) => (
              <p
                key={item.target}
                className={`aic-editor-upload ${item.error ? 'is-failed' : ''}`.trim()}
                role={item.error ? 'alert' : undefined}
              >
                {images?.urls[item.target] && (
                  <img
                    className="develop-image"
                    src={images.urls[item.target]}
                    alt=""
                    style={{ filter: 'grayscale(' + (100 - item.percent) + '%)' }}
                  />
                )}
                <span>
                  {item.error
                    ? `${item.fileName} was not uploaded. ${item.error}`
                    : `Uploading ${item.fileName}, ${item.percent}%`}
                </span>
                {item.error ? (
                  <button type="button" onClick={() => images?.retry(item.target, replace)}>
                    Try again
                  </button>
                ) : null}
              </p>
            ))}
            <span className="visually-hidden" role="status">
              {uploading ? 'Uploading image' : ''}
            </span>

            {/* Above the text: the field is tall, below it the message would be off screen. */}
            <p id={`${noun}-body-error`} className="aic-editor-error aic-editor-text-error">
              {bodyError}
            </p>
            <div className="aic-editor-text aic-editor-grow" data-value={editor.body}>
              <label htmlFor={`${noun}-body`} className="visually-hidden">
                {bodyLabel} (required)
              </label>
              <textarea
                {...bodyInput}
                ref={bodyRef}
                id={`${noun}-body`}
                placeholder={bodyPlaceholder}
                readOnly={locked}
                aria-invalid={bodyError ? true : undefined}
                aria-describedby={`${noun}-body-limit ${noun}-body-error`}
                onChange={(event) => bodyInput.onChange(event.target.value)}
                onKeyDown={handleBodyKeyDown}
                onPaste={handlePaste}
              />
            </div>
            <LimitNote id={`${noun}-body-limit`} value={editor.body} max={bodyMax} />
          </div>

          {aside && view === 'write' && isDesktop ? (
            <aside className="aic-editor-aside">{aside}</aside>
          ) : null}

          <section
            className="aic-editor-preview"
            aria-label="Preview"
            hidden={view === 'write'}
            // Reachable by keyboard when it is the only thing shown.
            tabIndex={view === 'preview' ? 0 : undefined}
          >
            {previewTitle.trim() ? (
              <p className="aic-editor-preview-title">{previewTitle}</p>
            ) : null}
            {previewTitle.trim() || !blank ? byline : null}
            {blank ? (
              <EditorGuide noun={noun} note={guideNote} />
            ) : (
              <MarkdownContent
                content={previewBody}
                className="aic-article-detail-body"
                imageUrls={images?.urls}
              />
            )}
          </section>
        </div>
      </form>

      <DiscardChangesModal noun={noun} {...editor.discardProps} />
    </div>
  );
}
