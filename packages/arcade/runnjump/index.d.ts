import type { SfxDefinition } from "../sfx/index.js";
import type { BurstDefinition } from "../burst/index.js";
// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these exist
// for the TypeScript consumers.
//
// `npm run typecheck` is what keeps them honest.

import type { DocumentFormat, ReportSink } from "../core/index.js";
import type { SpriteAsset, AnimationSet } from "../sprite/index.js";
import type { BulletPatternDefinition } from "../patterns/index.js";

import type { Stick, StickResolution } from "../core/index.js";

export const RUNNJUMP_VERSION: 4;

// -- input --

export interface PadInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  run: boolean;
  fire: boolean;
  action: boolean;
  /** Swing the satellite anticlockwise. */
  satCCW: boolean;
  /** Swing it clockwise. */
  satCW: boolean;
  /** Hold: the satellite holds station and the two above turn its aim. */
  satLock: boolean;
  /**
   * Analogue movement. Centred hands the decision back to the four booleans,
   * so a game that never sets it behaves exactly as it always did; pushed,
   * the magnitude is the speed. Must be quantized — use `core/stick`.
   */
  move?: Stick;
  /**
   * Where the weapon points, when the hero's `aimSource` is `stick`. Centred
   * means "no new instruction", not "point nowhere": an aim that was placed
   * stays placed.
   */
  aim?: Stick;
  satAim?: Stick;
  equipNext?: boolean;
  equipPrev?: boolean;
  slotNext?: boolean;
  satEquip?: boolean;
  equip1?: boolean;
  equip2?: boolean;
  equip3?: boolean;
  equip4?: boolean;
  equip5?: boolean;
  equip6?: boolean;
  equip7?: boolean;
  equip8?: boolean;

}

export const PAD_ACTIONS: readonly [
  "left", "right", "up", "down", "jump", "run", "fire", "action",
  "satCCW", "satCW", "satLock",
  "equipNext", "equipPrev", "slotNext", "satEquip", "equip1", "equip2", "equip3", "equip4", "equip5", "equip6", "equip7", "equip8",
];

/** The analogue channels, in wire order. Appended, never reordered. */
export const PAD_STICKS: readonly ["move", "aim", "satAim"];

/**
 * Where the gun points. `facing` is the body's direction and is the default,
 * so nothing written before aiming existed changes. `move` is Contra: the
 * d-pad steers the legs and the barrel together. `stick` is Abuse and Time
 * Soldiers: a second source, independent of the feet.
 */
export type AimSource = "facing" | "move" | "stick";
export const AIM_SOURCES: readonly AimSource[];
export const AIM_RESOLUTIONS: readonly StickResolution[];

/**
 * The aim as `core/fields` rows. Bind it to `game.player.weapon`, the way
 * `FEEL_FIELD_GROUPS` binds to `game.player.feel`.
 */
export const AIM_FIELD_GROUP: { title: string; fields: ParamSpec[] };

export function neutralInput(): PadInput;

// -- tiles --

export type TileShape =
  | "empty" | "solid" | "oneWay" | "slope" | "ladder"
  | "hazard" | "liquid" | "bounce" | "breakable" | "conveyor";
export type TileSurface = "normal" | "ice" | "mud";

export interface TileDef {
  shape: TileShape;
  name: string;
  surface: TileSurface;
  /** Floor height at the tile's left/right edges, px from the tile top. */
  slope: { left: number; right: number };
  conveyor: number;
  bouncePower: number;
  damage: number;
  sprite: string;
  tint: number;
}

export interface TilesetDef {
  id: string;
  name: string;
  tiles: TileDef[];
}

export const TILE_SHAPES: readonly TileShape[];
export function tileBlocks(def: TileDef): boolean;
export function normalizeTile(input: any, tileSize?: number): TileDef;
export function defaultTileset(tileSize?: number): TilesetDef;
export function normalizeTileset(input: any, tileSize?: number): TilesetDef;
export function tileSurfaceAt(def: TileDef, xInTile: number, tileSize: number): number;
export function packGrid(cells: ArrayLike<number>): number[];
export function unpackGrid(packed: ArrayLike<number>, length: number): number[];

// -- feel and the hero --

