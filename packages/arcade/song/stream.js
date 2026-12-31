// Notes, turned into samples a block at a time.
//
// `createNoteStream` is the only place notes become sound. It is handed
// notes already placed in samples, starts a tone voice at each note's first
// sample and releases it at its last, and sums whatever is sounding into the
// caller's buffer. `createSongStream` is that over a song: it places the
// song's events by the song's tempo. The MIDI player places a file's notes by
// the file's own tempo map and uses the same mixer.
//
// `renderStream` runs one to the end and returns the whole piece; a player
// pulls short blocks ahead of the audio clock and can swap the document
// between two of them. Both therefore produce the same samples, and a block
// boundary is never audible, because nothing in a voice knows where one fell.
//
// Like the tone it is built from, this is arithmetic: no AudioContext, no
// clock, no `Math.random`. A song renders in node, and the same song renders
// the same bits on every machine.

import { samplesToWav } from "../sfx/synth.js";
import {
  SONG_TICKS_PER_BEAT,
  normalizeSong,
  songBarTicks,
  songEvents,
  songLength,
  songTickSeconds,
} from "./contract.js";
import { createToneVoice, normalizeTone } from "./tone.js";

/**
 * The level every voice is mixed at before the song's own volume. Voices
 * sum, so four at full level are four times too loud; this leaves room for a
 * chord and a bass line at the default faders before anything reaches the
 * ceiling. A player sounding a live key beside a song uses the same figure so
 * the two sit at one level.
 */
export const SONG_HEADROOM = 0.7;

/** Voices sounding at once. Past this the oldest is dropped, as a hardware synth would. */
export const SONG_MAX_VOICES = 48;

// The metronome is two notes on a tone nobody can edit: high on the bar line,
// lower on the other beats.
const SONG_CLICK_TONE = normalizeTone({
  name: "Click", wave: "sine", attack: 0, decay: 0.03, sustain: 0, release: 0.02, volume: 0.7,
});

/**
 * Notes placed in samples, summed a block at a time: the half of a stream
 * that does not know what a song is. `createSongStream` places a song's
 * notes by its tempo and hands them here; the MIDI player places a file's
 * notes by the file's own tempo map and does the same. One mixer, so the two
 * cannot come to sound different.
 *
 * @param {{start: number, hold: number, pitch: number, velocity: number, tone: unknown, gain: number}[]} notes
 *        Sorted by `start`. `start` and `hold` are whole samples.
 * @param {object} [options]
 * @param {number} [options.sampleRate]
 * @param {number} [options.lengthSamples] Where the piece ends, and where a looping stream turns round.
 * @param {number} [options.gain] The level of the whole mix.
 * @param {number} [options.from] Where to begin, in samples. A note already
 *        sounding at that point is not picked up part-way through. Below zero
 *        is a lead-in: that many samples before the piece begins, silent but
 *        for any note that starts in them, with `cursor` counting up to zero.
 * @param {boolean} [options.loop] Return to the start at the end, for ever;
 *        the last notes ring over the first. The start is zero, so a lead-in
 *        is heard once.
 * @param {{handOff(): unknown[]}} [options.carry] A stream this one replaces.
 *        Its sounding notes move here and finish as they were written.
 */
