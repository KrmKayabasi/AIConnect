import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ImagePlusIcon, isAllowedImageUrl } from '@/components/ui';
import type { EditorImages } from './editorImages';

export interface ImagePopoverProps {
  images?: EditorImages;
  /** The file to describe, when one was dropped, pasted or picked. */
  file: File | null;
  onPick: (files: File[]) => void;
  onAddFile: (file: File, alt: string) => void;
  onAddLink: (url: string, alt: string) => void;
  onClose: () => void;
}

function FileThumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== 'function') {
      return undefined;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img src={url} alt="" /> : null;
}

/** "Add an image": a file from the computer or a link, and what it shows for screen readers. */
export function ImagePopover({
  images,
  file,
  onPick,
  onAddFile,
  onAddLink,
  onClose,
}: ImagePopoverProps) {
  const id = useId();
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLButtonElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const altRef = useRef<HTMLInputElement>(null);

  const fileError = file ? (images?.check(file) ?? null) : null;

  useEffect(() => {
    const first = file ? altRef : images ? uploadRef : linkRef;
    first.current?.focus();
    // Only when the popover opens or another file arrives, not on each upload update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const add = () => {
    if (file) {
      if (!fileError) {
        onAddFile(file, alt);
        setAlt('');
      }
      return;
    }
    const safe = isAllowedImageUrl(url);
    if (!safe) {
      setLinkError('Enter a link that starts with https://');
      linkRef.current?.focus();
      return;
    }
    onAddLink(safe.replace(/\(/g, '%28').replace(/\)/g, '%29'), alt);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      // The popover sits inside the editor's form: Enter adds the image instead of publishing.
      event.preventDefault();
      add();
    }
  };

  return (
    <div
      className="aic-image-popover"
      role="dialog"
      aria-labelledby={`${id}-title`}
      onKeyDown={handleKeyDown}
    >
      <h2 id={`${id}-title`} className="aic-image-popover-title">
        Add an image
      </h2>

      {images ? (
        <>
          <input
            ref={pickerRef}
            type="file"
            accept={images.accept}
            multiple
            hidden
            data-testid="editor-image-file"
            onChange={(event) => {
              onPick(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
          />
          {file ? (
            <div className="aic-image-popover-file">
              {fileError ? null : <FileThumb file={file} />}
              <div className="aic-image-popover-file-row">
                <span>{file.name}</span>
                <button type="button" onClick={() => pickerRef.current?.click()}>
                  Choose another
                </button>
              </div>
              {fileError ? (
                <p className="aic-image-popover-error" role="alert">
                  {fileError}
                </p>
              ) : null}
            </div>
          ) : (
            <button
              ref={uploadRef}
              type="button"
              className="aic-image-popover-upload"
              aria-describedby={`${id}-rules`}
              onClick={() => pickerRef.current?.click()}
            >
              <ImagePlusIcon />
              <span>
                Upload from your computer
                <small id={`${id}-rules`}>{images.rules}. You can also paste or drop one.</small>
              </span>
            </button>
          )}
        </>
      ) : null}

      {file ? null : (
        <div className="aic-image-popover-field">
          <label htmlFor={`${id}-url`}>{images ? 'Or use an image link' : 'Image link'}</label>
          <input
            ref={linkRef}
            id={`${id}-url`}
            type="url"
            className={`form-control ${linkError ? 'is-invalid' : ''}`.trim()}
            placeholder="https://"
            value={url}
            aria-invalid={linkError ? true : undefined}
            aria-describedby={linkError ? `${id}-url-error` : undefined}
            onChange={(event) => {
              setUrl(event.target.value);
              setLinkError(null);
            }}
          />
          {linkError ? (
            <p id={`${id}-url-error`} className="aic-image-popover-error" role="alert">
              {linkError}
            </p>
          ) : null}
        </div>
      )}

      <div className="aic-image-popover-field">
        <label htmlFor={`${id}-alt`}>What it shows</label>
        <input
          ref={altRef}
          id={`${id}-alt`}
          type="text"
          className="form-control"
          maxLength={300}
          value={alt}
          aria-describedby={`${id}-alt-hint`}
          onChange={(event) => setAlt(event.target.value)}
        />
        <p id={`${id}-alt-hint`} className="aic-image-popover-hint">
          Read aloud to people who can’t see the image.
        </p>
      </div>

      <div className="aic-image-popover-actions">
        <button type="button" className="btn aic-editor-cancel" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-ink" onClick={add} disabled={Boolean(fileError)}>
          Add image
        </button>
      </div>
    </div>
  );
}
