// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these
// exist for the TypeScript consumers.
//
// `npm run typecheck` is what keeps them honest.

import type { DocumentFormat, ReportSink } from "../core/index.js";

export const TOPDOWN_VERSION: 1;

// -- tiles ---------------------------------------------------------------

export const TOPDOWN_FLOOR: 0;
export const TOPDOWN_WALL: 1;
export const TOPDOWN_PIT: 2;
export const TOPDOWN_WATER: 3;
export const TOPDOWN_HAZARD: 4;

/** Whether a tile stops a body. A pit does. */
export function tileStopsBody(code: number): boolean;
/** Whether a tile stops a projectile or a swing. A pit does not. */
export function tileStopsShot(code: number): boolean;

// -- the dice ------------------------------------------------------------

/** Plain seeded state: the whole generator, and a snapshot can hold it. */
export interface RandomSeed {
  seed: number;
}

export function createRandomState(seed?: number): RandomSeed;
/** The next value in [0, 1), advancing `state.seed` in place. */
export function randomNext(state: RandomSeed): number;
/** An integer in [0, bound); a bound of zero or less answers 0. */
export function randomInt(state: RandomSeed, bound: number): number;
/** A value in [min, max); a reversed pair is swapped, not NaN. */
export function randomRange(state: RandomSeed, min: number, max: number): number;
export function randomPick<T>(state: RandomSeed, items: readonly T[]): T | null;
export function randomWeighted<T>(
  state: RandomSeed,
  table: ReadonlyArray<{ weight?: number; value: T }>,
): T | null;

// -- input ---------------------------------------------------------------

/**
 * One seat's frame. `move` walks, `aim` points — both quantized at the
 * edge through `core/stick`; a centred `aim` keeps the last facing. There
 * is no click-to-walk: that implies pathfinding, excluded from v1.
 */
export interface TopdownInput {
  attack: boolean;
  cast: boolean;
  use: boolean;
  move: { x: number; y: number };
  aim: { x: number; y: number };
}

export const TOPDOWN_ACTIONS: readonly string[];
export const TOPDOWN_STICKS: readonly string[];
export function neutralTopdownInput(): TopdownInput;

// -- the document --------------------------------------------------------

export const TOPDOWN_ACTOR_KINDS: readonly string[];
export const TOPDOWN_PICKUPS: readonly string[];
export const TOPDOWN_LOCKS: readonly string[];
export const TOPDOWN_GATES: readonly string[];
export const TOPDOWN_FLAVOURS: readonly string[];
export const TOPDOWN_VICTORIES: readonly string[];
export const TOPDOWN_CAMERAS: readonly string[];
export const TOPDOWN_FEEL_PRESETS: Readonly<Record<string, Record<string, number>>>;

export interface TopdownFeel {
  speed: number;
  waterSpeed: number;
  knockbackSpeed: number;
  knockbackTicks: number;
  /** The mercy window, in fixed steps — never seconds, so it cannot change
   *  length with the step rate. */
  invulnTicks: number;
  hazardDamage: number;
  hazardTicks: number;
  swingDamage: number;
  swingRadius: number;
  swingHalfAngle: number;
  swingTicks: number;
  swingCooldown: number;
  swingKnockback: number;
}

export interface TopdownActorDef {
  id: string;
  name: string;
  kind: "enemy" | "prop" | "pickup";
  w: number;
  h: number;
  health: number;
  speed: number;
  touchDamage: number;
  /** A registry name; unknown names resolve to `still` at run time. */
  behavior: string;
  behaviorParams: Record<string, unknown>;
  patternId: string;
  drop: string;
  dropChance: number;
  points: number;
  solid: boolean;
}

export interface TopdownHero {
  w: number;
  h: number;
  maxHearts: number;
  hearts: number;
  melee: boolean;
  patternId: string;
  lives: number;
}

/** A rectangle in TILE space, not a container. */
export interface TopdownRoom {
  id: string;
  col: number;
  row: number;
  cols: number;
  rows: number;
  /** `clear` seals the doors until the room's enemies are down. */
  gate: "none" | "clear";
}

export interface TopdownDoor {
  id: string;
  col: number;
  row: number;
  /** The room it leads to; "" is the map's exit, which `reachExit` reads. */
  to: string;
  lock: "none" | "key" | "boss" | "switch";
  switchId: string;
  open: boolean;
}

export interface TopdownPlacement {
  id: string;
  defId: string;
  x: number;
  y: number;
  pickup: string;
  switchId: string;
}

