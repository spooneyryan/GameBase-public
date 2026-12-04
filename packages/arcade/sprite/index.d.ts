// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these exist
// for the TypeScript consumers.

import type { DocumentFormat, ReportSink } from "../core/index.js";

export function clampTo(value: number, min: number, max: number): number;

export interface AssetPoint { x: number; y: number }
export interface VectorShape {
  id: string;
  type: "rect" | "ellipse" | "line" | "path";
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  rotation: number;
  points?: AssetPoint[];
  groupId?: string;
}
export interface RasterSpriteAsset {
  id: string;
  name: string;
  kind: "raster";
  width: number;
  height: number;
  /** One CSS colour per cell, row-major. An empty string is transparent. */
  pixels: string[];
}
export interface VectorSpriteAsset {
  id: string;
  name: string;
  kind: "vector";
  width: number;
  height: number;
  shapes: VectorShape[];
}
/**
 * A full-resolution picture. Separate from `RasterSpriteAsset` because a
 * grid of colour strings is the right structure for pixel art and the
 * wrong one for a photograph — see `sprite/quantize` for the conversion.
 */
export interface ImageSpriteAsset {
  id: string;
  name: string;
  kind: "image";
  /** The size the data decodes to. 1..4096. */
  width: number;
  height: number;
  /** A `data:image/png|jpeg|webp;base64,...` URL. Nothing else is stored. */
  data: string;
}

export type SpriteAsset = RasterSpriteAsset | VectorSpriteAsset | ImageSpriteAsset;

/** The only image types an `image` asset may carry. SVG is not one. */
export const IMAGE_MIME_TYPES: readonly ["image/png", "image/jpeg", "image/webp"];
/** How long an image asset's data URL may be, in characters. */
export const IMAGE_MAX_DATA: number;
/** Whether a string is a data URL this package will store. */
export function isImageData(value: unknown): boolean;
/** The mime type of an acceptable data URL, or null. */
export function imageDataType(value: unknown): string | null;

// -- gif --

export const GIF_DISPOSAL: Readonly<{
  unspecified: 0; keep: 1; background: 2; previous: 3;
}>;

export class GifError extends Error {
  readonly name: "GifError";
  /** `foreign`, `corrupt` or `truncated` — a different sentence each. */
  readonly reason: string;
}

export interface GifFrame {
  /** `width * height * 4`, fully composited: a picture, not a patch. */
  rgba: Uint8ClampedArray;
  /** Seconds this frame holds. */
  delay: number;
  disposal: number;
}

/** Decode GIF87a/GIF89a, interlace, transparency and all four disposals. */
export function decodeGif(input: Uint8Array | ArrayBuffer): {
  width: number;
  height: number;
  /** 0 means forever, which is what most animated GIFs say. */
  loops: number;
  frames: GifFrame[];
};

// -- quantize --

/** Area-average an RGBA buffer to a new size. Alpha-premultiplied. */
export function resampleRgba(
  rgba: Uint8ClampedArray, width: number, height: number,
  targetWidth: number, targetHeight: number,
): Uint8ClampedArray;

/** Median cut: a palette that suits this picture. Transparent pixels abstain. */
export function quantizeRgba(
  rgba: Uint8ClampedArray, maxColors?: number, alphaThreshold?: number,
): Array<[number, number, number]>;

/** The nearest palette entry by squared distance. */
export function nearestColor(
  palette: Array<[number, number, number]>, r: number, g: number, b: number,
): number;

/** A picture as a `RasterSpriteAsset` grid: resample, quantize, stringify. */
export function rgbaToPixels(
  rgba: Uint8ClampedArray, width: number, height: number,
  gridWidth: number, gridHeight: number,
  options?: { colors?: number; alphaThreshold?: number },
): string[];

/** The colours a grid actually uses, in first-seen order. */
export function pixelsPalette(pixels: readonly string[]): string[];

export function normalizeAssets(input: unknown): SpriteAsset[];

export const SPRITE_VERSION: 1;

export type SpriteDocument = SpriteAsset & { format: string; savedAt: string };
export type SpriteLibraryDocument = { name: string; assets: SpriteAsset[]; format: string; savedAt: string };

/** One sprite per document: the unit a person mails is one ship, not a library. */
export function defineSpriteFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<SpriteDocument>;

/** The whole library as one document, for a game that saves its assets together. */
export function defineSpriteLibraryFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<SpriteLibraryDocument>;

// -- animation --

export const ANIMATION_VERSION: 2;

export type AnimationMode = "loop" | "once" | "pingpong";

export interface AnimationFrame {
  assetId: string;
  duration: number;
  flipX?: boolean;
  flipY?: boolean;
}

export interface AnimationClip {
  id: string;
  name: string;
  mode: AnimationMode;
  frames: AnimationFrame[];
}

export interface AnimationSet {
  name: string;
  clips: AnimationClip[];
  /** State name -> clip id (or clip name). What `clipForState` reads. */
  states: Record<string, string>;
  /** Clip id (or name) for a state with no binding of its own. */
  fallback: string;
}

export type AnimationSetDocument = AnimationSet & { format: string; savedAt: string };

export function normalizeClip(input: any): AnimationClip | null;
export function normalizeAnimationSet(input: any): AnimationSet;
export function emptyAnimationSet(name?: string): AnimationSet;
export function clipDuration(clip: AnimationClip): number;
export function clipFrameAt(clip: AnimationClip, time: number): number;
export function findClip(set: AnimationSet, name: string): AnimationClip | undefined;

/**
 * The clip that plays in a state: the set's binding, then a clip named for
 * the state, then the set's `fallback`, then nothing.
 */
export function clipForState(set: AnimationSet, state: string): AnimationClip | undefined;

/** The frame a character in `state` shows, `age` seconds in. Pure. */
export function animationFrameAt(set: AnimationSet, state: string, age: number): {
  clip: AnimationClip;
  frame: AnimationFrame;
  index: number;
} | null;

/** Every state the set answers for: bound states plus clip names, sorted. */
export function animationStates(set: AnimationSet): string[];
export function defineAnimationFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<AnimationSetDocument>;
