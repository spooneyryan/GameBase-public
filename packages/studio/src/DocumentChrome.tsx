"use client";

// The document bar and the picker — docs/EDITOR-UX.md §5.3 and §5.4.
//
// A full-page editor with a shelf (a construction set) wears one bar across
// its top: [Name · dirty dot] [Save] [New] [Open…] [Duplicate] · [Import…]
// [Export] [Share link], rule 7's order, and one picker behind Open…. Both
// render a `createDocumentSession` from @ccllc/arcade/core and decide nothing
// themselves: what a button says and which question to ask before a verb
// runs is document-ui.ts, tested without React; what a verb does is the
// session, tested without a DOM. This file is the wiring between them.
//
// Questions are asked inline, in words, never with window.confirm, because
// the two the contract asks have three answers each: "rename it, save it as
// new, or cancel?" and "save, discard, or cancel?".

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { DocumentSession, DocumentSessionState } from "@ccllc/arcade/core";
import type { Binding } from "@ccllc/arcade/editor";
import { useKeymap } from "./hooks.js";
import {
  TRANSPORT_VERBS,
  barVerbs,
  leaveIntent,
  pickerRows,
  quoted,
  saveButton,
  saveIntent,
  type PickerRow,
  type PickerSample,
} from "./document-ui.js";

/**
 * A session's state as React state: re-renders when the session changes, and
 * not otherwise — the session hands back the same frozen object between
 * changes, which is what useSyncExternalStore needs.
 */