export interface FeelSettings {
  preset: string;
  walkSpeed: number; runSpeed: number; accelGround: number; accelAir: number;
  frictionGround: number; frictionAir: number; turnBoost: number;
  gravity: number; gravityWhileHolding: number; maxFall: number; fastFallScale: number;
  jumpSpeed: number; jumpCutScale: number; coyoteTime: number; jumpBuffer: number; headBumpNudge: number;
  wallSlideSpeed: number; wallJumpX: number; wallJumpY: number; wallJumpLockout: number;
  climbSpeed: number; swimGravity: number; swimMaxFall: number; swimStroke: number;
  dashSpeed: number; dashTime: number; dashCooldown: number;
  stompBounce: number; throwX: number; throwY: number;
}

export type FeelPresetName = "classic" | "floaty" | "heavy" | "precise" | "icy";
export const FEEL_PRESETS: Readonly<Record<FeelPresetName, Omit<FeelSettings, "preset">>>;
export const FEEL_RANGES: Readonly<Record<string, readonly [number, number]>>;
export const FEEL_FIELD_GROUPS: readonly { title: string; fields: ParamSpec[] }[];
export function feelFieldRanges(): Record<string, [number, number, number]>;
export function normalizeFeel(input?: any, preset?: FeelPresetName): FeelSettings;

export type HealthModel = "power" | "hits" | "oneHit";

export interface HeroAbilities {
  run: boolean;
  jumpCount: number;
  wallJump: boolean;
  wallSlide: boolean;
  duck: boolean;
  crawl: boolean;
  climb: boolean;
  swim: boolean;
  dash: boolean;
  stomp: boolean;
  shoot: boolean;
  melee: boolean;
  carry: boolean;
}

export interface SatelliteDef {
  loadout?: RunNJumpLoadout;
  patternId?: string; customEdited?: boolean; effects?: EffectAssignments;
  control?: { mode: "orbit" | "tether"; aimSource: "shared" | "independent"; speed: number };
  durability?: { hp: number; respawn: number; defenseId: string };
  enabled: boolean;
  distance: number;
  orbitSpeed: number;
  aimSpeed: number;
  autoSpin: number;
  restAngle: number;
  aimFollowsOrbit: boolean;
  autoFireRate: number;
  fireRate: number;
  projectileSpeed: number;
  projectileGravity: number;
  ttl: number;
  size: number;
  damage: number;
  touchDamage: number;
  blocks: boolean;
}

export function defaultPlayerSatellite(): SatelliteDef;
export function normalizeSatellite(input: any): SatelliteDef;
export const SATELLITE_FIELDS: readonly ParamSpec[];

export interface HeroDef {
  loadout?: RunNJumpLoadout;
  defenseId?: string;
  effects?: EffectAssignments;
  appearance?: Appearance;
  name: string;
  sprite: { assetId: string; animations: string; tint: number };
  hitbox: { w: number; h: number };
  duckHitbox: { w: number; h: number };
  abilities: HeroAbilities;
  feel: FeelSettings;
  satellite: SatelliteDef;
  health: { model: HealthModel; max: number; invulnTime: number; knockbackX: number; knockbackY: number };
  weapon: {
    mount?: RunNJumpMount;
    patternId?: string; customEdited?: boolean; effects?: EffectAssignments;
    projectileSpeed: number; projectileGravity: number; fireRate: number; ttl: number; size: number;
    meleeRange: number; meleeTime: number; meleeCooldown: number; damage: number;
    /** Default `"facing"`, which is what every game had before aiming existed. */
    aimSource: AimSource;
    /** The gate the aim passes through. Default `"eight"`. */
    aimResolution: StickResolution;
  };
}

export function defaultHero(): HeroDef;
export function normalizeHero(input: any): HeroDef;

// -- actors --

export type ActorKind = "enemy" | "object" | "pickup" | "solid" | "decoration";

export interface BehaviorEntry {
  type: string;
  [param: string]: unknown;
}

export interface ReactionEffect {
  type: string;
  [param: string]: unknown;
}

export interface Reaction {
  when: string;
  do: ReactionEffect[];
  [param: string]: unknown;
}

export interface ActorDef {
  motion?: RunNJumpMotion;
  indestructible?: boolean;
  defenseId?: string;
  effects?: EffectAssignments;
  /** An editor-owned private definition for a placed copy. */
  local?: boolean;
  id: string;
  name: string;
  kind: ActorKind;
  hitbox: { w: number; h: number };
  sprite: { assetId: string; animations: string; tint: number };
  gravity: boolean;
  solid: boolean;
  platform: boolean;
  carryable: boolean;
  projectileWhenMoving: boolean;
  hp: number;
  touchDamage: number;
  stompable: boolean;
  score: number;
  behaviors: BehaviorEntry[];
  weapon: { patternId?: string; mount?: RunNJumpMount; direction?: "player" | "facing"; visibleOnly?: boolean; [param: string]: unknown } | null;
  reactions: Reaction[];
  pickup: { effect: string; value: number; duration: number; weaponId?: string; defenseId?: string } | null;
  activation: { range: number };
  warp: { tag: string; entry: "down" | "touch" | "action" } | null;
  switchGroup: string;
}

