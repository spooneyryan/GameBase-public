// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these exist
// for the TypeScript consumers.
//
// `npm run typecheck` is what keeps them honest. A declaration that drifts is
// worse than none: an editor confidently autocompletes a signature nobody
// implemented.

import type { DocumentFormat, ReportSink } from "../core/index.js";
import type { SpriteAsset } from "../sprite/index.js";
import type { BulletPatternDefinition, BulletPatternRuntime, PatternProjectile } from "../patterns/index.js";
import type { BurstDefinition } from "../burst/index.js";
import type { SfxDefinition } from "../sfx/index.js";

// The bullet-pattern engine and its document moved to `../patterns` on
// 2026-08-22; this re-export keeps `@ccllc/arcade/shmup`'s surface intact.
export * from "../patterns/index.js";

// The sprite types and documents moved to `../sprite` on 2026-08-22; these
// re-exports keep `@ccllc/arcade/shmup`'s surface exactly what it was.
export type {
  AssetPoint,
  ImageSpriteAsset,
  RasterSpriteAsset,
  SpriteAsset,
  SpriteDocument,
  SpriteLibraryDocument,
  VectorShape,
  VectorSpriteAsset,
} from "../sprite/index.js";
export {
  SPRITE_VERSION,
  defineSpriteFormat,
  defineSpriteLibraryFormat,
  normalizeAssets,
} from "../sprite/index.js";

export const VIEW_W: 1280;
export const VIEW_H: 640;
/** The built-in hull's radius, and the basis for a ship with no sprite of
 *  its own. Prefer {@link playerRadius}, which accounts for both. */
export const PLAYER_R: 20;

/**
 * How wide the player's ship actually is: its sprite's own dimensions times
 * {@link PlayerSettings.scale}, or `2 * PLAYER_R * scale` for a built-in hull
 * that has no pixels.
 *
 * The world uses this for collision, so the ship you see is the ship you hit.
 */
export function playerExtent(player: PlayerSettings, assets?: SpriteAsset[]): number;
/** Half {@link playerExtent}. */
export function playerRadius(player: PlayerSettings, assets?: SpriteAsset[]): number;

/** What is doing the striking, for {@link itemHitRadius}. */
export type HitStriker = "bullet" | "ship" | "satellite";

/** How wide the satellite is struck, in units. Its sprite is drawn larger. */
export const SATELLITE_HIT_RADIUS: number;

/** Units a second the camera advances in the scrolling modes. */
export const SCROLL_SPEED: number;

/**
 * A screen-blocker: the scroll stops at `x - along * station / 100` and does
 * not start again until the body is destroyed, so victory is gated on the kill
 * rather than on arriving.
 *
 * `station` is a percentage of the view's own along span from the near edge --
 * the unit the ship's flight limits use -- bounded to 25..90 so it can neither
 * park off the screen nor on top of the player. Only `enemy` and `terrain` may
 * carry one: nothing else in the world ever dies, so a decoration given one
 * would stop the run for good. An `indestructible` body may not either, for
 * the same reason -- the blocker is dropped and the indestructibility kept.
 *
 * The body is pinned where it was placed, ALONG the axis as well as across it,
 * so whatever its movement pattern it bobs on the spot rather than drifting out
 * of the window the camera is holding. Ignored in the arena, whose camera is a
 * wave clock. A blocker the parked camera could never bring on screen is
 * ignored too: it could never be shot.
 */
export interface Blocker {
  station: number;
}

/**
 * How wide a thing is struck, in units, for a given striker -- the radius of
 * the circle the world tests against. An enemy is a wider target to a bullet
 * than to the ship's nose, and wider to the nose than to the satellite. A
 * striker that cannot hit this kind of thing gets 0: nothing collides with a
 * decoration, and only the ship collects a pickup.
 */
export function itemHitRadius(item: LevelItem, against?: HitStriker): number;
export const LEVEL_VERSION: 4;

export function clamp(value: number, min: number, max: number): number;

// -- contract --

export type ItemType = "enemy" | "terrain" | "group" | "powerup" | "upgrade" | "decoration";
/**
 * How a thing flies. Every one is a closed form in age -- position is derived
 * from the clock, never integrated -- so a rewind is a subtraction.
 *
 * straight    a line                     lane        steps between two lanes and holds
 * sine        a smooth wave              figureEight a lemniscate across the path
 * zigzag      a triangular wave          arcWeave    an arc and a wave at once
 * arc         a constant turn            surge       speed pulses, swimming
 * bezier      an authored curve          charge      accelerates along its path
 * stationary  holds its ground           dart        lunges, freezes, lunges
 *                                        plunge      falls, accelerating downward
 */