export function useDocumentSession<T>(session: DocumentSession<T>): DocumentSessionState<T> {
  const subscribe = useCallback((listener: () => void) => session.subscribe(() => listener()), [session]);
  const read = useCallback(() => session.state, [session]);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Runs one write to the shelf. A host whose storage is asynchronous —
 * IndexedDB — resolves when the write is durable, or null when it failed, so
 * "Saved" is only said once it is true. Without one, a write runs as it is.
 */
export type ShelfCommit = <R>(write: () => R) => R | null | Promise<R | null>;

/** The shelf write, through the host's commit when there is one. */
async function runWrite<R>(commit: ShelfCommit | undefined, write: () => R): Promise<R | null> {
  return commit ? await commit(write) : write();
}

/** A question with three answers, asked in the bar or the picker. */
interface Question {
  text: ReactNode;
  answers: Array<{ label: string; primary?: boolean; run: () => void }>;
}

function QuestionStrip({ question }: { question: Question | null }) {
  if (!question) return null;
  return (
    <div className="document-question" role="alertdialog" aria-live="assertive">
      <span>{question.text}</span>
      {question.answers.map((answer) => (
        <button key={answer.label} type="button" className={answer.primary ? "studio-save" : undefined} onClick={answer.run}>
          {answer.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The unsaved-changes question, shared by every verb that replaces the open
 * document. `go(force)` is the verb; Save saves first, Discard forces.
 */
function unsavedQuestion<T>(session: DocumentSession<T>, go: (force: boolean) => void, clear: () => void, verb: string, write: <R>(action: () => R) => Promise<R | null>): Question {
  return {
    text: <>{quoted(session.state.name)} has unsaved changes. Save them before you {verb}?</>,
    answers: [
      { label: "Save", primary: true, run: () => { clear(); void write(() => session.save()).then((entry) => { if (entry || !session.state.hasShelf) go(true); }); } },
      { label: "Discard", run: () => { clear(); go(true); } },
      { label: "Cancel", run: clear },
    ],
  };
}

export interface DocumentBarProps<T> {
  session: DocumentSession<T>;
  /** One line about a document, for the picker: Pinball's part count, a track's lap length. */
  describe?: (document: T) => string;
  /** Starting points in the picker's Samples group, opened as copies. */
  samples?: ReadonlyArray<PickerSample<T>>;
  /** Show Import…, and what its file picker offers. Default `.json`; false hides it. */
  accept?: string | false;
  /** Show Export. On by default; off for a format with no file. */
  exportable?: boolean;
  /** Show Share link. On by default; off for a format with no link. */
  share?: boolean;
  /**
   * Where the verbs answer in words (rule 11): "Saved", "Copied link". A
   * status line in the bar by default; a host with its own toast passes it.
   */
  notify?: (message: string) => void;
  /** Ctrl+S, Ctrl+Shift+S and Ctrl+O. On by default. */
  shortcuts?: boolean;
  /** Replace the built-in picker with the host's own. */
  onOpen?: () => void;
  /** Guard leaving the page while dirty. On by default. */
  guardUnload?: boolean;
  /** Every shelf write goes through this; see `ShelfCommit`. */
  commit?: ShelfCommit;
  /** More transport verbs, after Share link — a format-specific export, say ("Export player"). */
  transport?: ReactNode;
  className?: string;
}

/**
 * The document bar. Editing the name renames the open document, pending until
 * Save; Save on a renamed saved document asks rename-or-save-as-new; New, Open
 * and Import ask before they replace unsaved work; Duplicate lands you in the
 * copy. The picker is built in unless `onOpen` replaces it.
 */
export function DocumentBar<T>({
  session,
  describe,
  samples,
  accept = ".json",
  exportable = true,
  share = true,
  notify,
  shortcuts = true,
  onOpen,
  guardUnload = true,
  commit,
  transport: extraTransport,
  className = "document-bar",
}: DocumentBarProps<T>) {
  const state = useDocumentSession(session);
  const [question, setQuestion] = useState<Question | null>(null);
  const [picking, setPicking] = useState(false);
  const [status, setStatus] = useState("");
  const [typing, setTyping] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const clear = useCallback(() => setQuestion(null), []);
  // A write in flight holds the verbs that write, so a second click cannot
  // race the first to the shelf.
  const [writing, setWriting] = useState(false);
  const write = useCallback(async <R,>(action: () => R): Promise<R | null> => {
    setWriting(true);
    try {
      return await runWrite(commit, action);
    } finally {
      setWriting(false);
    }
  }, [commit]);

  const say = useCallback((message: string) => {
    if (notify) notify(message);
    else setStatus(message);
  }, [notify]);

  useEffect(() => {
    if (!status) return undefined;
    const timer = setTimeout(() => setStatus(""), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  useEffect(() => (guardUnload && typeof window !== "undefined" ? session.guardUnload(window) : undefined), [session, guardUnload]);

  const save = useCallback(() => {
    const intent = saveIntent(session.state);
    if (intent.kind === "save") {
      void write(() => session.save()).then((entry) => say(entry ? "Saved" : "Could not save: storage refused it"));
      return;
    }
    setQuestion({
      text: <>Rename {quoted(intent.from)} to {quoted(intent.to)}, or keep it and save this as a new document?</>,
      answers: [
        { label: "Rename", primary: true, run: () => { clear(); void write(() => session.save()).then((entry) => say(entry ? `Renamed to ${quoted(intent.to)}` : "Could not save: storage refused it")); } },
        { label: "Save as new", run: () => { clear(); void write(() => session.duplicate()).then((copy) => { if (copy) say(`Saved as ${quoted(copy.name)}`); }); } },
        { label: "Cancel", run: clear },
      ],
    });
  }, [session, say, clear, write]);

  const replace = useCallback((verb: string, go: (force: boolean) => void) => {
    if (leaveIntent(session.state) === "go") go(false);
    else setQuestion(unsavedQuestion(session, go, clear, verb, write));
  }, [session, clear, write]);

  const fresh = useCallback(() => replace("start a new one", (force) => { session.new({ force }); }), [replace, session]);
  const duplicate = useCallback(() => {
    void write(() => session.duplicate()).then((copy) => { if (copy) say(`Duplicated as ${quoted(copy.name)}`); });
  }, [session, say, write]);
  const open = useCallback(() => {
    if (onOpen) onOpen();
    else setPicking(true);
  }, [onOpen]);

  const imported = useCallback((file: File | undefined) => {
    if (!file) return;
    replace("import a file", (force) => {
      session.importFile(file, { force })
        .then((done) => { if (done) say(`Imported ${quoted(session.state.name)}`); })
        .catch((error: unknown) => say(`Could not import ${file.name}: ${error instanceof Error ? error.message : "unreadable"}`));
    });
  }, [replace, session, say]);

  const exported = useCallback(() => {
    const filename = session.exportFile();
    if (filename) say(`Exported ${filename}`);
  }, [session, say]);

  const shared = useCallback(() => {
    const url = session.shareLink();
    if (!url) return;
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clipboard?.writeText) clipboard.writeText(url).then(() => say("Copied link"), () => say(`Link: ${url}`));
    else say(`Link: ${url}`);
  }, [session, say]);

  const bindings: Binding[] = shortcuts ? [
    { code: "KeyS", ctrl: true, label: "Save", run: save, allowInTextEntry: true },
    { code: "KeyS", ctrl: true, shift: true, label: "Duplicate", run: duplicate, allowInTextEntry: true, when: () => session.state.hasShelf },
    { code: "KeyO", ctrl: true, label: "Open", run: open, allowInTextEntry: true },
  ] : [];
  useKeymap(bindings);

  const saving = saveButton(state);
  const verbs = barVerbs(state, {
    canOpen: state.hasShelf || (samples?.length ?? 0) > 0 || Boolean(onOpen),
    importable: accept !== false,
    exportable,
    share,
  });
  const button = (verb: (typeof verbs)[number]): ReactNode => {
    switch (verb) {
      case "save":
        return <button key={verb} type="button" className="studio-save" onClick={save} disabled={saving.disabled || writing} aria-keyshortcuts="Control+S">{saving.label}</button>;
      case "new":
        return <button key={verb} type="button" onClick={fresh}>New</button>;
      case "open":
        return <button key={verb} type="button" onClick={open} aria-keyshortcuts="Control+O">Open…</button>;
      case "duplicate":
        return <button key={verb} type="button" onClick={duplicate} disabled={writing} aria-keyshortcuts="Control+Shift+S">Duplicate</button>;
      case "import":
        return <button key={verb} type="button" onClick={() => fileInput.current?.click()}>Import…</button>;
      case "export":
        return <button key={verb} type="button" onClick={exported}>Export</button>;
      case "share":
        return <button key={verb} type="button" onClick={shared}>Share link</button>;
      default:
        return null;
    }
  };
  const creation = verbs.filter((verb) => !TRANSPORT_VERBS.has(verb));
  const transport = verbs.filter((verb) => TRANSPORT_VERBS.has(verb));

  return (
    <div className={className} role="toolbar" aria-label="Document">
      <label className="studio-name document-name">
        <span>
          Name
          {state.dirty ? <i className="studio-dirty" title="Unsaved changes" aria-label="Unsaved changes" /> : null}
        </span>
        <input
          value={typing ?? state.name}
          aria-label="Name"
          onFocus={() => setTyping(state.name)}
          onChange={(event) => { setTyping(event.target.value); session.rename(event.target.value); }}
          onBlur={() => setTyping(null)}
        />
      </label>
      <div className="document-verbs">{creation.map(button)}</div>
      {transport.length > 0 || extraTransport ? <div className="document-verbs document-transport">{transport.map(button)}{extraTransport}</div> : null}
      {accept !== false ? (
        <input
          ref={fileInput}
          type="file"
          accept={accept}
          hidden
          onChange={(event) => { imported(event.target.files?.[0]); event.target.value = ""; }}
        />
      ) : null}
      <output className="document-status" aria-live="polite">{status}</output>
      <QuestionStrip question={question} />
      {picking ? (
        <OpenDialog
          session={session}
          describe={describe}
          samples={samples}
          onClose={() => setPicking(false)}
          notify={say}
          commit={commit}
        />
      ) : null}
    </div>
  );
}

export interface OpenDialogProps<T> {
  session: DocumentSession<T>;
  onClose: () => void;
  describe?: (document: T) => string;
  samples?: ReadonlyArray<PickerSample<T>>;
  /** Where Duplicate and Rename answer; the picker shows its own undo for Delete. */
  notify?: (message: string) => void;
  /** The clock for "saved 4 min ago". */
  now?: () => number;
  /** Every shelf write goes through this; see `ShelfCommit`. */
  commit?: ShelfCommit;
  title?: string;
}

/**
 * The picker behind Open… (rule 9): the shelf, newest first, each entry name ·
 * summary · saved when with Open, Rename (inline), Duplicate and Delete; the
 * samples in a group of their own, opened as copies. Delete answers with an
 * undo for the session's window instead of a modal.
 */
export function OpenDialog<T>({ session, onClose, describe, samples, notify, now = Date.now, commit, title = "Open" }: OpenDialogProps<T>) {
  const state = useDocumentSession(session);
  const dialog = useRef<HTMLDialogElement>(null);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [deleted, setDeleted] = useState<string | null>(null);
  const clear = useCallback(() => setQuestion(null), []);
  const write = useCallback(<R,>(action: () => R) => runWrite(commit, action), [commit]);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open && typeof element.showModal === "function") element.showModal();
  }, []);

  const rows = pickerRows(session.entries(), { describe, samples, openId: state.id, now: now() });

  const leave = (go: (force: boolean) => void) => {
    if (leaveIntent(session.state) === "go") go(false);
    else setQuestion(unsavedQuestion(session, go, clear, "open another", write));
  };

  const openRow = (row: PickerRow) => {
    if (row.kind === "entry" && row.open) {
      onClose();
      return;
    }
    leave((force) => {
      const done = row.kind === "entry"
        ? session.open(row.id, { force })
        : session.openDocument(samples?.find((sample) => sample.id === row.id)?.document, { name: row.name, dirty: false, force });
      if (done) onClose();
    });
  };

  const commitRename = () => {
    if (!renaming) return;
    const { id, text } = renaming;
    setRenaming(null);
    void write(() => session.renameEntry(id, text)).then((entry) => { if (entry) notify?.(`Renamed to ${quoted(entry.name)}`); });
  };

  const remove = (row: PickerRow) => {
    void write(() => session.remove(row.id)).then((done) => { if (done) setDeleted(row.name); });
  };

  const list = (items: PickerRow[]) => (
    <ul className="document-picker-list">
      {items.map((row) => (
        <li key={`${row.kind}:${row.id}`} className={row.open ? "is-open" : undefined}>
          <div className="document-picker-name">
            {renaming?.id === row.id ? (
              <input
                autoFocus
                aria-label={`New name for ${row.name}`}
                value={renaming.text}
                onChange={(event) => setRenaming({ id: row.id, text: event.target.value })}
                onKeyDown={(event) => {
                  if (event.key === "Enter") { event.preventDefault(); commitRename(); }
                  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setRenaming(null); }
                }}
                onBlur={commitRename}
              />
            ) : (
              <strong>{row.name}</strong>
            )}
            {row.open ? <em> (open)</em> : null}
            {row.summary ? <span className="document-picker-summary">{row.summary}</span> : null}
            {row.when ? <time className="document-picker-when">{row.when}</time> : null}
          </div>
          <div className="document-picker-actions">
            <button type="button" className="studio-save" onClick={() => openRow(row)}>{row.kind === "sample" ? "Open a copy" : "Open"}</button>
            {row.kind === "entry" ? (
              <>
                <button type="button" onClick={() => setRenaming({ id: row.id, text: row.name })}>Rename</button>
                <button type="button" onClick={() => { void write(() => session.duplicateEntry(row.id)).then((copy) => { if (copy) notify?.(`Duplicated as ${quoted(copy.name)}`); }); }}>Duplicate</button>
                <button type="button" onClick={() => remove(row)} aria-label={`Delete ${row.name}`}>Delete</button>
              </>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <dialog
      ref={dialog}
      className="document-picker"
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <header><h2>{title}</h2></header>
      <QuestionStrip question={question} />
      <section aria-label="Saved">
        <h3>Saved</h3>
        {rows.saved.length > 0 ? list(rows.saved) : <p className="document-picker-empty">Nothing saved yet.</p>}
      </section>
      {rows.samples.length > 0 ? (
        <section aria-label="Samples">
          <h3>Samples</h3>
          {list(rows.samples)}
        </section>
      ) : null}
      {deleted !== null && state.canUndoRemove ? (
        <div className="document-picker-undo" role="status">
          Deleted {quoted(deleted)}
          <button type="button" onClick={() => { void write(() => session.undoRemove()).then((done) => { if (done) setDeleted(null); }); }}>Undo</button>
        </div>
      ) : null}
      <footer>
        <div className="studio-commit">
          <button type="button" className="studio-cancel" onClick={onClose}>Cancel</button>
        </div>
      </footer>
    </dialog>
  );
}