export const REACTION_WHEN: readonly string[];
export const REACTION_DO: readonly string[];

/** `core/fields` FieldSpec-shaped parameter descriptions, per name. */
export interface ParamSpec {
  key: string;
  label: string;
  type?: "range" | "integer" | "enum" | "boolean" | "color" | "text" | "vector2" | "reference";
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  fallback?: number | string | boolean;
  options?: readonly string[];
  maxLength?: number;
  refKind?: string;
  help?: string;
}

export const REACTION_WHEN_FIELDS: Readonly<Record<string, readonly ParamSpec[]>>;
export const REACTION_DO_FIELDS: Readonly<Record<string, readonly ParamSpec[]>>;
export function normalizeBehaviors(input: any): BehaviorEntry[];
export function normalizeReactions(input: any): Reaction[];
export function normalizeActorDef(input: any): ActorDef;
export function defaultActors(): ActorDef[];
export function defaultPatterns(): (BulletPatternDefinition & { id: string })[];
export function actorPalette(): { defId: string; label: string; meta: string; category: string }[];

// -- levels and the game --

export type CameraMode = "fixed" | "roomFlip" | "followX" | "followXY" | "autoScroll";

export interface CameraDef {
  mode: CameraMode;
  viewCols: number;
  viewRows: number;
  speed: number;
  lookAhead: number;
  deadZoneW: number;
  deadZoneH: number;
}

export interface PlacedActor {
  appearance?: Appearance;
  componentId?: string;
  id: string;
  defId: string;
  x: number;
  y: number;
  dir: 1 | -1;
}

export interface LevelDef {
  id: string;
  name: string;
  cols: number;
  rows: number;
  tilesetId: string;
  /** Run-length pairs; `unpackGrid(tiles.rle, cols * rows)` for the cells. */
  tiles: { rle: number[] };
  back: { rle: number[] };
  front: { rle: number[] };
  parallax: { back: number; front: number };
  camera: CameraDef;
  spawns: { x: number; y: number }[];
  actors: PlacedActor[];
  wind: { x: number; y: number };
  timeLimit: number;
  walls: "solid" | "open";
}

export interface AttractDemo {
  levelIndex: number;
  /** A `net/input-log` document; `replayStage` plays it. */
  log: any;
}

export interface EffectAssignments {
  fireSoundId?: string;
  deathSoundId?: string;
  /** Absent inherits the game default; empty explicitly disables the effect. */
  deathExplosionId?: string;
  impactExplosionId?: string;
  sparkExplosionId?: string;
}
export interface PlatformerSound { id: string; name: string; sound: SfxDefinition }
export interface PlatformerExplosion { id: string; name: string; burst: BurstDefinition; tint: number; pixelGrid: number }
export function normalizeRunNJumpEffects(input?: unknown): EffectAssignments;
export function normalizeRunNJumpSound(input?: unknown): PlatformerSound;
export function normalizeRunNJumpExplosion(input?: unknown): PlatformerExplosion;
export interface GameDef {
  weapons?: RunNJumpWeapon[];
  defenses?: RunNJumpDefense[];
  sounds?: PlatformerSound[];
  explosions?: PlatformerExplosion[];
  effectDefaults?: EffectAssignments;
  components?: ComponentDef[];
  version: number;
  name: string;
  tileSize: number;
  rules: { lives: number };
  player: HeroDef;
  tilesets: TilesetDef[];
  actors: ActorDef[];
  assets: SpriteAsset[];
  attract: AttractDemo | null;
  patterns: (BulletPatternDefinition & { id: string })[];
  animations: (AnimationSet & { id: string })[];
  levels: LevelDef[];
}

export function normalizeCamera(input: any): CameraDef;
export function normalizeLevelDef(input: any, context?: { tileSize?: number; makeId?: () => string }): LevelDef;
export function blankLevel(name?: string, options?: object): LevelDef;
export function emptyGame(name?: string): GameDef;
export function normalizeGame(input?: any): GameDef;
export function normalizeAttract(input: any): AttractDemo | null;

// -- the collision core --

