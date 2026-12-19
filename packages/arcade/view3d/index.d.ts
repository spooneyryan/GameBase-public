// Hand-written declarations for @ccllc/arcade/view3d. Its three.js parts take
// the three namespace as their first argument; a game that uses them installs
// `three` (and `@types/three`) itself.

import type * as THREE from "three";

export type Three = typeof THREE;

// -- rig ---------------------------------------------------------------------

/** Where a car is: on the ground at (x, y), facing `heading` (radians, the game's own sense). */
export interface Pose {
  x: number;
  y: number;
  heading: number;
}

/** Where a camera goes: on the ground at (x, y), `h` above it, looking at (tx, ty) `th` up. */
export interface Shot {
  x: number;
  y: number;
  h: number;
  tx: number;
  ty: number;
  th: number;
}

export interface ChaseOptions {
  /** What stands at a point, 0 for open ground: the camera pulls in and lifts over it. */
  heightAt?: (x: number, y: number) => number;
  /** Extra climb a unit of distance back, from a dragged tilt. */
  pitch?: number;
  /** How high the camera climbs a unit of distance back (0.42). */
  lift?: number;
  /** The least it pulls in to (36). */
  nearest?: number;
  /** Its height right behind the car (14). */
  base?: number;
  /** How far ahead of the car it looks (60), and how high (18). */
  ahead?: number;
  aim?: number;
  /** How finely it looks for walls behind the car (8), and how far it keeps above them (8). */
  step?: number;
  clear?: number;
}

export const CHASE_DEFAULTS: Readonly<Required<Omit<ChaseOptions, "heightAt" | "pitch">>>;

/** The shorter way round from one angle to another, a share `t` of the way. */
export function turnToward(from: number, to: number, t: number): number;
/** Behind the car along `yaw`, `distance` back and a share of that up, pulled in by anything `heightAt` says is in the way. */
export function chaseShot(pose: Pose, yaw: number, distance: number, options?: ChaseOptions): Shot;
/** From the driver's eye, `forward` of the car's middle and `h` up, looking along its heading turned by `turn`. */
export function cockpitShot(pose: Pose, forward: number, h: number, turn?: number, pitch?: number, options?: { reach?: number; drop?: number }): Shot;

export interface FollowCamera {
  /** The camera's own heading, which trails the car's. */
  readonly yaw: number;
  /** A dragged turn and tilt, which swing back once let go of. */
  readonly turn: number;
  readonly tilt: number;
  readonly shake: number;
  /** The pose last followed. */
  readonly last: Pose;
  /** Once a frame: trail the car, swing back, settle the shake. A jump of more than `jump` starts it again behind the car. */
  follow(pose: Pose, dt: number): void;
  /** Where the camera goes this frame, shaken. */
  shot(
    mode: "chase" | "cockpit",
    options?: {
      distance?: number;
      heightAt?: (x: number, y: number) => number;
      chase?: Omit<ChaseOptions, "heightAt" | "pitch">;
      eye?: { x: number; h: number };
      cockpit?: { reach?: number; drop?: number };
      random?: () => number;
    },
  ): Shot;
  /** A drag, in screen pixels: turns and tilts the view. */
  pan(dx: number, dy: number): void;
  /** Held, a dragged view stays; let go of, it waits a moment and swings back. */
  hold(holding: boolean): void;
  /** Look ahead again, and start again behind the car. */
  reset(): void;
  /** A knock: the camera shakes, fading. */
  kick(amount: number): void;
}

export function createFollowCamera(options?: { trail?: number; jump?: number; settle?: number; swing?: number; fade?: number }): FollowCamera;

/** A rectangle of the screen a view is drawn into, in CSS pixels from the top left. */
export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  /** In front of the camera. Behind it, x and y are mirrored and mean nothing. */
  ahead: boolean;
}

/** Through a projection-times-view matrix (sixteen numbers, column-major): where (x, y), `h` up, lands in a view. */
export function projectToView(matrix: ArrayLike<number>, view: ViewRect, x: number, y: number, h: number): ScreenPoint;

// -- mesh --------------------------------------------------------------------

/** Triangles as flat arrays: three numbers a corner for position, normal and colour, two for a texture coordinate. */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
}

export type Vec3 = [number, number, number];
export type Rgb = [number, number, number];

export interface MeshBuilder {
  tri(a: Vec3, b: Vec3, c: Vec3, ca: Rgb, cb: Rgb, cc: Rgb, ua: [number, number], ub: [number, number], uc: [number, number]): void;
  /** A four-cornered top, corners going round. */
  top(p00: Vec3, p10: Vec3, p11: Vec3, p01: Vec3, c00: Rgb, c10: Rgb, c11: Rgb, c01: Rgb): void;
  /** A side on the edge from (ax, az) to (bx, bz), from `low` up to `high` at each end, facing (nx, nz). */
  side(
    ax: number, az: number, bx: number, bz: number,
    lowA: number, lowB: number, highA: number, highB: number,
    nx: number, nz: number, foot: Rgb, head: Rgb,
    leanA?: readonly [number, number], leanB?: readonly [number, number],
  ): void;
  readonly triangles: number;
  build(): MeshData;
}

