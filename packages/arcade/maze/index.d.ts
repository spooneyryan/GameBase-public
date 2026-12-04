// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these
// exist for the TypeScript consumers.
//
// `npm run typecheck` is what keeps them honest.

import type { DocumentFormat, ReportSink } from "../core/index.js";

export const MAZE_VERSION: 1;

// -- tiles ---------------------------------------------------------------

export const MAZE_FLOOR: 0;
export const MAZE_WALL: 1;
export const MAZE_BRICK: 2;

// -- input ---------------------------------------------------------------

/**
 * One seat's frame of intent. `move` is quantized at the edge and may
 * arrive free or four-snapped — the world runs it through the four-way
 * gate either way, holding the gate's history per seat. `bomb` places on
 * the rising edge.
 */
export interface MazeInput {
  bomb: boolean;
  move: { x: number; y: number };
}

export const MAZE_ACTIONS: readonly string[];
export const MAZE_STICKS: readonly string[];
export function neutralMazeInput(): MazeInput;

// -- the level -----------------------------------------------------------

export const MAZE_PICKUPS: readonly string[];
export const MAZE_ENEMY_KINDS: Readonly<Record<string, { speed: number }>>;

export interface MazeRules {
  /** Cell size in px. */
  tile: number;
  /** Base walk speed, px/s. */
  speed: number;
  /** Starting bomb stock per seat. */
  bombs: number;
  /** Starting blast reach in cells, each direction. */
  range: number;
  /** Steps from placement to detonation. */
  fuseTicks: number;
  /** Steps a blast stays lethal after it fires. */
  flameTicks: number;
  /** Last seat standing wins, instead of the co-op round. */
  versus: boolean;
}

export interface MazeLevel {
  version: number;
  name: string;
  cols: number;
  rows: number;
  /** Row-major, cols × rows; the border is always wall. */
  tiles: number[];
  /** Up to four; seats wrap onto them in order. */
  playerSpawns: Array<{ col: number; row: number }>;
  enemies: Array<{ kind: string; col: number; row: number }>;
  /** Authored under bricks; normalization grows a brick over each. */
  drops: Array<{ col: number; row: number; kind: string }>;
  rules: MazeRules;
}

/** The classic sealed field: border, pillars, four corner spawns. */
export function emptyMazeLevel(name?: string): MazeLevel;
/** Clamp and repair a level into a playable arena. Idempotent. */
export function normalizeMazeLevel(input?: any): MazeLevel;

// -- the world -----------------------------------------------------------

export type MazeEvent =
  | { type: "placed"; seat: number; col: number; row: number }
  | { type: "exploded"; seat: number; col: number; row: number; cells: number[] }
  | { type: "brickBroke"; col: number; row: number; revealed: string | null }
  | { type: "pickupBurned"; col: number; row: number; kind: string }
  | { type: "pickedUp"; seat: number; kind: string; col: number; row: number }
  | { type: "died"; who: "player"; seat: number; col: number; row: number }
  | { type: "died"; who: "enemy"; kind: string; col: number; row: number }
  | { type: "won"; winner: number; scores: number[] }
  | { type: "lost" }
  | { type: "draw" };

export interface MazePlayer {
  seat: number;
  x: number;
  y: number;
  alive: boolean;
  facing: { x: number; y: number };
  /** The four-way gate's history — simulation state, snapshots. */
  held: { x: number; y: number };
  rawHeld: { x: number; y: number };
  /** Last tick's bomb bit, for the rising edge. */
  pressing: boolean;
  stock: number;
  /** Bombs currently burning down; they return to stock on detonation. */
  active: number;
  range: number;
  speedBonus: number;
  score: number;
}

export interface MazeEnemy {
  kind: string;
  x: number;
  y: number;
  dir: { x: number; y: number };
  targetCol: number;
  targetRow: number;
  alive: boolean;
}

export interface MazeState {
  tick: number;
  /** "" while playing, then "won" | "lost" | "draw". A co-op level with no
   *  enemies is a sandbox and ends no way at all. */
  outcome: "" | "won" | "lost" | "draw";
  /** The surviving seat in a versus win; -1 otherwise. */
  winner: number;
  players: MazePlayer[];
  enemies: MazeEnemy[];
  readonly bombs: Array<{ col: number; row: number; seat: number; range: number; ticksLeft: number }>;
  readonly blasts: Array<{ cells: number[]; seat: number; ticksLeft: number }>;
  readonly pickups: Array<{ col: number; row: number; kind: string }>;
}

export interface MazeSnapshot {
  tick: number;
  outcome: "" | "won" | "lost" | "draw";
  winner: number;
  tiles: number[];
  players: MazePlayer[];
  enemies: MazeEnemy[];
  bombs: Array<{ col: number; row: number; seat: number; range: number; ticksLeft: number }>;
  blasts: Array<{ cells: number[]; seat: number; ticksLeft: number }>;
  pickups: Array<{ col: number; row: number; kind: string }>;
  drops: Array<[number, string]>;
}

export interface MazeRound {
  /** Live and mutable — read it, do not write it. */
  readonly state: MazeState;
  /** The level as authored (normalized). The live grid is `tiles()`. */
  readonly level: MazeLevel;
  /** Advance one fixed step. `inputs` is one MazeInput per seat. */
  step(dt: number, inputs?: Array<MazeInput | undefined>): void;
  /** The live grid, bricks and all — the renderer's tile source. */
  tiles(): number[];
  /** The tile at a cell, wall beyond the edge. */
  tileAt(col: number, row: number): number;
  /** Everything noteworthy since the last drain, oldest first. */
  drainEvents(): MazeEvent[];
  snapshot(): MazeSnapshot;
  restore(snap: MazeSnapshot): void;
}

export function createMaze(level: MazeLevel | object, options?: { players?: number }): MazeRound;

// -- documents -----------------------------------------------------------

export function defineMazeFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<MazeLevel & { format: string; savedAt: string }>;
export function newMazeLevelDocument(format: DocumentFormat<any>, name?: string): any;

// -- replay --------------------------------------------------------------

export function mazePadActions(players: number): string[];
export function mazePadSticks(players: number): string[];
export function createMazeRecorder(options?: { players?: number; meta?: object }): {
  capture(inputs: Array<MazeInput | undefined>): void;
  readonly steps: number;
  /** Rewind the tape to `tick`, for a host that rewound its round. */
  rewindTo(tick: number): number;
  toJSON(): any;
};
export function replayMaze(level: MazeLevel | object, log: any, options?: { dt?: number }): MazeRound;
