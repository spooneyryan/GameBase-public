// Hand-written declarations. The runtime is plain ES modules so that Pinball
// Construction Set, which has no bundler, can consume it directly; these exist
// for the TypeScript consumers (Starline, the Skin Lab).

// -- validate --
export function isFiniteNumber(value: unknown): value is number;
export function boundedNumber(value: unknown, fallback: number, min: number, max: number): number;
export function boundedInteger(value: unknown, fallback: number, min: number, max: number): number;
export function snapped(value: unknown, fallback: number, min: number, max: number, step: number): number;
export function boundedString(value: unknown, fallback: string, maxLength?: number): string;
export function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T;
export function asBoolean(value: unknown, fallback?: boolean): boolean;
export function isHexColor(value: unknown): boolean;
export function hexColor(value: unknown, fallback: string): string;
export function wrapHue(value: unknown, fallback?: number): number;
export function isSafeCssValue(value: unknown, maxLength?: number): boolean;
export function cssSupports(property: string, value: string): boolean;
export function safeFilename(name: unknown, fallback?: string, extension?: string): string;
export function uniqueId(prefix?: string): string;

// -- report --
/**
 * How the library reports on itself. Modules accept a sink and call it; they
 * never import telemetry, because the layering only runs one way — telemetry
 * may import core, never the reverse.
 *
 * Anything with an `event` method satisfies this, which `Telemetry` does, so a
 * telemetry instance can be passed straight in with no adapter.
 */
export type ReportSink =
  | ((name: string, data?: unknown) => unknown)
  | { event(name: string, data?: unknown): unknown };

export function createReporter(
  sink: ReportSink | null | undefined,
  options?: { throttleMs?: number; now?: () => number },
): (name: string, data?: unknown) => void;

// -- settings --
export type SettingsField =
  | { type: "number"; default: number; min: number; max: number; step?: number; requiresRestart?: boolean }
  | { type: "integer"; default: number; min: number; max: number; requiresRestart?: boolean }
  | { type: "boolean"; default: boolean; requiresRestart?: boolean }
  | { type: "enum"; default: string; values: readonly string[]; requiresRestart?: boolean }
  | { type: "color"; default: string; requiresRestart?: boolean }
  | { type: "string"; default: string; maxLength?: number; requiresRestart?: boolean };

export interface SettingsStore<V extends Record<string, unknown> = Record<string, unknown>> {
  readonly names: string[];
  /** False once the browser has refused to persist — surface an export hint. */
  readonly available: boolean;
  readonly version: number;
  readonly storageKey: string;
  get<K extends keyof V>(name: K): V[K];
  all(): Readonly<V>;
  defaults(): V;
  set<K extends keyof V>(name: K, value: unknown): boolean;
  patch(next: Partial<Record<keyof V, unknown>>, options?: { persist?: boolean }): string[];
  reset(): string[];
  reload(): string[];
  fromFormData(formData: FormData | Record<string, unknown>): V;
  restartRequired(next: Partial<Record<keyof V, unknown>>): string[];
  subscribe(listener: (all: Readonly<V>, changed: string[]) => void): () => void;
  subscribe<K extends keyof V>(name: K, listener: (value: V[K], name: K) => void): () => void;
  sanitize(candidate: unknown): V;
  field(name: string): SettingsField | undefined;
}

export function defineSettings<V extends Record<string, unknown> = Record<string, unknown>>(options: {
  namespace: string;
  version?: number;
  fields: Record<string, SettingsField>;
  storage?: Storage | null;
  migrate?: (values: Record<string, unknown>, fromVersion: number) => Record<string, unknown>;
  /** Reports `settings.storage-blocked` once if the browser refuses to persist. */
  report?: ReportSink;
}): SettingsStore<V>;

// -- document --
export type DocumentErrorReason =
  | "invalid" | "empty" | "corrupt" | "foreign" | "future" | "too-large";

export class DocumentError extends Error {
  constructor(message: string, reason?: DocumentErrorReason, options?: ErrorOptions);
  readonly reason: DocumentErrorReason;
}

