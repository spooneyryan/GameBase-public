import type { DocumentFormat, FieldSchema } from "../core/index.js";
import type { SfxDefinition } from "../sfx/index.js";
import type { SpriteAsset } from "../sprite/index.js";

// -- contract --

/** 2 added node ids, node-anchored placement, and the track's look. A version 1 track reads unchanged. */
export const RACING_VERSION: 2;

export const RACING_TARMAC: 0;
export const RACING_GRASS: 1;
export const RACING_DIRT: 2;
export const RACING_ICE: 3;
export const RACING_OIL: 4;
export const RACING_WATER: 5;
export const RACING_SAND: 6;
export const RACING_BOOST: 7;
export const RACING_RAMP: 8;
export const RACING_HOLE: 9;

export type RacingSurfaceCode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/**
 * What a surface does to a car. `grip` multiplies the tyres' limit, `drag`
 * is speed damping per second, `boost` px/s² along a zipper, `launch` the
 * fraction of speed along a ramp that becomes vertical speed.
 */
export interface RacingSurface {
  name: string;
  grip: number;
  drag: number;
  boost: number;
  launch: number;
  /** Entering it at speed spins the car out. */
  spin: boolean;
  /** A grounded car whose centre is over it falls. */
  hole: boolean;
}

export const RACING_SURFACES: Readonly<Record<number, RacingSurface>>;
export function racingSurface(code: number): RacingSurface;

/** One seat's frame of intent. */
export interface RacingInput {
  /** `x` is the wheel; for a `"point"` seat, the whole vector is the way to face. */
  steer: { x: number; y: number };
  /** `x`: throttle above zero, brake and then reverse below it. */
  drive: { x: number; y: number };
  /** Forward weapon: a missile, if one is held. */
  fire: boolean;
  /** Rear weapon: a bomb left on the road. */
  drop: boolean;
  /** Locks the rear axle. */
  handbrake: boolean;
  /** Back onto the route, at the price of a fall. */
  reset: boolean;
}

export const RACING_ACTIONS: readonly ["fire", "drop", "handbrake", "reset"];
export const RACING_STICKS: readonly ["steer", "drive"];
export const RACING_STEERING: readonly ["rotate", "point"];
export function neutralRacingInput(): RacingInput;

/** The world's physics, as opposed to the car's. */
export interface RacingFeel {
  preset: "stadium" | "tabletop";
  /** Physics substeps per simulation step. Fixed, never adaptive. */
  substeps: number;
  /** px/s², pulling on height only: how long a jump hangs. */
  gravity: number;
  maxSpeed: number;
  /** rad/s cap on any car's yaw. */
  maxYaw: number;
  wallBounce: number;
  wallFriction: number;
  carBounce: number;
  spinTicks: number;
  fallTicks: number;
  /** Ticks a car is a ghost after it is put back. */
  respawnGrace: number;
  turboTicks: number;
  /** Seconds of velocity the camera leads by. */
  cameraAhead: number;
  cameraEase: number;
  wrongWayTicks: number;
}

export const RACING_FEEL_PRESETS: Readonly<Record<"stadium" | "tabletop", Omit<RacingFeel, "preset">>>;
/** `[min, max]` for every number in a feel: what the normalizer clamps to. Frozen. */
export const RACING_FEEL_RANGES: Readonly<Record<Exclude<keyof RacingFeel, "preset">, readonly [number, number]>>;
/** The feel's whole numbers. */
export const RACING_FEEL_INTEGERS: readonly string[];
export function normalizeRacingFeel(input?: unknown, preset?: string): RacingFeel;

/**
 * A car. Every driver number is an acceleration or a speed: `power` px/s²
 * from a standstill fading to nothing at `topSpeed`, `braking` px/s², `grip`
 * the most sideways acceleration one axle holds on tarmac.
 */
