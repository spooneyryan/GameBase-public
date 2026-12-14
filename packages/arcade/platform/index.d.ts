import type { Loop, SettingsStore } from "../core/index.js";

// -- display --
export interface Viewport {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  /** World-space dimensions — what you draw against. */
  readonly width: number;
  readonly height: number;
}

export interface Display<Context = CanvasRenderingContext2D> {
  readonly canvas: HTMLCanvasElement;
  readonly context: Context;
  readonly viewport: Viewport;
  readonly width: number;
  readonly height: number;
  resize(): Viewport;
  toWorld(clientX: number, clientY: number): { x: number; y: number };
  toClient(worldX: number, worldY: number): { x: number; y: number };
  clear(fillStyle?: string): void;
  subscribe(listener: (viewport: Viewport) => void): () => void;
  destroy(): void;
}

export function createDisplay(canvas: HTMLCanvasElement, options?: {
  designWidth?: number;
  designHeight?: number;
  dprCap?: number;
  mode?: "letterbox" | "stretch" | "native";
  scaleMode?: "fit" | "integer";
  autoResize?: boolean;
  contextType?: string;
  contextAttributes?: unknown;
}): Display;

// -- presentation --
export interface DesktopBridge {
  isFullscreen(): boolean;
  setFullscreen(value: boolean): void | Promise<void>;
  onChange(listener: (value: boolean) => void): () => void;
  getBounds?(): { width: number; height: number };
  setBounds?(bounds: { width: number; height: number }): void;
}

export interface Presentation {
  readonly isFullscreen: boolean;
  readonly supported: boolean;
  /** "native" when a desktop wrapper is driving the real window. */
  readonly kind: "native" | "dom" | "none";
  enter(): Promise<boolean>;
  exit(): Promise<boolean>;
  toggle(): Promise<boolean>;
  subscribe(listener: (isFullscreen: boolean) => void): () => void;
  bindButton(button: HTMLElement | null, labels?: { enterLabel?: string; exitLabel?: string }): () => void;
  destroy(): void;
}

export function createPresentation(options?: {
  element?: HTMLElement;
  document?: Document;
  bridge?: DesktopBridge;
  settings?: SettingsStore<any>;
  boundsField?: string;
}): Presentation;

// -- input --
import type { Stick, StickOptions } from "../core/index.js";

/** The four actions that make up one stick. */
export interface StickBindings {
  left: string;
  right: string;
  up: string;
  down: string;
}

export interface ActionSpec {
  keys?: string[];
  pad?: { buttons?: number[]; axis?: { index: number; dir?: 1 | -1 } };
  preventDefault?: boolean;
}

export interface Input {
  readonly actions: string[];
  readonly gamepadName: string;
  /** A pad is present. True even for one that reports an empty id. */
  readonly connected: boolean;
  poll(): void;
  isDown(name: string): boolean;
  pressed(name: string): boolean;
  released(name: string): boolean;
  /** One dimension, with a per-axis deadzone. Unchanged; `stick` is the vector. */
  axis(action: string): number;
  axis(negativeAction: string, positiveAction: string): number;
  /**
   * Two axes as one vector: radial deadzone, clamped to the unit disc,
   * optionally snapped to eight or four ways, and quantized so the result may
   * go straight into a simulation. Prefers a stick, falls back to the keys.
   */
  stick(bindings: StickBindings, options?: StickOptions): Stick;
  /** Where the pointer is, in the space `mapPointer` produces. */
  readonly pointer: { x: number; y: number; active: boolean };
  padButton(index: number): boolean;
  /**
   * Hold or release an action from a source that is neither key nor pad:
   * touch controls, a replay, a bot. Unioned with the other two.
   */
  hold(name: string, held: boolean): void;
  /** Set an analogue axis directly, for a virtual stick. 0 hands it back. */
  setAxis(name: string, value: number): void;
  onPress(name: string, listener: (name: string) => void): () => void;
  onRelease(name: string, listener: (name: string) => void): () => void;
  releaseAll(): void;
  destroy(): void;
}

