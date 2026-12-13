// @ccllc/arcade/render — cached layers and the sprite cache.
//
// Contexts and canvases are typed loosely on purpose. This module works over a
// 2d context and never inspects it, callers reach it through several concrete
// types (HTMLCanvasElement, OffscreenCanvas, and whatever a test supplies), and
// narrowing here would be a claim the code does not make.

import type { Display } from "../platform/index.js";

/** `crt` is Abuse's tube shader, opt-in and scaled by `crtAmount`; the others are the modest set. */
export type PixelFilter = "none" | "source-scanlines" | "display-scanlines" | "lcd-grid" | "crt";
export type PixelPresenterBackend = "webgl2" | "canvas2d";

export interface PixelPresenterSettings {
  readonly width: number;
  readonly height: number;
  readonly pixelAspect: number;
  readonly mode: "letterbox" | "stretch";
  readonly scaleMode: "fit" | "integer";
  readonly backend: "auto" | PixelPresenterBackend;
  readonly filter: PixelFilter;
  readonly lineBrightness: number;
  readonly bandRows: number;
  readonly gridThickness: number;
  /** 0 is the raw picture, 1 the full tube. Read by `crt` only. */
  readonly crtAmount: number;
  /** Halation strength, scaled by `crtAmount`. */
  readonly crtGlow: number;
  /** Speckle strength, scaled by `crtAmount`. */
  readonly crtNoise: number;
  readonly clearColor: readonly [number, number, number, number];
}