export type MovePattern = "straight" | "sine" | "zigzag" | "arc" | "bezier" | "stationary" | "lane" | "figureEight" | "arcWeave" | "surge" | "charge" | "dart" | "plunge";

/** One control point of a bezier path: an offset from the object, in the angle-0 frame. */
export interface BezierPoint {
  x: number;
  y: number;
}
/** The S-curve a fresh bezier starts as. */
export function defaultBezierPoints(): [BezierPoint, BezierPoint, BezierPoint];
/** Every way a thing can fly. */
export const MOVE_PATTERNS: readonly MovePattern[];
/**
 * The shapes a formation can take. `vee` is also where an unrecognised value
 * lands, which is what every level saved before these were validated relied on.
 *
 * line     a rank across the level        column   single file along it
 * vee      a hollow arrowhead             wedge    a filled delta
 * ring     an outline circle              cluster  a filled disc
 * block    a phalanx, rows by ranks       ladder   two rails with a lane between
 * crescent a bow with its wings forward
 */
export type GroupPattern = "line" | "vee" | "ring" | "column" | "block" | "wedge" | "ladder" | "crescent" | "cluster";

export const GROUP_PATTERNS: GroupPattern[];
export type GunType = "pulse" | "spread" | "rapid";
export type ArmorType = "none" | "standard" | "heavy" | "ablative" | "forcefield";
export type SatelliteMode = "orbit" | "tether" | "aim";
export type DecorationLayer = "background" | "foreground";
export type ComponentKind = ItemType | "weapon" | "armor" | "satellite" | "pattern" | "explosion" | "sound";

/**
 * The built-in object types. A union rather than `string` because an editor
 * builds its tool state out of these, and a typo in a palette key is otherwise
 * only found by clicking the button.
 */
export type PaletteKey =
  | "scout" | "brute" | "gunship" | "raider" | "wraith" | "carrier"
  | "asteroid"
  | "lineGroup" | "veeGroup" | "ringGroup"
  | "overdrive" | "powerCore"
  | "spreadUpgrade" | "reactorUpgrade"
  | "planet" | "nebula" | "wreck" | "comet";

export interface Point { x: number; y: number }

export interface Movement {
  pattern: MovePattern;
  /** Pixels per second along the path. */
  speed: number;
  amplitude: number;
  /** Cycles per second. */
  frequency: number;
  /**
   * Degrees the path is turned from leftward flight; positive is toward the
   * top of the screen. Absent is 0, which is every level saved before this.
   */
  angle?: number;
  /** Plunge only: how hard it falls, in units per second per second. Absent is 240. */
  gravity?: number;
  /**
   * Seconds it waits where it was placed before flying its path at all.
   *
   * Timed from the moment the player can SEE it, not from its spawn: an entity
   * wakes well past the right edge, and a wait counted from there is spent off
   * screen. A formation is sighted as one body, on its anchor.
   */
  stall?: number;
  /**
   * How far the path turns toward the player's row when the wait ends: 0 flies
   * the authored angle, 1 goes straight at where they were standing.
   *
   * Resolved ONCE by the world at the instant of release, from the formation's
   * anchor, and never again -- so a wave dives on one heading rather than
   * arriving bent, and the path stays a closed form in age given that constant.
   * An editor cannot know it: there is no player in an editor.
   */
  lock?: number;
  /** Arc and arcWeave: degrees per second the heading turns, same sign. Absent is 0. */
  curve?: number;
  /**
   * Bezier only: P1, P2 and the end point P3, as offsets from the object with
   * P0 at the object itself, before PATH ANGLE turns them. Flown by distance,
   * so speed is constant along the curve; past the end the flight continues
   * along the end tangent.
   */
  points?: [BezierPoint, BezierPoint, BezierPoint];
  /**
   * Degrees per second the sprite turns on itself as it flies, on top of its
   * authored rotation. Absent is 0: still, as every level before this.
   */
  spin?: number;
}

/**
 * How far a path runs before it is a straight line: a bezier's measured
 * length, Infinity for every other pattern. For sizing a preview.
 */
export function movementPathLength(movement: Movement): number;

