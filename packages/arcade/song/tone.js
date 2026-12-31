// A tone: one instrument, as a document plus arithmetic.
//
// `sfx/synth` renders a sound whose envelope is its whole life — a coin, a
// laser — and that is the wrong shape for music, where a note lasts as long
// as the key is held. A tone is the same idea with a gate: an oscillator, an
// ADSR, a filter, and a voice that sounds until it is released. Everything
// else is kept from the sound designer on purpose. The square has a duty
// cycle, the triangle is the NES's 32-step staircase, noise is the 15-bit
// shift register clocked at a pitch, `sin` comes from `core/trig` and octaves
// from the synth's own `exp2`, so a tone renders the same samples on every
// machine and a song is a shareable artifact the way a level is.
//
// The parameter model is borrowed from Music Trainer's synth patch (two
// detuned oscillators into a filter with an envelope amount, an ADSR, a
// vibrato LFO), with one addition that earns a whole family of instruments
// for three sliders: a sine modulating the oscillator's phase. That is the
// two-operator FM of the Mega Drive's sound chip, and it is where the bells,
// electric pianos, marimbas and metallic basses come from that no filter can
// make out of a square wave.
//
// Nothing here touches an AudioContext. `createToneVoice` returns a voice
// that mixes samples into a buffer a block at a time, which is what lets one
// implementation serve a whole-song render in node, a song streamed while it
// is edited, and a key held down for as long as a person likes.

import { sin } from "../core/trig.js";
import { exp2 } from "../sfx/synth.js";

/** @typedef {"square" | "triangle" | "saw" | "sine" | "noise"} ToneWave */
/** @typedef {"long" | "short"} ToneNoiseMode */

/** The waves, in the order a designer should meet them. */
export const TONE_WAVES = ["square", "triangle", "saw", "sine", "noise"];
export const TONE_NOISE_MODES = ["long", "short"];

/**
 * One range per numeric parameter: [min, max, default]. The sanitizer clamps
 * to these and a designer builds its sliders from them.
 */
export const TONE_RANGES = {
  seed: [1, 32767, 1],
  duty: [0.05, 0.95, 0.5],
  detune: [0, 50, 0],
  fmRatio: [0.25, 12, 2],
  fmDepth: [0, 12, 0],
  fmDecay: [0, 4, 0],
  attack: [0, 2, 0.005],
  decay: [0.005, 4, 0.2],
  sustain: [0, 1, 0.7],
  release: [0.01, 4, 0.15],
  pitchEnv: [-48, 48, 0],
  pitchDecay: [0.005, 2, 0.05],
  vibratoDepth: [0, 2, 0],
  vibratoRate: [0.1, 20, 5.5],
  vibratoDelay: [0, 2, 0.15],
  lowPassCutoff: [100, 20000, 20000],
  resonance: [0, 1, 0],
  filterEnv: [-8, 8, 0],
  volume: [0, 1, 0.6],
};

/**
 * How those parameters are presented, grouped as a designer lays them out.
 * The same table shape as `SFX_FIELDS`, for the same reason: what a control
 * is called and how it steps belongs beside what its value may be.
 */