export interface TopdownMap {
  id: string;
  name: string;
  cols: number;
  rows: number;
  tile: number;
  tiles: number[];
  /** Never empty: a map with none authored gains one covering everything,
   *  which is what makes a free-roaming field the same document as a
   *  dungeon rather than a special case. */
  rooms: TopdownRoom[];
  doors: TopdownDoor[];
  actors: TopdownPlacement[];
  items: TopdownPlacement[];
  spawn: { x: number; y: number };
  camera: {
    mode: "roomFlip" | "followXY" | "fixed";
    viewCols: number;
    viewRows: number;
    deadZoneW: number;
    deadZoneH: number;
  };
}

export interface TopdownWaves {
  everyTicks: number;
  count: number;
  growth: number;
  /** Never more than this alive at once — the entity-scale decision. */
  alive: number;
  /** How many waves win; 0 is endless. */
  waves: number;
  table: Array<{ defId: string; weight: number }>;
}

export interface TopdownWorld {
  version: number;
  name: string;
  flavour: "quest" | "crawl" | "horde";
  hero: TopdownHero;
  feel: TopdownFeel;
  actors: TopdownActorDef[];
  /** Spell and weapon documents, by id — a `patternId` names one. They
   *  belong to the world so a saved game keeps its spells. */
  patterns: any[];
  maps: TopdownMap[];
  rules: {
    victory: "clearAll" | "reachExit" | "waves";
    /** The run's dice. One number reproduces a procedural night. */
    seed: number;
    waves: TopdownWaves;
  };
}

export function emptyTopdownMap(name?: string): TopdownMap;
export function emptyTopdownWorld(name?: string): TopdownWorld;
export function normalizeTopdownFeel(input?: any, preset?: string): TopdownFeel;
export function normalizeTopdownActor(input?: any): TopdownActorDef;
export function normalizeTopdownHero(input?: any): TopdownHero;
export function normalizeTopdownRoom(input?: any, cols?: number, rows?: number): TopdownRoom;
export function normalizeTopdownDoor(input?: any, cols?: number, rows?: number): TopdownDoor;
export function normalizeTopdownPlacement(input?: any, cols?: number, rows?: number, tile?: number): TopdownPlacement;
export function normalizeTopdownMap(input?: any): TopdownMap;
export function normalizeTopdownWaves(input?: any): TopdownWaves;
/** Clamp a world, trusting nothing. Idempotent; `createRun` runs it. */
export function normalizeTopdownWorld(input?: any): TopdownWorld;
export function defaultTopdownHero(): TopdownHero;

// -- movement and geometry -----------------------------------------------

/** Where a body is to the sub-pixel. Collide with `x`; draw with this. */
export function bodyExactX(body: any): number;
export function bodyExactY(body: any): number;
export function bodyCenterX(body: any): number;
export function bodyCenterY(body: any): number;
export function boxesOverlap(
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number,
): boolean;
export function tileCodeAt(field: any, col: number, row: number): number;
export function tileCodeAtPoint(field: any, px: number, py: number): number;
/** Whether a straight line reaches without crossing a wall. */
export function lineOfSight(field: any, x1: number, y1: number, x2: number, y2: number): boolean;

// -- combat --------------------------------------------------------------

/** A live swing: the genre's one new primitive. */
export interface TopdownStrike {
  ownerId: number;
  seat: number;
  angle: number;
  radius: number;
  halfAngle: number;
  damage: number;
  knockback: number;
  ticksLeft: number;
  /** Body ids already struck; one swing hits each target once. */
  hit: number[];
}

export function createStrike(owner: any, angle: number, feel: TopdownFeel, damage?: number): TopdownStrike;
export function strikeCovers(field: any, strike: TopdownStrike, origin: any, target: any): boolean;
/** Spend health, start the mercy window, shove. A body inside its window
 *  takes nothing at all — not reduced damage, none. */
export function woundBody(body: any, damage: number, options?: {
  fromX?: number;
  fromY?: number;
  knockback?: number;
  knockTicks?: number;
  invulnTicks?: number;
}): { hit: boolean; died: boolean; damage: number };
/** A vector's angle, or `fallback` when it is centred. */
export function angleOf(vector: { x: number; y: number }, fallback: number): number;

// -- behaviours ----------------------------------------------------------

/** Register a behaviour, or replace a built-in. It must be a PURE function
 *  of its arguments: the run's dice are in `context.random`. */
export function registerTopdownBehavior(
  name: string,
  run: (actor: any, context: any, dt: number) => void,
): boolean;
export function topdownBehaviorNames(): string[];
export function topdownBehaviorExists(name: string): boolean;
export function runTopdownBehavior(actor: any, context: any, dt: number): void;

// -- the run -------------------------------------------------------------

export interface TopdownHeroState {
  id: number;
  seat: number;
  x: number;
  y: number;
  w: number;
  h: number;
  alive: boolean;
  health: number;
  maxHealth: number;
  lives: number;
  invuln: number;
  facing: number;
  aim: number;
  keys: number;
  coins: number;
  score: number;
  upgrades: { damage: number; rate: number; speed: number };
}