/**
 * Where a scroll-mode entity is after `age` seconds, from its origin -- the
 * world's own placement, exported so an editor draws the path play will fly.
 * Closed form in `age`, so negative ages extrapolate backward. `holds` keeps
 * the entity at its origin along the path and only wobbles (terrain).
 *
 * `pinAlong` is the stricter pin a {@link Blocker} needs: `holds` stops the
 * travel but keeps the part of the wobble that runs ALONG the axis, and a
 * turned path, an arc's curve or a figure eight's fore-and-aft term all put
 * some of it there. This returns the origin's along coordinate outright, which
 * is the line the camera parks at.
 */
export function movementPosition(movement: Movement, originX: number, originY: number, age: number, options?: { holds?: boolean; phase?: number; pinAlong?: boolean }): { x: number; y: number };

/**
 * The wobble across the path, for the patterns whose shape is a wobble
 * ("sine", "surge", "arcWeave", "figureEight", "zigzag", "lane"); 0 for every
 * other pattern. `cycle` is in radians: age times frequency times 2 pi, plus
 * the phase. The arena's integrating code path asks this same function, so a
 * second path that has to agree with {@link movementPosition} about what a
 * wobble looks like should too.
 */
export function crossWobble(pattern: string, cycle: number, amplitude: number): number;

/**
 * Where a weapon sits on its ship: an offset from the centre in the ship's own
 * frame -- `x` forward, the way it faces and fires; `y` across, positive toward
 * the bottom of the screen for an unrotated ship. The sprite's rotation turns
 * it. Absent is the nose, where every weapon fired from before there was a
 * choice.
 */
export interface WeaponMount {
  x: number;
  y: number;
}

export interface Weapon {
  enabled: boolean;
  /** Where on the ship it fires from. See {@link WeaponMount}. */
  mount?: WeaponMount;
  projectile: string;
  shotsPerSecond: number;
  /** Extra seconds between bursts, on top of the firing rate. */
  cooldown: number;
  projectileSpeed: number;
  power: number;
  projectileMovement: "straight" | "sine";
  /** A bullet pattern. When set, it replaces the rate/spread fire model. */
  pattern?: BulletPatternDefinition;
}

/** A weapon that can be equipped: a Weapon plus how it is carried and drawn. */
export interface ComponentWeapon extends Weapon {
  tag: string;
  gun: GunType;
  spread: number;
  color: string;
}

export interface ArmorSettings {
  type: ArmorType;
  /** Damage units for a force field, hull pips for everything else. */
  capacity: number;
  damageMultiplier: number;
  rechargeDelay: number;
  rechargeRate: number;
}

export interface GroupSettings {
  count: number;
  pattern: GroupPattern;
  spacing: number;
  /**
   * Seconds between one member leaving and the next. With a `stall`, this is
   * the peeling escort: the formation holds together in view, then goes one at
   * a time from the front of the flight outward. Absent, they leave as one.
   */
  peel?: number;
}

export interface WeaponSlot {
  id: string;
  name: string;
  /** A weapon's `tag`, or "any". */
  accepts: string;
  weaponId: string;
  /** Where this slot's gun sits on the ship. Absent is the nose, fanned nine units apart across. */
  mount?: WeaponMount;
}

export interface SatelliteSettings {
  enabled: boolean;
  mode: SatelliteMode;
  range: number;
  speed: number;
  weaponId: string;
  armor: ArmorSettings;
}

/**
 * Where the ship may fly: how far in from each edge of the screen it must
 * stay, as a percentage of the view's width (`left`, `right`) or height
 * (`top`, `bottom`), measured from that edge. In the sector's own frame; a
 * vertical level turns them with it. The arena has no nose, so it ignores
 * `right` and mirrors `left`. `left`, `top` and `bottom` run 0 to 45 and
 * `right` 0 to 80; a level from before this box had `forwardLimit`, which
 * normalizes to `right` as 100 minus it.
 */
