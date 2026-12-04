"use client";

// React over two modules @ccllc/arcade already ships, and this package had
// been reimplementing for months.
//
// Before this file there were THREE undo implementations across two packages:
// `history.ts` here (a pure append, cap 80), and a hand-rolled pair of refs
// inside BulletPatternStudio and again inside SfxStudio (cap 100). None of
// them coalesced, which is not a tidiness point — it is why dragging one
// slider pushed forty full clones onto the stack and buried the edit before it
// under forty presses of undo. `core/history` has had `coalesceMs` since it
// was written, from Starline, for exactly this gesture.
//
// The keyboard half is the same story. Both designers hand-wrote a `window`
// keydown listener with `event.ctrlKey || event.metaKey` repeated four times
// and `["INPUT","SELECT","TEXTAREA"].includes(...)` inline, which is
// `editor/keymap` plus its `isTextEntry` guard, written out again and slightly
// differently. Both also registered that effect with NO dependency array, so
// the listener was torn down and re-added on every render — including every
// frame of a slider drag.

import { useCallback, useEffect, useRef, useState } from "react";
import { createHistory, type History } from "@ccllc/arcade/core";
import { createKeymap, type Binding } from "@ccllc/arcade/editor";
import { clampStudioFontScale, readStudioFontScale, writeStudioFontScale } from "./fontscale.js";

/**
 * The path of the single leaf that differs between two documents, or null when
 * none or several do.
 *
 * This is what identifies a gesture, and deriving it beats declaring it. The
 * alternative was a coalesce key hand-written at every control — around forty
 * of them across two designers — which is forty chances to forget one, and a
 * forgotten one is invisible: the control simply behaves like the old code and
 * floods the undo stack, which is what it did before anyway.
 *
 * What changed is a better description of the gesture than what the caller
 * *said* it was doing, and it falls out for free:
 *
 *   - dragging one slider changes one leaf, every frame, so the whole sweep
 *     collapses into one undo step;
 *   - typing in the name field changes one leaf, so a word is one step;
 *   - adding an emitter, loading a preset or importing a file changes many, so
 *     it pushes a real entry and cannot be swallowed into the drag before it.
 *
 * Bails out as soon as a second difference is found, so the common case — a
 * slider moving — stops early rather than walking the whole document.
 */
export function singleChangedPath(before: unknown, after: unknown): string | null {
  let found: string | null = null;
  let count = 0;

  const walk = (a: unknown, b: unknown, path: string): void => {
    if (count > 1 || a === b) return;
    const bothObjects =
      a !== null && b !== null && typeof a === "object" && typeof b === "object";
    if (!bothObjects) {
      // A leaf, and they are not `===`. NaN is worth excluding by hand: it is
      // never equal to itself, so an untouched NaN field would otherwise read
      // as a change on every single commit and defeat coalescing everywhere.
      if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) return;
      count += 1;
      found = path;
      return;
    }
    if (Array.isArray(a) !== Array.isArray(b)) { count += 2; return; }
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const key of keys) {
      if (count > 1) return;
      walk(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        path ? `${path}.${key}` : key,
      );
    }
  };

  walk(before, after, "");
  return count === 1 ? found : null;
}