export interface TopdownActorState {
  id: number;
  defId: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  alive: boolean;
  health: number;
  heading: number;
  blocked: boolean;
}

export type TopdownEvent =
  | { type: "map"; index: number; name: string }
  | { type: "swing"; seat: number; angle: number }
  | { type: "shot"; hostile: boolean; x: number; y: number }
  | { type: "shotHit"; x: number; y: number }
  | { type: "hit"; target: "hero" | "enemy"; seat?: number; cause?: string; x: number; y: number }
  | { type: "died"; who: "hero"; seat: number; lives: number }
  | { type: "died"; who: "enemy"; defId: string; x: number; y: number }
  | { type: "pickedUp"; seat: number; pickup: string }
  | { type: "locked"; id: string; needs: string }
  | { type: "opened"; id: string }
  | { type: "sealed"; id: string }
  | { type: "cleared"; id: string }
  | { type: "room"; id: string }
  | { type: "wave"; index: number; spawned: number }
  | { type: "won"; score: number }
  | { type: "lost"; score: number };

export interface TopdownState {
  tick: number;
  mapIndex: number;
  outcome: "" | "won" | "lost";
  score: number;
  /** The room the leading hero stands in; drives the camera and the gates. */
  roomId: string;
  wave: { index: number; ticksLeft: number; spawned: number };
  camera: { x: number; y: number };
  heroes: TopdownHeroState[];
  actors: TopdownActorState[];
  items: Array<{ id: number; pickup: string; x: number; y: number; w: number; h: number }>;
  readonly shots: any[];
  readonly strikes: TopdownStrike[];
  readonly doors: TopdownDoor[];
  readonly rooms: Array<TopdownRoom & { cleared: boolean; sealed: boolean }>;
  readonly switches: Record<string, boolean>;
  readonly random: RandomSeed;
}

export interface TopdownRun {
  /** Live and mutable — read it, do not write it. */
  readonly state: TopdownState;
  readonly world: TopdownWorld;
  readonly map: TopdownMap;
  readonly field: any;
  /** Advance one fixed step. `inputs` is one TopdownInput per seat. */
  step(dt: number, inputs?: Array<TopdownInput | undefined>): void;
  /** The live tile grid — the renderer's source. */
  tiles(): number[];
  tileAt(col: number, row: number): number;
  /** Which room a world point is in, or null. */
  roomAt(px: number, py: number): (TopdownRoom & { cleared: boolean; sealed: boolean }) | null;
  drainEvents(): TopdownEvent[];
  snapshot(): any;
  restore(snap: any): void;
}

export function createRun(world: TopdownWorld | object, options?: {
  players?: number;
  mapIndex?: number;
}): TopdownRun;

// -- generation ----------------------------------------------------------

/**
 * A floor from a seed. Rooms are placed where they fit and each is joined
 * to the one before it, so the result is **connected by construction** —
 * the stairway is never walled off. Returns a raw map document.
 */
export function generateTopdownFloor(options?: {
  seed?: number;
  cols?: number;
  rows?: number;
  tile?: number;
  /** Placement attempts: more tries is a denser floor, not a bigger one. */
  tries?: number;
  roomMin?: number;
  roomMax?: number;
  /** Rolled per room after the first; the spawn room stays quiet. */
  enemies?: Array<{ defId: string; weight?: number }>;
  density?: number;
  items?: Array<{ pickup: string; weight?: number }>;
  itemChance?: number;
  exit?: boolean;
  puddles?: number;
  id?: string;
  name?: string;
}): TopdownMap;

// -- the proof games -----------------------------------------------------

/** The Zelda shape: screens, a locked vault, a room that gates on clear. */
export function sampleKeepOfKeys(): TopdownWorld;
/** The Diablo shape: two seeded floors, a pattern wand, a stairway down. */
export function sampleTheDeep(seed?: number): TopdownWorld;
/** The horde: one arena, growing waves, twin-stick, stacking upgrades. */
export function sampleLastStand(seed?: number): TopdownWorld;
export function topdownSamples(): Array<{
  id: string;
  label: string;
  flavour: string;
  build: () => TopdownWorld;
}>;

// -- documents -----------------------------------------------------------

export function defineTopdownFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<TopdownWorld & { format: string; savedAt: string }>;
export function newTopdownDocument(format: DocumentFormat<any>, name?: string): any;

// -- replay --------------------------------------------------------------

export function topdownPadActions(players: number): string[];
export function topdownPadSticks(players: number): string[];
export function createTopdownRecorder(options?: { players?: number; meta?: object }): {
  capture(inputs: Array<TopdownInput | undefined>): void;
  readonly steps: number;
  rewindTo(tick: number): number;
  toJSON(): any;
};
export function replayTopdownRun(world: TopdownWorld | object, log: any, options?: { dt?: number }): TopdownRun;
