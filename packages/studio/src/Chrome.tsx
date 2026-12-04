"use client";

// One chrome for every editor — the studio half of docs/EDITOR-UX.md.
//
// Seven designers each drew their own frame, in two dialects, and the same
// intent ended up spelled SAVE SPRITE, SAVE IMAGE, Save, APPLY SOUND and
// APPLY TO WEAPON, sitting bottom-right in five editors and top-right in two,
// beside a CLOSE that kept nothing, an ESC CLOSE, and a Cancel. These three
// pieces are the frame written once:
//
//   NameField     the one name field, labelled "Name", with the dirty dot;
//   CommitFooter  [Cancel] [Save], bottom-right, Save primary — the only
//                 commit verb, and the only dismiss verb;
//   useDirtyGuard the rule that Cancel and Escape ask before discarding
//                 unsaved work, and useUnloadGuard, the same rule for the tab.
//
// The editors keep their document-in / callback-out contract; nothing here
// persists anything. A host with a shelf builds its bar over
// createDocumentSession in @ccllc/arcade/core; these pieces are what a modal
// designer needs regardless.

import { useCallback, useEffect, useRef, type ReactNode } from "react";

/** "pencil" → "Pencil": sentence-case labels, styled by the host's skin. */
export const titleCase = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1);

/**
 * Has the document changed since the editor opened? A reference compare,
 * which is exact for these editors: every edit replaces the draft object,
 * so the first change makes it a new value and it never becomes the old
 * one again. (Undoing back to the original still reads as dirty, which is
 * how Word behaves too, and the safer error.)
 */
export function useDirty<T>(value: T): boolean {
  const initial = useRef(value);
  return value !== initial.current;
}

/**
 * The Cancel that asks. Returns the function to hand to the Cancel button
 * and to the Escape binding: while dirty it confirms, naming the document,
 * before discarding; clean, it just closes.
 */
export function useDirtyGuard({
  dirty,
  name,
  onCancel,
}: {
  dirty: boolean;
  name: string;
  onCancel: () => void;
}): () => void {
  return useCallback(() => {
    if (dirty && typeof window !== "undefined") {
      const label = name.trim() || "this document";
      if (!window.confirm(`Discard unsaved changes to "${label}"?`)) return;
    }
    onCancel();
  }, [dirty, name, onCancel]);
}

/** While dirty, the browser itself asks before the tab is closed or left. */
export function useUnloadGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty || typeof window === "undefined") return undefined;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
}

export interface NameFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Shows the dot after the label. */
  dirty?: boolean;
  /** "studio-name" in the sprite frame, "pattern-name" in the designer frame. */
  className?: string;
  label?: string;
}

/** The one name field. Editing it names the document; it never forks one. */
export function NameField({ value, onChange, dirty = false, className = "studio-name", label = "Name" }: NameFieldProps) {
  return (
    <label className={className}>
      <span>
        {label}
        {dirty ? <i className="studio-dirty" title="Unsaved changes" aria-label="Unsaved changes" /> : null}
      </span>
      <input value={value} aria-label={label} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export interface CommitFooterProps {
  /** Footer class for the frame in use; the sprite frame styles a bare footer. */
  className?: string;
  /** Tools and notices, left of the commit pair. */
  left?: ReactNode;
  onCancel: () => void;
  onSave: () => void;
  saveDisabled?: boolean;
  /** Only when the editor's commit is not a save: "Done" for an auto-committing one. */
  saveLabel?: string;
}

/**
 * [Cancel] [Save], bottom-right, Save primary. Cancel is the guarded one
 * from useDirtyGuard; Save is whatever the editor's commit is, under the
 * one word every editor uses for it.
 */
export function CommitFooter({ className, left, onCancel, onSave, saveDisabled = false, saveLabel = "Save" }: CommitFooterProps) {
  return (
    <footer className={className}>
      <div className="studio-footer-left">{left}</div>
      <div className="studio-commit">
        <button type="button" className="studio-cancel" onClick={onCancel}>Cancel</button>
        <button type="button" className="studio-save" onClick={onSave} disabled={saveDisabled} aria-keyshortcuts="Control+S">{saveLabel}</button>
      </div>
    </footer>
  );
}