export interface DocumentFormat<T> {
  readonly format: string;
  readonly version: number;
  readonly maxBytes: number;
  parse(input: unknown): T;
  serialize(document: T, options?: { pretty?: boolean }): string;
  create(body?: Partial<T>): T;
  id(): string;
  filename(name?: string): string;
  toBlob(document: T): Blob;
  download(document: T, name?: string): string;
  readFile(file: File): Promise<T>;
  encodeShare(document: T): string;
  decodeShare(encoded: string): T;
  shareLink(document: T, options?: { baseUrl?: string; param?: string; location?: Location }): string;
  readShareFromLocation(options?: {
    // globalThis.History, not the History<T> undo stack declared further down
    // this same file. The runtime defaults this to `globalThis.history` and
    // calls replaceState on it; the unqualified name resolved to the undo
    // stack, which is generic, so the declaration did not compile at all.
    // Nothing caught it because the tsconfig this package's typecheck script
    // named had never existed.
    location?: Location; history?: globalThis.History; param?: string;
  }): { document: T | null; error: string | null };
}

export function defineFormat<T>(options: {
  format: string;
  version: number;
  sanitize: (raw: any, context: { version: number }) => Omit<T, "format" | "version" | "savedAt">;
  migrate?: (raw: any, fromVersion: number) => any;
  maxBytes?: number;
  extension?: string;
  /** Reports `document.rejected` and `document.too-large-to-share`. */
  report?: ReportSink;
}): DocumentFormat<T>;

// -- storage --
export interface MemoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly size: number;
}

/** Storage-shaped, backed by a Map. What a blocked browser gets instead. */
export function createMemoryStorage(): MemoryStorage;

/** The platform's storage if writing to it actually works, otherwise null. */
export function probeStorage(): Storage | null;

/**
 * Resolves what to write to. `undefined` probes the platform; `null` forces
 * memory, which is how a test opts out of touching it at all.
 */