export interface RacingCar {
  preset: "truck" | "micro";
  name: string;
  length: number;
  width: number;
  wheelbase: number;
  /** Share of the weight on the front axle, 0.1..0.9. */
  balance: number;
  mass: number;
  power: number;
  topSpeed: number;
  braking: number;
  /** Reverse as a fraction of power and top speed. */
  reverse: number;
  /** The front axle's share of the engine: 0 is rear drive. */
  drive: number;
  /** Degrees of front-wheel lock. */
  steer: number;
  /** Degrees per second the wheel turns. */
  steerRate: number;
  /** The speed at which the lock has halved. */
  steerFade: number;
  grip: number;
  rearGrip: number;
  /** How steeply the tyre's force builds with slip; it saturates at 1/cornering. */
  cornering: number;
  /** The rear's grip multiplier while the handbrake is held. */
  handbrake: number;
  /** Longitudinal weight transfer. */
  transfer: number;
  inertia: number;
  drag: number;
  bounce: number;
  /** The colour of a car drawn as a shape. The solver never reads it. */
  livery: string;
  /** A sprite to draw it with: see `RacingTrack.assets`. "" is none. */
  sprite: string;
}

export const RACING_CAR_PRESETS: Readonly<Record<"truck" | "micro", Omit<RacingCar, "preset">>>;
/** `[min, max]` for every number in a car. Frozen. */
export const RACING_CAR_RANGES: Readonly<Record<string, readonly [number, number]>>;
export function normalizeRacingCar(input?: unknown, preset?: string): RacingCar;

export type RacingEdge = "open" | "wall" | "drop";
export const RACING_EDGES: readonly ["open", "wall", "drop"];

/** One point the centreline passes through. `edge` and `surface` belong to the stretch that starts here. */
export interface RacingNode {
  /**
   * What a thing anchored to this node names, and so stable across edits:
   * letters, digits, `_` and `-`, up to 24. A missing or repeated one is
   * filled from the node's index.
   */
  id: string;
  x: number;
  y: number;
  /** The whole road, kerb to kerb. */
  width: number;
  /** The offroad strip on each side before the edge. */
  verge: number;
  edgeLeft: RacingEdge;
  edgeRight: RacingEdge;
  surface: number;
}

export function normalizeRacingNode(input?: unknown, defaults?: object): RacingNode;

/** A closed loop through `nodes`, drawn as a centripetal Catmull-Rom spline. Node 0 is the start line. */
export interface RacingRoute {
  /** Pixels between samples of the built line. */
  resolution: number;
  width: number;
  verge: number;
  edge: { left: RacingEdge; right: RacingEdge };
  surface: number;
  /** How thick a wall or a drop is, out from the verge. */
  band: number;
  nodes: RacingNode[];
}

export function normalizeRacingRoute(input?: unknown, defaultEdge?: RacingEdge): RacingRoute;

/**
 * Where a thing sits: `along` px past a node (and `offset` px right), which
 * moves only when that stretch of road does — what an editor writes; at `at`
 * a fraction of a lap, which every edit that changes the lap's length moves;
 * or at `x, y`.
 */
export type RacingPlacement =
  | { node: string; along: number; offset: number }
  | { at: number; offset: number }
  | { x: number; y: number };

export const RACING_PATCH_SHAPES: readonly ["circle", "rect"];

/** Different ground laid over the route. Later patches lie on top. */
export type RacingPatch = RacingPlacement & {
  id: string;
  shape: "circle" | "rect";
  surface: number;
  /** Degrees, from the route's direction or from east. Zippers and ramps act along it. */
  angle: number;
  radius?: number;
  length?: number;
  width?: number;
};

/** `nodeIds` are the route's, for repairing an anchor to a node that is not there. */
export function normalizeRacingPatch(input?: unknown, index?: number, nodeIds?: string[]): RacingPatch;

export const RACING_PICKUP_KINDS: readonly ["missile", "bomb", "turbo", "bonus", "upgrade"];
export const RACING_UPGRADE_STATS: readonly ["power", "topSpeed", "grip"];

export type RacingPickup = RacingPlacement & {
  id: string;
  kind: "missile" | "bomb" | "turbo" | "bonus" | "upgrade";
  /** Rounds, seconds of turbo, points, or an upgrade's fraction. */
  amount: number;
  stat: "power" | "topSpeed" | "grip";
  /** Seconds until it is back. 0 is once per race. */
  respawn: number;
  label: string;
};

export function normalizeRacingPickup(input?: unknown, index?: number, nodeIds?: string[]): RacingPickup;

