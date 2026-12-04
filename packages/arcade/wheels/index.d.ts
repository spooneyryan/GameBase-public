// -- contract --

export const WHEELS_VERSION: 1;

export const WHEELS_TARMAC: 0;
export const WHEELS_DIRT: 1;
export const WHEELS_ICE: 2;
export const WHEELS_SAND: 3;
export const WHEELS_BOOST: 4;
export const WHEELS_FATAL: 5;

export type WheelsSurfaceCode = 0 | 1 | 2 | 3 | 4 | 5;

/** What a surface does to a tyre. `boost` is a forward force in newtons. */
export interface WheelsSurface {
  name: string;
  grip: number;
  drag: number;
  boost: number;
  fatal: boolean;
}

export const WHEELS_SURFACES: Readonly<Record<number, WheelsSurface>>;
export function wheelsSurfaceIsFatal(code: number): boolean;

/** One seat's frame of intent. */
export interface WheelsInput {
  /** Hop. The rover's leap; a bike whose `jump` is 0 ignores it. */
  jump: boolean;
  fireForward: boolean;
  fireUp: boolean;
  /** Give up and restart at the last checkpoint. Costs what a wreck costs. */
  reset: boolean;
  /** `x`: throttle above zero, brake and then reverse below it. */
  drive: { x: number; y: number };
  /** `x`: negative leans back and lifts the nose, positive drops it. */
  lean: { x: number; y: number };
}

export const WHEELS_ACTIONS: readonly ["jump", "fireForward", "fireUp", "reset"];
export const WHEELS_STICKS: readonly ["drive", "lean"];
export function neutralWheelsInput(): WheelsInput;

/** The world's physics, as opposed to the vehicle's. */
export interface WheelsFeel {
  /** px/s². +y is down. */
  gravity: number;
  /** Physics substeps per simulation step. Fixed, never adaptive. */
  substeps: number;
  airDrag: number;
  angularDrag: number;
  maxSpeed: number;
  /** rad/s cap on a wheel — the rev limiter. Large: it is tread speed. */
  maxSpin: number;
  /** rad/s cap on the chassis. A separate number, deliberately. */
  maxTurn: number;
  wreckTicks: number;
  respawnBack: number;
  cameraAhead: number;
  cameraLift: number;
  cameraEase: number;
  /** How far ahead of the camera a prop wakes. */
  activateAhead: number;
}

export const WHEELS_FEEL_PRESETS: Readonly<Record<"moon" | "earth" | "heavy", WheelsFeel>>;
export function normalizeWheelsFeel(input?: unknown, preset?: string): WheelsFeel;

/** A wheel in the chassis's own coordinates. */
export interface WheelsWheel {
  /** Forward of the chassis centre. */
  x: number;
  /** Below it. */
  y: number;
  radius: number;
  /** Share of the engine, 0..1. A rear-drive bike is 1 and 0. */
  drive: number;
  /** Share of the brakes, 0..1. */
  brake: number;
  /** Suspension length at full droop. */
  rest: number;
  /** How far it may compress before it bottoms out into a rigid contact. */
  travel: number;
  stiffness: number;
  damping: number;
  grip: number;
  mass: number;
}

/**
 * A vehicle. Every driver number is an ACCELERATION, not a torque:
 * `power` and `braking` are px/s² at the contact patch and `leanRate` /
 * `airRate` are rad/s² about the centre.
 */
export interface WheelsVehicle {
  preset: "rover" | "bike";
  name: string;
  mass: number;
  width: number;
  height: number;
  /** How far the nose sticks out past the box. A crash point. */
  nose: number;
  /** Vertical offset of the body box from the chassis centre. */
  drop: number;
  power: number;
  /** Tread speed limiter, px/s. */
  topSpeed: number;
  braking: number;
  /** Reverse as a fraction of `power`. */
  reverse: number;
  leanRate: number;
  airRate: number;
  /** Hop impulse in px/s along the chassis's up axis. 0 disables it. */
  jump: number;
  gripStiffness: number;
  /** Coulomb limit as a multiple of the normal load. */
  mu: number;
  /** Landing past this many radians from upright is a wreck. */
  rollTolerance: number;
  headY: number;
  wheels: WheelsWheel[];
}

export const WHEELS_VEHICLE_PRESETS: Readonly<Record<"rover" | "bike", unknown>>;
export function normalizeWheelsVehicle(input?: unknown): WheelsVehicle;
export function normalizeWheelsWheel(input?: unknown, fallback?: unknown): WheelsWheel;