/**
 * What `resolveStorage` and the modules over it will write to: Web Storage, or
 * anything shaped like it. A store may say for itself whether it survives a
 * reload, may need a moment to load (`ready`), and may be asked to commit its
 * queued writes (`flush`) -- the IndexedDB facade does all three.
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly persistent?: boolean;
  readonly ready?: Promise<void>;
  flush?(): Promise<void>;
}

/** The asynchronous half the IndexedDB facade sits over. Injected in tests. */
export interface IndexedDbBackend {
  load(): Promise<Map<string, string>>;
  put(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/**
 * A Storage-shaped store over IndexedDB, for a shelf that has outgrown
 * localStorage's five megabytes. A Map is the truth and every read and write
 * is synchronous against it; writes are queued to the backend in order, and
 * `ready` resolves once the Map has been loaded. Wait on it once, at mount,
 * before asking a library for its draft.
 */
export function createIndexedDbStorage(options?: {
  database?: string;
  store?: string;
  /** Defaults to IndexedDB where the platform has it, and to nothing where it does not. */
  backend?: IndexedDbBackend | null;
  /** localStorage keys carried across on the first run, when the backend does not already hold them. */
  migrateFrom?: string[];
  /** Let go of the localStorage originals once their copies have committed. Default true. */
  removeMigrated?: boolean;
  /** Sink for `storage.migrated`, `storage.write-failed` and `storage.load-failed`. */
  report?: ReportSink;
}): StorageLike & {
  readonly persistent: boolean;
  readonly ready: Promise<void>;
  readonly failed: unknown;
  readonly length: number;
  key(index: number): string | null;
  flush(): Promise<void>;
};
export function createIndexedDbBackend(database: string, store: string): IndexedDbBackend;
/** A backend that is only a Map -- asynchronous like the real one, recording the operations it saw. */
export function createIndexedDbMemoryBackend(seed?: Iterable<[string, string]>): IndexedDbBackend & {
  held: Map<string, string>;
  operations: [string, string][];
};

export function resolveStorage(preferred?: StorageLike | null): {
  store: Storage | MemoryStorage;
  persistent: boolean;
};

// -- library --
export interface LibraryEntry {
  readonly id: string;
  readonly name: string;
  readonly savedAt: string;
}

export interface Library<T> {
  /** False once a write has actually been refused, not merely suspected. */
  readonly available: boolean;
  readonly key: string;
  readonly limit: number;
  /**
   * Resolved once the store has loaded what it holds. An IndexedDB store needs
   * a moment after construction; localStorage and memory are ready at once. A
   * host that restores a draft at mount waits on this first.
   */
  readonly ready: Promise<void>;
  /** Resolves when every write so far has actually been committed. */
  flush(): Promise<void>;
  /** Metadata only, newest first. */
  list(): LibraryEntry[];
  /** Every entry WITH its document, newest first, in one read of the shelf. */
  entries(): Array<LibraryEntry & { document: T }>;
  read(id: string): T | null;
  readByName(name: string): T | null;
  /** Upsert by id when given, otherwise by name. null if storage refused. */
  save(document: T, options?: { id?: string; name?: string }): LibraryEntry | null;
  remove(id: string): boolean;
  /** Relabels the entry; it does not rewrite the document inside. */
  rename(id: string, name: string): LibraryEntry | null;
  /** A second entry holding a copy of this one, named "(copy)", with a fresh id. */
  duplicate(id: string, options?: { name?: string }): LibraryEntry | null;
  clear(): boolean;
  /** A name nothing on the shelf is using. */
  uniqueName(preferred: string, options?: { suffix?: string; maxLength?: number }): string;
  saveDraft(document: T): boolean;
  readDraft(): T | null;
  clearDraft(): boolean;
}

/**
 * Named saves plus the working draft, over storage keys the caller owns —
 * both games already have work saved under keys that follow no shared
 * convention, so deriving one here would orphan every existing save.
 */
export function defineLibrary<T>(options: {
  format: DocumentFormat<T>;
  key: string;
  draftKey?: string;
  limit?: number;
  /** Converts a pre-existing stored shape into entries, once. */
  migrate?: (raw: any) => Array<{ name?: string; savedAt?: string; document: any }>;
  storage?: StorageLike | null;
  /** Reports `library.storage-blocked`, `library.entry-rejected`, `library.full`. */
  report?: ReportSink;
}): Library<T>;

// -- session --

/** A frozen picture of the open document. */
export interface DocumentSessionState<T> {
  /** The shelf entry this document is, or null while it has never been saved. */
  readonly id: string | null;
  readonly name: string;
  readonly doc: T;
  /** Edited since the last save (or never saved and not blank). */
  readonly dirty: boolean;
  readonly savedAt: string | null;
  /** The name this id was last saved under; null until the first save. */
  readonly savedName: string | null;
  /** A saved document whose name has changed since it was saved — when a host
   *  asks "rename it, or save a copy under the new name?" before saving. */
  readonly renamed: boolean;
  /** A removal is still inside its undo window. */
  readonly canUndoRemove: boolean;
  /** A library was supplied. */
  readonly hasShelf: boolean;
}

/**
 * One document model for every editor — the rule behind the chrome, written
 * once and pinned by tests: the name field renames and never forks; save
 * writes by id and the first save mints one; duplicate copies what you see
 * and switches into "(copy)"; new / open / import refuse while dirty until
 * the caller decides; delete is undoable for a window. See docs/EDITOR-UX.md.
 */
export interface DocumentSession<T> {
  readonly state: DocumentSessionState<T>;
  subscribe(listener: (state: DocumentSessionState<T>) => void): () => void;
  /** The document changed; the session owns dirty and the draft timer. */
  update(next: T): void;
  /** Rename the OPEN document. Never a fork; the shelf follows on save. */
  rename(name: string): void;
  /** Write by id. Null without a shelf or when storage refused. */
  save(): LibraryEntry | null;
  /** A fresh document. False (and nothing happens) while dirty unless forced.
   *  Quoted because an unquoted `new(...)` in an interface is a construct
   *  signature, not a method named new. */
  "new"(options?: { force?: boolean }): boolean;
  /** Open a shelf entry. Same dirty rule as new. */
  open(id: string, options?: { force?: boolean }): boolean;
  /** Open a file, share or sample as a NEW document -- unsaved unless `dirty: false`
   *  says it is a clean starting point. Same dirty rule as new. */
  openDocument(input: unknown, options?: { name?: string; force?: boolean; dirty?: boolean }): boolean;
  /** Copy the open document, edits included, to "(copy)" and switch into it. */
  duplicate(): LibraryEntry | null;
  /** Rename any shelf entry, its document too — the picker's inline rename. The open
   *  document, if it is that entry, takes the name and keeps its dirty state. */
  renameEntry(id: string, name: string): LibraryEntry | null;
  /** Copy a shelf entry to "(copy)" without switching to it — the picker's Duplicate. */
  duplicateEntry(id: string): LibraryEntry | null;
  /** Remove an entry (the open one by default), undoable for the window. */
  remove(id?: string): boolean;
  undoRemove(): boolean;
  /** Read a picked file and open it as a new document. Rejections propagate. */
  importFile(file: Blob, options?: { name?: string; force?: boolean }): Promise<boolean>;
  /** Download the open document; returns the filename, or null without transport. */
  exportFile(): string | null;
  shareLink(options?: { baseUrl?: string; param?: string }): string | null;
  hasDraft(): boolean;
  restoreDraft(): boolean;
  discardDraft(): void;
  /** Warn on leaving while dirty. Returns the remover. */
  guardUnload(target?: EventTarget): () => void;
  entries(): Array<LibraryEntry & { document: T }>;
  dispose(): void;
}

export function createDocumentSession<T>(options: {
  format: DocumentFormat<T>;
  library?: Library<T> | null;
  /** A fresh document, for new() and for the first state unless initial is given. */
  blank: () => T;
  /** Open with this document, unsaved, instead of a blank one. */
  initial?: T;
  nameOf?: (document: T) => string;
  withName?: (document: T, name: string) => T;
  draftDebounceMs?: number;
  undoWindowMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Reports document.saved / renamed / duplicated / removed / restored / opened / imported / exported / shared. */
  report?: ReportSink;
}): DocumentSession<T>;

// -- scores --

export interface ScoreEntry {
  name: string;
  score: number;
  /** ISO timestamp from the board's stamp; "" when a stored entry had none. */
  at: string;
}

export interface Scoreboard {
  /** False when the browser blocked storage; the board then lasts one tab. */
  readonly available: boolean;
  /** "higher" for scores, "lower" for times. */
  readonly order: "higher" | "lower";
  /** The board, best first. A copy — mutate it freely. */
  top(count?: number): ScoreEntry[];
  /** The 1-based place a score would take, or null when it misses. Ties go
   *  under the earlier entry, and a full board must be beaten, not equalled. */
  rankFor(score: number): number | null;
  /** `rankFor`, as a yes or no — ask before prompting for initials. */
  qualifies(score: number): boolean;
  /** Enter a score; null when it misses. Call unconditionally at run's end
   *  and let the board decide. Not for use inside a deterministic step. */
  submit(name: string, score: number): { rank: number; entry: ScoreEntry } | null;
  /** Wipe the board. */
  clear(): boolean;
}

/**
 * The top-N high-score table, over a storage key the caller owns. Hostile
 * stored blobs come back clamped, resorted and trimmed — never as a throw.
 */
export function defineScoreboard(options: {
  key: string;
  /** Places on the board. Default 10. */
  limit?: number;
  /** Longest name kept. Default 12; three-initial purists pass 3. */
  nameLength?: number;
  /** What an empty or unusable name becomes. Default "???". */
  fallbackName?: string;
  storage?: Storage | null;
  /** Clock for `at`, returning an ISO string. Injectable for tests. */
  stamp?: () => string;
  /** Which way is better: "higher" (the default) for a score, "lower" for a
   *  time. Ties and the full-board rule hold either way round. */
  order?: "higher" | "lower";
  /** Reports `scores.storage-blocked`, once. */
  report?: ReportSink;
}): Scoreboard;

// -- loop --
export interface LoopContext {
  readonly frame: number;
  readonly elapsed: number;
  readonly paused: boolean;
  /** The raw scheduler timestamp — what a frame sampler wants. */
  readonly timestamp: number;
}

export interface Loop {
  readonly running: boolean;
  readonly paused: boolean;
  readonly frame: number;
  readonly elapsed: number;
  /** null in a variable-delta loop. */
  readonly fixedStep: number | null;
  start(): void;
  stop(): void;
  setPaused(value: boolean): void;
  reset(): void;
  step(timestamp: number): void;
}

export function createLoop(options?: {
  fixedStep?: number | null;
  maxFrameTime?: number;
  maxStepsPerFrame?: number;
  update?: (step: number, context: LoopContext) => void;
  render?: (dt: number, alpha: number, context: LoopContext) => void;
  /** Reports `loop.overrun` when the simulation falls behind real time. */
  report?: ReportSink;
  requestFrame?: (callback: (timestamp: number) => void) => number;
  cancelFrame?: (handle: number) => void;
}): Loop;

// -- perf --
export interface PerfStats {
  readonly current: number | null;
  readonly min: number | null;
  readonly median: number | null;
  readonly baseline: number;
  readonly sampleCount: number;
  readonly degraded: boolean;
  readonly warmingUp: boolean;
}

export interface PerfSummary {
  fpsCurrent: number | null;
  fpsMin: number | null;
  fpsMedian: number | null;
  fpsBaseline: number;
  samples: number;
  degraded: boolean;
}

export interface PerformanceMonitor {
  frame(timestamp: number): void;
  readonly stats: PerfStats;
  readonly degraded: boolean;
  subscribe(listener: (stats: PerfStats) => void): () => void;
  onQualityChange(listener: (event: { degraded: boolean; threshold?: number; stats: PerfStats }) => void): () => void;
  clear(): void;
  resetWindow(): void;
  attach(target?: EventTarget): () => void;
  summary(): PerfSummary;
}

export function createPerformanceMonitor(options?: {
  windowMs?: number;
  staleWindowMs?: number;
  warmUpMs?: number;
  maxSamples?: number;
  minBaseline?: number;
  degradeRatio?: number;
  restoreRatio?: number;
  degradeSamples?: number;
  restoreSamples?: number;
  isHidden?: () => boolean;
}): PerformanceMonitor;

// -- pacing --
export interface PacingHiccup {
  /** The scheduler timestamp of the late frame. */
  readonly at: number;
  /** The frame's delta in milliseconds. */
  readonly ms: number;
  /** How many ordinary frames this one cost, judged by the median. */
  readonly frames: number;
  /** The caller's own work time for that frame, when it supplied one. */
  readonly workMs: number | null;
  /** "work" when the caller's own time explains the delay, "external" when
   *  the time went elsewhere — the compositor, another tab, the OS — and
   *  "unknown" when no work time was supplied. */
  readonly cause: "work" | "external" | "unknown";
}

export interface PacingStats {
  readonly sampleCount: number;
  readonly totalFrames: number;
  readonly medianMs: number | null;
  readonly p95Ms: number | null;
  readonly p99Ms: number | null;
  readonly worstMs: number | null;
  /** What the display seems to run at, judged by the median delta. */
  readonly hz: number | null;
  readonly hiccupCount: number;
  readonly hiccupsPerMinute: number;
}

export interface PacingMonitor {
  frame(timestamp: number, workMs?: number): void;
  readonly stats: PacingStats;
  hiccups(): PacingHiccup[];
  clear(): void;
}

export function createPacingMonitor(options?: {
  maxSamples?: number;
  hiccupRatio?: number;
  maxHiccups?: number;
  warmUpMs?: number;
  resetAfterMs?: number;
  workShare?: number;
}): PacingMonitor;

// -- history --
export interface History<T> {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly depth: number;
  readonly index: number;
  reset(state: T): void;
  commit(state: T, coalesceKey?: string): boolean;
  undo(): T | undefined;
  redo(): T | undefined;
  current(): T | undefined;
  breakCoalescing(): void;
  subscribe(listener: (state: {
    canUndo: boolean; canRedo: boolean; depth: number; index: number;
  }) => void): () => void;
}

export function createHistory<T>(options?: {
  limit?: number;
  coalesceMs?: number;
  serialize?: (state: T) => string;
  deserialize?: (raw: string) => T;
  now?: () => number;
}): History<T>;

// -- trig --
/**
 * Trigonometry that returns the same bits on every engine, for simulations
 * that have to agree — a lockstep co-op game, a recorded replay, a seeded
 * daily run. `Math.sin` and friends are implementation-approximated by the
 * ECMAScript specification and genuinely differ between engines.
 *
 * Presentation should keep using `Math`: a screen shake or a flame flicker is
 * allowed to differ between two players, and the native version is faster.
 */
export const PI: number;
export const TAU: number;
export const HALF_PI: number;

export function sin(x: number): number;
export function cos(x: number): number;
export function tan(x: number): number;
export function asin(x: number): number;
export function acos(x: number): number;
export function atan(x: number): number;
export function atan2(y: number, x: number): number;
/** Length of a 2D vector. Two arguments only, unlike `Math.hypot`. */
export function hypot(x: number, y: number): number;
/** Fold an angle onto [-pi, pi] without the precision loss of `%`. */
export function normalizeAngle(x: number): number;

// -- stick --
/**
 * A control vector: -1..1 on each axis, +x right and +y DOWN, quantized so
 * two machines hold the same number. A game's input is two of these, `move`
 * and `aim`, and every scheme from a 4-way cabinet to twin analogue sticks is
 * a choice of source and resolution for each.
 */
export interface Stick {
  x: number;
  y: number;
}

/** How finely a stick may point. `four` is a feel decision, not a rounding. */
export type StickResolution = "free" | "eight" | "four";

/**
 * Which axis a four-way gate keeps when both are engaged. `dominant` holds
 * its direction until the other axis clearly wins, which is what a rolled
 * stick needs; `recent` gives it to whichever axis just engaged, which is
 * what a key press means. They are opposites, deliberately.
 */
export type StickTiebreak = "dominant" | "recent";

export interface StickOptions {
  /** Radial, not per-axis: 0..1. */
  deadzone?: number;
  resolution?: StickResolution;
  /** The last value returned, for `four`. */
  previous?: Stick;
  /** The last value passed in, for the `recent` tiebreak. */
  previousRaw?: Stick;
  tiebreak?: StickTiebreak;
}

export const STICK_BITS: number;
export const STICK_STEPS: number;
export const STICK_RESOLUTIONS: readonly StickResolution[];

export function neutralStick(): Stick;
export function quantizeStickAxis(value: number): number;
export function dequantizeStickAxis(code: number): number;
export function packStick(stick: Stick): [number, number];
export function unpackStick(packed: readonly number[]): Stick;
export function sameStick(a: Stick | null | undefined, b: Stick | null | undefined): boolean;
export function stickMagnitude(stick: Stick | null | undefined): number;
export function stickIsCentred(stick: Stick | null | undefined): boolean;
/** Radians, clockwise from east. Zero for a centred stick, which has no direction. */
export function stickAngle(stick: Stick | null | undefined): number;
export function stickFromAngle(angle: number, magnitude?: number): Stick;
export function snapStick(stick: Stick, resolution: StickResolution, options?: StickOptions): Stick;
export function resolveStick(x: number, y: number, options?: StickOptions): Stick;
export function stickFromKeys(
  left: boolean, right: boolean, up: boolean, down: boolean, options?: StickOptions,
): Stick;
export function stickFromPointer(
  fromX: number, fromY: number, toX: number, toY: number,
  options?: StickOptions & { range?: number },
): Stick;

// -- fields --

/** Every type core/fields renders and coerces: `vector2` an {x, y} pair, `reference` an id the renderer resolves. */
export type FieldType = "range" | "integer" | "enum" | "boolean" | "color" | "text" | "vector2" | "reference";

export interface FieldSpec {
  key: string;
  /** Dotted path, when the value does not live at `key`. */
  path?: string;
  label: string;
  type?: FieldType;
  min?: number;
  max?: number;
  fallback?: number | string | boolean;
  step?: number;
  decimals?: number;
  /** Appended verbatim; a leading space belongs to the unit. */
  unit?: string;
  options?: readonly string[];
  maxLength?: number;
  /** For `reference`: which definitions the renderer offers — "node", "sprite", or anything a host knows. */
  refKind?: string;
  help?: string;
  /** Conditional visibility, e.g. duty applies only to a square wave. */
  when?: (document: any) => boolean;
}

export interface FieldGroupSpec {
  title: string;
  fields: FieldSpec[];
  when?: (document: any) => boolean;
}

export interface FieldSchema {
  readonly groups: Required<FieldGroupSpec>[];
  /** Every field, ungrouped, for a renderer laying them out its own way. */
  readonly all: Required<FieldSpec>[];
  field(key: string): Required<FieldSpec> | undefined;
  applies(field: string | FieldSpec, document: any): boolean;
  /** Groups and fields that apply, for rendering a panel in one pass. */
  visible(document: any): Array<{ title: string; fields: Required<FieldSpec>[] }>;
  read(document: any, key: string | FieldSpec): unknown;
  /** Coerce and clamp a raw value the way the field's type says to. */
  coerce(key: string | FieldSpec, raw: unknown): unknown;
  /** Coerce, then write into the document. Mutates. */
  apply<T>(document: T, key: string | FieldSpec, raw: unknown): T;
  /** How the value should read on screen: decimals and unit. */
  format(document: any, key: string | FieldSpec): string;
}

export function readPath(document: any, path: string): unknown;
export function writePath<T>(document: T, path: string, value: unknown): T;

/**
 * A property panel as data. Deliberately narrow: numbers, integers, enums,
 * booleans, colours and short strings, and nothing else.
 */
export function defineFields(
  groups: FieldGroupSpec[],
  options?: { ranges?: Record<string, readonly [number, number, number?]> },
): FieldSchema;
