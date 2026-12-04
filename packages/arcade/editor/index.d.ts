// Types for the headless construction-set core.

import type { ReportSink, SettingsField, SettingsStore } from "../core/index.js";

export interface SelectionState {
  readonly ids: readonly string[];
  readonly primary: string | null;
}

export interface Selection {
  readonly ids: readonly string[];
  readonly primary: string | null;
  readonly size: number;
  readonly isEmpty: boolean;
  has(id: string): boolean;
  /** Replace outright. Omit `primary` to take the last id given. */
  set(ids: readonly string[], primary?: string | null): boolean;
  add(ids: string | readonly string[], primary?: string | null): boolean;
  remove(ids: string | readonly string[]): boolean;
  toggle(id: string): boolean;
  clear(): boolean;
  /** Drop whatever no longer exists — after an undo, or a delete. */
  retain(stillExists: (id: string) => boolean): boolean;
  subscribe(listener: (state: SelectionState) => void): () => void;
}

export function createSelection(options?: {
  onChange?: (state: SelectionState) => void;
}): Selection;

export interface ReplaceContext {
  readonly coalesceKey: string;
  readonly reason: string;
}

export interface EditorCommands<T> {
  selectedItems(): T[];
  primaryItem(): T | null;
  /** Apply a transform to every selected item. False when nothing is selected. */
  update(
    transform: (item: T, index: number) => T,
    options?: { coalesceKey?: string; reason?: string },
  ): boolean;
  /** Removes the selected items and clears the selection. */
  remove(options?: { coalesceKey?: string }): number;
  /** Copies the selected items, appends them, and selects the copies. */
  duplicate(options?: { offset?: (copy: T) => T; coalesceKey?: string }): T[];
  add(items: T | readonly T[], options?: { select?: boolean; coalesceKey?: string }): T[];
  /** Drop selected ids that no longer name an item. */
  pruneSelection(): boolean;
}

export function createEditorCommands<T>(options: {
  items: () => T[];
  replace: (next: T[], context: ReplaceContext) => void;
  selection: Selection;
  identify: (item: T) => string;
  /** Must return an item carrying a NEW id. Required only for `duplicate`. */
  clone?: (item: T) => T;
}): EditorCommands<T>;

export interface Binding {
  /** KeyboardEvent.code — layout-independent and unaffected by Shift. */
  code: string | string[];
  /** Ctrl OR Cmd. Absent means the key must not be held. */
  ctrl?: boolean;
  /** Absent means the key must not be held. */
  shift?: boolean;
  /** Absent means "do not care". */
  alt?: boolean;
  /** Gate on game state. A false gate does not consume the event. */
  when?: () => boolean;
  /** Fire even while the user is typing. For the save shortcut. */
  allowInTextEntry?: boolean;
  /** Fire on auto-repeat. Off by default. */
  allowRepeat?: boolean;
  /** Do not preventDefault when this one fires. */
  passive?: boolean;
  /** The chord as a help sheet prints it, "Ctrl+S". */
  label?: string;
  /** What it does. A binding with no label or no description is not listed. */
  description?: string;
  /** The sheet's heading it sits under; see `SHELL_KEY_GROUPS`. */
  group?: string;
  run: (event: KeyboardEvent) => void;
}

export interface Keymap {
  readonly size: number;
  /** True if a binding ran, so a caller can tell whether the key was theirs. */
  handle(event: KeyboardEvent): boolean;
  /** Every binding, for rendering help from the source the handler reads. */
  describe(): Array<{
    code: string[];
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
    label: string | null;
    description: string | null;
    group: string | null;
  }>;
}

export function createKeymap(
  bindings: Binding[],
  options?: { isTextEntry?: (target: unknown) => boolean },
): Keymap;

export function isTextEntry(target: unknown): boolean;

// -- shell --
// The construction-set shell's headless half: one key table and one
// preferences schema for every set. docs/SHELL.md is the standard.