export function createMeshBuilder(options?: { uvScale?: number }): MeshBuilder;
/** A repeatable 0..1 from a position and a salt. Presentation only. */
export function hash(x: number, y: number, salt?: number): number;
/** '#rgb' or '#rrggbb' as three numbers 0..1. */
export function rgb(text: string): Rgb;

// -- tiles -------------------------------------------------------------------

export type TileStand = "floor" | "mound" | "block" | "pit";
export const TILE_STANDS: readonly ["floor", "mound", "block", "pit"];

export interface TileTerrainColours {
  moundLow: string;
  moundHigh: string;
  moundFoot: string;
  block: string;
  blockFoot: string;
  /** Across every other block; null for none. */
  stripe: string | null;
  pitLip: string;
  pitFloor: string;
}

export interface TileTerrainOptions {
  /** How each tile code stands: a function, or a list by code. Anything unnamed is floor. */
  stand?: ((code: number) => TileStand) | readonly TileStand[];
  /** World units a tile (40). */
  tile?: number;
  /** A mound's height at its rim (58), how much more a tile further in (30), and how many levels it climbs (3). */
  moundRim?: number;
  moundRise?: number;
  moundLevels?: number;
  /** Tiles of mound round the map, climbing a level more (5). */
  rimTiles?: number;
  blockTop?: number;
  pitDepth?: number;
  uvScale?: number;
  colours?: Partial<TileTerrainColours>;
}

export const TILE_TERRAIN_DEFAULTS: Readonly<Required<Omit<TileTerrainOptions, "stand" | "colours">> & { colours: Readonly<TileTerrainColours> }>;

export interface TileTerrain {
  mesh: MeshData;
  /** The highest each tile's top stands, row by row; 0 for floor and pit. */
  heights: Float32Array;
  /** The height under a point; past the map, as high as the rim. */
  heightAt(x: number, y: number): number;
  beyond: number;
  pitDepth: number;
}

export function buildTileTerrain(grid: { cols: number; rows: number; cells: ArrayLike<number> }, options?: TileTerrainOptions): TileTerrain;

// -- stage -------------------------------------------------------------------

export interface Pool<T> {
  readonly items: readonly T[];
  begin(): void;
  next(): T;
  end(): void;
}

/** `parent` is what the made things are added to: a three.js group, usually. */
export function createPool<T extends { visible: boolean }>(parent: { add(...objects: any[]): unknown }, make: () => T): Pool<T>;

export interface Billboards {
  readonly mesh: THREE.Mesh;
  readonly count: number;
  begin(): void;
  /** A square at (x, h, z), `size` from middle to edge, moved (lx, ly) across and up the screen. Style 0 smoke, 1 glow, 2 ring, 3 shard. */
  add(x: number, h: number, z: number, size: number, style: number, colour: string, alpha: number, lx?: number, ly?: number): void;
  /** A designed burst's frame (`burstFrame`) stood up to face the camera. */
  burst(frame: { shapes: ReadonlyArray<{ kind: string; x: number; y: number; size: number; color: string; alpha: number }> }, x: number, lift: number, z: number, scale?: number): void;
  end(): void;
  dispose(): void;
}

export function createBillboards(THREE: Three, options?: { max?: number }): Billboards;

export interface Decals {
  readonly mesh: THREE.Mesh;
  readonly count: number;
  begin(): void;
  /** An ellipse on the ground: a soft-rimmed disc, or (`fade`) a glow thinning from the middle. */
  blob(x: number, z: number, rx: number, rz: number, turn: number, colour: string, alpha: number, fade?: boolean, h?: number): void;
  /** A stripe from one point to another, `wide` across: a skid mark. */
  stripe(x0: number, z0: number, x1: number, z1: number, wide: number, colour: string, alpha: number, h?: number): void;
  end(): void;
  dispose(): void;
}

export function createDecals(THREE: Three, options?: { max?: number; lift?: number }): Decals;

export interface GroundPicture {
  readonly mesh: THREE.Mesh;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly span: number;
  /** Draw with the origin at the middle, in world units. */
  paint(draw: (ctx: CanvasRenderingContext2D) => void): void;
  dispose(): void;
}

export function createGroundPicture(THREE: Three, span: number, options?: { resolution?: number }): GroundPicture;
/** A stream of repeatable 0..1 numbers from a seed. Presentation only. */
export function seededStream(seed: number): () => number;
/** A speckled, cracked picture for rock and concrete to be multiplied by. One per three.js. */
export function gritTexture(THREE: Three): THREE.CanvasTexture;
export function meshFromData(THREE: Three, data: MeshData, material: THREE.Material): THREE.Mesh;

export const SUN_DIRECTION: readonly [number, number, number];

export interface Weather {
  zenith?: string;
  horizon?: string;
  /** The hemisphere light's ground colour. */
  ground?: string;
  sun?: string;
  sunPower?: number;
  skyPower?: number;
  /** [near, far]; null for none. */
  fog?: [number, number] | null;
}