/** A solid disc. Mass 0 never moves. */
export type RacingProp = RacingPlacement & {
  id: string;
  kind: string;
  radius: number;
  mass: number;
  /** How high it stands; a car in the air above it passes over. */
  tall: number;
  bounce: number;
  drag: number;
  /** A sprite to draw it with: see `RacingTrack.assets`. "" is none. */
  sprite: string;
};

export function normalizeRacingProp(input?: unknown, index?: number, nodeIds?: string[]): RacingProp;

export const RACING_DECOR_LAYERS: readonly ["under", "over"];

/** Scenery the simulation never reads: seen, never hit. */
export type RacingDecor = RacingPlacement & {
  id: string;
  kind: string;
  shape: "circle" | "rect";
  /** Degrees, from the route's direction or from east. */
  angle: number;
  /** Drawn beneath the cars or over them. */
  layer: "under" | "over";
  color: string;
  sprite: string;
  /** How high it stands, for a three-quarter view. */
  tall: number;
  radius?: number;
  length?: number;
  width?: number;
};

export function normalizeRacingDecor(input?: unknown, index?: number, nodeIds?: string[]): RacingDecor;

export const RACING_VIEWS: readonly ["overhead", "three-quarter"];

/** How a track is drawn. The simulation never reads it. */
export interface RacingLook {
  view: "overhead" | "three-quarter";
  background: string;
  /** A colour for each surface code, in code order. */
  surfaces: string[];
  wall: string;
  kerb: string;
  /** A piece of music the game resolves — a URL, or a name in its own list. "" is none. */
  music: string;
}

/** A flavour's defaults fill whatever `input` leaves out. */
export function normalizeRacingLook(input?: unknown, flavour?: string): RacingLook;

/** Every event `drainEvents` returns, plus `engine`, which a game loops and pitches by speed. */
export const RACING_SOUND_EVENTS: readonly [
  "engine", "countdown", "go", "checkpoint", "lap", "finish", "wall", "bump",
  "jump", "land", "fall", "respawn", "spin", "pickup", "fire", "drop", "hit",
  "explode", "wrongWay", "propLost", "eliminated", "point", "round", "won", "lost",
];
export type RacingSoundEvent = (typeof RACING_SOUND_EVENTS)[number];
/** The sounds a track sets; a game plays its own for the rest. */
export type RacingSounds = Partial<Record<RacingSoundEvent, SfxDefinition>>;
export function normalizeRacingSounds(input?: unknown): RacingSounds;

/** A computer driver in the field. */
export interface RacingDriver {
  name: string;
  car: RacingCar;
  skill: number;
  /** Shift of its racing line, px to the right. */
  line: number;
  aggression: number;
}

export function normalizeRacingDriver(input?: unknown, index?: number, carPreset?: string): RacingDriver;

export const RACING_MODES: readonly ["race", "elimination"];
export const RACING_POLES: readonly ["field", "players"];

export interface RacingRules {
  /** `race`: laps against the field. `elimination`: a shared view; leave it and you are out. */
  mode: "race" | "elimination";
  weapons: boolean;
  /** Which cars start at the front. */
  pole: "field" | "players";
  /** 0 races for ever. In elimination, the leader completing them ends the match. */
  laps: number;
  /** Finish at this place or better to win a `race`. */
  qualify: number;
  /** Seconds before the lights. */
  countdown: number;
  /** 0..1: how hard the field closes on the best seat. */
  catchup: number;
  /** Points to win an elimination match. */
  target: number;
  /** Seconds; 0 is no limit. */
  timeLimit: number;
  /** Px from the route beyond the road at which a car is put back; 0 never. */
  leash: number;
  /** Seconds between an elimination round ending and the restart. */
  roundDelay: number;
  /** The shared view elimination is judged against, in world pixels. */
  view: { w: number; h: number };
  /** Rounds every car starts with. */
  ammo: { missile: number; bomb: number };
}

export function normalizeRacingRules(input?: unknown, flavour?: string): RacingRules;
/** `[min, max]` for every number in the rules. Frozen. */
export const RACING_RULE_RANGES: Readonly<Record<string, readonly [number, number]>>;
/** The rules that are not whole numbers. */
export const RACING_RULE_DECIMALS: readonly string[];