export const TONE_FIELDS = Object.freeze([
  {
    title: "Oscillator",
    fields: Object.freeze([
      { key: "wave", label: "Wave", type: "enum", options: TONE_WAVES },
      { key: "noiseMode", label: "LFSR mode", type: "enum", options: TONE_NOISE_MODES, waves: ["noise"] },
      { key: "duty", label: "Duty cycle", type: "range", step: 0.005, decimals: 3, waves: ["square"] },
      { key: "detune", label: "Detune", type: "range", step: 1, decimals: 0, unit: " ct", waves: ["square", "triangle", "saw", "sine"] },
    ]),
  },
  {
    title: "FM",
    fields: Object.freeze([
      { key: "fmDepth", label: "FM depth", type: "range", step: 0.05, decimals: 2, waves: ["square", "triangle", "saw", "sine"] },
      { key: "fmRatio", label: "FM ratio", type: "range", step: 0.25, decimals: 2, unit: "×", waves: ["square", "triangle", "saw", "sine"] },
      { key: "fmDecay", label: "FM decay", type: "range", step: 0.01, decimals: 2, unit: "s", waves: ["square", "triangle", "saw", "sine"] },
    ]),
  },
  {
    title: "Envelope",
    fields: Object.freeze([
      { key: "attack", label: "Attack", type: "range", step: 0.005, decimals: 3, unit: "s" },
      { key: "decay", label: "Decay", type: "range", step: 0.005, decimals: 3, unit: "s" },
      { key: "sustain", label: "Sustain", type: "range", step: 0.01, decimals: 2 },
      { key: "release", label: "Release", type: "range", step: 0.01, decimals: 2, unit: "s" },
    ]),
  },
  {
    title: "Pitch",
    fields: Object.freeze([
      { key: "pitchEnv", label: "Pitch drop", type: "range", step: 1, decimals: 0, unit: " st" },
      { key: "pitchDecay", label: "Drop time", type: "range", step: 0.005, decimals: 3, unit: "s" },
      { key: "vibratoDepth", label: "Vibrato depth", type: "range", step: 0.01, decimals: 2, unit: " st" },
      { key: "vibratoRate", label: "Vibrato rate", type: "range", step: 0.1, decimals: 1, unit: "Hz" },
      { key: "vibratoDelay", label: "Vibrato delay", type: "range", step: 0.01, decimals: 2, unit: "s" },
    ]),
  },
  {
    title: "Filter",
    fields: Object.freeze([
      { key: "lowPassCutoff", label: "Low-pass cutoff", type: "range", step: 50, decimals: 0, unit: "Hz" },
      { key: "resonance", label: "Resonance", type: "range", step: 0.01, decimals: 2 },
      { key: "filterEnv", label: "Envelope to cutoff", type: "range", step: 0.1, decimals: 1, unit: " oct" },
    ]),
  },
  {
    title: "Output",
    fields: Object.freeze([
      { key: "volume", label: "Volume", type: "range", step: 0.01, decimals: 2 },
    ]),
  },
]);

/** Every field, ungrouped. */
export const TONE_FIELD_LIST = Object.freeze(TONE_FIELDS.flatMap((group) => [...group.fields]));

/**
 * Whether a field applies to a waveform. No `waves` list means always.
 *
 * @param {{waves?: readonly string[]}} field
 * @param {string} wave
 */
export function toneFieldApplies(field, wave) {
  return !field.waves || field.waves.includes(wave);
}

/**
 * @typedef {object} ToneDefinition
 * @property {string} name
 * @property {ToneWave} wave
 * @property {ToneNoiseMode} noiseMode
 * @property {number} seed Starts the noise shift register; nothing else reads it.
 * @property {number} duty Square high fraction.
 * @property {number} detune Cents between the two oscillators. 0 is one oscillator.
 * @property {number} fmRatio The modulator's frequency, as a multiple of the note's.
 * @property {number} fmDepth Modulation index, in radians of phase. 0 disables.
 * @property {number} fmDecay Seconds for the index to fall to silence. 0 holds it.
 * @property {number} attack Seconds, silence to full.
 * @property {number} decay Seconds, full to the sustain level.
 * @property {number} sustain Level held while the key is down, 0..1. 0 is a plucked or struck sound.
 * @property {number} release Seconds to fall 60 dB once the key is let go.
 * @property {number} pitchEnv Semitones the note starts away from its pitch. A kick drum is +36.
 * @property {number} pitchDecay Seconds for that offset to close.
 * @property {number} vibratoDepth Semitones, peak.
 * @property {number} vibratoRate Hz.
 * @property {number} vibratoDelay Seconds before the vibrato arrives.
 * @property {number} lowPassCutoff Hz. At the top of its range, with no envelope, the filter is bypassed.
 * @property {number} resonance 0 dull to 1 ringing.
 * @property {number} filterEnv Octaves the envelope opens (or, negative, closes) the cutoff.
 * @property {number} volume 0..1.
 */

const toneClamp = (value, min, max) => Math.max(min, Math.min(max, value));

const toneNumber = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

/**
 * Clamp, never throw: unrecognizable input comes back as the default tone,
 * numbers land inside TONE_RANGES, and the result is a fresh object.
 *
 * @param {unknown} [input]
 * @returns {ToneDefinition}
 */