/** What a set can do, each optional; `mode` gates the two halves of the table. */
export interface ShellActions {
  mode: () => "edit" | "play";
  save?: () => void;
  duplicateDocument?: () => void;
  open?: () => void;
  undo?: () => void;
  redo?: () => void;
  deleteSelected?: () => void;
  duplicateSelected?: () => void;
  copy?: () => void;
  paste?: () => void;
  rotate?: (degrees: number) => void;
  nudge?: (dx: number, dy: number) => void;
  selectTool?: () => void;
  deselect?: () => void;
  zoom?: (delta: number) => void;
  resetView?: () => void;
  toggleGrid?: () => void;
  fullscreen?: () => void;
  test?: () => void;
  present?: () => void;
  leave?: () => void;
  togglePause?: () => void;
  stepOnce?: () => void;
  stepBack?: () => void;
  restart?: () => void;
  toggleRates?: () => void;
  toggleSound?: () => void;
  toggleHelp?: () => void;
}

/** The help sheet's groups, in order: Document, Editing, View, Playing, App. */
export const SHELL_KEY_GROUPS: readonly string[];

export interface ShortcutRow {
  label: string;
  description: string;
}

/** The document bar's three chords as help rows, for a set whose `DocumentBar` binds them itself. */
export const SHELL_DOCUMENT_SHORTCUTS: ReadonlyArray<ShortcutRow & { group: string }>;

/**
 * The standard table, for the actions a set has — under the chords every
 * set uses, with the labels and descriptions the help sheet shows.
 */
export function shellBindings(
  actions: ShellActions,
  options?: {
    /** The fine and coarse nudge, in the set's units. Default [5, 25]. */
    nudge?: [number, number];
    /** The coarse and fine turn, in degrees. Default [15, 1]. */
    rotate?: [number, number];
  },
): Binding[];

/** "KeyS" → "S", "Digit0" → "0", "Period" → ".", "Escape" → "Esc". */
export function keyName(code: string): string;

/** "Ctrl+Shift+S", "Q / E", "Arrows": the label for a chord. */
export function chordLabel(binding: { code: string | readonly string[]; ctrl?: boolean; shift?: boolean; alt?: boolean }): string;

/**
 * The sheet's rows, grouped, from `keymap.describe()`: unlabelled rows
 * dropped, a label listed twice shown once, the standard groups first.
 */
export function describeShortcuts(
  rows: ReadonlyArray<{ label?: string | null; description?: string | null; group?: string | null }>,
  options?: { prepend?: ReadonlyArray<ShortcutRow & { group?: string }> },
): Array<{ title: string; rows: ShortcutRow[] }>;

/**
 * Chords bound more than once where at least one binding has no `when` —
 * the kind the first-match rule silently resolves. A set's test asserts
 * this is empty over its whole table.
 */
export function keymapConflicts(bindings: ReadonlyArray<Binding>): Array<{ chord: string; labels: string[] }>;

export type ShellPixelFilter = "none" | "display-scanlines" | "lcd-grid" | "crt";

/** The played picture's treatments, as the settings sheet offers them. */
export const SHELL_FILTER_CHOICES: ReadonlyArray<{ value: ShellPixelFilter; label: string }>;

/** Each filter's own numbers, and which filter shows them. */
export const SHELL_DISPLAY_FIELDS: ReadonlyArray<{
  key: "lineBrightness" | "bandRows" | "gridThickness" | "crtAmount" | "crtGlow" | "crtNoise";
  label: string;
  min: number;
  max: number;
  step: number;
  filters: readonly ShellPixelFilter[];
}>;

/** The text sizes offered: 1, 1.25, 1.5, 1.75, 2. */
export const SHELL_TEXT_SCALES: readonly number[];

export interface ShellRailLimit {
  min: number;
  max: number;
  default: number;
}

export interface ShellRailLimits {
  palette: ShellRailLimit;
  inspector: ShellRailLimit;
}