export function createNoteStream(notes, { sampleRate = 44100, lengthSamples = 1, gain = 1, from = 0, loop = false, carry } = {}) {
  const rate = Math.max(8000, Math.min(96000, Number(sampleRate) || 44100));
  const length = Math.max(1, Math.round(Number(lengthSamples) || 1));
  let master = Number(gain) || 0;
  let looping = Boolean(loop);

  let cursor = 0;
  let next = 0;
  let ended = false;
  /** @type {{voice: ReturnType<typeof createToneVoice>, delay: number, hold: number, gain: number}[]} */
  let voices = [];

  // Where a looping stream turns round to: the first note of the piece
  // proper, past any that belong to a lead-in.
  let pieceStart = notes.findIndex((note) => note.start >= 0);
  if (pieceStart < 0) pieceStart = notes.length;

  function seek(sample) {
    cursor = Math.min(length - 1, Math.round(Number(sample) || 0));
    next = notes.findIndex((note) => note.start >= cursor);
    if (next < 0) next = notes.length;
    voices = [];
    ended = false;
  }
  seek(from);
  if (carry && typeof carry.handOff === "function") voices = /** @type {typeof voices} */ (carry.handOff());

  /** Mix every sounding voice into `span` samples at `at`, dropping the ones that finish. */
  function mixVoices(out, at, span) {
    let kept = 0;
    for (const entry of voices) {
      let position = at;
      let left = span;
      if (entry.delay > 0) {
        const wait = Math.min(entry.delay, left);
        entry.delay -= wait;
        position += wait;
        left -= wait;
      }
      let alive = true;
      if (left > 0 && entry.hold > 0) {
        const held = Math.min(entry.hold, left);
        alive = entry.voice.render(out, position, held, entry.gain);
        entry.hold -= held;
        position += held;
        left -= held;
        if (entry.hold === 0) entry.voice.release();
      }
      if (left > 0 && alive) alive = entry.voice.render(out, position, left, entry.gain);
      if (alive) { voices[kept] = entry; kept += 1; }
    }
    voices.length = kept;
  }

  return {
    sampleRate: rate,
    /** The piece's length in samples; where a looping stream turns round. */
    lengthSamples: length,
    /** Samples from the start of the piece to the next one to be rendered. */
    get cursor() { return cursor; },
    /** True once a stream that does not loop has played its last note out. */
    get done() { return ended; },
    get voices() { return voices.length; },
    /** Whether the stream turns round at the end. May be set while it plays. */
    get loop() { return looping; },
    set loop(value) { looping = Boolean(value); },
    /** The level of the whole mix. May be set while it plays; the next block has it. */
    get gain() { return master; },
    set gain(value) { master = Math.max(0, Number(value) || 0); },
    seek,
    /** Give up the sounding voices to the stream that replaces this one. */
    handOff() {
      const sounding = voices;
      voices = [];
      return sounding;
    },

    /**
     * Fill `count` samples of `out` from `offset`. Overwrites; a stream is the
     * whole mix. Returns how many were written — fewer than asked only when a
     * stream that does not loop has nothing left to play.
     *
     * @param {Float32Array} out
     * @param {number} [offset]
     * @param {number} [count]
     * @returns {number}
     */
    render(out, offset = 0, count = out.length - offset) {
      const total = Math.max(0, Math.min(count, out.length - offset));
      if (ended || total === 0) return 0;
      out.fill(0, offset, offset + total);
      let written = 0;
      while (written < total) {
        if (cursor >= length) break;
        const span = Math.min(total - written, length - cursor);
        while (next < notes.length && notes[next].start < cursor + span) {
          const note = notes[next];
          next += 1;
          if (voices.length >= SONG_MAX_VOICES) voices.shift();
          voices.push({
            voice: createToneVoice(note.tone, { pitch: note.pitch, velocity: note.velocity, sampleRate: rate }),
            delay: note.start - cursor,
            hold: note.hold,
            gain: note.gain,
          });
        }
        mixVoices(out, offset + written, span);
        cursor += span;
        written += span;
        // Turned round as soon as the end is reached, so a looping stream's
        // cursor is never the piece's length.
        if (looping && cursor >= length) {
          cursor = 0;
          next = pieceStart;
        }
      }
      // Past the end and not looping: let what is sounding ring out.
      if (written < total) {
        if (voices.length > 0) {
          mixVoices(out, offset + written, total - written);
          written = total;
        }
        if (voices.length === 0) ended = true;
      }
      for (let i = offset; i < offset + written; i += 1) {
        const sample = out[i] * master;
        out[i] = sample > 1 ? 1 : sample < -1 ? -1 : sample;
      }
      return written;
    },
  };
}

/**
 * @param {import("./contract.js").SongDefinition | unknown} definition
 * @param {object} [options]
 * @param {number} [options.sampleRate]
 * @param {number} [options.from] Where to begin, in ticks. A note already
 *        sounding at that point is not picked up part-way through. Below zero
 *        is a count-in: the metronome on every beat before the song starts,
 *        whether or not `click` is on, with `position` counting up to zero.
 *        `-songBarTicks(song)` is one bar of it.
 * @param {boolean} [options.loop] Return to the start at the end of the
 *        song, for ever; the last notes ring over the first. A count-in is
 *        before the start, so it is heard once.
 * @param {boolean} [options.click] Add a metronome.
 * @param {{handOff(): unknown[]}} [options.carry] A stream this one replaces.
 *        Its sounding notes move here and finish as they were written, so
 *        swapping the document under a held chord does not cut the chord.
 */