export interface CollisionField {
  tileSize: number;
  cols: number;
  rows: number;
  tiles: ArrayLike<number>;
  tileset: TilesetDef;
  walls: "solid" | "open";
  solids: any[];
}

export function tileDefAt(field: CollisionField, col: number, row: number): TileDef;
export function rectsOverlap(
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number,
): boolean;
export function collidesAt(field: CollisionField, actor: any, x: number, y: number): boolean;
export function surfaceAtPoint(
  field: CollisionField, px: number, yMin: number, yMax: number,
  options?: { oneWay?: boolean },
): number | null;
export function restingOnGround(field: CollisionField, actor: any): boolean;

/**
 * Where a body actually is, to the sub-pixel. Collide with `x`; draw with
 * this — `x` is always a whole pixel, so a body moving slower than a pixel a
 * step holds the same `x` for several steps and appears to stall.
 *
 * A remainder pushing into a solid is discarded: a grounded body accumulates
 * and loses gravity every step, and drawing that reads as a vibration.
 */
export function exactX(field: CollisionField, body: any): number;
/** The vertical half of {@link exactX}. */
export function exactY(field: CollisionField, body: any): number;
export function moveActorX(
  field: CollisionField, actor: any, amount: number,
  options?: { glue?: boolean },
): { hitWall: boolean; wallDir: number };
export function moveActorY(
  field: CollisionField, actor: any, amount: number,
  options?: { nudge?: number },
): { hitFloor: boolean; hitCeiling: boolean; ceilingCells: { col: number; row: number }[] };
export function floorProps(field: CollisionField, actor: any): {
  surface: TileSurface; conveyor: number; bounce: number; onTiles: boolean;
};
export function boxTouchesShape(
  field: CollisionField,
  box: { x: number; y: number; w: number; h: number },
  shape: TileShape,
): boolean;
export function hazardDamageIn(field: CollisionField, box: { x: number; y: number; w: number; h: number }): number;
export function moveSolidBy(field: CollisionField, solid: any, dx: number, dy: number, actors: any[]): void;

// -- the stage --

export interface StageState {
  tick: number;
  elapsed: number;
  levelIndex: number;
  timeLeft: number | null;
  score: number;
  coins: number;
  keys: number;
  lives: number;
  players: any[];
  actors: any[];
  nextId: number;
  camera: { x: number; y: number };
  checkpoint: { x: number; y: number } | null;
  switches: Record<string, boolean>;
  patternShots: any[];
  outcome: { result: string; reason: string } | null;
}

export interface Stage {
  game: GameDef;
  level: LevelDef;
  field: CollisionField;
  state: StageState;
  step(dt: number, inputs?: PadInput[]): void;
  snapshot(): any;
  restore(snap: any): void;
  drainEvents(): any[];
  emit(type: string, data?: object): void;
  defOf(defId: string): ActorDef | undefined;
  spawnActor(defId: string, x: number, y: number, dir?: 1 | -1): any | null;
  spawnSatelliteShot(player: any): void;
  morphActor(actor: any, defId: string): void;
  toggleSwitches(tag: string): void;
  endStage(result: string, reason: string): void;
  collides(actor: any): boolean;
  moveX(actor: any, amount: number, options?: { glue?: boolean }): { hitWall: boolean; wallDir: number };
  moveY(actor: any, amount: number, options?: { nudge?: number }): { hitFloor: boolean; hitCeiling: boolean; ceilingCells: { col: number; row: number }[] };
}

export function createStage(game: GameDef, options?: {
  levelIndex?: number;
  players?: number;
  lives?: number;
  score?: number;
  checkpoint?: { x: number; y: number } | null;
}): Stage;

// -- the player --

export function createPlayerState(index: number, hero: HeroDef, spawn: { x: number; y: number }): any;
export function stepPlayer(world: Stage, player: any, input: PadInput, dt: number): void;
/** Degrees folded into [0, 360). */
export function wrapDegrees(value: number): number;
/** Where the satellite sits, in world pixels — the renderer asks this too. */
export function satellitePosition(hero: HeroDef, player: any): { x: number; y: number };
export function hurtPlayer(world: Stage, player: any, damage: number, sourceX?: number): void;
export function killPlayer(world: Stage, player: any): void;

// -- behaviours and reactions --

