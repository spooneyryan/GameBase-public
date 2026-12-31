// Hand-written declarations, like the rest of this package: the runtime is
// plain ES modules, these exist for the TypeScript consumers, and
// `npm run typecheck` keeps them honest.

import type { DocumentFormat, ReportSink } from "../core/index.js";

// -- tone --

export type ToneWave = "square" | "triangle" | "saw" | "sine" | "noise";
export type ToneNoiseMode = "long" | "short";

export const TONE_WAVES: readonly ToneWave[];
export const TONE_NOISE_MODES: readonly ToneNoiseMode[];
/** The built-in tones, by name. */
export const TONE_PRESETS: readonly string[];

/** [min, max, default] per numeric parameter — the sanitizer clamps to these and a designer builds its sliders from them. */
export const TONE_RANGES: Record<string, readonly [number, number, number]>;

/** A control in the tone designer: what it is called and how it renders. */
export interface ToneField {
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
  readonly waves?: readonly ToneWave[];
}

export interface ToneFieldGroup {
  readonly title: string;
  readonly fields: readonly ToneField[];
}

/** The presentation half of the schema, grouped as a designer lays out. */
export const TONE_FIELDS: readonly ToneFieldGroup[];
/** Every field, ungrouped. */
export const TONE_FIELD_LIST: readonly ToneField[];
/** Whether a field applies to a waveform. No `waves` list means always. */
export function toneFieldApplies(field: { waves?: readonly string[] }, wave: string): boolean;

/** One instrument: a gated synth voice. */
export interface ToneDefinition {
  name: string;
  wave: ToneWave;
  noiseMode: ToneNoiseMode;
  /** Starts the noise shift register; nothing else reads it. */
  seed: number;
  /** Square high fraction. */
  duty: number;
  /** Cents between the two oscillators. 0 is one oscillator. */
  detune: number;
  /** The modulator's frequency, as a multiple of the note's. */
  fmRatio: number;
  /** Modulation index, in radians of phase. 0 disables. */
  fmDepth: number;
  /** Seconds for the index to fall to silence. 0 holds it. */
  fmDecay: number;
  /** Seconds, silence to full. */
  attack: number;
  /** Seconds, full to the sustain level. */
  decay: number;
  /** Level held while the key is down, 0..1. 0 is a plucked or struck sound. */
  sustain: number;
  /** Seconds to fall 60 dB once the key is let go. */
  release: number;
  /** Semitones the note starts away from its pitch. */
  pitchEnv: number;
  /** Seconds for that offset to close. */
  pitchDecay: number;
  /** Semitones, peak. */
  vibratoDepth: number;
  /** Hz. */
  vibratoRate: number;
  /** Seconds before the vibrato arrives. */
  vibratoDelay: number;
  /** Hz. At the top of its range, with no envelope, the filter is bypassed. */
  lowPassCutoff: number;
  /** 0 dull to 1 ringing. */
  resonance: number;
  /** Octaves the envelope opens (or, negative, closes) the cutoff. */
  filterEnv: number;
  volume: number;
}

export function normalizeTone(input?: unknown): ToneDefinition;
/** A built-in tone by name. An unknown name comes back as the default square. */
export function createTonePreset(name: string): ToneDefinition;
/** The time constant of a tone's release, in seconds — what `AudioParam.setTargetAtTime` takes. */
export function toneReleaseConstant(tone: ToneDefinition | unknown): number;

/** Hz for a MIDI note number: 69 is 440. */
export function pitchToFrequency(pitch: number): number;
/** "C4" for 60. */
export function pitchName(pitch: number): string;
/** Whether a MIDI note number is a black key. */
export function pitchIsSharp(pitch: number): boolean;

/** One sounding note. */
export interface ToneVoice {
  /** Whether the voice has nothing left to say. */
  readonly done: boolean;
  readonly released: boolean;
  /** Let the key go: the voice fades over the tone's release, then is done. */
  release(): void;
  /**
   * MIX `count` samples into `out` from `offset` — adds, never assigns.
   * Returns whether the voice is still sounding afterwards.
   */
  render(out: Float32Array, offset?: number, count?: number, gain?: number): boolean;
}

export function createToneVoice(
  definition: ToneDefinition | unknown,
  options?: { pitch?: number; velocity?: number; sampleRate?: number },
): ToneVoice;

/** One note, start to silence: held for `seconds`, released, and rendered until it has faded. */
export function renderTone(
  definition: ToneDefinition | unknown,
  options?: { pitch?: number; velocity?: number; seconds?: number; sampleRate?: number },
): Float32Array;