export interface HistoryHandle<T> {
  /**
   * Record a snapshot.
   *
   * With no `key`, one is derived from what actually changed — see
   * `singleChangedPath`. Pass `""` explicitly to force a new entry, or a name
   * of your own for a gesture that spans several fields at once.
   */
  commit(state: T, key?: string): void;
  undo(): T | undefined;
  redo(): T | undefined;
  /** Start again from `state`, discarding everything. For a load or an import. */
  reset(state: T): void;
  /** End the current gesture, so the next commit always pushes. */
  breakCoalescing(): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

/**
 * Snapshot undo/redo backed by `@ccllc/arcade/core`'s `createHistory`.
 *
 * @param makeInitial Called at most once, lazily, to seed the stack.
 *
 * Built on FIRST USE from a callback rather than in a `useRef` or `useState`
 * initialiser, and that is not a style preference — the React Compiler rejects
 * both of those here, because the closure reads refs and the compiler counts an
 * initialiser as render. Starline hit exactly this adopting the same module,
 * and the journal records it; this is the shape that survived.
 */
export function useHistory<T>(
  makeInitial: () => T,
  { limit = 100, coalesceMs = 400 }: { limit?: number; coalesceMs?: number } = {},
): HistoryHandle<T> {
  const ref = useRef<History<T> | null>(null);
  const [{ canUndo, canRedo }, setFlags] = useState({ canUndo: false, canRedo: false });

  const instance = useCallback(() => {
    let history = ref.current;
    if (!history) {
      history = createHistory<T>({ limit, coalesceMs });
      history.subscribe((state) =>
        setFlags({ canUndo: state.canUndo, canRedo: state.canRedo }),
      );
      history.reset(makeInitial());
      ref.current = history;
    }
    return history;
  }, [limit, coalesceMs, makeInitial]);

  return {
    canUndo,
    canRedo,
    commit: useCallback((state: T, key?: string) => {
      const history = instance();
      const resolved = key ?? (singleChangedPath(history.current(), state) ?? "");
      history.commit(state, resolved);
    }, [instance]),
    undo: useCallback(() => instance().undo(), [instance]),
    redo: useCallback(() => instance().redo(), [instance]),
    reset: useCallback((state: T) => { instance().reset(state); }, [instance]),
    breakCoalescing: useCallback(() => { instance().breakCoalescing(); }, [instance]),
  };
}

/**
 * The text-size preference as state: read once on mount, written through on
 * every change. The clamp is applied to the state and not only to storage, so
 * a browser that refuses writes still gets the size it asked for — for this
 * editor, which is the one that is open.
 */
export function useStudioFontScale(): [number, (scale: number) => void] {
  const [scale, setScale] = useState(readStudioFontScale);
  const set = useCallback((next: number) => {
    const applied = clampStudioFontScale(next);
    setScale(applied);
    writeStudioFontScale(applied);
  }, []);
  return [scale, set];
}

/**
 * Bind a shortcut table to the window for as long as the component is mounted.
 *
 * ONE listener, registered on mount and removed on unmount — where both
 * designers previously re-registered on every render. The bindings themselves
 * may change freely between renders; they are read through a ref at the moment
 * a key arrives, and the keymap is rebuilt then. Rebuilding a five-entry table
 * on a keypress costs nothing, and it is the only version of this that cannot
 * go stale.
 */
export function useKeymap(bindings: Binding[]): void {
  const latest = useRef(bindings);
  useEffect(() => {
    latest.current = bindings;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      createKeymap(latest.current).handle(event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/**
 * The shortcuts every designer here shares, so they cannot drift apart the
 * way the sfx field table did.
 *
 * Escape cancels (through the dirty guard, so it asks first), Ctrl+Z undoes,
 * Ctrl+Shift+Z and Ctrl+Y redo, and Ctrl+S saves — inside text fields too,
 * which is the one place `createKeymap` otherwise stays silent, because the
 * name field is exactly where a person presses it. `createKeymap` supplies
 * the rules both hand-written chains kept rediscovering: Ctrl means Ctrl *or*
 * Cmd, nothing else fires while typing, and a match swallows the browser's
 * own shortcut.
 */
export function editorBindings({
  onCancel,
  undo,
  redo,
  save,
}: {
  onCancel: () => void;
  undo?: () => void;
  redo?: () => void;
  save?: () => void;
}): Binding[] {
  const bindings: Binding[] = [{ code: "Escape", label: "Cancel", run: onCancel }];
  if (redo) bindings.push({ code: "KeyZ", ctrl: true, shift: true, label: "Redo", run: redo });
  if (undo) bindings.push({ code: "KeyZ", ctrl: true, label: "Undo", run: undo });
  if (redo) bindings.push({ code: "KeyY", ctrl: true, label: "Redo", run: redo });
  if (save) bindings.push({ code: "KeyS", ctrl: true, label: "Save", run: save, allowInTextEntry: true });
  return bindings;
}