export interface FlightLimits {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PlayerSettings {
  sprite: string;
  tint: number;
  xSpeed: number;
  ySpeed: number;
  /** Where the ship may fly. See {@link FlightLimits}. */
  limits: FlightLimits;
  shotSpeed: number;
  shotPower: number;
  /**
   * How large the ship is, as a multiple of its sprite's own size.
   *
   * One number rather than the size/scaleX/scaleY it replaces, which said
   * overlapping things — the sprite's dimensions ARE the ship's size, and
   * this scales them. A level authored against the old three is migrated on
   * normalize and keeps the ship it had.
   *
   * Collision follows: see {@link playerExtent}.
   */
  scale: number;
  /** The halo the ship is drawn with. Absent means the renderer's default. */
  glow?: SpriteGlow;
  gun: GunType;
  weaponSlots: WeaponSlot[];
  inventoryLimit: number;
  inventory: string[];
  armor: ArmorSettings;
  satellite: SatelliteSettings;
}

export interface PickupSettings {
  /** Seconds. Zero for an upgrade, which is permanent. */
  duration: number;
  xSpeedBoost: number;
  ySpeedBoost: number;
  shotSpeedBoost: number;
  shotPowerBoost: number;
  gun: GunType | "none";
}

export interface DecorationSettings {
  layer: DecorationLayer;
  opacity: number;
  parallax: number;
}

export interface LevelItem {
  id: string;
  componentId?: string;
  type: ItemType;
  name: string;
  x: number;
  y: number;
  sprite: string;
  size: number;
  scale: number;
  rotation: number;
  tint: number;
  hitPoints: number;
  armor?: ArmorSettings;
  movement: Movement;
  weapon: Weapon;
  group?: GroupSettings;
  pickup?: PickupSettings;
  decoration?: DecorationSettings;
  /** What this does when things happen to it. See {@link ItemEffects}. */
  fx?: ItemEffects;
  /** The halo it is drawn with. Absent means the renderer's default. */
  glow?: SpriteGlow;
  /** How far back in the scene it sits. See {@link SpriteDepth}. */
  depth?: SpriteDepth;
  /** How far it turns to face the way it flies. See {@link SpriteHeading}. */
  heading?: SpriteHeading;
  /**
   * Takes no damage and is never destroyed. Shots spark and stop on it, and
   * flying into it sparks too: the striker pays the ram it always paid and the
   * body is still there. Absent is destructible.
   */
  indestructible?: boolean;
  /** The scroll waits for this body. See {@link Blocker}. Absent waits for nothing. */
  blocker?: Blocker;
  /** The shape it is struck within. Absent is the circle it has always been. See {@link Hitbox}. */
  hitbox?: Hitbox;
}

/** One shape of a {@link Hitbox}, in sprite units: 1 is the item's size, x right, y down, from the sprite's centre. */
export type HitShape =
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "polygon"; points: Array<{ x: number; y: number }> };

/**
 * The shape a thing is struck within, when a circle is not enough: one or
 * more circles and polygons in the sprite's own frame -- the sprite as drawn
 * at rotation 0, spin 0 and lean 0, x right, y down, with 1 unit equal to the
 * item's `size`. SIZE and SCALE therefore keep the hitbox on the art, and the
 * world turns it by the same facing the renderer draws. Any mirroring a
 * renderer applies to the art at rotation 0 is part of the frame.
 *
 * `reach` is how far any shape extends from the centre, in sprite units; the
 * normalizer recomputes it, so build a hitbox through {@link normalizeHitbox}.
 */
export interface Hitbox {
  shapes: HitShape[];
  reach: number;
}

/**
 * An alpha mask a hitbox can be read off: `width` by `height` alpha values,
 * 0 to 255, row-major. The sprite's centre sits at (`centerX`, `centerY`)
 * pixels and `extent` pixels make one sprite unit; a renderer that draws the
 * sprite with half-extent E into a 2E square leaves all three at their
 * defaults. Pixels at or above `threshold` (default 128) are solid.
 */
export interface HitMask {
  width: number;
  height: number;
  alpha: ArrayLike<number>;
  threshold?: number;
  extent?: number;
  centerX?: number;
  centerY?: number;
}

export interface HitboxFromMaskOptions {
  /** "outline" (default) traces each solid patch as a polygon; "circles" covers the art with discs that stay inside it. */
  mode?: "outline" | "circles";
  /** Outline: simplification tolerance in sprite units, never finer than a pixel and a half. Default 0.03. */
  tolerance?: number;
  /** Outline: most points per polygon; the tolerance rises until it fits. Default 32. */
  maxPoints?: number;
  /** Outline: patches smaller than this share of the solid pixels are specks and dropped -- never the largest. Default 0.004. */
  minShare?: number;
  /** Circles: most discs to place. Default 12. */
  circles?: number;
  /** Circles: stop once this share of the solid pixels lies within a pixel of a disc. Default 0.96. */
  coverage?: number;
  /** Circles: stop before placing a disc smaller than this, in sprite units. Default 0.04. */
  minRadius?: number;
}

/** More shapes than this is a mesh, not a hitbox. */
export const HITBOX_MAX_SHAPES: number;
/** More points than this on one polygon is a curve pretending. */
export const HITBOX_MAX_POINTS: number;

