// Hand-written declarations, like the rest of this package: the runtime is
// plain ES modules, these exist for the TypeScript consumers, and
// `npm run typecheck` keeps them honest.

export const SFX_VERSION: 1;

export type SfxWave = "square" | "triangle" | "saw" | "noise" | "sine";
export type SfxNoiseMode = "long" | "short";

export const SFX_WAVES: readonly SfxWave[];
export const SFX_NOISE_MODES: readonly SfxNoiseMode[];
export const SFX_PRESETS: readonly string[];

/** [min, max, default] per numeric parameter — the sanitizer clamps to these and a designer builds its sliders from them. */
export const SFX_RANGES: Record<string, readonly [number, number, number]>;

/** A control in the sound designer: what it is called and how it renders. */
export interface SfxField {
  readonly key: string;
  readonly label: string;
  readonly type: "range" | "enum";
  /** enum only. */
  readonly options?: readonly string[];
  /** range only. */
  readonly step?: number;
  readonly decimals?: number;
  readonly unit?: string;
  /** Only meaningful for these waveforms. Absent means always. */
  readonly waves?: readonly SfxWave[];
}

export interface SfxFieldGroup {
  readonly title: string;
  readonly fields: readonly SfxField[];
}

/**
 * The presentation half of the schema: SFX_RANGES says what a value may be,
 * this says what a control for it looks like. Grouped as a designer lays out.
 */
export const SFX_FIELDS: readonly SfxFieldGroup[];

/** Every field, ungrouped. */
export const SFX_FIELD_LIST: readonly SfxField[];

/** Whether a field applies to a waveform. No `waves` list means always. */
export function sfxFieldApplies(field: { waves?: readonly string[] }, wave: string): boolean;

export interface SfxDefinition {
  version: number;
  name: string;
  /** Starts the noise LFSR; nothing else reads it. */
  seed: number;
  wave: SfxWave;
  noiseMode: SfxNoiseMode;
  /** Start pitch, Hz. For noise this is the LFSR clock, heard as roughness. */
  frequency: number;
  /** Hz. A slide that reaches it ends the sound. 0 disables. */
  minFrequency: number;
  /** Octaves per second. */
  slide: number;
  /** Octaves per second, per second. */
  deltaSlide: number;
  /** Semitones, peak. */
  vibratoDepth: number;
  /** Hz. */
  vibratoRate: number;
  /** Semitones jumped once arpTime elapses. 0 disables. */
  arpAmount: number;
  /** Seconds from trigger to the jump. */
  arpTime: number;
  /** Square high fraction. The NES offered .125, .25, .5, .75. */
  duty: number;
  /** Duty change per second. */
  dutySweep: number;
  attack: number;
  sustain: number;
  decay: number;
  /** Extra gain at the top of sustain, fading over it. */
  punch: number;
  /** Hz. Re-triggers pitch, duty and arpeggio without touching the envelope. 0 disables. */
  repeatRate: number;
  /** Milliseconds of delayed copy. */
  flangerOffset: number;
  /** Milliseconds per second. */
  flangerSweep: number;
  /** Hz. At the top of its range the filter is bypassed. */
  lowPassCutoff: number;
  /** Octaves per second on the cutoff. */
  lowPassSweep: number;
  /** 0 dull to 1 ringing. */
  resonance: number;
  /** Hz. 0 disables. */
  highPassCutoff: number;
  /** Octaves per second on the cutoff. */
  highPassSweep: number;
  /** Output quantized to this many bits. 16 is clean. */
  bitDepth: number;
  /** Each source sample held this many output samples. 1 is off. */
  sampleHold: number;
  volume: number;
}

/** Deterministic 2^x from audited series — exported because the tests audit it. */
export function exp2(x: number): number;

export function normalizeSfx(input?: unknown): SfxDefinition;
export function createDefaultSfx(name?: string): SfxDefinition;
export function sfxDuration(definition: SfxDefinition | unknown): number;
export function renderSfx(definition: SfxDefinition | unknown, options?: { sampleRate?: number }): Float32Array;
export function createSfxPreset(name: string, seed?: number): SfxDefinition;
export function randomSfx(seed: number): SfxDefinition;
export function mutateSfx(definition: SfxDefinition | unknown, seed: number, amount?: number): SfxDefinition;
export function samplesToWav(samples: Float32Array, sampleRate?: number): ArrayBuffer;
export function sfxToWav(definition: SfxDefinition | unknown, options?: { sampleRate?: number }): ArrayBuffer;

export interface SfxPlayer {
  enabled: boolean;
  readonly supported: boolean;
  /** Render through the cache without playing — pre-warm during a load screen. */
  render(definition: SfxDefinition | unknown, sampleRate: number): Float32Array;
  play(definition: SfxDefinition | unknown, options?: { volume?: number }): boolean;
  resume(): Promise<void>;
  setMasterGain(value: number): void;
  destroy(): void;
}

export function createSfxPlayer(options?: {
  masterGain?: number;
  enabled?: boolean;
  cacheSize?: number;
  AudioContextClass?: unknown;
}): SfxPlayer;

// -- document --

import type { DocumentFormat, ReportSink } from "../core/index.js";

/** A sound in document form: the definition plus the envelope. */
export type SfxDocument = SfxDefinition & { format: string; savedAt: string };

export function defineSfxFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<SfxDocument>;

export function newSfxDocument(
  format: DocumentFormat<SfxDocument>,
  name?: string,
): SfxDocument;

// -- renderer --

/**
 * An integer fold over everything that changes a render. `name` is excluded,
 * because renaming a sound does not change how it sounds.
 */
export function sfxRenderKey(sfx: SfxDefinition, sampleRate: number): number;

export interface SfxRenderer {
  /**
   * Render off the main thread.
   *
   * Resolves with the samples, or with `null` when a later call overtook this
   * one — the normal outcome for every intermediate position of a dragged
   * slider. Never rejects: a worker that fails falls back to this thread.
   */
  render(
    definition: SfxDefinition | unknown,
    options?: { sampleRate?: number },
  ): Promise<Float32Array | null>;
  /** Render here and now — for pre-warming a cache during a load screen. */
  renderSync(definition: SfxDefinition | unknown, options?: { sampleRate?: number }): Float32Array;
  /** Whether renders are actually leaving this thread. */
  readonly offThread: boolean;
  readonly busy: boolean;
  readonly stats: { onThread: number; offThread: number; cached: number };
  clearCache(): void;
  destroy(): void;
}

export function createSfxRenderer(options?: {
  sampleRate?: number;
  cacheSize?: number;
  /** Force the worker off — for tests, and hosts that would rather not spend a thread. */
  useWorker?: boolean;
  WorkerImpl?: unknown;
  workerUrl?: URL | string;
}): SfxRenderer;