export function createSongStream(definition, { sampleRate = 44100, from = 0, loop = false, click = false, carry } = {}) {
  const song = normalizeSong(definition);
  const rate = Math.max(8000, Math.min(96000, Number(sampleRate) || 44100));
  const samplesPerTick = songTickSeconds(song) * rate;
  const lengthTicks = songLength(song);
  const lengthSamples = Math.max(1, Math.round(lengthTicks * samplesPerTick));

  /** @type {{start: number, hold: number, pitch: number, velocity: number, tone: unknown, gain: number}[]} */
  const notes = songEvents(song).map((event) => {
    const start = Math.round(event.at * samplesPerTick);
    return {
      start,
      hold: Math.max(1, Math.round((event.at + event.length) * samplesPerTick) - start),
      pitch: event.pitch,
      velocity: event.velocity,
      tone: event.tone,
      gain: event.gain,
    };
  });
  // The metronome: over the song when it is asked for, and always over a
  // count-in, which is what a start before zero is. The bar line is higher.
  const startTick = Number(from) || 0;
  const bar = songBarTicks(song);
  const firstClick = Math.ceil(Math.min(0, startTick) / SONG_TICKS_PER_BEAT) * SONG_TICKS_PER_BEAT;
  for (let tick = firstClick; tick < (click ? lengthTicks : 0); tick += SONG_TICKS_PER_BEAT) {
    notes.push({
      start: Math.round(tick * samplesPerTick), hold: 1,
      pitch: ((tick % bar) + bar) % bar === 0 ? 96 : 84, velocity: 1, tone: SONG_CLICK_TONE, gain: 1 / SONG_HEADROOM,
    });
  }
  if (click || firstClick < 0) notes.sort((a, b) => a.start - b.start);

  const sampleAt = (tick) => Math.round((Number(tick) || 0) * samplesPerTick);
  const mix = createNoteStream(notes, {
    sampleRate: rate, lengthSamples, gain: song.volume * SONG_HEADROOM, from: sampleAt(from), loop, carry,
  });

  return {
    sampleRate: rate,
    /** The song's length in samples; where a looping stream turns round. */
    lengthSamples,
    samplesPerTick,
    /** Samples from the start of the song to the next one to be rendered. */
    get cursor() { return mix.cursor; },
    /** The same, in ticks. */
    get position() { return mix.cursor / samplesPerTick; },
    /** True once a stream that does not loop has played its last note out. */
    get done() { return mix.done; },
    get voices() { return mix.voices; },
    get loop() { return mix.loop; },
    seek(tick) { mix.seek(sampleAt(tick)); },
    handOff: mix.handOff,
    render: mix.render,
  };
}

// A ring-out longer than this is cut. The longest release a tone may have is
// four seconds; this is that, and a little.
const SONG_MAX_TAIL_SECONDS = 6;

/**
 * Run a stream to its end and return everything it played.
 *
 * Without `loop` the buffer runs past the end of the piece until the last
 * note has faded, so a piece that is played once ends the way it was written.
 * With `loop` it is exactly the piece's length and that ring-out is folded
 * back onto the opening, which is what makes a buffer that repeats without a
 * seam: the second time round, the first bar has the last bar's tail under
 * it, as it would if the band had kept playing.
 *
 * @param {{sampleRate: number, lengthSamples: number, done: boolean, render(out: Float32Array, offset?: number, count?: number): number}} stream
 *        One at its start, and not itself looping.
 * @param {object} [options]
 * @param {boolean} [options.loop]
 * @returns {Float32Array}
 */
export function renderStream(stream, { loop = false } = {}) {
  const length = stream.lengthSamples;
  const out = new Float32Array(length + Math.ceil(SONG_MAX_TAIL_SECONDS * stream.sampleRate));
  let end = 0;
  while (end < out.length && !stream.done) {
    end += stream.render(out, end, Math.min(4096, out.length - end));
  }
  // The last block is rounded up to a block; give back the silence.
  while (end > length && out[end - 1] === 0) end -= 1;
  if (!loop) return out.slice(0, end);
  for (let i = length; i < end; i += 1) {
    const at = (i - length) % length;
    const sample = out[at] + out[i];
    out[at] = sample > 1 ? 1 : sample < -1 ? -1 : sample;
  }
  return out.slice(0, length);
}

/**
 * The whole song as samples: `renderStream` over the song's own stream.
 * With `loop` the buffer is exactly the song's length and repeats without a
 * seam.
 *
 * @param {import("./contract.js").SongDefinition | unknown} definition
 * @param {object} [options]
 * @param {number} [options.sampleRate]
 * @param {boolean} [options.loop]
 * @returns {Float32Array}
 */
export function renderSong(definition, { sampleRate = 44100, loop = false } = {}) {
  return renderStream(createSongStream(definition, { sampleRate }), { loop });
}

/**
 * Render a song straight to a WAV file body: sixteen-bit mono PCM.
 *
 * @param {import("./contract.js").SongDefinition | unknown} definition
 * @param {object} [options]
 * @param {number} [options.sampleRate]
 * @param {boolean} [options.loop]
 * @returns {ArrayBuffer}
 */
export function songToWav(definition, { sampleRate = 44100, loop = false } = {}) {
  return samplesToWav(renderSong(definition, { sampleRate, loop }), sampleRate);
}