export function createInput(options?: {
  actions?: Record<string, ActionSpec>;
  target?: EventTarget;
  deadzone?: number;
  preventDefault?: boolean;
  isTextEntry?: (target: any) => boolean;
  getGamepads?: () => ArrayLike<Gamepad | null>;
  /** Client coordinates into game space. Pass `display.toWorld`. */
  mapPointer?: (clientX: number, clientY: number) => { x: number; y: number };
}): Input;

// -- pad seats --
export interface PadSeats {
  readonly seatCount: number;
  /**
   * The `getGamepads` this seat's `createInput` should read: a one-element
   * list holding the seat's pad, or `null` when the seat holds none.
   */
  forSeat(seat: number): () => (Gamepad | null)[];
  /** Every seat's pad right now, `null` for an empty hand. */
  pads(): (Gamepad | null)[];
  /** What each seat holds right now, for a readout. Empty string for none. */
  names(): string[];
}

/**
 * Which controller belongs to which player. A seat claims a pad by id and
 * slot and keeps it: through the other pad leaving, and through its own
 * leaving and returning in another slot. Never `getGamepads()[seat]`, which
 * is indexed by connection slot.
 *
 * @param read Where pads come from; `navigator.getGamepads` by default.
 */
export function createPadSeats(seatCount: number, read?: () => ArrayLike<Gamepad | null>): PadSeats;

// -- pad nav --
export type PadNavDirection = "up" | "down" | "left" | "right";

export interface PadNav {
  /** Read every pad once and act on presses since the last poll. Returns how many pads are connected. */
  poll(): number;
  /** Poll every frame while a pad is connected; sleep while none is, until `gamepadconnected`. */
  start(): void;
  /** Stop polling and listening. `start` again resumes. */
  stop(): void;
  /** Whether a frame loop is running now. */
  readonly running: boolean;
}

/**
 * Menus by gamepad, over the DOM the game already has. The d-pad or left
 * stick moves focus to the nearest control wholly that way (`[data-pad-group]`
 * counts as one box) and steps a range or select left and right; A clicks,
 * B sends Escape, Start sends Escape (or Enter on an `ownKeys` screen).
 * Presses are dropped for `settleMs` after the screen changes.
 */
export function createPadNav(options: {
  /** The screen up now, or null while the game is played. */
  screen: () => Element | null;
  /** Screens that answer arrow keys and Enter themselves: the pad sends them keys. */
  ownKeys?: (screen: Element) => boolean;
  getGamepads?: () => ArrayLike<Gamepad | null>;
  /** Milliseconds; `performance.now` by default. */
  now?: () => number;
  document?: Document;
  /** Where `gamepadconnected` is heard. The window by default. */
  target?: EventTarget;
  requestFrame?: (callback: (timestamp: number) => void) => number;
  cancelFrame?: (handle: number) => void;
  /** Presses dropped after a screen changes. 350. */
  settleMs?: number;
  /** Left-stick deflection that counts as a direction. 0.55. */
  stick?: number;
  /** A held direction repeats after this. 380. */
  firstRepeatMs?: number;
  /** And then this often. 130. */
  repeatMs?: number;
}): PadNav;

// -- audio --
export type SoundLayer =
  | { type?: "tone"; frequency?: number; endFrequency?: number; duration?: number; volume?: number; wave?: OscillatorType; delay?: number }
  | { type: "noise"; frequency?: number; duration?: number; volume?: number; q?: number; delay?: number };

export interface Audio {
  enabled: boolean;
  readonly supported: boolean;
  play(name: string, options?: { key?: string | number; cooldownMs?: number }): boolean;
  /** A one-shot that skips the sound table and the cooldown. */
  tone(layer: SoundLayer): boolean;
  resume(): Promise<void>;
  setMasterGain(value: number): void;
  define(name: string, layers: SoundLayer[]): void;
  destroy(): void;
}