/** A valid hitbox from whatever was saved, or undefined when nothing in it is usable. Shapes that do not parse are dropped; `reach` is recomputed. */
export function normalizeHitbox(input: unknown): Hitbox | undefined;

/** How far a hitbox extends from the sprite's centre, in sprite units. */
export function hitboxReach(hitbox: { shapes: HitShape[] }): number;

/**
 * Whether a disc in world units strikes a hitbox. `extent` is the item's size
 * times its scale; `facingDegrees` is the sprite's drawn rotation, clockwise
 * on screen, as the renderer adds rotation, spin and lean.
 */
export function hitboxHitsCircle(hitbox: Hitbox | undefined, centerX: number, centerY: number, extent: number, facingDegrees: number, x: number, y: number, radius: number): boolean;

/**
 * A hitbox read off an alpha mask -- the outline of the solid pixels as
 * polygons, or a cover of discs that stay inside them. Deterministic in the
 * mask. Undefined when the mask has no solid pixel.
 */
export function hitboxFromMask(mask: HitMask, options?: HitboxFromMaskOptions): Hitbox | undefined;

/**
 * How much a sprite turns toward its direction of travel.
 *
 * A rocket on a sine wave should nose into the wave rather than stay level and
 * bob. `follow` is the share of the heading it takes: 0 stays level, 1 points
 * along its velocity, and the numbers between lean. Presentation the engine
 * never reads — it records `vx`/`vy` on the runtime enemy and the renderer does
 * the turning — so it changes no collision and no replay.
 */
export interface SpriteHeading {
  /** 0 level, 1 fully aligned with the velocity. */
  follow: number;
}

/**
 * A sprite pushed back into the scene without being made see-through.
 *
 * Alpha is the obvious way to say "distant" and the wrong one here: the
 * starfield is drawn behind everything, so a faded sprite shows stars *inside*
 * its own artwork. These two keep it opaque instead — `darken` mixes it toward
 * the dark the backdrop already is, `blur` softens its outline — and the
 * effect reads as distance rather than as a hole.
 *
 * Presentation the engine never reads, in the level for the same reason `tint`
 * and `glow` are: it belongs to the thing and travels with a shared sector.
 */
export interface SpriteDepth {
  /** 0 unchanged, 1 fully into the backdrop. */
  darken: number;
  /** Pixels of softening at the edges. 0 is none. */
  blur: number;
}

/**
 * A sprite's halo, as authored rather than as the renderer decided.
 *
 * Presentation the engine never reads — in the level for the same reason
 * `tint` is, because it belongs to the thing and should travel with a shared
 * sector. Absent means "the renderer's default for this sprite", which is what
 * keeps every level saved before this looking exactly as it did.
 */
export interface SpriteGlow {
  /** Hex colour of the halo. */
  color: string;
  /** Blur radius in px. Zero draws no halo at all. */
  blur: number;
}

/**
 * Per-item presentation, as references into `Level.components`.
 *
 * References rather than inline documents, because sharing is the point: a
 * dozen raiders of one type should share one explosion, and editing it should
 * reach all of them. An id naming a Component that no longer exists is KEPT
 * rather than cleared, so deleting and re-adding a Component restores the
 * link instead of silently losing the edit.
 *
 * The engine attaches no meaning to any of these — it never draws or plays
 * anything. They travel in the level so that a shared sector arrives with its
 * effects, and the presentation layer resolves them when
 * {@link World.drainEvents} names the item.
 */
export interface ItemEffects {
  /** Component id of the explosion to draw when this is destroyed. */
  explosionId?: string;
  /** Component id of the sound to play when this is destroyed. */
  deathSoundId?: string;
  /** Component id of the sound to play when this fires. */
  fireSoundId?: string;
}

export interface ComponentDefinition {
  id: string;
  name: string;
  kind: ComponentKind;
  object?: LevelItem;
  weapon?: ComponentWeapon;
  armor?: ArmorSettings;
  satellite?: SatelliteSettings;
  pattern?: BulletPatternDefinition;
  /** A designed explosion, for `kind: "explosion"`. Normalized by `burst`. */
  explosion?: BurstDefinition;
  /** A designed sound, for `kind: "sound"`. Normalized by `sfx`. */
  sound?: SfxDefinition;
}

export type LevelMode = "horizontal" | "vertical" | "arena";