export const RACING_FLAVOURS: readonly ["circuit", "tabletop"];
export const RACING_MAX_CARS: 8;

export interface RacingTrack {
  version: number;
  name: string;
  flavour: "circuit" | "tabletop";
  feel: RacingFeel;
  car: RacingCar;
  route: RacingRoute;
  /** The surface of every verge and of open ground. */
  offroad: number;
  bounds: { x: number; y: number; w: number; h: number; beyond: "wall" | "drop" } | null;
  /** Split points: fractions of a lap, or distances past a node. */
  checkpoints: RacingCheckpoint[];
  patches: RacingPatch[];
  pickups: RacingPickup[];
  props: RacingProp[];
  field: RacingDriver[];
  rules: RacingRules;
  look: RacingLook;
  decor: RacingDecor[];
  /**
   * Sprites for cars, props and decorations. A renderer resolves a `sprite`
   * here first, then among the game's own art, and draws the plain shape
   * when neither has it; a name this track does not carry is kept.
   */
  assets: SpriteAsset[];
  sounds: RacingSounds;
}

export type RacingCheckpoint = number | { node: string; along: number };

export function emptyRacingTrack(name?: string): RacingTrack;
export function normalizeRacingTrack(input?: unknown): RacingTrack;

// -- track --

export const RACING_EDGE_OPEN: 0;
export const RACING_EDGE_WALL: 1;
export const RACING_EDGE_DROP: 2;