export function createAudio(options?: {
  sounds?: Record<string, SoundLayer[]>;
  masterGain?: number;
  enabled?: boolean;
  cooldownMs?: number | Record<string, number>;
  AudioContextClass?: typeof AudioContext;
}): Audio;

// -- music --
export interface MusicTrack {
  /** URL of the audio file, any format the browser decodes (MP3, OGG, WAV, M4A/AAC, FLAC). */
  src: string;
  /** This track's level, 0..1, under the master gain. Defaults to 1. */
  volume?: number;
  /** Repeat forever. Defaults to true — unless `next` is set, which implies the piece ends. */
  loop?: boolean;
  /** Track to start when this one ends: an intro handing off to its loop, or an album playing through. */
  next?: string | null;
  /** Loop region start in seconds, for a gapless seam past encoder padding. */
  loopStart?: number;
  /** Loop region end in seconds. 0 means the natural end of the buffer. */
  loopEnd?: number;
}

export interface Music {
  /** Setting false pauses in place; true resumes, catching up to the latest request. */
  enabled: boolean;
  readonly supported: boolean;
  /** The piece most recently asked for; null after a stop or a finished, un-chained track. */
  readonly current: string | null;
  /** Add or replace a track. A piece already sounding keeps its old definition until the next play. */
  define(name: string, track: MusicTrack | string): void;
  /** Map a level to a track name (null = deliberately silent), or pass a whole map at once. */
  assign(level: string | number, track: string | null): void;
  assign(levels: Record<string | number, string | null>): void;
  play(name: string, options?: { fadeSeconds?: number; restart?: boolean }): Promise<boolean>;
  /** Start whatever the level is assigned. Already sounding → no-op; unmapped → leaves the music alone. */
  playFor(level: string | number, options?: { fadeSeconds?: number; restart?: boolean }): Promise<boolean>;
  stop(options?: { fadeSeconds?: number }): void;
  /** Fetch and decode ahead of a load screen, without starting anything. */
  preload(names?: string | string[]): Promise<boolean>;
  resume(): Promise<void>;
  setMasterGain(value: number): void;
  destroy(): void;
}

export function createMusic(options?: {
  tracks?: Record<string, MusicTrack | string>;
  levels?: Record<string | number, string | null>;
  masterGain?: number;
  enabled?: boolean;
  /** Default fade when switching pieces, overridable per call. */
  crossfadeSeconds?: number;
  AudioContextClass?: typeof AudioContext;
  fetchImpl?: typeof fetch;
  report?: { event?: (name: string, data?: unknown) => unknown } | ((name: string, data?: unknown) => unknown);
}): Music;

// -- lifecycle --
export interface Lifecycle {
  readonly paused: boolean;
  /** Player-initiated, so a tab switch will not undo it. */
  pause(): void;
  resume(): void;
  toggle(): void;
  destroy(): void;
}

export function createLifecycle(options?: {
  document?: Document;
  window?: Window & typeof globalThis;
  pauseOnHide?: boolean;
  pauseOnBlur?: boolean;
  input?: Pick<Input, "releaseAll">;
  audio?: Pick<Audio, "resume">;
  loop?: Pick<Loop, "setPaused">;
  onPause?: () => void;
  onResume?: () => void;
}): Lifecycle;

// -- frame cap --
export interface FrameCap {
  /** The cap now, in frames a second; 0 when there is none. */
  readonly cap: number;
  /** Call `callback` at the next frame that is due. The shape `createLoop`'s `requestFrame` takes. */
  request(callback: (timestamp: number) => void): number;
  /** Stop the frame last asked for. The shape `createLoop`'s `cancelFrame` takes. */
  cancel(handle?: number): void;
}

/**
 * At most `cap` frames a second, on a steady beat. Hand `request` and
 * `cancel` to `createLoop`. A function `cap` is read every frame, so a
 * setting applies live; 0, a negative number or `Infinity` means no cap.
 */