export interface Level {
  version: number;
  name: string;
  /**
   * The level's shape. An item's x is always distance along the level and its
   * y position across it; the mode decides how that maps to the screen, and,
   * for the arena, that the camera is purely the wave clock. Absent on
   * documents saved before version 4; normalizeLevel defaults it.
   */
  mode: LevelMode;
  /** World units from the start to the end of the sector. In the arena this
   *  is the run's duration in the same units the clock advances. */
  length: number;
  player: PlayerSettings;
  /**
   * The piece that plays while this level does, named by id, from whatever
   * shelf the host keeps its audio on. The audio itself is never here: a
   * track is megabytes where a whole level is kilobytes. Absent is silence.
   */
  music?: string;
  items: LevelItem[];
  assets: SpriteAsset[];
  components: ComponentDefinition[];
}

export interface PaletteEntry {
  key: PaletteKey;
  label: string;
  meta: string;
  sprite: string;
  category: string;
}

export const palette: PaletteEntry[];

export function defaultArmor(type?: ArmorType): ArmorSettings;
export function defaultSatellite(): SatelliteSettings;
export function defaultPlayer(): PlayerSettings;
export function baseMovement(pattern?: MovePattern): Movement;
export function baseWeapon(enabled?: boolean): Weapon;
export function defaultComponents(): ComponentDefinition[];
export function weaponFitsSlot(component: ComponentDefinition | undefined, accepts: string): boolean;
export function makeItem(key: PaletteKey, x: number, y: number, makeId?: () => string): LevelItem;
export function emptyLevel(name?: string): Level;
export function normalizeLevel(input?: Partial<Level> | Record<string, unknown>): Level;

// -- formation --

export interface RuntimeEnemy extends LevelItem {
  /** The id of the authored item this came from. A group shares one. */
  sourceId: string;
  originX: number;
  originY: number;
  age: number;
  phase: number;
  /**
   * Which way it moved on the last step, in units per second. Known from the
   * frame it spawns in the scroll modes, whose paths are closed form; zero on
   * the arena's spawn frame, and zero for anything that holds still. A
   * renderer turns a sprite toward it, and the world aims the ship's shots
   * and its mounted gun along the same facing, so the two agree.
   */
  vx: number;
  vy: number;
  /** Degrees the sprite has turned on itself so far -- `movement.spin` times age. Added to `rotation` when drawn and when aiming a mounted gun. */
  turned: number;
  hp: number;
  shield: number;
  shieldWait: number;
  fireTimer: number;
  alive: boolean;
  /** False until the camera has come close enough to wake it. */
  active: boolean;
  /**
   * Created on first fire for a pattern-carrying weapon. Accumulates forward:
   * a replay from the start reproduces it, but a rollback rewind would need
   * it snapshotted alongside the rest of the enemy.
   */
  patternRuntime?: BulletPatternRuntime;
}

export function groupOffsets(group?: GroupSettings, rotation?: number, scale?: number): Point[];
export function expandLevel(level: Level): RuntimeEnemy[];

// -- damage --

export interface Shielded { shield: number; shieldWait: number }

export function absorbWithShield(
  target: Shielded,
  armor: ArmorSettings | undefined,
  damage: number,
): { remaining: number; absorbed: number };
export function hullDamage(units: number, armor: ArmorSettings): number;
export function rechargeShield(target: Shielded, armor: ArmorSettings | undefined, dt: number): number;
export function initialShield(armor?: ArmorSettings): number;
export function initialHull(armor: ArmorSettings): number;

// -- world --

export interface Bullet extends PatternProjectile {
  source: "player" | "satellite";
}

export interface EnemyBullet extends Omit<PatternProjectile, "sprite"> {
  sprite: string;
  /** Legacy straight/sine fire only; pattern projectiles leave these unset. */
  movement?: "straight" | "sine";
  originY?: number;
}

export interface ActivePickup extends PickupSettings {
  /** Elapsed simulation seconds at which this lapses. */
  expires: number;
  name: string;
}

/** A request for an explosion. What particles that means is the renderer's. */
/**
 * Something that happened, named well enough to look up what the level
 * attached to it.
 *
 * A {@link Burst} says where to draw and how big, which is all a generic spray
 * needs; what it cannot say is WHAT exploded. These carry `sourceId` — the
 * authored item, so a group's members all report the item they came from —
 * which is the key {@link ItemEffects} is stored against.
 *
 * Bursts are not replaced by this and the two queues drain separately: a
 * shield soaking a shot is worth a spark and no sound, a weapon firing is
 * worth a sound and no spark.
 */
