// Undo history as a pure function, shared by both editors and testable
// without React. Appending truncates any redo tail first (a new edit after
// undo forks the timeline), then drops the oldest entries beyond the cap.
export function appendHistory<T>(
  entries: readonly T[],
  index: number,
  entry: T,
  cap = 80,
): { entries: T[]; index: number } {
  const next = [...entries.slice(0, index + 1), entry].slice(-cap);
  return { entries: next, index: next.length - 1 };
}