// -- contract --

export const SONG_VERSION: 1;
/** Ticks in a beat: the unit every position in a song is written in. */
export const SONG_TICKS_PER_BEAT: 96;
export const SONG_RANGES: Record<"bpm" | "beatsPerBar" | "volume", readonly [number, number, number]>;
export const SONG_LIMITS: Readonly<{
  tones: number;
  tracks: number;
  patterns: number;
  clips: number;
  /** Notes in one pattern. */
  notes: number;
  /** Beats in one pattern. */
  beats: number;
}>;

export type SongTone = ToneDefinition & { id: string };

export interface SongTrack {
  id: string;
  name: string;
  /** Id of one of the song's tones. */
  tone: string;
  volume: number;
  muted: boolean;
}

export interface SongNote {
  /** Ticks from the start of the pattern. */
  at: number;
  /** MIDI note number, 0..127. */
  pitch: number;
  /** Ticks. */
  length: number;
  /** 0..1. */
  velocity: number;
}

export interface SongPattern {
  id: string;
  name: string;
  /** Length, in beats. */
  beats: number;
  /** Sorted by `at`, then pitch. */
  notes: SongNote[];
}

export interface SongClip {
  id: string;
  /** Id of a track. */
  track: string;
  /** Id of a pattern. */
  pattern: string;
  /** Ticks from the start of the song; a whole beat. */
  at: number;
}

export interface SongDefinition {
  version: number;
  name: string;
  /** Beats per minute. */
  bpm: number;
  beatsPerBar: number;
  /** 0..1, the master fader. */
  volume: number;
  tones: SongTone[];
  tracks: SongTrack[];
  patterns: SongPattern[];
  clips: SongClip[];
}

export function normalizeSong(input?: unknown): SongDefinition;
/** One track, one tone, and two empty bars to write in. */
export function createDefaultSong(name?: string): SongDefinition;
/** A fresh id for a list of things that have ids: the lowest unused `prefix` + number. */
export function nextSongId(items: readonly { id?: string }[] | unknown, prefix: string): string;

/** Seconds in one tick at the song's tempo. */
export function songTickSeconds(song: { bpm?: number } | unknown): number;
/** Ticks in one bar. */
export function songBarTicks(song: { beatsPerBar?: number } | unknown): number;
/** The song's length in ticks: the end of its last clip, carried up to a bar line. */
export function songLength(song: SongDefinition): number;
/** The song's length in seconds, not counting the last notes ringing out. */
export function songDuration(song: SongDefinition): number;

/** One note at its place on the song's timeline. */
export interface SongEvent {
  /** Ticks from the start of the song. */
  at: number;
  length: number;
  pitch: number;
  velocity: number;
  /** Index into `song.tracks`. */
  track: number;
  tone: SongTone;
  /** The track's fader. */
  gain: number;
}

/** Every note the song sounds, in order. Muted tracks are left out. */
export function songEvents(song: SongDefinition): SongEvent[];

// -- stream --

/** The level every voice is mixed at before the song's own volume. */
export const SONG_HEADROOM: number;
/** Voices sounding at once; past this the oldest is dropped. */
export const SONG_MAX_VOICES: number;

/** A note where the mixer wants it: placed in whole samples. */
export interface StreamNote {
  /** Samples from the start of the piece. */
  start: number;
  /** Samples the key is down. */
  hold: number;
  /** MIDI note number. */
  pitch: number;
  /** 0..1. */
  velocity: number;
  tone: ToneDefinition | unknown;
  gain: number;
}

/**
 * Notes placed in samples, summed a block at a time: the mixer under a song's
 * stream and a MIDI file's.
 */
export interface NoteStream {
  readonly sampleRate: number;
  /** The piece's length in samples; where a looping stream turns round. */
  readonly lengthSamples: number;
  /** Samples from the start of the piece to the next one to be rendered. */
  readonly cursor: number;
  /** True once a stream that does not loop has played its last note out. */
  readonly done: boolean;
  readonly voices: number;
  /** Whether the stream turns round at the end. May be set while it plays. */
  loop: boolean;
  /** The level of the whole mix. May be set while it plays. */
  gain: number;
  /** Move to a sample. Sounding notes are dropped. */
  seek(sample: number): void;
  /** Give up the sounding voices to the stream that replaces this one. */
  handOff(): unknown[];
  /** Fill `count` samples of `out` from `offset`, overwriting. Returns how many were written. */
  render(out: Float32Array, offset?: number, count?: number): number;
}