/** How wide the rails may be, unless a set says otherwise. */
export const SHELL_RAIL_LIMITS: Readonly<ShellRailLimits>;

/** The preferences every set carries. */
export type ShellPreferences = {
  textScale: number;
  pixelFilter: ShellPixelFilter;
  lineBrightness: number;
  bandRows: number;
  gridThickness: number;
  crtAmount: number;
  crtGlow: number;
  crtNoise: number;
  soundOn: boolean;
  showRates: boolean;
  sectionMode: "multiple" | "single";
  paletteWidth: number;
  inspectorWidth: number;
};

/** Where the shared half of every set's preferences lives on an origin: "gamebase.shell". */
export const SHELL_SHARED_NAMESPACE: string;

/** The standard preferences a set with `shared` keeps under `SHELL_SHARED_NAMESPACE`: all but the rail widths. */
export const SHELL_SHARED_FIELDS: ReadonlyArray<Exclude<keyof ShellPreferences, "paletteWidth" | "inspectorWidth">>;

/** The standard fields, as `defineSettings` takes them. */
export function shellSettingsFields(options?: { rails?: ShellRailLimits }): Record<keyof ShellPreferences, SettingsField>;

/**
 * The preferences store every set shares the shape of: the standard fields
 * and the set's own beside them. A set's field named like a standard one is
 * an error, not an override.
 */
export function defineShellSettings<Extra extends Record<string, unknown> = Record<never, never>>(options?: {
  /** Default "gamebase.shell", shared by every set on one origin on purpose. */
  namespace?: string;
  version?: number;
  fields?: Record<keyof Extra, SettingsField>;
  rails?: ShellRailLimits;
  /**
   * Keep the person's half (`SHELL_SHARED_FIELDS`) under the shared
   * namespace and the rails and the set's own fields under `namespace`, so
   * every set on one origin agrees on the text size. An empty shared half
   * takes this set's old values once. Needs a namespace of the set's own.
   */
  shared?: boolean;
  storage?: Storage | null;
  migrate?: (values: Record<string, unknown>, fromVersion: number) => Record<string, unknown>;
  report?: ReportSink;
}): SettingsStore<ShellPreferences & Extra>;

/** The cookie the GameBase app sets on its origin naming its launcher: "gamebase-home". */
export const SHELL_HOME_COOKIE: string;

/**
 * Where home is when this page is a room under the GameBase app (the
 * launcher, for `Shell`'s `home`), or null at a set's own address. Reads
 * `document.cookie` unless given one; only a same-origin path is accepted.
 */
export function readShellHome(cookie?: string): { href: string; label: string } | null;

/** The played picture's treatment as `createPixelPresenter` takes it, read off the preferences. */
export function shellPresenterOptions(values: Pick<ShellPreferences, "pixelFilter" | "lineBrightness" | "bandRows" | "gridThickness" | "crtAmount" | "crtGlow" | "crtNoise">): {
  filter: ShellPixelFilter;
  lineBrightness: number;
  bandRows: number;
  gridThickness: number;
  crtAmount: number;
  crtGlow: number;
  crtNoise: number;
};

// -- tiles --

export interface TileStamp {
  cols: number;
  rows: number;
  cells: number[];
}

export function readCell(cells: number[], cols: number, rows: number, x: number, y: number): number;
export function paintCell(cells: number[], cols: number, rows: number, x: number, y: number, value: number): number[];
export function paintLine(cells: number[], cols: number, rows: number, x0: number, y0: number, x1: number, y1: number, value: number): number[];
export function paintRect(cells: number[], cols: number, rows: number, x0: number, y0: number, x1: number, y1: number, value: number): number[];
export function fillRegion(cells: number[], cols: number, rows: number, x: number, y: number, value: number): number[];
export function stampCells(cells: number[], cols: number, rows: number, x: number, y: number, stamp: TileStamp): number[];
export function liftCells(cells: number[], cols: number, rows: number, x0: number, y0: number, x1: number, y1: number): TileStamp;
