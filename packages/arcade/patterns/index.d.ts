// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these exist
// for the TypeScript consumers.

import type { DocumentFormat, ReportSink } from "../core/index.js";

export type PatternWaveform = "sine" | "triangle" | "saw" | "square";
export type PatternAimMode = "fixed" | "aimed" | "radial";
export type PatternScrollMode = "none" | "horizontal" | "vertical";
export type PatternMarkerStyle = "none" | "square" | "heart" | "triangle";
export type SecondaryShape = "none" | "circle" | "star" | "heart";
export type SecondaryMode = "overlay" | "replace";
export type PatternTarget =
  | "angle"
  | "fireRate"
  | "individualSpread"
  | "totalSpread"
  | "bulletSpeed"
  | "bulletSize"
  | "arrayDistance"
  | "x"
  | "y";
export type AutomatablePatternTarget = Exclude<PatternTarget, "angle"> | "bulletsPerArray" | "totalArrays";

export interface PatternAutomation {
  enabled: boolean;
  min: number;
  max: number;
  /** Cycles per second. */
  speed: number;
  /** Degrees. */
  phase: number;
  waveform: PatternWaveform;
}

export interface PatternOscillator {
  id: string;
  name: string;
  enabled: boolean;
  target: PatternTarget;
  waveform: PatternWaveform;
  amplitude: number;
  /** Seconds per cycle. */
  period: number;
  /** Degrees. */
  phase: number;
  direction: 1 | -1;
}

export interface PatternMarker {
  style: PatternMarkerStyle;
  color: string;
  size: number;
  alpha: number;
  showIdentifier: boolean;
}

export interface SecondaryPattern {
  enabled: boolean;
  mode: SecondaryMode;
  shape: SecondaryShape;
  fireRate: number;
  density: number;
  baseAngle: number;
  spin: number;
  twirl: boolean;
  speed: number;
  size: number;
  color: string;
  power: number;
  acceleration: number;
  lifetime: number;
}

export interface BulletPatternSpawn {
  id: string;
  name: string;
  enabled: boolean;
  x: number;
  y: number;
  aimMode: PatternAimMode;
  baseAngle: number;
  bulletsPerArray: number;
  totalArrays: number;
  individualSpread: number;
  totalArraySpread: number;
  arrayDistance: number;
  fireRate: number;
  bulletSpeed: number;
  bulletSize: number;
  bulletPower: number;
  bulletAcceleration: number;
  bulletLifetime: number;
  bulletSprite: "bolt" | "plasma";
  spinSpeed: number;
  spinAccelerationForward: number;
  spinAccelerationReverse: number;
  maxSpinSpeed: number;
  reverseAtLimit: boolean;
  oscillators: PatternOscillator[];
  automations: Partial<Record<AutomatablePatternTarget, PatternAutomation>>;
  arrayColors: string[];
  perArraySizesEnabled: boolean;
  arraySizes: number[];
  perArraySpeedsEnabled: boolean;
  arraySpeeds: number[];
  marker: PatternMarker;
  secondary: SecondaryPattern;
}

export interface BulletPatternDefinition {
  version: 1;
  id: string;
  name: string;
  seed: number;
  projectileCap: number;
  playfield: {
    width: number;
    height: number;
    background: string;
    margin: string;
    scroll: PatternScrollMode;
    stars: boolean;
  };
  spawns: BulletPatternSpawn[];
}

export interface PatternProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  acceleration: number;
  radius: number;
  power: number;
  color: string;
  sprite: "bolt" | "plasma";
  age: number;
  lifetime: number;
  angularVelocity: number;
  emitterId: string;
}

export interface BulletPatternRuntime {
  time: number;
  dropped: number;
  spawns: Record<string, {
    primaryAccumulator: number;
    secondaryAccumulator: number;
    spinAngle: number;
    spinVelocity: number;
    spinDirection: 1 | -1;
    sequence: number;
  }>;
}

export interface PatternEmitterContext {
  origin: { x: number; y: number };
  target?: { x: number; y: number };
  /** Degrees the whole pattern is facing. */
  rotation?: number;
  scale?: number;
  maxProjectiles?: number;
  currentProjectiles?: number;
}

export interface PatternEstimate {
  bulletsPerSecond: number;
  maximumConcurrent: number;
  warning: string | null;
}

export const PATTERN_PRESETS: readonly [
  "Pendulum Sweep",
  "Layered Flower",
  "Spiral",
  "Reverse Spiral",
  "Rotating Ring",
  "Flower Burst",
  "Streaming Waves",
  "Aimed Fan",
  "Alternating Wave",
];
export type PatternPresetName = typeof PATTERN_PRESETS[number];

export function waveformValue(waveform: PatternWaveform, phase: number): number;
export function createAutomation(min: number, max: number): PatternAutomation;
export function createOscillator(index?: number, makeId?: () => string): PatternOscillator;
export function createDefaultSpawn(index?: number, width?: number, height?: number, makeId?: () => string): BulletPatternSpawn;
export function createDefaultBulletPattern(name?: string, makeId?: () => string): BulletPatternDefinition;
export function createPatternPreset(name: PatternPresetName, makeId?: () => string): BulletPatternDefinition;
export function createBulletPatternRuntime(pattern: BulletPatternDefinition): BulletPatternRuntime;
export function advanceBulletPattern(
  runtime: BulletPatternRuntime,
  pattern: BulletPatternDefinition,
  dt: number,
  context: PatternEmitterContext,
): PatternProjectile[];
export function advancePatternProjectiles<T extends PatternProjectile>(
  projectiles: T[],
  dt: number,
  bounds?: { width: number; height: number; margin?: number },
): T[];
export function estimateBulletPattern(pattern: BulletPatternDefinition): PatternEstimate;
export function normalizeBulletPattern(input: Partial<BulletPatternDefinition> | undefined): BulletPatternDefinition;
export function duplicatePattern(pattern: BulletPatternDefinition, makeId?: () => string): BulletPatternDefinition;

// -- documents --
export const BULLET_PATTERN_VERSION: 1;

export type BulletPatternDocument = BulletPatternDefinition & { format: string; savedAt: string };

export function defineBulletPatternFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<BulletPatternDocument>;

export function newBulletPatternDocument(
  format: DocumentFormat<BulletPatternDocument>,
  name?: string,
): BulletPatternDocument;