export function normalizeTone(input) {
  const source = input && typeof input === "object" ? /** @type {Record<string, unknown>} */ (input) : {};
  /** @type {ToneDefinition} */
  const tone = {
    name: typeof source.name === "string" ? source.name.slice(0, 64) : "Tone",
    wave: TONE_WAVES.includes(/** @type {string} */ (source.wave)) ? /** @type {ToneWave} */ (source.wave) : "square",
    noiseMode: TONE_NOISE_MODES.includes(/** @type {string} */ (source.noiseMode)) ? /** @type {ToneNoiseMode} */ (source.noiseMode) : "long",
    seed: 1, duty: 0, detune: 0, fmRatio: 0, fmDepth: 0, fmDecay: 0,
    attack: 0, decay: 0, sustain: 0, release: 0,
    pitchEnv: 0, pitchDecay: 0, vibratoDepth: 0, vibratoRate: 0, vibratoDelay: 0,
    lowPassCutoff: 0, resonance: 0, filterEnv: 0, volume: 0,
  };
  for (const key of Object.keys(TONE_RANGES)) {
    const [min, max, fallback] = TONE_RANGES[key];
    tone[key] = toneClamp(toneNumber(source[key], fallback), min, max);
  }
  tone.seed = Math.floor(tone.seed);
  return tone;
}

// ---------------------------------------------------------------------------
// Built-in tones. Literals, so a preset is the same instrument forever; the
// chip voices first, then the ones Music Trainer's keyboard offered, then the
// drums a noise channel and a falling sine can make.

/** @type {Record<string, Partial<ToneDefinition>>} */
const TONE_RECIPES = {
  "Square Lead": { wave: "square", duty: 0.5, decay: 0.12, sustain: 0.75, release: 0.12, vibratoDepth: 0.18, vibratoDelay: 0.22 },
  "Pulse Lead": { wave: "square", duty: 0.25, decay: 0.1, sustain: 0.7, release: 0.1 },
  "Thin Pulse": { wave: "square", duty: 0.125, decay: 0.08, sustain: 0.6, release: 0.08 },
  "Triangle Bass": { wave: "triangle", decay: 0.2, sustain: 0.9, release: 0.06, volume: 0.8 },
  "Saw Lead": { wave: "saw", detune: 8, attack: 0.02, decay: 0.15, sustain: 0.6, release: 0.3, lowPassCutoff: 4000, resonance: 0.2, filterEnv: 1.2 },
  "Synth Bass": { wave: "saw", decay: 0.18, sustain: 0.35, release: 0.08, lowPassCutoff: 500, resonance: 0.45, filterEnv: 3, volume: 0.75 },
  Piano: { wave: "triangle", attack: 0.004, decay: 1.2, sustain: 0, release: 0.25, fmDepth: 1.1, fmRatio: 2, fmDecay: 0.35 },
  "Electric Piano": { wave: "sine", attack: 0.004, decay: 1.6, sustain: 0, release: 0.3, fmDepth: 1.6, fmRatio: 1, fmDecay: 0.5, volume: 0.7 },
  Organ: { wave: "sine", attack: 0.01, decay: 0.05, sustain: 1, release: 0.08, fmDepth: 1.4, fmRatio: 2, volume: 0.5 },
  Strings: { wave: "saw", detune: 12, attack: 0.12, decay: 0.3, sustain: 0.85, release: 0.35, vibratoDepth: 0.2, vibratoRate: 5, vibratoDelay: 0.3, lowPassCutoff: 3200, volume: 0.45 },
  Pad: { wave: "saw", detune: 18, attack: 0.5, decay: 0.6, sustain: 0.8, release: 0.9, lowPassCutoff: 1400, resonance: 0.15, filterEnv: 1, volume: 0.4 },
  Flute: { wave: "sine", attack: 0.05, decay: 0.1, sustain: 0.9, release: 0.16, fmDepth: 0.35, fmRatio: 2, vibratoDepth: 0.12, vibratoDelay: 0.25, volume: 0.65 },
  Pluck: { wave: "saw", attack: 0.002, decay: 0.45, sustain: 0, release: 0.2, lowPassCutoff: 700, resonance: 0.1, filterEnv: 3.5 },
  Bell: { wave: "sine", attack: 0.001, decay: 1.8, sustain: 0, release: 1.2, fmDepth: 4.5, fmRatio: 3.5, fmDecay: 1.4, volume: 0.5 },
  Marimba: { wave: "sine", attack: 0.001, decay: 0.32, sustain: 0, release: 0.2, fmDepth: 2.2, fmRatio: 4, fmDecay: 0.06 },
  Kick: { wave: "sine", attack: 0, decay: 0.22, sustain: 0, release: 0.1, pitchEnv: 30, pitchDecay: 0.045, volume: 0.9 },
  Snare: { wave: "noise", noiseMode: "long", attack: 0, decay: 0.16, sustain: 0, release: 0.08, lowPassCutoff: 9000, volume: 0.55 },
  "Hi-Hat": { wave: "noise", noiseMode: "short", attack: 0, decay: 0.05, sustain: 0, release: 0.04, volume: 0.35 },
};