export function createFrameCap(options?: {
  cap?: number | (() => number);
  requestFrame?: (callback: (timestamp: number) => void) => number;
  cancelFrame?: (handle: number) => void;
}): FrameCap;

// -- camera gestures --
/** What the gestures drive: `createViewCamera` from `@ccllc/arcade/render` is one. */
export interface GestureCamera {
  zoomBy(factor: number, viewX?: number, viewY?: number): void;
  pinch(fromX: number, fromY: number, toX: number, toY: number, factor: number): void;
  panBy(dx: number, dy: number): void;
  hold(holding: boolean): void;
  readonly viewWidth?: number;
  readonly viewHeight?: number;
}

/**
 * Wheel zooms about the pointer, a drag pans (past a few pixels, so a click
 * stays a click), two fingers pinch and pan. Eats the click or context menu
 * that ends a drag, leaves buttons and fields alone. Returns a function that
 * removes every listener.
 */
export function attachCameraGestures(element: HTMLElement, camera: GestureCamera, options?: {
  /** Client coordinates to view units, written into `out`. Default: the view fills `element`. */
  toView?: (clientX: number, clientY: number, out: { x: number; y: number }) => unknown;
  /** View units per CSS pixel, for a drag. Default: the camera's view width over the element's. */
  unitsPerPixel?: () => number;
  /** Mouse buttons that pan. Default [0, 1, 2]. */
  dragButtons?: number[];
  /** Zoom on the wheel. Default true. */
  wheel?: boolean;
  wheelRate?: number;
  pinchRate?: number;
  dragSlop?: number;
  /** Targets left alone. Default buttons, links and form fields. */
  ignore?: string;
  now?: () => number;
}): () => void;

// -- touch --

export interface TouchButtonSpec {
  action: string;
  label?: string;
  /** Centre, 0..1 across the surface. */
  x: number;
  /** Centre, 0..1 down the surface. */
  y: number;
  /** 0..1 of the smaller side. Defaults to 0.075. */
  radius?: number;
}

export interface TouchStickSpec {
  xNegative: string;
  xPositive: string;
  yNegative?: string;
  yPositive?: string;
  x: number;
  y: number;
  /** 0..1 of the smaller side. Defaults to 0.13. */
  radius?: number;
  /** Re-centre on first touch in its half of the surface. Defaults to true. */
  floating?: boolean;
}

export interface TouchLayout {
  sticks?: TouchStickSpec[];
  buttons?: TouchButtonSpec[];
}

export interface TouchControlState {
  enabled: boolean;
  width: number;
  height: number;
  sticks: Array<{
    id: string; x: number; y: number; radius: number;
    thumbX: number; thumbY: number; active: boolean;
  }>;
  buttons: Array<{
    id: string; label: string; x: number; y: number; radius: number; pressed: boolean;
  }>;
}

export interface TouchControls {
  readonly enabled: boolean;
  setEnabled(enabled: boolean): void;
  /** Positions and pressed state in pixels, for drawing your own. */
  state(): TouchControlState;
  releaseAll(): void;
  destroy(): void;
}

/** Is a finger the primary pointer? Feature detection, not a user-agent string. */
export function isTouchPrimary(win?: unknown): boolean;

/** A stick on the left and two buttons on the right, thumb-reachable. */
export function defaultTouchLayout(actions?: { fire?: string; jump?: string }): TouchLayout;

/**
 * On-screen controls feeding an existing action map, so a game needs no
 * changes: touch holds the same actions a key would.
 */
export function createTouchControls(options: {
  input: Pick<Input, "hold" | "setAxis">;
  target: EventTarget;
  layout?: TouchLayout;
  deadzone?: number;
  enabled?: boolean;
  getSize?: () => { width: number; height: number };
}): TouchControls;

/** A serviceable default rendering. Call it after drawing the game. */
export function drawTouchControls(
  context: CanvasRenderingContext2D,
  state: TouchControlState,
  colors?: { ring?: string; fill?: string; active?: string; label?: string },
): void;