export const WHEELS_SEGMENTS: readonly ["flat", "slope", "hill", "ramp", "bumps", "crater", "pit", "step"];

/** One piece of ground. `rise` is signed screen-space: negative goes UP. */
export interface WheelsSegment {
  kind: "flat" | "slope" | "hill" | "ramp" | "bumps" | "crater" | "pit" | "step";
  length: number;
  rise: number;
  surface: number;
  /** `bumps` only. */
  count?: number;
  /** `crater` and `pit` only: the surface of the bottom. Fatal by default. */
  floor?: number;
}

export function normalizeWheelsSegment(input?: unknown): WheelsSegment;

export const WHEELS_PROP_KINDS: readonly ["rock", "mine", "ufo", "tank"];

export interface WheelsProp {
  id: string;
  kind: "rock" | "mine" | "ufo" | "tank";
  x: number;
  /** Height above the ground beneath it; a `ufo` flies, a rock sits. */
  height: number;
  width: number;
  tall: number;
  health: number;
  /** px/s; negative moves towards the rider. */
  speed: number;
  /** Seconds between shots. 0 never fires. */
  fireEvery: number;
  points: number;
  shootable: boolean;
  solid: boolean;
}

export function normalizeWheelsProp(input?: unknown): WheelsProp;

export const WHEELS_FLAVOURS: readonly ["patrol", "trials"];

export interface WheelsRules {
  lives: number;
  /** Seconds. 0 means no clock. */
  timeLimit: number;
  startSpeed: number;
  /** Ticks of immunity after a restart. */
  checkpointGrace: number;
  /** Seconds added to the finishing time per fault. */
  faultPenalty: number;
}

export function normalizeWheelsRules(input?: unknown, flavour?: string): WheelsRules;

export interface WheelsCourse {
  version: number;
  name: string;
  flavour: "patrol" | "trials";
  feel: WheelsFeel;
  vehicle: WheelsVehicle;
  ground: { x: number; y: number; resolution: number; segments: WheelsSegment[] };
  props: WheelsProp[];
  checkpoints: number[];
  rules: WheelsRules;
}

export function emptyWheelsCourse(name?: string): WheelsCourse;
export function normalizeWheelsCourse(input?: unknown): WheelsCourse;

// -- terrain --

/** The ground as a line. `surfaces[i]` spans point `i` to point `i + 1`. */
export interface WheelsTerrain {
  xs: number[];
  ys: number[];
  surfaces: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  length: number;
}

export interface WheelsContact {
  x: number;
  y: number;
  /** Unit normal, pointing from the ground towards the circle. */
  nx: number;
  ny: number;
  depth: number;
  span: number;
}

export function buildWheelsTerrain(ground: WheelsCourse["ground"]): WheelsTerrain;
export function terrainSpanAt(terrain: WheelsTerrain, x: number): number;
export function terrainHeightAt(terrain: WheelsTerrain, x: number): number;
export function terrainSurfaceAt(terrain: WheelsTerrain, x: number): number;
export function terrainGripAt(terrain: WheelsTerrain, x: number): WheelsSurface;
export function terrainNormalAt(terrain: WheelsTerrain, x: number): { x: number; y: number };
export function terrainContact(terrain: WheelsTerrain, cx: number, cy: number, radius: number): WheelsContact | null;
export function terrainCovers(terrain: WheelsTerrain, x: number, y: number): boolean;

// -- vehicle --

export interface WheelsWheelState {
  /** rad/s. Positive rolls forward. */
  spin: number;
  compression: number;
  grounded: boolean;
  /** The suspension's normal load — zero is what a wheelie is. */
  load: number;
  surface: number;
}

export interface WheelsRider {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  /** Angular velocity, rad/s. */
  w: number;
  wheels: WheelsWheelState[];
  airborne: boolean;
  airTicks: number;
}

/** A rider with the run's bookkeeping on it, as `ride.state.riders` holds. */
export interface WheelsSeat extends WheelsRider {
  seat: number;
  lives: number;
  score: number;
  faults: number;
  checkpoint: number;
  furthest: number;
  finished: boolean;
  finishTime: number;
  wreckTicks: number;
  graceTicks: number;
  fireTicks: number;
  jumpHeld: boolean;
  resetHeld: boolean;
}