export function createNoteStream(
  /** Sorted by `start`. */
  notes: readonly StreamNote[],
  options?: {
    sampleRate?: number;
    lengthSamples?: number;
    gain?: number;
    /** Where to begin, in samples. Below zero is a lead-in before the piece, heard once even when it loops. */
    from?: number;
    loop?: boolean;
    carry?: { handOff(): unknown[] };
  },
): NoteStream;

export interface SongStream {
  readonly sampleRate: number;
  /** The song's length in samples; where a looping stream turns round. */
  readonly lengthSamples: number;
  readonly samplesPerTick: number;
  /** Samples from the start of the song to the next one to be rendered. */
  readonly cursor: number;
  /** The same, in ticks. */
  readonly position: number;
  /** True once a stream that does not loop has played its last note out. */
  readonly done: boolean;
  readonly voices: number;
  readonly loop: boolean;
  seek(tick: number): void;
  /** Give up the sounding voices to the stream that replaces this one. */
  handOff(): unknown[];
  /**
   * Fill `count` samples of `out` from `offset`, overwriting. Returns how many
   * were written — fewer than asked only when there is nothing left to play.
   */
  render(out: Float32Array, offset?: number, count?: number): number;
}

export function createSongStream(
  definition: SongDefinition | unknown,
  options?: {
    sampleRate?: number;
    /**
     * Where to begin, in ticks. Below zero is a count-in: the metronome on
     * every beat before the song starts, whether or not `click` is on, and
     * heard once even when the song loops. `-songBarTicks(song)` is one bar.
     */
    from?: number;
    loop?: boolean;
    /** Add a metronome. */
    click?: boolean;
    /** A stream this one replaces; its sounding notes move here. */
    carry?: { handOff(): unknown[] };
  },
): SongStream;

/**
 * Run a stream to its end and return everything it played. With `loop` the
 * buffer is exactly the piece's length and the last notes' ring-out is folded
 * onto the opening. The stream should be at its start, and not itself looping.
 */
export function renderStream(
  stream: {
    readonly sampleRate: number;
    readonly lengthSamples: number;
    readonly done: boolean;
    render(out: Float32Array, offset?: number, count?: number): number;
  },
  options?: { loop?: boolean },
): Float32Array;

/**
 * The whole song as samples. With `loop` the buffer is exactly the song's
 * length and the last notes' ring-out is folded onto the opening, so it
 * repeats without a seam.
 */
export function renderSong(
  definition: SongDefinition | unknown,
  options?: { sampleRate?: number; loop?: boolean },
): Float32Array;

/** Render a song straight to a WAV file body: sixteen-bit mono PCM. */
export function songToWav(
  definition: SongDefinition | unknown,
  options?: { sampleRate?: number; loop?: boolean },
): ArrayBuffer;

// -- player --

export interface SongPlayer {
  enabled: boolean;
  readonly supported: boolean;
  /** Whether a song, or a stream, is playing. */
  readonly playing: boolean;
  /**
   * Where the piece is: what is being heard now. In ticks for a song; in
   * seconds for a stream that has no ticks.
   */
  readonly position: number;
  /** The same, in seconds, whatever is playing. */
  readonly time: number;
  /** The stream being played, or null. */
  readonly stream: unknown;
  /** Keys currently sounding, released ones included until they have faded. */
  readonly liveVoices: number;
  /**
   * Play a song from a tick, replacing whatever song was playing. A `from`
   * below zero counts in: the metronome on every beat until the song starts,
   * with `position` negative until it does.
   */
  play(song: SongDefinition | unknown, options?: { from?: number; loop?: boolean; click?: boolean }): boolean;
  /**
   * Play any stream of this module's shape through the queue a song plays
   * through, replacing whatever was playing. The stream is asked for because
   * it has to be rendered at the context's sample rate. `onEnd` is called
   * when this stream plays out, not when it is stopped or replaced.
   */
  playStream(
    create: (sampleRate: number) => {
      readonly sampleRate: number;
      readonly lengthSamples: number;
      readonly cursor: number;
      readonly loop: boolean;
      render(out: Float32Array, offset?: number, count?: number): number;
    } | null,
    options?: { onEnd?: () => void },
  ): boolean;
  /** Swap the document under a song that is playing; sounding notes finish as they were. */
  update(song: SongDefinition | unknown): void;
  /** Stop the song. Held keys are left alone. */
  stop(): void;
  /** Stop, and forget where the song was. */
  rewind(): void;
  /** Press a key. Returns an id for `noteOff`; 0 when no sound could start. */
  noteOn(tone: ToneDefinition | unknown, pitch: number, velocity?: number): number;
  noteOff(id: number): void;
  allNotesOff(): void;
  resume(): Promise<void>;
  setMasterGain(value: number): void;
  destroy(): void;
}

