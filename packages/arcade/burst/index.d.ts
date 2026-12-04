// Hand-written declarations, like the rest of this package. The runtime is
// plain ES modules so a game with no bundler can load it directly; these
// exist for the TypeScript consumers.
//
// `npm run typecheck` is what keeps them honest.

import type { DocumentFormat, ReportSink } from "../core/index.js";

export const BURST_VERSION: 1;

export type BurstLayerKind = "spark" | "smoke" | "shard" | "ring" | "flash";
export const BURST_LAYER_KINDS: readonly BurstLayerKind[];

export interface BurstLayer {
  id: string;
  kind: BurstLayerKind;
  /** A ring and a flash are one thing each, whatever this says. */
  count: number;
  speed: number;
  speedVary: number;
  angle: number;
  spread: number;
  gravity: number;
  drag: number;
  size: number;
  sizeEnd: number;
  life: number;
  lifeVary: number;
  delay: number;
  spin: number;
  colorFrom: string;
  colorTo: string;
  /** Fraction of life spent at full opacity before fading. */
  hold: number;
}

export interface BurstDefinition {
  version: number;
  id: string;
  name: string;
  /** Reproducibility for previews and bakes, not for the wire. */
  seed: number;
  layers: BurstLayer[];
  /** Colours the pixel path snaps to. */
  palette: string[];
  /** A hint a game may read for camera shake; nothing here shakes. */
  shake: number;
  /** How far the art may reach, which sets a baked cell's size. */
  reach: number;
}

export const BURST_PRESETS: Readonly<Record<string, Partial<BurstDefinition>>>;
export function burstPresetNames(): string[];
/** One of the presets as a fresh document; an unknown name opens the first. */
export function createBurstPreset(name?: string): BurstDefinition;
export function emptyBurst(name?: string): BurstDefinition;
export function normalizeBurstLayer(input?: any): BurstLayer;
export function normalizeBurst(input?: any): BurstDefinition;
/** Delay plus longest life, across every layer. */
export function burstDuration(burst: BurstDefinition): number;

// -- frames --------------------------------------------------------------

/** One drawable thing at one moment. Plain data; an emitter needs no more. */
export interface BurstShape {
  kind: BurstLayerKind;
  x: number;
  y: number;
  size: number;
  color: string;
  alpha: number;
  angle: number;
}

export interface BurstFrameData {
  time: number;
  done: boolean;
  shapes: BurstShape[];
}

export interface BurstRuntime {
  burst: BurstDefinition;
  x: number;
  y: number;
  time: number;
  duration: number;
  particles: any[];
}

/**
 * Every particle's fixed properties, from the document alone. Derived by
 * hashing `(seed, layer, index)`, so raising a layer's count leaves the
 * particles already there exactly where they were.
 */
export function burstParticles(burst: BurstDefinition): any[];
export function createBurstRuntime(burst: BurstDefinition, x?: number, y?: number): BurstRuntime;
/** Advance a live burst; false once it has finished showing. */
export function advanceBurst(runtime: BurstRuntime, dt: number): boolean;
export function burstFrame(runtime: BurstRuntime): BurstFrameData;
/** The frame at any moment, computed from zero — what a bake and a
 *  scrubbing timeline need. */
export function burstFrameAt(burst: BurstDefinition, time: number, x?: number, y?: number): BurstFrameData;
export function burstFrameCount(burst: BurstDefinition, fps?: number): number;
export function mixBurstColor(from: string, to: string, amount: number): string;

// -- emitters ------------------------------------------------------------

/** Nearest palette entry by RGB distance; no palette is no change. */
export function snapBurstColor(color: string, palette: string[]): string;

/**
 * Draw one frame. Omit `pixelGrid` for smooth vector shapes; pass one
 * (with a `palette`) for era art — same document, same frame, two looks.
 */
export function drawBurst(ctx: any, frame: BurstFrameData, options?: {
  scale?: number;
  pixelGrid?: number;
  palette?: string[];
  alpha?: number;
}): void;

/** Bake the burst into one horizontal strip of cells. Never assumes a
 *  DOM: the canvas comes from the factory you pass. */
export function bakeBurstSheet(burst: BurstDefinition, options: {
  createCanvas: (width: number, height: number) => any;
  fps?: number;
  size?: number;
  scale?: number;
  pixelGrid?: number;
  palette?: string[];
}): { canvas: any; frames: number; size: number; fps: number; duration: number };

/** One frame as an SVG string — the vector export. */
export function burstToSvg(burst: BurstDefinition, time: number, options?: {
  size?: number;
  pixelGrid?: number;
  palette?: string[];
}): string;

// -- documents -----------------------------------------------------------

export function defineBurstFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<BurstDefinition & { format: string; savedAt: string }>;
export function newBurstDocument(format: DocumentFormat<any>, name?: string): any;