export interface RgbaFrame {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

export interface PixelPresenter {
  readonly backend: PixelPresenterBackend;
  readonly display: Display<CanvasRenderingContext2D | WebGL2RenderingContext>;
  readonly lost: boolean;
  readonly settings: PixelPresenterSettings;
  configure(patch?: Partial<Pick<PixelPresenterSettings, "filter" | "lineBrightness" | "bandRows" | "gridThickness" | "crtAmount" | "crtGlow" | "crtNoise" | "clearColor">>): PixelPresenterSettings;
  /** Returns false only while a WebGL context is lost. */
  present(frame: CanvasImageSource | RgbaFrame, options?: {
    /** Drawn smoothly after the base filter, for modern HUDs and replacement art. */
    overlay?: CanvasImageSource | RgbaFrame;
  }): boolean;
  toSource(clientX: number, clientY: number): { x: number; y: number; inside: boolean };
  destroy(): void;
}

export function createPixelPresenter(canvas: HTMLCanvasElement, options: {
  width: number;
  height: number;
  pixelAspect?: number;
  mode?: "letterbox" | "stretch";
  scaleMode?: "fit" | "integer";
  backend?: "auto" | PixelPresenterBackend;
  filter?: PixelFilter;
  lineBrightness?: number;
  bandRows?: number;
  gridThickness?: number;
  crtAmount?: number;
  crtGlow?: number;
  crtNoise?: number;
  clearColor?: readonly [number, number, number, number];
  dprCap?: number;
  autoResize?: boolean;
  createCanvas?: (width: number, height: number) => any;
  /** Milliseconds, for the tube's animation. `performance.now` by default. */
  now?: () => number;
}): PixelPresenter;

/** Anything with a 2d drawing surface: a canvas element, an OffscreenCanvas, a stub. */
export type LayerCanvas = any;
export type LayerContext = any;

export interface LayerCache {
  readonly canvas: LayerCanvas;
  readonly context: LayerContext;
  /** Repaints performed. A counter that stops moving is the win. */
  readonly repaints: number;
  /** The key currently on the canvas, or null before the first paint. */
  readonly key: string | number | null;
  /**
   * Blit the picture, repainting first if `key` has moved. `paint` receives the
   * layer's own context, already cleared and untransformed.
   */
  draw(
    ctx: LayerContext,
    key: string | number,
    paint: (own: LayerContext, canvas: LayerCanvas) => void,
    dx?: number,
    dy?: number,
  ): void;
  /** Force the next draw to repaint. */
  invalidate(): void;
}

export function createLayerCache(options: {
  /** Width in the caller's own units, not backing pixels. */
  width: number;
  height: number;
  /**
   * Backing pixels per logical unit. Leave at 1 when the destination draws at
   * 1:1; pass the destination's own scale when it does not, or the layer is
   * cached at design size and magnified on every blit.
   */
  resolution?: number;
  createCanvas?: (width: number, height: number) => LayerCanvas;
}): LayerCache;

export interface TileLayer {
  readonly repaints: number;
  readonly canvas: LayerCanvas;
  /** The tile window currently cached. */
  readonly window: { col: number; row: number; cols: number; rows: number };
  /**
   * Blit the tilemap for this camera, repainting only when the camera leaves
   * the cached window or `revision` moves.
   *
   * Positions are world units, so any transform already applied still applies.
   * The camera offset is subtracted here — do not also translate by it.
   */
  draw(ctx: LayerContext, cameraX: number, cameraY: number, revision?: string | number): void;
  invalidate(): void;
}

export function createTileLayer(options: {
  tileSize: number;
  /** Level width, in tiles. */
  cols: number;
  rows: number;
  /** Viewport size, in world units. */
  viewWidth: number;
  viewHeight: number;
  /** Draws ONE tile, in level coordinates. */
  paintTile: (ctx: LayerContext, col: number, row: number) => void;
  /** Extra tiles cached around the viewport. Default 1. */
  margin?: number;
  /**
   * Backing pixels per world unit. A game drawing through a letterbox or
   * device-pixel-ratio transform must pass that transform's scale —
   * `createDisplay` exposes it as `viewport.scale * viewport.dpr`.
   */
  resolution?: number;
  createCanvas?: (width: number, height: number) => LayerCanvas;
}): TileLayer;

export interface ChunkedLayer {
  readonly repaints: number;
  /** Chunks painted and kept now. */
  readonly size: number;
  readonly cols: number;
  readonly rows: number;
  /**
   * Draw the chunks covering a world rectangle into `ctx`, already in world
   * coordinates. `budget` is how many chunks this call may paint: a number,
   * or an object whose `paints` it spends, shared by the views of one frame.
   * Returns how many it painted.
   */
  draw(ctx: LayerContext, left: number, top: number, right: number, bottom: number, budget?: number | { paints: number }): number;
  /** Paint the chunks covering a world rectangle now, with no budget. */
  warm(left: number, top: number, right: number, bottom: number): void;
  /** Let go of the chunks covering a world rectangle, or of all of them. */
  invalidate(left?: number, top?: number, right?: number, bottom?: number): void;
}

/**
 * A big picture as square chunks, painted when the view first reaches them,
 * the least recently drawn let go past `maxChunks`, a per-frame budget so a
 * zoom-out spreads its painting over frames. The tile cache for a camera
 * that zooms, where `createTileLayer`'s one view-sized window cannot be.
 */
export function createChunkedLayer(options: {
  /** World size, in world units. */
  width: number;
  height: number;
  /** World units on a side of one chunk. */
  chunkSize: number;
  /** Paints one chunk, in WORLD coordinates: the translation is on `ctx`. */
  paintChunk: (ctx: LayerContext, x: number, y: number, size: number) => void;
  /** Drawn on the destination, in world coordinates, for a chunk not painted yet. */
  placeholder?: (ctx: LayerContext, x: number, y: number, size: number) => void;
  /** Chunks kept. Default 64. */
  maxChunks?: number;
  /** Backing pixels per world unit. Default 1. */
  resolution?: number;
  createCanvas?: (width: number, height: number) => LayerCanvas;
}): ChunkedLayer;

export interface SpriteRegion {
  /** The page holding it. */
  canvas: LayerCanvas;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpriteCache {
  /** Bakes performed. Should stop climbing once warm. */
  readonly bakes: number;
  /** How many times the cache has been thrown away and rebuilt. */
  readonly resets: number;
  /** Bumped by a reset, so a holder of a stale region can notice. */
  readonly generation: number;
  readonly size: number;
  readonly pageCount: number;
  pageCanvas(index: number): LayerCanvas | null;
  /**
   * A region holding this sprite, baking it on a miss. The key must name
   * everything that changes the pixels — recipe, size, and any parameter the
   * recipe reads.
   */
  sprite(key: string, width: number, height: number, paint: (ctx: LayerContext) => void): SpriteRegion;
  /** The raster front door onto the same cache. */
  image(key: string, source: any, width?: number, height?: number): SpriteRegion;
  /** Blit a region's sub-rectangle. */
  draw(
    ctx: LayerContext,
    region: SpriteRegion,
    dx: number,
    dy: number,
    dw?: number,
    dh?: number,
  ): void;
  clear(): void;
}

export function createSpriteCache(options?: {
  pageSize?: number;
  maxPages?: number;
  createCanvas?: (width: number, height: number) => LayerCanvas;
}): SpriteCache;

// -- motion --

export interface MotionPose {
  x: number;
  y: number;
  angle: number;
}

export interface MotionInterpolator {
  /** Mark a tick boundary. Once after each simulation step, before the puts. */
  begin(): void;
  /** Record where `id` is NOW; last tick's capture becomes the lerp origin.
   *  An id that missed a tick snaps instead of streaking. */
  put(id: unknown, x: number, y: number, angle?: number): void;
  /** The pose to draw, `alpha` of the way from last tick toward this one.
   *  Null for an id never captured. Pass `out` to avoid the allocation. */
  at(id: unknown, alpha: number, out?: MotionPose): MotionPose | null;
  /** Collapse previous onto current — one id, or every id when omitted. */
  snap(id?: unknown): void;
  clear(): void;
  readonly size: number;
}

export function createMotionInterpolator(options?: {
  /** A single-tick move beyond this distance snaps instead of smoothing —
   *  declare it at the scale of your world's teleports. */
  snapDistance?: number;
}): MotionInterpolator;

// -- view camera --

/** Where to look this frame. A lead (velocity times a look-ahead) is the caller's to add. */
export interface ViewCameraTarget {
  x: number;
  y: number;
  /** How fast the view eases there, per second. Default 5; `Infinity` for at once. */
  rate?: number;
  /** A share of the half-view the target may wander in without moving the view. Default 0. */
  deadZone?: number;
}

export interface ViewCamera {
  readonly zoom: number;
  /** Where the zoom is easing to. */
  readonly zoomTarget: number;
  readonly minZoom: number;
  readonly maxZoom: number;
  readonly centreX: number;
  readonly centreY: number;
  readonly viewWidth: number;
  readonly viewHeight: number;
  /** The world rectangle in view, shake included: for culling. */
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  /** Whether a target handed to `update` would be followed now. */
  readonly following: boolean;
  readonly shake: number;
  setView(width: number, height: number): void;
  setWorld(width?: number, height?: number): void;
  /** Ease toward a zoom; about a view point (held still, following paused) or the centre. */
  zoomTo(zoom: number, viewX?: number, viewY?: number): void;
  zoomBy(factor: number, viewX?: number, viewY?: number): void;
  /** Zoom by `factor` at once, keeping the world under view point `from` under `to`. */
  pinch(fromX: number, fromY: number, toX: number, toY: number, factor: number): void;
  /** A drag of (dx, dy) view units: the world moves with the pointer. */
  panBy(dx: number, dy: number): void;
  /** A pointer is holding the view: no following until it lets go. */
  hold(holding: boolean): void;
  /** Look at (x, y) now, with no ease, and at `zoom` if given. */
  snapTo(x: number, y: number, zoom?: number): void;
  /** Ease back to `minZoom` about the centre, and follow again at once. */
  reset(): void;
  /** Shake by up to `amount` world units; a bigger shake wins. */
  kick(amount: number): void;
  /** Once a frame, before drawing: ease, follow, decay the shake, keep inside the world. */
  update(dt: number, target?: ViewCameraTarget | null): void;
  /**
   * Draw through the camera. `ctx` is in view units with the view's top-left
   * at its origin; `pixelRatio`, device pixels per view unit, snaps the edges
   * to whole device pixels.
   */
  apply(ctx: { scale(x: number, y: number): void; translate(x: number, y: number): void }, pixelRatio?: number): void;
  toWorld(viewX: number, viewY: number, out?: { x: number; y: number }): { x: number; y: number };
  toView(worldX: number, worldY: number, out?: { x: number; y: number }): { x: number; y: number };
}

/**
 * A presentation camera: centre and zoom over a world, kept inside its
 * edges, following a target with a dead zone, zooming in log space about a
 * point, panned and pinched by hand, shaken, and applied with pixel-snapped
 * edges. Never part of the simulation.
 */
export function createViewCamera(options: {
  viewWidth: number;
  viewHeight: number;
  /** Leave both out for a world with no edges. */
  worldWidth?: number;
  worldHeight?: number;
  /** Default 1. */
  minZoom?: number;
  /** Default 4. */
  maxZoom?: number;
  /** The starting zoom. Default `minZoom`. */
  zoom?: number;
  /** Zoom ease per second, in log space. Default 16; `Infinity` for none. */
  zoomRate?: number;
  /** Seconds after a pan or a pointer zoom before following resumes. Default 3. */
  followPause?: number;
  /** Shake lost per second. Default 40. */
  shakeDecay?: number;
  random?: () => number;
}): ViewCamera;
