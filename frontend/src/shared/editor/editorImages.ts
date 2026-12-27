export interface PendingImage {
  /** Stands in the text until the upload has its final reference. */
  target: string;
  fileName: string;
  percent: number;
  error: string | null;
}

/** Swaps a target in the text; false when the writer has removed the image meanwhile. */
export type ReplaceTarget = (from: string, to: string) => boolean;

/** Image upload as the editor needs it. Without it, images can only be added by link. */
export interface EditorImages {
  /** Address to show for each image target in the text that is not a web address. */
  urls: Readonly<Record<string, string>>;
  pending: readonly PendingImage[];
  accept: string;
  /** What can be uploaded, e.g. "JPEG, PNG or WebP, up to 10 MB". */
  rules: string;
  /** Why the file can't be used, or null. */
  check: (file: File) => string | null;
  /** Starts the upload and returns the target to write in the text right away. */
  start: (file: File, replace: ReplaceTarget) => string;
  retry: (target: string, replace: ReplaceTarget) => void;
}
