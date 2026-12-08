export interface TagOption {
  id: string;
  name: string;
}

/** Compare two tag lists by sorted IDs regardless of selection order. */
export function sameSortedTagIds(left: readonly TagOption[], right: readonly TagOption[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const leftSorted = left.map((tag) => tag.id).sort();
  const rightSorted = right.map((tag) => tag.id).sort();
  return leftSorted.every((id, index) => id === rightSorted[index]);
}