export function createSongPlayer(options?: {
  masterGain?: number;
  enabled?: boolean;
  /** Seconds of audio kept queued ahead of the clock. */
  lookahead?: number;
  /** Samples rendered per block. */
  blockSamples?: number;
  /** A song that was not looping has finished. */
  onEnd?: () => void;
  AudioContextClass?: unknown;
  setTimer?: (tick: () => void, ms: number) => unknown;
  clearTimer?: (handle: any) => void;
}): SongPlayer;

// -- midi --

/** A song as a Standard MIDI File: format 1, one MIDI track per song track. */
export function songToMidi(definition: SongDefinition | unknown): Uint8Array;

/** One note of a MIDI file, in seconds by the file's own tempo map. */
export interface MidiNote {
  /** Seconds from the start of the piece. */
  time: number;
  /** Seconds the key is down, the sustain pedal included. */
  duration: number;
  /** The same start, in the file's own ticks. */
  tick: number;
  /** The same length, in the file's own ticks. */
  ticks: number;
  /** MIDI note number, 0..127. */
  key: number;
  /** 0..1. */
  velocity: number;
  /** 0..15. Nine is the drum channel. */
  channel: number;
  /** The General MIDI programme the channel was on when the key was struck. */
  program: number;
  /** 0..1: the channel's volume and expression when the key was struck. */
  level: number;
  /** Index into the sequence's `parts`. */
  part: number;
}

/** A MIDI track and channel that plays notes. */
export interface MidiPart {
  /** The MIDI track's name, when it has one. */
  name: string;
  /** Which MIDI track of the file. */
  track: number;
  channel: number;
  /** The programme of its first note. */
  program: number;
  drums: boolean;
  /** How many notes it plays. */
  notes: number;
}

/** What a MIDI file says to play. */
export interface MidiSequence {
  /** The file's own title, or "". */
  name: string;
  format: number;
  /** The file's resolution; 0 for a file timed in SMPTE frames. */
  ticksPerBeat: number;
  /** Seconds: the end of the longest track, and never before the last key comes up. */
  duration: number;
  /** The first tempo. */
  bpm: number;
  beatsPerBar: number;
  /** Every tempo, in order. */
  tempos: { tick: number; time: number; bpm: number }[];
  /** In the file's order. */
  parts: MidiPart[];
  /** In the order they sound. */
  notes: MidiNote[];
}

/**
 * Read a Standard MIDI File as what it says to play. All tracks are heard on
 * one clock: tempo changes move every track, programme changes reach a
 * channel's notes in any track, a key let go under the sustain pedal sounds
 * until the pedal comes up, and channel volume and expression are read where
 * each note starts. Throws a `DocumentError` — `invalid` or `empty`.
 */
export function parseMidi(input: ArrayBuffer | ArrayBufferView): MidiSequence;

/** The built-in tone nearest a General MIDI programme, by name: the family, not the instrument. */
export function midiProgramTone(program: number): string;
/** The drum tone, and the pitch to play it at, for a key of the General MIDI drum channel. */
export function midiDrumTone(key: number): { tone: string; pitch: number };

/**
 * A Standard MIDI File as a song, for the designer to open and edit; only the
 * first tempo is kept. Throws a `DocumentError` — `invalid`, `unsupported`
 * or `empty` — for bytes that cannot become one. To play a file as it was
 * written, use `createMidiPlayer`.
 */
export function midiToSong(input: ArrayBuffer | ArrayBufferView, options?: { name?: string }): SongDefinition;

// -- midi player --

/** The level every voice of a MIDI file is mixed at. */
export const MIDI_HEADROOM: number;

/** What a `tones` function is asked about: a programme, or a key of the drum channel. */
export interface MidiToneRequest {
  program: number;
  channel: number;
  drums: boolean;
  /** The key, for a drum; the first key heard on the programme otherwise. */
  key: number;
}

/**
 * The instrument for a programme or a drum key: a tone, the name of a
 * built-in one, `null` for silence, or nothing to take the General MIDI
 * choice.
 */
export type MidiTones = (note: MidiToneRequest) => ToneDefinition | string | null | undefined | void;

