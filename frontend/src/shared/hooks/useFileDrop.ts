import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';

export interface UseFileDropOptions {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  /**
   * Take pictures pasted anywhere on the page, for a page whose one job is this form. Without
   * it, put `onPaste` on the element that should take them.
   */
  pastePage?: boolean;
}

const hasFiles = (data: DataTransfer | null) =>
  Boolean(data && Array.from(data.types).includes('Files'));

/**
 * Images and videos on the clipboard, or none when the paste is really text. Office apps put a
 * picture of the text next to the text itself; a file copied in Finder comes with its own name.
 */
function pastedMedia(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? []).filter((file) => /^(image|video)\//.test(file.type));
  const text = files.length > 0 ? (data?.getData('text/plain') ?? '').trim() : '';
  return !text || files.some((file) => text.includes(file.name)) ? files : [];
}

/** Drag and drop and Ctrl/Cmd+V for every place that takes a picture. */
export function useFileDrop({ onFiles, disabled = false, pastePage = false }: UseFileDropOptions) {
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ onFiles, disabled });
  useEffect(() => {
    latest.current = { onFiles, disabled };
  });

  const paste = (event: {
    clipboardData: DataTransfer | null;
    defaultPrevented: boolean;
    preventDefault: () => void;
  }) => {
    if (event.defaultPrevented || latest.current.disabled) {
      return;
    }
    const files = pastedMedia(event.clipboardData);
    if (files.length > 0) {
      event.preventDefault();
      latest.current.onFiles(files);
    }
  };
  const pasteRef = useRef(paste);

  useEffect(() => {
    if (!pastePage) {
      return undefined;
    }
    const handlePaste = pasteRef.current;
    // A file dropped beside the target would make the browser leave the page, and the draft.
    const keepPage = (event: globalThis.DragEvent) => {
      if (hasFiles(event.dataTransfer)) {
        event.preventDefault();
      }
    };
    document.addEventListener('paste', handlePaste);
    document.addEventListener('dragover', keepPage);
    document.addEventListener('drop', keepPage);
    return () => {
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('dragover', keepPage);
      document.removeEventListener('drop', keepPage);
    };
  }, [pastePage]);

  return {
    /** A file is over the target and would be taken. */
    dragging: dragging && !disabled,
    dropProps: {
      onDragOver: (event: DragEvent) => {
        if (hasFiles(event.dataTransfer)) {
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
        setDragging(false);
        if (!hasFiles(event.dataTransfer)) {
          return;
        }
        event.preventDefault();
        const files = Array.from(event.dataTransfer.files);
        if (!disabled && files.length > 0) {
          onFiles(files);
        }
      },
    },
    onPaste: (event: ClipboardEvent) => paste(event),
  };
}