export interface StageView extends ViewRect {
  /** Which camera draws it: one per key, kept between frames. */
  key?: string | number;
}

export interface Projector<V extends StageView = StageView> {
  view: V;
  /** Where the camera stands on the ground, and the way it faces. */
  x: number;
  y: number;
  yaw: number;
  toScreen(x: number, y: number, h: number): ScreenPoint;
}

export interface Stage {
  readonly THREE: Three;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  readonly sky: THREE.Mesh;
  readonly billboards: Billboards;
  readonly decals: Decals;
  readonly anisotropy: number;
  readonly sunDirection: THREE.Vector3;
  weather(air: Weather): void;
  /** One shadow map over a rectangle of the ground. */
  fitShadow(x0: number, y0: number, x1: number, y1: number, margin?: number): void;
  /** A blast lights what is round it for a moment. */
  flash(x: number, y: number, power: number, h?: number): void;
  darken(): void;
  cameraFor(key: string | number): THREE.PerspectiveCamera;
  forget(key: string | number): void;
  resize(width: number, height: number, dpr: number): void;
  render<V extends StageView>(
    views: readonly V[],
    aim: (view: V, camera: THREE.PerspectiveCamera) => void,
    frame?: {
      dt?: number;
      shadows?: boolean;
      before?: (view: V, camera: THREE.PerspectiveCamera) => void;
      after?: (view: V, camera: THREE.PerspectiveCamera) => void;
    },
  ): Projector<V>[];
  /** Point a camera at a shot. */
  aimAt(camera: THREE.PerspectiveCamera, shot: Shot, fov?: number): void;
  dispose(): void;
}

export function createStage3d(
  THREE: Three,
  canvas: HTMLCanvasElement,
  options?: { shadowSize?: number; lamps?: number; sky?: number; far?: number; antialias?: boolean; billboards?: number; decals?: number },
): Stage;

// -- cars --------------------------------------------------------------------

export interface CarMaterials {
  tyre: THREE.MeshStandardMaterial;
  hub: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  gun: THREE.MeshStandardMaterial;
  grey: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
}

export function carMaterials(THREE: Three): CarMaterials;
export function roundRect(x: number, y: number, w: number, h: number, r: number): [number, number][];

export interface CarKit {
  readonly THREE: Three;
  readonly group: THREE.Group;
  readonly steered: THREE.Object3D[];
  readonly wheels: { mesh: THREE.Object3D; radius: number }[];
  readonly cabin: THREE.Object3D[];
  readonly owned: Array<{ dispose(): void }>;
  readonly livery: THREE.MeshStandardMaterial;
  readonly dark: THREE.MeshStandardMaterial;
  readonly plate: THREE.MeshStandardMaterial;
  readonly brake: THREE.MeshStandardMaterial;
  readonly materials: CarMaterials;
  add<T extends THREE.Object3D>(part: T, cabin?: boolean): T;
  box(long: number, high: number, wide: number, x: number, y: number, z: number, material: THREE.Material, cabin?: boolean): THREE.Mesh;
  slab(points: ReadonlyArray<readonly [number, number]>, y0: number, high: number, material: THREE.Material, bevel?: number): THREE.Mesh;
  drum(radius: number, long: number, x: number, y: number, z: number, material: THREE.Material, cabin?: boolean): THREE.Mesh;
  post(radius: number, high: number, x: number, y: number, z: number, material: THREE.Material, cabin?: boolean): THREE.Mesh;
  ball(radius: number, x: number, y: number, z: number, material: THREE.Material, scale?: [number, number, number], cabin?: boolean): THREE.Mesh;
  wheel(x: number, z: number, radius: number, wide: number, steers: boolean): void;
  axles(rearX: number, frontX: number, z: number, radius: number, wide: number): void;
  lights(nose: number, tail: number, z: number, y: number): void;
  dispose(): void;
}

export function createCarKit(THREE: Three, colours: { livery: string; dark: string }): CarKit;

export interface CarModel {
  group: THREE.Group;
  steered: THREE.Object3D[];
  wheels: { mesh: THREE.Object3D; radius: number }[];
  cabin: THREE.Object3D[];
  brake: THREE.MeshStandardMaterial;
  /** The driver's eye: forward of the middle, and up. */
  eye: { x: number; h: number };
  roof: number;
  length: number;
  width: number;
  dispose(): void;
}

export function carRig(kit: CarKit, group: THREE.Group, shape: { eye: { x: number; h: number }; roof: number; length: number; width: number }): CarModel;
export function buildSimpleCar(THREE: Three, spec: { length: number; width: number; livery: string; dark: string }): CarModel;

/** Where the simulation has the car; returns its speed forward. */
export function poseCarModel(
  rig: Pick<CarModel, "group" | "steered" | "wheels"> & { brake?: THREE.MeshStandardMaterial },
  car: { x: number; y: number; z?: number; heading: number; vx: number; vy: number; steer: number; braking?: boolean },
  dt: number,
): number;