export type ShmupEvent =
  | { type: "destroyed"; kind: ItemType | "satellite"; sourceId?: string; x: number; y: number }
  | { type: "fired"; by: "player" | "satellite" | "enemy"; sourceId?: string; x: number; y: number }
  | { type: "pickup"; kind: ItemType; sourceId?: string; x: number; y: number }
  | { type: "playerHit"; shielded: boolean; x: number; y: number }
  | { type: "playerDied"; x: number; y: number };

export interface Burst {
  x: number;
  y: number;
  color: string;
  count: number;
}

export interface WorldInput {
  dx: number;
  dy: number;
  fire: boolean;
  /** Where the guns point, arena mode only; scroll modes ignore it. */
  aim: Point;
  satelliteAxis: Point;
  satellitePointer: { x: number; y: number; active: boolean };
}

export function idleInput(): WorldInput;

export const LEVEL_MODES: readonly LevelMode[];

/**
 * The view's extent along the scroll axis and across it, per mode. Vertical
 * is the 640 square, letterboxed; the arena keeps the horizontal spans and uses
 * `along` as the wave clock's window.
 */
export function viewSpans(mode?: LevelMode): { along: number; cross: number };

/**
 * One frame of intent, clamped to the unit disc and quantized through
 * `core/stick`. `step` calls this itself; a caller that records or networks
 * its input should call it at the edge and pass the result in, because
 * quantizing downstream is what makes a tape disagree with its own run.
 * Response curves are unchanged — no deadzone is applied here.
 */
export function normalizeWorldInput(input: WorldInput, spans?: { along: number; cross: number }): WorldInput;

export interface SatelliteRuntime {
  x: number;
  y: number;
  hp: number;
  shield: number;
  shieldWait: number;
  /**
   * Seconds until contact may cost it again. Only an indestructible body can
   * be touched twice -- anything else dies on the first -- so this is zero for
   * every level that has none.
   */
  ramWait: number;
  /** Elapsed simulation seconds before it may fire again. */
  fireAt: number;
  alive: boolean;
}

export interface PlayerRuntime {
  x: number;
  y: number;
  invulnerable: number;
  shield: number;
  shieldWait: number;
  satellite: SatelliteRuntime;
}

export type WorldOutcome = null | "gameover" | "victory";

export interface WorldState {
  camera: number;
  /** How fast the camera is travelling, in units a second. Zero where it has parked: the sector's end, or a blocker still standing. */
  cameraSpeed: number;
  /** Arena only: the last non-idle aim, unit length. Scroll modes leave it at +along. */
  aimDir: Point;
  elapsed: number;
  /** 0..100. Recomputed every step. */
  progress: number;
  enemies: RuntimeEnemy[];
  bullets: Bullet[];
  enemyBullets: EnemyBullet[];
  activePickups: ActivePickup[];
  permanentBoost: {
    xSpeedBoost: number;
    ySpeedBoost: number;
    shotSpeedBoost: number;
    shotPowerBoost: number;
  };
  gun: GunType;
  /** Keyed by slot id, in elapsed seconds — never wall-clock. */
  slotFireAt: Record<string, number>;
  /** Pattern runtimes for pattern-carrying player weapons, keyed by slot id. */
  slotPatterns: Record<string, { runtime: BulletPatternRuntime; lastAt: number; patternId: string }>;
  satellitePattern: { runtime: BulletPatternRuntime; lastAt: number; patternId: string } | null;
  slotWeapons: Record<string, string>;
  inventory: string[];
  player: PlayerRuntime;
  score: number;
  hull: number;
  hullMax: number;
  outcome: WorldOutcome;
}

export interface World {
  readonly state: WorldState;
  readonly level: Level;
  /** Advance one step. Does nothing once the run has an outcome. */
  step(dt: number, input: WorldInput): void;
  /** Take the explosions requested since the last call. */
  drainBursts(): Burst[];
  /** Take what happened since the last call. See {@link ShmupEvent}. */
  drainEvents(): ShmupEvent[];
  /** Returns the equipped weapon's name, or null if nothing compatible. */
  equipWeapon(requestedIndex?: number): string | null;
  effectivePlayer(): PlayerSettings;
}

export function createWorld(level: Level, options?: { report?: ReportSink }): World;

// -- document --

/**
 * A Game: the thing a player is handed and the thing an author builds. Levels
 * belong to it, and so does everything they share -- the ship, the sprite
 * assets and the saved components. A Level keeps what is genuinely its own:
 * its mode, its length, its items and the piece that plays over it.
 *
 * The engine never sees this shape. {@link gameLevel} splices the shared parts
 * into a level on the way out, so `createWorld`, the renderer and every level
 * file written before Games are all untouched.
 */
