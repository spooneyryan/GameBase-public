// The document chrome's decisions, without React — docs/EDITOR-UX.md §4.
//
// DocumentBar and OpenDialog are thin: every choice they make about what a
// button says, whether it is enabled, what a picker row shows and which
// question to ask before a verb runs is made here, where node can test it
// without a renderer. The session in @ccllc/arcade/core is the contract; this
// is the contract's wording.

/** The slice of a session's state the chrome reads. */
export interface ChromeState {
  readonly id: string | null;
  readonly name: string;
  readonly dirty: boolean;
  readonly savedName: string | null;
  readonly renamed: boolean;
  readonly hasShelf: boolean;
}

/** What the Save button says, and whether it can be pressed (rule 2). */
export function saveButton(state: ChromeState): { label: "Save" | "Saved"; disabled: boolean } {
  if (!state.dirty && state.id !== null) return { label: "Saved", disabled: true };
  return { label: "Save", disabled: false };
}

/**
 * What Save should do: save outright, or first ask the one question the
 * contract asks — a saved document whose name has changed is either renamed
 * or saved as a new document under the new name (rule 1).
 */
export function saveIntent(state: ChromeState): { kind: "save" } | { kind: "ask-rename"; from: string; to: string } {
  if (state.renamed && state.savedName !== null) return { kind: "ask-rename", from: state.savedName, to: state.name };
  return { kind: "save" };
}

/**
 * Whether a verb that replaces the open document (New, Open, Import) may go
 * straight ahead, or must first ask Save / Discard / Cancel (rule 4).
 */
export function leaveIntent(state: ChromeState): "go" | "ask-unsaved" {
  return state.dirty ? "ask-unsaved" : "go";
}

/** The bar's verbs, in the order rule 7 fixes, and which of them show. */
export function barVerbs(state: ChromeState, options: {
  canOpen: boolean;
  importable: boolean;
  exportable: boolean;
  share: boolean;
}): Array<"save" | "new" | "open" | "duplicate" | "import" | "export" | "share"> {
  const verbs: Array<"save" | "new" | "open" | "duplicate" | "import" | "export" | "share"> = [];
  if (state.hasShelf) verbs.push("save");
  verbs.push("new");
  if (options.canOpen) verbs.push("open");
  if (state.hasShelf) verbs.push("duplicate");
  if (options.importable) verbs.push("import");
  if (options.exportable) verbs.push("export");
  if (options.share) verbs.push("share");
  return verbs;
}

/** The creation verbs end here and the transport verbs begin: the bar's divider. */
export const TRANSPORT_VERBS: ReadonlySet<string> = new Set(["import", "export", "share"]);

/** "“Level 3”" — how every message names a document. */
export const quoted = (name: string): string => `“${name}”`;

/**
 * "just now", "4 min ago", "3 h ago", "yesterday", "5 days ago", then the
 * date. A picker row's "saved when"; `now` is injected so tests are exact.
 */
export function relativeTime(savedAt: string | null | undefined, now: number): string {
  if (!savedAt) return "";
  const then = Date.parse(savedAt);
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, (now - then) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const date = new Date(then);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getUTCMonth()];
  return `${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`;
}

/** A starting point the picker offers, opened as a copy (rule 9). */
export interface PickerSample<T = unknown> {
  id: string;
  name: string;
  document: T;
  /** Its one line; `describe(document)` when absent. */
  summary?: string;
}

export interface PickerRow {
  kind: "entry" | "sample";
  id: string;
  name: string;
  summary: string;
  when: string;
  /** The entry that is open in the editor now. */
  open: boolean;
}

/**
 * The picker's two groups: the shelf, newest first, each row name · summary
 * · saved when; then the samples, labelled apart. A `describe` that throws on
 * a strange document costs that row its summary, not the picker.
 */
export function pickerRows<T>(
  entries: ReadonlyArray<{ id: string; name: string; savedAt?: string; document: T }>,
  options: { describe?: (document: T) => string; samples?: ReadonlyArray<PickerSample<T>>; openId?: string | null; now: number },
): { saved: PickerRow[]; samples: PickerRow[] } {
  const summarize = (document: T): string => {
    if (!options.describe) return "";
    try {
      return String(options.describe(document) ?? "");
    } catch {
      return "";
    }
  };
  const saved = [...entries]
    .sort((a, b) => String(b.savedAt ?? "").localeCompare(String(a.savedAt ?? "")))
    .map((entry) => ({
      kind: "entry" as const,
      id: entry.id,
      name: entry.name,
      summary: summarize(entry.document),
      when: relativeTime(entry.savedAt, options.now),
      open: entry.id === options.openId,
    }));
  const samples = (options.samples ?? []).map((sample) => ({
    kind: "sample" as const,
    id: sample.id,
    name: sample.name,
    summary: sample.summary ?? summarize(sample.document),
    when: "",
    open: false,
  }));
  return { saved, samples };
}