export interface MidiStream {
  readonly sampleRate: number;
  /** The file's length in seconds, not counting the last notes ringing out. */
  readonly duration: number;
  /** The same in samples; where a looping stream turns round. */
  readonly lengthSamples: number;
  /** Samples from the start of the file to the next one to be rendered. */
  readonly cursor: number;
  /** The same, in seconds. */
  readonly position: number;
  /** True once a stream that does not loop has played its last note out. */
  readonly done: boolean;
  readonly voices: number;
  /** May be set while the stream plays. */
  loop: boolean;
  /** 0..1. May be set while the stream plays. */
  volume: number;
  /** Move to a moment, in seconds. */
  seek(seconds: number): void;
  render(out: Float32Array, offset?: number, count?: number): number;
}

/** A MIDI file — its bytes, or what `parseMidi` made of them — as a stream of samples. */
export function createMidiStream(
  input: ArrayBuffer | ArrayBufferView | MidiSequence,
  options?: {
    sampleRate?: number;
    /** Where to begin, in seconds. */
    from?: number;
    loop?: boolean;
    volume?: number;
    tones?: MidiTones;
  },
): MidiStream;

/**
 * A whole MIDI file as samples. With `loop` the buffer is exactly the file's
 * length and repeats without a seam: a `createMusic` track's `render`.
 */
export function renderMidi(
  input: ArrayBuffer | ArrayBufferView | MidiSequence,
  options?: { sampleRate?: number; loop?: boolean; volume?: number; tones?: MidiTones },
): Float32Array;

export type MidiLoadResult =
  | { ok: true; sequence: MidiSequence }
  | { ok: false; error: "fetch-failed" | "invalid" | "empty" | "superseded" };

export interface MidiPlayer {
  readonly supported: boolean;
  /** The song player this one sounds through. */
  readonly player: SongPlayer;
  readonly loaded: boolean;
  /** What the loaded file says. Null until one is loaded. */
  readonly sequence: MidiSequence | null;
  /** The loaded file's length in seconds; 0 with nothing loaded. */
  readonly duration: number;
  readonly playing: boolean;
  /** Whether it was paused part-way, and `play()` would carry on from there. */
  readonly paused: boolean;
  /** Seconds into the file: what is being heard now, or where it is paused. */
  readonly time: number;
  /** May be changed while the file plays. */
  loop: boolean;
  /** 0..1. May be changed while the file plays. */
  volume: number;
  /**
   * Load a file: a URL to fetch, bytes, a `File` or `Blob`, a `Response`, or
   * a sequence. Never rejects; a failure is `{ ok: false, error }` and a
   * `midi.load-failed` report, and the file already loaded stays loaded.
   */
  load(source: string | URL | ArrayBuffer | ArrayBufferView | Blob | Response | MidiSequence): Promise<MidiLoadResult>;
  /** Play from where it was paused, or from the top. False with nothing loaded, or no audio. */
  play(options?: { from?: number; loop?: boolean }): boolean;
  /** Stop where it is; `play()` carries on from there. */
  pause(): void;
  /** Stop, and go back to the top. */
  stop(): void;
  /** Move to a moment in the file, in seconds. A playing file keeps playing from there. */
  seek(seconds: number): void;
  resume(): Promise<void>;
  /** Stop and let go of the file. A song player that was handed in is left running. */
  destroy(): void;
}

/**
 * A MIDI file player. It sounds through a song player: its own, made from the
 * remaining options, or one the game already has.
 */
export function createMidiPlayer(options?: {
  player?: SongPlayer;
  volume?: number;
  loop?: boolean;
  tones?: MidiTones;
  /** A file that was not looping has finished. */
  onEnd?: () => void;
  report?: ReportSink;
  fetch?: (url: string) => Promise<{ ok: boolean; status?: number; arrayBuffer(): Promise<ArrayBuffer> }>;
  masterGain?: number;
  enabled?: boolean;
  lookahead?: number;
  blockSamples?: number;
  AudioContextClass?: unknown;
  setTimer?: (tick: () => void, ms: number) => unknown;
  clearTimer?: (handle: any) => void;
}): MidiPlayer;

// -- document --

/** A song in document form: the definition plus the envelope. */
export type SongDocument = SongDefinition & { format: string; savedAt: string };

export function defineSongFormat(options?: {
  format?: string;
  maxBytes?: number;
  migrate?: (raw: any, fromVersion: number) => any;
  report?: ReportSink;
}): DocumentFormat<SongDocument>;

export function newSongDocument(format: DocumentFormat<SongDocument>, name?: string): SongDocument;

// -- samples --

/** "First Light": four bars, six tracks, every part of a song in use. */
export function sampleSong(): SongDefinition;