export function registerBehavior(
  type: string,
  fn: (world: Stage, actor: any, params: any, dt: number) => void,
): void;
export function behaviorExists(type: string): boolean;
export function behaviorNames(): string[];
export function behaviorParams(type: string): readonly ParamSpec[];
/** Registered behaviours the spec table misses; the completeness test's hook. */
export function behaviorParamsCover(): string[];
export function stepBehaviors(world: Stage, actor: any, def: ActorDef, dt: number): void;
export function triggerReaction(world: Stage, actor: any, when: string, ctx?: { player?: any }): void;

// -- camera --

export function updateCamera(world: Stage, dt: number): void;

// -- campaign --

export interface Campaign {
  game: GameDef;
  state: { stageIndex: number; lives: number; score: number; result: null | "victory" | "gameover" };
  readonly stage: Stage;
  step(dt: number, inputs?: PadInput[]): StageState["outcome"];
  advance(): Stage | null;
  retry(): Stage | null;
}

export function createCampaign(game: GameDef, options?: { players?: number }): Campaign;

// -- documents --

export function defineGameFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<GameDef & { format: string; savedAt: string }>;
export function newGameDocument(format: DocumentFormat<any>, name?: string): any;

// -- replay --

export function stagePadActions(players: number): string[];
export function stagePadSticks(players: number): string[];
export function createStageRecorder(options?: { players?: number; meta?: object }): {
  capture(inputs: PadInput[]): void;
  readonly steps: number;
  /** Rewind the tape to `tick`, for a host that rewound its stage. */
  rewindTo(tick: number): number;
  toJSON(): any;
};
export function replayStage(game: GameDef, log: any, options?: { dt?: number; levelIndex?: number }): Stage;


/** Visual transforms never resize collision bodies. */
export interface Appearance {
  rotation: number; scaleX: number; scaleY: number; tint: number;
  opacity: number; glow: number; darken: number; soften: number;
  parallax: number; layer: "back" | "main" | "front"; depth: number;
}
export interface ComponentDef {
  id: string; name: string; kind: "actors" | "weapon" | "armor" | "satellite";
  definitions: ActorDef[]; placements: PlacedActor[]; hero?: HeroDef;
}
export function normalizeAppearance(input?: any): Appearance;
export function normalizeComponent(input?: any): ComponentDef;


export interface RunNJumpWeapon {
  mount?: RunNJumpMount;
  id: string; name: string; tag: string; patternId: string; customEdited: boolean;
  projectileSpeed: number; projectileGravity: number; fireRate: number; ttl: number; size: number; damage: number;
  effects: EffectAssignments;
}
export interface RunNJumpLoadout {
  capacity: number; inventory: string[];
  slots: { id: string; name: string; accepts: string; weaponId: string; mount?: RunNJumpMount }[];
  rateScale: number; damageScale: number; speedScale: number;
}
export interface RunNJumpDefense {
  id: string; name: string; type: "armor" | "forcefield"; damageMultiplier: number;
  capacity: number; rechargeDelay: number; rechargeRate: number;
}
export function normalizeRunNJumpWeapon(input?: any): RunNJumpWeapon;
export function normalizeRunNJumpLoadout(input?: any): RunNJumpLoadout;
export function normalizeRunNJumpDefense(input?: any): RunNJumpDefense;
export function runNJumpWeaponFits(weapon: RunNJumpWeapon | undefined, slot: RunNJumpLoadout["slots"][number] | undefined): boolean;
export function collectRunNJumpWeapon(world: Stage, player: any, weaponId: string, satellite?: boolean): boolean;
export function equipRunNJumpWeapon(world: Stage, player: any, inventoryIndex: number, satellite?: boolean): boolean;

export interface RunNJumpMount { x: number; y: number }
export interface RunNJumpMotion {
  pattern: "behavior" | "stationary" | "straight" | "sine" | "zigzag" | "arc" | "bezier";
  speed: number; amplitude: number; frequency: number; angle: number; curve: number; spin: number; faceTravel: number;
  points: {x:number;y:number}[];
}
export function normalizeRunNJumpMotion(input?: any): RunNJumpMotion;
export function normalizeRunNJumpMount(input?: any): RunNJumpMount | undefined;
export function runNJumpMotionPosition(motion: RunNJumpMotion, x:number, y:number, age:number): {x:number;y:number};
export function runNJumpMotionLength(motion: RunNJumpMotion): number;
export function runNJumpFacing(motion: RunNJumpMotion | undefined, age:number, vx:number, vy:number, facing?:number, rotation?:number): number;
export function runNJumpMuzzle(at:{x:number;y:number}, aim:{x:number;y:number}, mount?:RunNJumpMount): {x:number;y:number};
export function runNJumpActorAim(actor:any): {x:number;y:number};
