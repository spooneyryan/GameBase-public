// -- shapes --

/** One contact point between two shapes. The normal points from A to B. */
export interface Contact {
  x: number;
  y: number;
  nx: number;
  ny: number;
  /** Overlap depth along the normal, >= 0. */
  penetration: number;
}

export function boxCorners(cx: number, cy: number, halfW: number, halfH: number, cos: number, sin: number): Array<{ x: number; y: number }>;
export function boxAabb(cx: number, cy: number, halfW: number, halfH: number, cos: number, sin: number): { minX: number; minY: number; maxX: number; maxY: number };
export function toBoxLocal(px: number, py: number, cx: number, cy: number, cos: number, sin: number): { x: number; y: number };
export function pointInBox(px: number, py: number, cx: number, cy: number, halfW: number, halfH: number, cos: number, sin: number): boolean;
export function closestOnBox(px: number, py: number, cx: number, cy: number, halfW: number, halfH: number, cos: number, sin: number): { x: number; y: number };
export function collideCircles(ax: number, ay: number, ar: number, bx: number, by: number, br: number): Contact[];
export function collideBoxCircle(cx: number, cy: number, halfW: number, halfH: number, cos: number, sin: number, px: number, py: number, radius: number): Contact[];
export function collideBoxes(
  ax: number, ay: number, aHalfW: number, aHalfH: number, aCos: number, aSin: number,
  bx: number, by: number, bHalfW: number, bHalfH: number, bCos: number, bSin: number,
): Contact[];

// -- world --

/** Options shared by every body. */
export interface PhysicsBodyOptions {
  x?: number;
  y?: number;
  /** Radians; +y is down, so positive turns clockwise on screen. */
  angle?: number;
  /** Immovable. Static bodies have infinite mass and never sleep or move. */
  static?: boolean;
  /** Mass per area; one unit weighs a 1000 px² shape at density 1. */
  density?: number;
  /** Explicit mass, overriding density. */
  mass?: number;
  /** Coulomb friction, 0..2; pairs mix by the square root of their product. */
  friction?: number;
  /** Bounciness, 0..1; pairs use whichever is higher. */
  restitution?: number;
  velocity?: { x?: number; y?: number };
  angularVelocity?: number;
  /** Carried by reference and never touched by the engine; keep it plain and treat it as immutable if you snapshot. */
  data?: unknown;
}

export interface PhysicsBody {
  readonly id: number;
  readonly shape: "box" | "circle";
  x: number;
  y: number;
  angle: number;
  /** Velocity in px/s. Write through applyImpulse or wake the body after. */
  vx: number;
  vy: number;
  /** Angular velocity, rad/s. */
  w: number;
  readonly static: boolean;
  friction: number;
  restitution: number;
  readonly mass: number;
  readonly invMass: number;
  readonly inertia: number;
  readonly invInertia: number;
  readonly sleeping: boolean;
  data: unknown;
  /** Boxes. */
  width?: number;
  height?: number;
  /** Circles. */
  radius?: number;
}

export type PhysicsEvent =
  | {
      /** The first step a pair touches; resting contact stays silent. */
      type: "contact";
      a: number;
      b: number;
      /** Accumulated normal impulse of the hit — how hard. */
      impulse: number;
      /** Approach speed at first touch, px/s. */
      speed: number;
      x: number;
      y: number;
    }
  | {
      /** Bounds culling removed a body. */
      type: "left";
      id: number;
      data: unknown;
    };

export interface PhysicsSnapshot {
  nextId: number;
  touching: string[];
  /** Warm-start impulses per touching pair — simulation state, not a cache. */
  warm: Array<[string, Array<{ x: number; y: number; impulseNormal: number; impulseTangent: number }>]>;
  bodies: PhysicsBody[];
}

export interface PhysicsWorld {
  /** Insertion-ordered, live. Read for rendering; do not reorder. */
  readonly bodies: PhysicsBody[];
  readonly count: number;
  addBox(options?: PhysicsBodyOptions & { width?: number; height?: number }): PhysicsBody;
  addCircle(options?: PhysicsBodyOptions & { radius?: number }): PhysicsBody;
  body(id: number): PhysicsBody | null;
  remove(id: number): boolean;
  clear(): void;
  /** Advance one fixed step of `dt` seconds. Call from a fixed-timestep loop. */
  step(dt: number): void;
  wake(id: number): void;
  /** An instantaneous impulse at a world point (the body centre when omitted). */
  applyImpulse(id: number, ix: number, iy: number, px?: number, py?: number): void;
  /** A radial blast; returns how many bodies it reached. */
  explode(blast: { x: number; y: number; radius: number; impulse: number }): number;
  /** The topmost (latest-added) body containing a point, or null. */
  bodyAt(x: number, y: number): PhysicsBody | null;
  /** Everything noteworthy since the last drain, oldest first. */
  drainEvents(): PhysicsEvent[];
  snapshot(): PhysicsSnapshot;
  restore(snap: PhysicsSnapshot): void;
}

export function createPhysicsWorld(options?: {
  /** px/s²; +y is down. Default {x: 0, y: 900}. */
  gravity?: { x?: number; y?: number };
  /** Impulse iterations per step — stiffer stacks for more arithmetic. Default 12. */
  iterations?: number;
  /** Overlap in px tolerated before correction pushes back. Default 0.5. */
  slop?: number;
  /** Baumgarte positional-correction factor, 0..1. Default 0.2. */
  correction?: number;
  /** Approach speed in px/s below which restitution is ignored. Default 60. */
  bounceThreshold?: number;
  /** Speed clamp in px/s — the tunnelling guard. Default 5000. */
  maxSpeed?: number;
  /** Let still bodies sleep. Default true. */
  sleep?: boolean;
  sleepLinear?: number;
  sleepAngular?: number;
  sleepAfter?: number;
  /** Bodies fully outside this rectangle plus margin are removed and reported. */
  bounds?: { minX: number; minY: number; maxX: number; maxY: number } | null;
  boundsMargin?: number;
}): PhysicsWorld;