export function wheelsInertia(vehicle: WheelsVehicle): number;
export function createWheelsRider(vehicle: WheelsVehicle, x: number, y: number): WheelsRider;
export function wheelsCrashPoints(
  vehicle: WheelsVehicle, x: number, y: number, cosA: number, sinA: number,
): Array<{ x: number; y: number }>;
export function stepWheelsRider(
  rider: WheelsRider, vehicle: WheelsVehicle, terrain: WheelsTerrain,
  feel: WheelsFeel, input: WheelsInput, h: number,
): { grounded: boolean; fatal: boolean; bodyHit: boolean; landed: boolean; impact: number };
export function seatWheelsRider(
  rider: WheelsRider, vehicle: WheelsVehicle, terrain: WheelsTerrain, x: number, gravity?: number,
): WheelsRider;
/** Where a wheel is, derived from the chassis — never stored. */
export function wheelsWheelPoint(rider: WheelsRider, vehicle: WheelsVehicle, index: number): {
  x: number; y: number; radius: number; spin: number; compression: number; grounded: boolean;
};

// -- world --

export interface WheelsLiveProp {
  id: number;
  /** Index into `course.props`. */
  def: number;
  x: number;
  y: number;
  health: number;
  alive: boolean;
  awake: boolean;
  fireTimer: number;
}

export interface WheelsShot {
  id: number;
  /** The seat that fired it, or -1 for an enemy's. */
  seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  hostile: boolean;
}

export interface WheelsState {
  tick: number;
  time: number;
  outcome: "playing" | "won" | "lost";
  camera: { x: number; y: number };
  riders: WheelsSeat[];
  props: WheelsLiveProp[];
  shots: WheelsShot[];
}

export type WheelsEvent =
  | { type: "wake"; id: number; kind: string; x: number }
  | { type: "shot"; seat: number; up: boolean }
  | { type: "enemyShot"; id: number; kind: string; x: number; y: number }
  | { type: "shotEnded"; x: number; y: number; hostile: boolean }
  | { type: "hit"; id: number; x: number; y: number }
  | { type: "destroyed"; id: number; kind: string; x: number; y: number; seat: number; points: number }
  | { type: "jump"; seat: number; x: number; y: number }
  | { type: "land"; seat: number; x: number; y: number; impact: number }
  | { type: "wreck"; seat: number; reason: string; x: number; y: number }
  | { type: "respawn"; seat: number; x: number; lives: number }
  | { type: "out"; seat: number }
  | { type: "checkpoint"; seat: number; index: number; time: number }
  | { type: "finish"; seat: number; time: number; faults: number; score: number }
  | { type: "won"; time: number }
  | { type: "lost"; time: number; reason?: string };

export interface WheelsSnapshot {
  tick: number;
  time: number;
  outcome: string;
  nextId: number;
  camera: { x: number; y: number };
  riders: WheelsSeat[];
  props: WheelsLiveProp[];
  shots: WheelsShot[];
}

export interface WheelsRide {
  readonly course: WheelsCourse;
  /** Built once from the document; never in a snapshot. */
  readonly terrain: WheelsTerrain;
  readonly vehicle: WheelsVehicle;
  readonly flavour: "patrol" | "trials";
  readonly finishX: number;
  readonly startX: number;
  readonly state: WheelsState;
  step(dt: number, inputs?: Array<WheelsInput | undefined>): WheelsState;
  propDef(live: WheelsLiveProp): WheelsProp;
  surfaceUnder(rider: WheelsRider): WheelsSurface;
  outline(rider: WheelsRider): Array<{ x: number; y: number }>;
  speedOf(rider: WheelsRider): number;
  drainEvents(): WheelsEvent[];
  snapshot(): WheelsSnapshot;
  restore(snap: WheelsSnapshot): void;
}

export function createRide(course: unknown, options?: { players?: number }): WheelsRide;

// -- document --

export function defineWheelsFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: { event?: Function } | ((name: string, data?: unknown) => unknown);
}): any;
export function newWheelsDocument(format: any, name?: string): any;

// -- replay --

export function wheelsPadActions(players: number): string[];
export function wheelsPadSticks(players: number): string[];
export function createWheelsRecorder(options?: { players?: number; meta?: object }): {
  capture(inputs: Array<WheelsInput | undefined>): void;
  readonly steps: number;
  rewindTo(tick: number): void;
  toJSON(): any;
};
export function replayWheelsRide(course: unknown, log: any, options?: { dt?: number }): WheelsRide;

// -- samples --

export function sampleLunarPatrol(): object;
export function sampleRidgeRun(): object;
export function wheelsSamples(): Array<{
  id: string;
  label: string;
  flavour: "patrol" | "trials";
  build: () => object;
}>;
