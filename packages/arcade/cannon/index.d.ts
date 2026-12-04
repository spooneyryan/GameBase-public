// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these
// exist for the TypeScript consumers.
//
// `npm run typecheck` is what keeps them honest.

import type { DocumentFormat, ReportSink } from "../core/index.js";
import type { PhysicsWorld, PhysicsSnapshot } from "../physics/index.js";

export const CANNON_VERSION: 1;

// -- input --

/**
 * One seat's frame of intent. `aim` is direction AND power in one stick:
 * the angle points the barrel (clamped to the cannon's arc), the magnitude
 * (0..1) spans `minPower..maxPower`. Centred means "no new instruction" —
 * the barrel and charge hold where they were left. Quantize at the edge
 * (`core/stick`); an unquantized float here fails as a desync.
 */
export interface CannonInput {
  fire: boolean;
  aim: { x: number; y: number };
}

export const CANNON_ACTIONS: readonly string[];
export const CANNON_STICKS: readonly string[];
export function neutralCannonInput(): CannonInput;

// -- materials and the level --

export interface CannonMaterial {
  density: number;
  friction: number;
  restitution: number;
  /** Accumulated first-touch impulse absorbed before breaking; null never
   *  breaks by damage. */
  strength: number | null;
  points: number;
  /** TNT only: the single-hit impulse above which it detonates. */
  threshold?: number;
  /** TNT only: blast radius, px. */
  radius?: number;
  /** TNT only: blast impulse at the centre. */
  impulse?: number;
}

export const CANNON_MATERIALS: Readonly<Record<string, CannonMaterial>>;

export interface CannonEmplacement {
  x: number;
  y: number;
  /** The firing arc, radians, +y down. May cross ±π; the world clamps aim
   *  into the arc through its centre. */
  minAngle: number;
  maxAngle: number;
  /** Muzzle speed, px/s, spanned by the aim stick's magnitude. */
  minPower: number;
  maxPower: number;
  /** Muzzle offset from the pivot, px. */
  barrel: number;
  ballRadius: number;
  ballDensity: number;
  /** Ammunition for the seat using this cannon. */
  shots: number;
}

export interface CannonBlock {
  material: string;
  shape: "box" | "circle";
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  angle: number;
  /** Terrain: immovable and unbreakable. Never also a target. */
  static: boolean;
  /** Must be destroyed for the win. */
  target: boolean;
}

export interface CannonRules {
  /** Steps a shot may hold the turn before it resolves regardless. */
  settleTicks: number;
  /** First-touch impulses below this do not accumulate as damage. */
  bruise: number;
  /** Scored per unspent shot at the win. */
  shotBonus: number;
}

export interface CannonLevel {
  version: number;
  name: string;
  width: number;
  height: number;
  gravity: { x: number; y: number };
  /** A static apron along the bottom edge. */
  floor: boolean;
  cannons: CannonEmplacement[];
  blocks: CannonBlock[];
  /** Per-level re-tuning, merged over CANNON_MATERIALS field by field. */
  materials: Record<string, Partial<CannonMaterial>>;
  rules: CannonRules;
}

export function defaultCannon(): CannonEmplacement;
export function makeCannonBlock(material: string, x: number, y: number, options?: Partial<CannonBlock>): CannonBlock;
export function normalizeCannonBlock(input?: any, materials?: Record<string, CannonMaterial>): CannonBlock;
export function emptyCannonLevel(name?: string): CannonLevel;
/** The built-ins with a level's overrides clamped on top. Unknown material
 *  names are dropped — a document re-tunes the vocabulary, never extends it. */
export function cannonMaterialTable(overrides?: any): Record<string, CannonMaterial>;
/** Clamp a level, trusting nothing. Idempotent; `createSiege` runs it. */
export function normalizeCannonLevel(input?: any): CannonLevel;

// -- the world --

export type SiegeEvent =
  | { type: "fired"; seat: number; x: number; y: number; angle: number; speed: number }
  | { type: "hit"; impulse: number; speed: number; x: number; y: number }
  | {
      type: "broke";
      material: string;
      target: boolean;
      points: number;
      index: number;
      x?: number;
      y?: number;
      /** The bounds took it rather than damage. */
      fell?: boolean;
    }
  | { type: "detonated"; material: string; target: boolean; points: number; index: number; x: number; y: number; radius: number }
  | { type: "won"; scores: number[] }
  | { type: "lost"; targetsLeft: number };

export interface SiegeSeat {
  seat: number;
  /** Where the barrel points, radians. */
  angle: number;
  /** Charge, 0..1 across the cannon's minPower..maxPower. */
  power: number;
  shotsLeft: number;
  score: number;
  /** Last tick's fire bit — simulation state, for the rising edge. */
  firing: boolean;
}

export interface SiegeState {
  tick: number;
  /** Whose fire is honored. Advances when the live shot resolves. */
  turn: number;
  /** "" while playing, then "won" | "lost". A level with no targets is a
   *  sandbox and ends neither way. */
  outcome: "" | "won" | "lost";
  targetsLeft: number;
  liveShot: { id: number; seat: number; ticksLeft: number } | null;
  lastShooter: number;
  players: SiegeSeat[];
}

export interface SiegeSnapshot {
  physics: PhysicsSnapshot;
  tick: number;
  turn: number;
  outcome: "" | "won" | "lost";
  targetsLeft: number;
  lastShooter: number;
  liveShot: { id: number; seat: number; ticksLeft: number } | null;
  seats: SiegeSeat[];
  blocks: Array<{ id: number; index: number; material: string; damage: number; target: boolean }>;
}

export interface Siege {
  /** Live and mutable — read it, do not write it. */
  readonly state: SiegeState;
  /** The level as the run plays it: normalized, materials merged. */
  readonly level: CannonLevel;
  readonly materials: Record<string, CannonMaterial>;
  /** The engine underneath, for rendering. Do not step it directly. */
  readonly physics: PhysicsWorld;
  /** Advance one fixed step. `inputs` is one CannonInput per seat. */
  step(dt: number, inputs?: Array<CannonInput | undefined>): void;
  /** Which block a body id is; null for balls, terrain, and the destroyed. */
  blockInfo(id: number): { index: number; material: string; target: boolean } | null;
  /** Remaining strength of a block's body id, 0..1. Presentation only. */
  blockHealth(id: number): number;
  /** Everything noteworthy since the last drain, oldest first. */
  drainEvents(): SiegeEvent[];
  snapshot(): SiegeSnapshot;
  restore(snap: SiegeSnapshot): void;
}

export function createSiege(level: CannonLevel | object, options?: { players?: number }): Siege;

// -- documents --

export function defineCannonFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<CannonLevel & { format: string; savedAt: string }>;
export function newCannonLevelDocument(format: DocumentFormat<any>, name?: string): any;

// -- replay --

export function cannonPadActions(players: number): string[];
export function cannonPadSticks(players: number): string[];
export function createCannonRecorder(options?: { players?: number; meta?: object }): {
  capture(inputs: Array<CannonInput | undefined>): void;
  readonly steps: number;
  /** Rewind the tape to `tick`, for a host that rewound its siege. */
  rewindTo(tick: number): number;
  toJSON(): any;
};
export function replaySiege(level: CannonLevel | object, log: any, options?: { dt?: number }): Siege;