export const TONE_PRESETS = Object.keys(TONE_RECIPES);

/**
 * A built-in tone by name. An unknown name comes back as the default square.
 *
 * @param {string} name
 * @returns {ToneDefinition}
 */
export function createTonePreset(name) {
  const recipe = TONE_RECIPES[name];
  return normalizeTone({ ...recipe, name: recipe ? name : "Tone" });
}

// ---------------------------------------------------------------------------
// Pitch. MIDI note numbers, because that is what a keyboard sends and what a
// MIDI file holds: 60 is middle C, 69 is the A the orchestra tunes to.

/** Hz for a MIDI note number, in equal temperament, from the audited `exp2`. */
export function pitchToFrequency(pitch) {
  return 440 * exp2((toneClamp(toneNumber(pitch, 69), 0, 127) - 69) / 12);
}

const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** "C4" for 60: scientific pitch names, sharps only. */
export function pitchName(pitch) {
  const note = Math.round(toneClamp(toneNumber(pitch, 60), 0, 127));
  return `${PITCH_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

/** Whether a MIDI note number is a black key. */
export function pitchIsSharp(pitch) {
  return PITCH_NAMES[((Math.round(pitch) % 12) + 12) % 12].length === 2;
}

// ---------------------------------------------------------------------------
// The voice.

const TONE_TWO_PI = Math.PI * 2;

// Pitch and filter move slowly next to the audio rate, so their curves are
// recomputed every this many samples and held between. Counted from the
// voice's own first sample, never from the caller's block, which is what keeps
// a render independent of how it was chunked.
const TONE_CONTROL_SAMPLES = 32;

// Release is a fall of ten octaves of amplitude — 60 dB, the figure an
// acoustician means by a decay time — and the same figure the envelope's
// decay stage approaches its sustain level by.
const TONE_FALL_OCTAVES = 10;

/**
 * The time constant of a tone's release, in seconds: after this long the
 * level has fallen by a factor of e. A player that fades a held voice with
 * `AudioParam.setTargetAtTime` passes this, and gets the curve `release()`
 * draws.
 *
 * @param {ToneDefinition} tone
 */
export function toneReleaseConstant(tone) {
  return normalizeTone(tone).release / (TONE_FALL_OCTAVES * 0.6931471805599453);
}

// The NES noise register, as in sfx/synth: feedback from bit 0 xor bit 1, or
// bit 6 in short mode.
const stepToneNoise = (state, short) => {
  const feedback = (state ^ (state >> (short ? 6 : 1))) & 1;
  return (state >> 1) | (feedback << 14);
};

/**
 * One sounding note.
 *
 * `render` MIXES into the buffer — it adds, never assigns — so a caller sums
 * any number of voices into one block. The voice sounds, held at its sustain
 * level, until `release()`; a tone whose sustain is 0 ends by itself when its
 * decay has run out. Release fades the amplitude and nothing else: the
 * filter and the FM index follow the held envelope whether or not the key is
 * still down, which is what lets a player release a streamed voice with a
 * gain ramp and land on the same samples.
 *
 * @param {ToneDefinition | unknown} definition
 * @param {object} [options]
 * @param {number} [options.pitch] MIDI note number. Fractions are allowed.
 * @param {number} [options.velocity] 0..1, a multiplier on the tone's volume.
 * @param {number} [options.sampleRate]
 */
export function createToneVoice(definition, { pitch = 60, velocity = 1, sampleRate = 44100 } = {}) {
  const tone = normalizeTone(definition);
  const rate = toneClamp(toneNumber(sampleRate, 44100), 8000, 96000);
  const dt = 1 / rate;
  const base = pitchToFrequency(pitch);
  const level = tone.volume * toneClamp(toneNumber(velocity, 1), 0, 1);
  const noise = tone.wave === "noise";
  const shortNoise = tone.noiseMode === "short";

  // Envelope. `shape` is the attack-decay-sustain curve of a key that is never
  // let go; `fade` is 1 until release and falls after it. Their product is
  // the amplitude.
  const attackSamples = tone.attack * rate;
  const decayFactor = exp2(-TONE_FALL_OCTAVES / (tone.decay * rate));
  const releaseFactor = exp2(-TONE_FALL_OCTAVES / (tone.release * rate));
  const silence = 1 / 1024;
  let shape = attackSamples >= 1 ? 0 : 1;
  let fade = 1;
  let releasing = false;
  let finished = false;

  // Oscillators.
  const detuned = !noise && tone.detune > 0;
  const detuneFactor = detuned ? exp2(tone.detune / 1200) : 1;
  let phaseA = 0;
  let phaseB = 0;
  let lfsr = (tone.seed & 0x7fff) || 1;
  let noiseClock = 0;

  // Phase modulation.
  const fm = !noise && tone.fmDepth > 0;
  const fmFactor = fm && tone.fmDecay > 0 ? exp2(-TONE_FALL_OCTAVES / (tone.fmDecay * rate)) : 1;
  let fmIndex = tone.fmDepth / TONE_TWO_PI; // in cycles, which is what a phase is counted in here
  let fmPhase = 0;

  // Pitch movement, recomputed at the control rate.
  const bending = tone.pitchEnv !== 0;
  const bendFactor = bending ? exp2(-TONE_FALL_OCTAVES / (tone.pitchDecay * rate) * TONE_CONTROL_SAMPLES) : 1;
  let bend = tone.pitchEnv / 12; // octaves still to close
  const vibrato = tone.vibratoDepth > 0;
  const vibratoStart = tone.vibratoDelay * rate;
  let frequency = base;

  // Filter: the Chamberlin state-variable low-pass sfx/synth uses, with the
  // same two stability bounds on its coefficient.
  const filtered = tone.lowPassCutoff < 19999 || tone.filterEnv !== 0;
  const damp = toneClamp(2 * (1 - tone.resonance), 0.07, 2);
  const coefficientCap = 0.95 * (Math.sqrt(damp * damp + 4) - damp);
  const filterCeiling = rate / 6.5;
  const coefficientFor = (cutoff) =>
    Math.min(coefficientCap, 2 * sin(Math.PI * toneClamp(cutoff, 20, filterCeiling) / rate));
  let coefficient = filtered ? coefficientFor(tone.lowPassCutoff) : 0;
  let low = 0;
  let band = 0;

  const nyquistish = rate * 0.45;
  let index = 0;

  /** The wave at a phase in cycles. Phase modulation can leave it outside 0..1. */
  const waveAt = (phase) => {
    const p = phase - Math.floor(phase);
    if (tone.wave === "square") return p < tone.duty ? 1 : -1;
    if (tone.wave === "saw") return 2 * p - 1;
    if (tone.wave === "triangle") {
      const step = Math.floor(p * 32) & 31;
      return (step < 16 ? step : 31 - step) / 7.5 - 1;
    }
    return sin(TONE_TWO_PI * p);
  };

  return {
    /** Whether the voice has nothing left to say. */
    get done() { return finished; },
    get released() { return releasing; },

    /** Let the key go. The voice fades over the tone's release, then is done. */
    release() { releasing = true; },

    /**
     * Mix `count` samples into `out` starting at `offset`.
     *
     * @param {Float32Array} out
     * @param {number} [offset]
     * @param {number} [count]
     * @param {number} [gain] A multiplier for this call — a track's fader.
     * @returns {boolean} Whether the voice is still sounding afterwards.
     */
    render(out, offset = 0, count = out.length - offset, gain = 1) {
      if (finished) return false;
      const end = Math.min(out.length, offset + count);
      const mix = level * gain;
      for (let i = offset; i < end; i += 1) {
        if (index % TONE_CONTROL_SAMPLES === 0) {
          let octaves = 0;
          if (bending) { octaves += bend; bend *= bendFactor; }
          if (vibrato && index >= vibratoStart) {
            octaves += sin(TONE_TWO_PI * tone.vibratoRate * (index - vibratoStart) * dt) * tone.vibratoDepth / 12;
          }
          frequency = octaves === 0 ? base : base * exp2(toneClamp(octaves, -8, 8));
          if (tone.filterEnv !== 0) coefficient = coefficientFor(tone.lowPassCutoff * exp2(tone.filterEnv * shape));
        }

        let sample;
        if (noise) {
          // Clocked at 32× the pitch and held between clocks, as sfx/synth
          // clocks it: pitched noise, so a snare and a hat are two notes on
          // one tone.
          noiseClock += toneClamp(frequency * 32, 0, rate * 8) * dt;
          let steps = Math.min(64, Math.floor(noiseClock));
          noiseClock -= Math.floor(noiseClock);
          while (steps > 0) { lfsr = stepToneNoise(lfsr, shortNoise); steps -= 1; }
          sample = (lfsr & 1) ? 1 : -1;
        } else {
          const step = toneClamp(frequency, 0, nyquistish) * dt;
          let offsetCycles = 0;
          if (fm) {
            fmPhase += step * tone.fmRatio;
            fmPhase -= Math.floor(fmPhase);
            offsetCycles = fmIndex * sin(TONE_TWO_PI * fmPhase);
            fmIndex *= fmFactor;
          }
          phaseA += step;
          phaseA -= Math.floor(phaseA);
          sample = waveAt(phaseA + offsetCycles);
          if (detuned) {
            phaseB += step * detuneFactor;
            phaseB -= Math.floor(phaseB);
            sample = (sample + waveAt(phaseB + offsetCycles)) * 0.5;
          }
        }

        if (filtered) {
          low += coefficient * band;
          band += coefficient * (sample - low - damp * band);
          sample = low;
        }

        if (index < attackSamples) shape = (index + 1) / attackSamples;
        else shape = tone.sustain + (shape - tone.sustain) * decayFactor;
        if (releasing) fade *= releaseFactor;

        out[i] += sample * shape * fade * mix;
        index += 1;

        // A struck sound that has rung out, or a released one that has faded.
        if (fade < silence || (tone.sustain === 0 && index > attackSamples && shape < silence)) {
          finished = true;
          return false;
        }
      }
      return true;
    },
  };
}

/**
 * One note, start to silence: held for `seconds`, then released and rendered
 * until it has faded. For a designer's preview, and for anything that wants a
 * tone as a one-shot buffer.
 *
 * @param {ToneDefinition | unknown} definition
 * @param {object} [options]
 * @param {number} [options.pitch]
 * @param {number} [options.velocity]
 * @param {number} [options.seconds] How long the key is held.
 * @param {number} [options.sampleRate]
 * @returns {Float32Array}
 */
export function renderTone(definition, { pitch = 60, velocity = 1, seconds = 0.5, sampleRate = 44100 } = {}) {
  const tone = normalizeTone(definition);
  const rate = toneClamp(toneNumber(sampleRate, 44100), 8000, 96000);
  const held = Math.max(1, Math.floor(toneClamp(toneNumber(seconds, 0.5), 0.01, 30) * rate));
  const out = new Float32Array(held + Math.ceil(tone.release * rate) + 1);
  const voice = createToneVoice(tone, { pitch, velocity, sampleRate: rate });
  if (voice.render(out, 0, held)) {
    voice.release();
    voice.render(out, held);
  }
  return out;
}