/** A patch, resolved into the world. */
export interface RacingBuiltPatch {
  circle: boolean;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  halfLength: number;
  halfWidth: number;
  radius: number;
  surface: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * The route, built: `count` samples `ds` apart round a lap of `length`.
 * Every per-sample array is indexed by sample. Built once; never in a snapshot.
 */
export interface RacingBuiltRoute {
  count: number;
  ds: number;
  length: number;
  resolution: number;
  xs: Float64Array;
  ys: Float64Array;
  /** Unit direction of travel. Its right is (-ty, tx). */
  txs: Float64Array;
  tys: Float64Array;
  /** Signed curvature: positive bends right. */
  curve: Float64Array;
  /** Curvature smoothed over about a car's length. */
  bend: Float64Array;
  /** Half the road's width. */
  half: Float64Array;
  verge: Float64Array;
  /** RACING_EDGE_* codes. */
  edgeLeft: Uint8Array;
  edgeRight: Uint8Array;
  surface: Uint8Array;
  /** Which node's stretch each sample belongs to. */
  node: Uint16Array;
  /** Every node's id, in route order. */
  nodeIds: string[];
  /** Every node's distance round the lap, px from the line. */
  nodeS: Float64Array;
  band: number;
  /** How far from the centreline the route's ground reaches. */
  reach: number;
  offroad: number;
  /** Pairs of coordinates, for drawing: the kerbs, and the outer edge of each verge. */
  edges: { roadLeft: Float64Array; roadRight: Float64Array; outerLeft: Float64Array; outerRight: Float64Array };
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  bounds: { x0: number; y0: number; x1: number; y1: number; beyond: "wall" | "drop" };
  patches: RacingBuiltPatch[];
  pickups: Array<{ x: number; y: number }>;
  props: Array<{ x: number; y: number }>;
  /** Where each decoration sits and the unit direction it faces, for a renderer. */
  decor: Array<{ x: number; y: number; dirX: number; dirY: number }>;
  /** Split distances, px from the line, sorted. */
  checkpoints: number[];
  /** The racing line: an offset to the right of the centreline. */
  line: Float64Array;
  /** For each sample, the nearest sample at or behind it a car may be put back at. */
  safe: Int32Array;
  progressWindow: number;
  grid: unknown;
}

export function buildRacingTrack(spec: RacingTrack): RacingBuiltRoute;
export function racingPointAt(route: RacingBuiltRoute, s: number, offset?: number): {
  x: number; y: number; tx: number; ty: number; half: number; index: number;
};
export function racingNearest(route: RacingBuiltRoute, x: number, y: number): {
  segment: number; t: number; x: number; y: number; s: number; distance: number; lateral: number;
} | null;
export function racingProgress(route: RacingBuiltRoute, x: number, y: number, cursor: number): {
  segment: number; t: number; s: number; distance: number; lateral: number;
};
export function racingSurfaceAt(route: RacingBuiltRoute, x: number, y: number): number;
export function racingGroundAt(route: RacingBuiltRoute, x: number, y: number): RacingSurface & {
  surface: number; dirX: number; dirY: number;
};
export function racingWallContact(route: RacingBuiltRoute, x: number, y: number, radius: number): {
  nx: number; ny: number; depth: number;
} | null;

// -- car --

/** A car's numbers in the solver's units: radians, axle positions, the capsule. */
export interface RacingTune {
  name: string;
  mass: number;
  inertia: number;
  front: number;
  rear: number;
  balance: number;
  halfTrack: number;
  length: number;
  width: number;
  /** The capsule's disc radius. */
  radius: number;
  /** Its discs sit this far ahead of and behind the centre. */
  reach: number;
  power: number;
  topSpeed: number;
  braking: number;
  reverse: number;
  driveFront: number;
  steer: number;
  steerRate: number;
  steerFade: number;
  grip: number;
  rearGrip: number;
  stiffness: number;
  handbrake: number;
  transfer: number;
  drag: number;
  bounce: number;
}

/** A car's physics state: plain data. */
export interface RacingCarState {
  x: number;
  y: number;
  /** Radians, clockwise from east. */
  heading: number;
  vx: number;
  vy: number;
  /** Yaw rate, rad/s; positive turns right. */
  w: number;
  /** Height and vertical speed: in the air when above zero. */
  z: number;
  vz: number;
  /** Current front-wheel lock, radians. */
  steer: number;
  spinTicks: number;
  spinDir: number;
  upgrade: { power: number; topSpeed: number; grip: number };
  /** Surface codes under the wheels at the last substep: FL, FR, RL, RR. */
  ground: number[];
}

export interface RacingControl {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  /** Engine multiplier: turbo, catch-up. */
  pace: number;
}

export function racingTune(car: RacingCar): RacingTune;
export function createRacingCar(x?: number, y?: number, heading?: number): RacingCarState;
export function seatRacingCar(car: RacingCarState, x: number, y: number, heading: number): RacingCarState;
export function racingCarDiscs(car: RacingCarState, tune: RacingTune): Array<{ x: number; y: number; radius: number }>;
export function racingCarCorners(car: RacingCarState, tune: RacingTune): Array<{ x: number; y: number }>;
export function stepRacingCar(
  car: RacingCarState, tune: RacingTune, route: RacingBuiltRoute, feel: RacingFeel,
  control: RacingControl, h: number,
): { wall: number; launched: number; landed: number };
/** The slowest a car can meet a ramp, px/s, and still be launched by it. */
export const RACING_LAUNCH_FLOOR: number;

// -- driver --

export const RACING_STUCK_TICKS: number;
export function racingPace(route: RacingBuiltRoute, tune: RacingTune, skill?: number): Float64Array;
export function racingDriverInput(race: RacingRace, index: number): RacingInput;

// -- world --

export interface RacingEntrant {
  /** The seat driving it, or -1 for the field. */
  seat: number;
  /** Its index in the track's field, or -1 for a seat. */
  cpu: number;
  name: string;
  car: RacingCar;
  steering: "rotate" | "point";
  skill: number;
  line: number;
  aggression: number;
}

/** A car in a race: its physics, and the race's bookkeeping. */
export interface RacingRacer extends RacingCarState {
  index: number;
  seat: number;
  cpu: number;
  /** Distance round the lap, px, and the sample it is near. */
  along: number;
  cursor: number;
  /** Race distance from the start line, px. Negative on the grid. */
  distance: number;
  /** Px right of the centreline. */
  lateral: number;
  /** Laps completed. */
  lap: number;
  /** The next checkpoint of this lap. */
  checkpoint: number;
  lapStart: number;
  lastLap: number;
  bestLap: number;
  finished: boolean;
  finishTime: number;
  /** Finishing order, 1-based; 0 until finished. */
  place: number;
  /** Race position, 1-based. */
  position: number;
  ammo: { missile: number; bomb: number };
  score: number;
  points: number;
  /** Knocked out of this elimination round. */
  out: boolean;
  falling: number;
  grace: number;
  turbo: number;
  wrongWay: number;
  stuck: number;
  fireHeld: boolean;
  dropHeld: boolean;
  resetHeld: boolean;
}

export interface RacingMissile {
  id: number;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export interface RacingBomb {
  id: number;
  owner: number;
  x: number;
  y: number;
  life: number;
  /** Seconds until it is live. */
  arm: number;
}

export interface RacingState {
  tick: number;
  time: number;
  phase: "countdown" | "racing" | "round";
  /** Seconds left before the lights. */
  countdown: number;
  announced: number;
  /** `time` when the lights went. */
  raceStart: number;
  roundTimer: number;
  round: number;
  leader: number;
  outcome: "playing" | "won" | "lost";
  /** The winning car's index, once decided. */
  winner: number;
  finishers: number;
  camera: { x: number; y: number };
  cars: RacingRacer[];
  pickups: Array<{ active: boolean; respawnAt: number }>;
  props: Array<{ x: number; y: number; vx: number; vy: number; alive: boolean }>;
  shots: RacingMissile[];
  mines: RacingBomb[];
}

type RacingCarTag = { index: number; seat: number };

export type RacingEvent =
  | { type: "countdown"; count: number }
  | { type: "go"; round: number }
  | (RacingCarTag & { type: "checkpoint"; checkpoint: number; time: number })
  | (RacingCarTag & { type: "lap"; lap: number; time: number })
  | (RacingCarTag & { type: "finish"; place: number; time: number })
  | (RacingCarTag & { type: "wall"; impact: number; x: number; y: number })
  | { type: "bump"; a: number; b: number; impact: number; x: number; y: number }
  | (RacingCarTag & { type: "jump"; speed: number })
  | (RacingCarTag & { type: "land"; impact: number })
  | (RacingCarTag & { type: "fall"; reason: "hole" | "reset" | "leash"; x: number; y: number })
  | (RacingCarTag & { type: "respawn"; x: number; y: number })
  | (RacingCarTag & { type: "spin"; reason: "oil" | "missile" | "bomb" })
  | (RacingCarTag & { type: "pickup"; kind: RacingPickup["kind"]; pickup: number; id: string; x: number; y: number })
  | (RacingCarTag & { type: "fire"; weapon: "missile"; id: number })
  | (RacingCarTag & { type: "drop"; weapon: "bomb"; id: number })
  | (RacingCarTag & { type: "hit"; by: number; weapon: "missile" | "bomb"; x: number; y: number })
  | { type: "explode"; weapon: "missile" | "bomb"; id: number; x: number; y: number }
  | (RacingCarTag & { type: "wrongWay" })
  | { type: "propLost"; prop: number; x: number; y: number }
  | (RacingCarTag & { type: "eliminated"; round: number })
  | (RacingCarTag & { type: "point"; points: number; round: number })
  | { type: "round"; round: number; leader: number }
  | { type: "won" | "lost"; time: number; winner: number; reason: "finish" | "time" | "points" | "laps" };

export type RacingSnapshot = Omit<RacingState, "cars"> & { nextId: number; cars: RacingRacer[] };

export interface RacingResult {
  index: number;
  seat: number;
  cpu: number;
  name: string;
  position: number;
  place: number;
  finished: boolean;
  time: number;
  laps: number;
  bestLap: number;
  points: number;
  score: number;
}

export interface RacingRace {
  /** The normalized track document. */
  readonly track: RacingTrack;
  /** The route, built once from it. */
  readonly route: RacingBuiltRoute;
  /** The rules in force: the track's, with the options' overrides. */
  readonly rules: RacingRules;
  readonly flavour: "circuit" | "tabletop";
  /** Who is in each car, in `state.cars` order: seats first, then the field. */
  readonly entrants: RacingEntrant[];
  readonly state: RacingState;
  step(dt: number, inputs?: Array<RacingInput | undefined>): RacingState;
  tuneOf(index: number): RacingTune;
  paceOf(index: number): Float64Array;
  catchupOf(index: number): number;
  corners(car: RacingRacer): Array<{ x: number; y: number }>;
  surfaceUnder(car: RacingRacer): RacingSurface;
  speedOf(car: RacingCarState): number;
  results(): RacingResult[];
  drainEvents(): RacingEvent[];
  snapshot(): RacingSnapshot;
  restore(snap: RacingSnapshot): void;
}

export interface RacingOptions {
  /** Seats, 0..4. Zero races the field alone. */
  players?: number;
  /** How many of the track's field to enter; all of them by default. */
  cpu?: number;
  /** Overrides for the track's rules. */
  rules?: Partial<Omit<RacingRules, "view" | "ammo">> & {
    view?: Partial<RacingRules["view"]>;
    ammo?: Partial<RacingRules["ammo"]>;
  };
  /** `"rotate"` or `"point"`, for every seat or per seat. */
  steering?: "rotate" | "point" | Array<"rotate" | "point">;
  /** Per-seat cars, overriding the track's. */
  cars?: unknown[];
  /**
   * A practice run — "drive from here". The first seat starts `along` px past
   * the line and `offset` px right (kept on the road or its verge), facing the
   * way the lap goes, moving at `speed` px/s; everyone else lines up behind it
   * in single file, whatever `rules.pole` says. No lights unless
   * `rules.countdown` is given, and the lap clock starts when a car first
   * crosses the line, so every lap reported is a whole one. Recorded with the
   * race's options, so a practice run replays.
   */
  start?: { along?: number; offset?: number; speed?: number };
}

export function createRace(track: unknown, options?: RacingOptions): RacingRace;

// -- fields: a track's property panels, as data --
//
// Each in the `core/fields` shape, paths relative to the object its panel
// edits. Every value a track keeps has a row, and every value a row can
// produce survives a save; a test holds both.

/** The track: name, flavour, offroad, the defaults new nodes take, the world's edge. */
export const RACING_TRACK_FIELDS: FieldSchema;
/** A route node, and the stretch that starts at it. */
export const RACING_NODE_FIELDS: FieldSchema;
export const RACING_PATCH_FIELDS: FieldSchema;
export const RACING_PICKUP_FIELDS: FieldSchema;
export const RACING_PROP_FIELDS: FieldSchema;
export const RACING_DECOR_FIELDS: FieldSchema;
export const RACING_FEEL_FIELDS: FieldSchema;
/** A car: the track's, or a driver's `car`. */
export const RACING_CAR_FIELDS: FieldSchema;
/** A computer driver's character. */
export const RACING_DRIVER_FIELDS: FieldSchema;
export const RACING_RULE_FIELDS: FieldSchema;
export const RACING_LOOK_FIELDS: FieldSchema;

// -- authoring: the editor's half, headless --

/** Fewest nodes a route may have. */
export const RACING_MIN_NODES: 3;

/** A thing's place as an editor writes it: `along` px past a node, `offset` px right. */
export interface RacingAnchor {
  node: string;
  along: number;
  offset: number;
}

/** Every lap-fraction placement anchored to the node before it, at the same place on the ground. */
export function anchorRacingTrack(track: unknown): RacingTrack;
/**
 * A world point as a place on the route — exact, so `racingPlacementPoint`
 * of it is the point again. Null beyond the route's reach.
 */
export function racingAnchorAt(route: RacingBuiltRoute, x: number, y: number):
  (RacingAnchor & { s: number; lateral: number }) | null;
/** Where any placement is in the world, and the way the route runs there. */
export function racingPlacementPoint(route: RacingBuiltRoute, placement: unknown): { x: number; y: number; tx: number; ty: number };

/*
 * Route edits. Each takes a track and returns a new, normalized, anchored
 * one — nothing is mutated — and keeps every placed thing where it is on
 * the ground, except what lies on a stretch the edit reshapes.
 */
/** Split the stretch at `s` px round the lap with a node on the curve. */
export function insertRacingNode(track: unknown, s: number): { track: RacingTrack; index: number };
/** A node after node `after`, out at (x, y). */
export function addRacingNode(track: unknown, after: number, x: number, y: number): { track: RacingTrack; index: number };
export function moveRacingNode(track: unknown, index: number, x: number, y: number): RacingTrack;
/** Never below `RACING_MIN_NODES`. What was anchored to it moves to the node before. */
export function removeRacingNode(track: unknown, index: number): RacingTrack;
/** Node `index` becomes the start line; the loop, and everything on it, stays. */
export function setRacingStart(track: unknown, index: number): RacingTrack;
/** The lap the other way round, start line kept, walls swapped side for side. */
export function reverseRacingRoute(track: unknown): RacingTrack;

/** How far a car's centre flies off a ramp met at `speed`: the rig's own flight. */
export function racingJumpDistance(feel: RacingFeel, tune: RacingTune, speed: number): number;
/** The slowest launch that flies `distance` px, or null if none can. */
export function racingJumpSpeed(feel: RacingFeel, tune: RacingTune, distance: number): number | null;
/** The speed a car can carry at every sample, driven on the racing line, px/s. */
export function racingSpeedProfile(route: RacingBuiltRoute, tune: RacingTune, skill?: number): Float64Array;

export interface RacingJump {
  /** Where the ramp begins on the racing line. */
  x: number;
  y: number;
  s: number;
  /** How long the ramp is along the line. */
  ramp: number;
  /** Whether there is a hole to clear after it. */
  hole: boolean;
  /** The flight that clears the hole, px: from the car's centre at launch to the hole's far edge. */
  gap: number;
  /** The launch speed that clears it; null for no hole, or for a gap nothing clears. */
  needs: number | null;
  /** The speed the car can carry onto the ramp. */
  reaches: number;
  clears: boolean;
}

export function racingJumps(track: unknown, options?: { car?: unknown }): RacingJump[];

export interface RacingTrackNumbers {
  length: number;
  nodes: number;
  /** The reference driver's lap, estimated from the speed profile: within 3% round both samples. */
  lapTime: number;
  tightest: { x: number; y: number; s: number; radius: number; speed: number };
  jumps: RacingJump[];
}

export function racingTrackNumbers(track: unknown, options?: { car?: unknown; skill?: number }): RacingTrackNumbers;

export type RacingProblemCode =
  | "fold" | "crowded" | "off-table" | "no-ramp" | "short-jump"
  | "pickup-unreachable" | "pickup-hole" | "patch-unreachable" | "grid"
  | "fall" | "stuck" | "wall" | "unfinished";

/** Something wrong with a track, and where. `list` and `index` name the thing at fault, when one is. */
export interface RacingProblem {
  code: RacingProblemCode;
  severity: "error" | "warning";
  message: string;
  x: number;
  y: number;
  list?: "nodes" | "patches" | "pickups" | "props";
  index?: number;
  /** How many times a driven check saw it here. */
  count?: number;
}

/** What can be seen wrong without driving. */
export function racingTrackChecks(track: unknown): RacingProblem[];
/**
 * Check track: the whole field raced headless for `laps` laps, weapons off,
 * every fall, wedge and hard wall hit marked and counted by place — then the
 * static checks.
 */
export function checkRacingTrack(track: unknown, options?: { laps?: number; seconds?: number }): {
  finished: boolean;
  /** The reference car's lap times. */
  laps: number[];
  time: number;
  problems: RacingProblem[];
};

// -- document --

/** A track as a file holds it: the track inside the document envelope. */
export type RacingDocument = RacingTrack & { format: string; savedAt: string };

export function defineRacingFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: { event?: Function } | ((name: string, data?: unknown) => unknown);
}): DocumentFormat<RacingDocument>;
export function newRacingDocument(format: DocumentFormat<RacingDocument>, name?: string): RacingDocument;

// -- replay --

export function racingPadActions(players: number): string[];
export function racingPadSticks(players: number): string[];
export function createRacingRecorder(options?: { players?: number; race?: RacingOptions; meta?: object }): {
  capture(inputs: Array<RacingInput | undefined>): void;
  readonly steps: number;
  rewindTo(tick: number): void;
  toJSON(): any;
};
export function replayRacingRace(track: unknown, log: any, options?: { dt?: number }): RacingRace;

// -- samples --

export function sampleStadiumCircuit(): object;
export function sampleBreakfastTable(): object;
export function racingSamples(): Array<{
  id: string;
  label: string;
  flavour: "circuit" | "tabletop";
  build: () => object;
}>;
