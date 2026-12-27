/**
 * Files dropped or pasted on the inline composer, on their way to the full one. They can't travel
 * in the router state like the text does: that is saved with the history entry, and going back to
 * it would attach them again.
 */
let waiting: File[] = [];

export function handOffFiles(files: File[]): void {
  waiting = files;
}

export function takeHandedOffFiles(): File[] {
  const files = waiting;
  waiting = [];
  return files;
}