export interface Game {
  version: number;
  name: string;
  /** The ship, one per game, following runnjump's hero. */
  player: PlayerSettings;
  assets: SpriteAsset[];
  components: ComponentDefinition[];
  rules: { lives: number };
  /** Stored without the parts the game owns; {@link gameLevel} puts them back. */
  levels: Array<Omit<Level, "version" | "player" | "assets" | "components">>;
}

export const GAME_VERSION: number;
/** More levels than this in one game is a series, not a game. */
export const GAME_MAX_LEVELS: number;

/**
 * A valid Game from whatever was handed over, including a bare Level -- a
 * level on its own is a one-level game, which is what every level saved before
 * Games becomes, its ship and sprites rising to the game.
 */
export function normalizeShmupGame(input: unknown): Game;

/** A new game, with one blank level in it. */
export function emptyShmupGame(name?: string): Game;

/** One of a game's levels as the engine wants it: whole, with the shared parts spliced in. Null when there is no such level. */
export function gameLevel(game: Game, index?: number): Level | null;

/** A level put back into a game, with everything the game owns stripped out of it. An index past the end appends. */
export function gameWithLevel(game: Game, index: number, level: Level | Omit<Level, "player" | "assets" | "components">): Game;

/** Every level of a game, each self-contained. What an export writes out. */
export function gameLevels(game: Game): Level[];

/**
 * A whole Game as a document. The cap is megabytes rather than the level
 * format's quarter of one, because a game carries the image sprites its levels
 * share. Music is never in here: an editor keeps the audio beside its games.
 */
export function defineShmupGameFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (body: unknown, version: number) => unknown;
  report?: { event?: (name: string, data?: unknown) => unknown } | ((name: string, data?: unknown) => unknown);
}): DocumentFormat<Game>;

export function defineLevelFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<Level & { format: string; savedAt: string }>;

export function newLevelDocument(
  format: DocumentFormat<Level & { format: string; savedAt: string }>,
  name?: string,
): Level & { format: string; savedAt: string };

// -- replay --
import type { InputLog } from "../net/index.js";

/** 2 moved the storage onto `net/input-log`. Version 1 documents still play. */
export const RUN_RECORDING_VERSION: 2;
export const RUN_RECORDING_FORMAT: "arcade-shmup-run";

/** The bits, in wire order. Appended, never reordered. */
export const RUN_RECORDING_ACTIONS: readonly ["fire", "pointerActive"];
/** The analogue channels, in wire order. Same rule. */
export const RUN_RECORDING_STICKS: readonly ["move", "satellite", "pointer"];

export interface RunRecording {
  format: string;
  version: number;
  /** Seconds per simulation step, recorded so playback cannot use another. */
  step: number;
  steps: number;
  /** The inputs, as a `net/input-log`. Absent on a version 1 document. */
  log?: InputLog;
  /** Version 1 only: `[step, input]`, one entry per change. */
  frames?: [number, WorldInput][];
  meta: Record<string, unknown>;
}

export interface RunRecorder {
  readonly steps: number;
  /** How many entries are stored, which is fewer than `steps`. */
  readonly frames: number;
  capture(input: WorldInput): void;
  reset(): void;
  /** Drop everything after `target` and resume there, for a host that rewound. */
  rewindTo(target: number): number;
  toJSON(): RunRecording;
}

/**
 * A version 1 recording as a version 2 one; a no-op on a current one, so a
 * caller may run everything it loads through this without checking first.
 *
 * Lossless in the only sense that matters: version 1 stored raw floats that
 * `world.step` was going to quantize on the way in anyway, so the numbers this
 * writes are the numbers that tape already produced when played.
 */
export function migrateRunRecording(recording: RunRecording): RunRecording;

export function createRunRecorder(options?: {
  step?: number;
  meta?: Record<string, unknown>;
}): RunRecorder;

export interface RunPlayer {
  readonly step: number;
  readonly at: number;
  readonly finished: boolean;
  /** The input for the step about to be taken, or null before the first. */
  readonly input: WorldInput | null;
  advance(): WorldInput | null;
  reset(): void;
}

export function createRunPlayer(recording: RunRecording): RunPlayer;

export function replayRun(
  createWorldFn: (level: Level) => World,
  level: Level,
  recording: RunRecording,
): World;

