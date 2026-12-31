// MIDI files, played.
//
// A game that has a `.mid` and wants to hear it needs none of the rest of
// this module's apparatus: no song document, no designer, no React. It needs
// the file read, each note given an instrument, and the result put through
// the speakers — and that is this file. `parseMidi` (next door) is the
// reading; here the notes are placed in samples and handed to the same mixer
// and the same tone voices a song uses, so a MIDI file and a designed song
// are one synth and sit at one level.
//
// It does NOT go through a song. A song has one tempo, sixteen tracks and
// three drums, which is right for something a person edits and wrong for a
// file somebody else wrote: a real MIDI file changes tempo, runs longer than
// a pattern may, and plays twenty kinds of drum. `midiToSong` makes that
// trade on purpose, for the designer. A player should play what the file
// says, so it keeps the file's own clock.
//
// Three ways in, by what the game wants:
//
//   createMidiPlayer   load a file, play, pause, seek, loop — a jukebox, a
//                      title screen, a level's theme that follows the game
//   renderMidi         the whole piece as samples, for `platform/music`:
//                      a track whose `render` is this plays in a background
//                      tab and costs nothing per frame
//   createMidiStream   the samples a block at a time, for anything else
//
// A MIDI file says which key and how hard, and nothing about the sound. The
// sound is this package's eighteen tones standing in for General MIDI's
// hundred and twenty-eight instruments, chosen by family; `tones` is where a
// game that cares says otherwise.

import { DocumentError } from "../core/document.js";
import { createReporter } from "../core/report.js";
import { midiDrumTone, midiProgramTone, parseMidi } from "./midi.js";
import { createSongPlayer } from "./player.js";
import { createNoteStream, renderStream } from "./stream.js";
import { createTonePreset, normalizeTone } from "./tone.js";

/**
 * The level every voice of a MIDI file is mixed at. Lower than a song's,
 * because a file written for a sound module plays far more at once than a
 * song written here: ten parts and a drum kit, each chord four keys deep.
 */
export const MIDI_HEADROOM = 0.4;

/** General MIDI's sound effects — fret noise, seashore, helicopter, gunshot. Nothing here can stand in for them. */
const MIDI_FIRST_EFFECT_PROGRAM = 120;

const midiIsSequence = (value) => Boolean(value) && typeof value === "object" && Array.isArray(value.notes) && Array.isArray(value.parts);

/** Bytes or a sequence already read, as a sequence. */
function midiSequenceOf(input) {
  return midiIsSequence(input) ? /** @type {import("./midi.js").MidiSequence} */ (input) : parseMidi(/** @type {ArrayBuffer} */ (input));
}

/**
 * The instrument for each note of a sequence: the game's choice where it
 * makes one, the General MIDI family otherwise. Resolved once per programme
 * and per drum key, not once per note.
 *
 * @param {((note: {program: number, channel: number, drums: boolean, key: number}) => unknown) | undefined} choose
 */
function createMidiToneMap(choose) {
  const cache = new Map();
  const custom = (note) => {
    if (typeof choose !== "function") return undefined;
    const chosen = choose(note);
    if (chosen === null) return null; // silence, on purpose
    if (typeof chosen === "string") return createTonePreset(chosen);
    return chosen && typeof chosen === "object" ? normalizeTone(chosen) : undefined;
  };
  /** @returns {{tone: unknown, pitch: number} | null} */
  return (note) => {
    const drums = note.channel === 9;
    const slot = drums ? `d${note.key}` : `p${note.program}c${typeof choose === "function" ? note.channel : ""}`;
    if (!cache.has(slot)) {
      const asked = { program: note.program, channel: note.channel, drums, key: note.key };
      let tone = custom(asked);
      const drum = drums ? midiDrumTone(note.key) : null;
      if (tone === undefined) {
        tone = drums ? createTonePreset(drum.tone)
          : note.program >= MIDI_FIRST_EFFECT_PROGRAM ? null
            : createTonePreset(midiProgramTone(note.program));
      }
      cache.set(slot, tone ? { tone, pitch: drum ? drum.pitch : -1 } : null);
    }
    return cache.get(slot);
  };
}

/**
 * A MIDI file as a stream of samples.
 *
 * @param {ArrayBuffer | ArrayBufferView | import("./midi.js").MidiSequence} input
 *        The file's bytes, or what `parseMidi` made of them.
 * @param {object} [options]
 * @param {number} [options.sampleRate]
 * @param {number} [options.from] Where to begin, in seconds.
 * @param {boolean} [options.loop] Return to the start at the end of the
 *        file, for ever; the last notes ring over the first.
 * @param {number} [options.volume] 0..1.
 * @param {(note: {program: number, channel: number, drums: boolean, key: number}) => unknown} [options.tones]
 *        The instrument for a programme, or for a key of the drum channel: a
 *        tone, the name of a built-in one, `null` for silence, or nothing to
 *        take the General MIDI choice.
 * @throws {DocumentError} As `parseMidi`, when handed bytes.
 */
export function createMidiStream(input, { sampleRate = 44100, from = 0, loop = false, volume = 1, tones } = {}) {
  const sequence = midiSequenceOf(input);
  const rate = Math.max(8000, Math.min(96000, Number(sampleRate) || 44100));
  const toneFor = createMidiToneMap(tones);
  const level = (value) => Math.max(0, Math.min(1, Number(value) || 0)) * MIDI_HEADROOM;

  const notes = [];
  for (const note of sequence.notes) {
    const voice = toneFor(note);
    if (!voice) continue;
    const start = Math.round(note.time * rate);
    notes.push({
      start,
      hold: Math.max(1, Math.round((note.time + note.duration) * rate) - start),
      pitch: voice.pitch >= 0 ? voice.pitch : note.key,
      velocity: note.velocity,
      tone: voice.tone,
      gain: note.level,
    });
  }
  const sampleAt = (seconds) => Math.round((Number(seconds) || 0) * rate);
  const mix = createNoteStream(notes, {
    sampleRate: rate,
    lengthSamples: Math.max(1, sampleAt(sequence.duration)),
    gain: level(volume),
    from: Math.max(0, sampleAt(from)),
    loop,
  });

  return {
    sampleRate: rate,
    /** The file's length in seconds, not counting the last notes ringing out. */
    duration: sequence.duration,
    /** The same in samples; where a looping stream turns round. */
    lengthSamples: mix.lengthSamples,
    /** Samples from the start of the file to the next one to be rendered. */
    get cursor() { return mix.cursor; },
    /** The same, in seconds. */
    get position() { return mix.cursor / rate; },
    /** True once a stream that does not loop has played its last note out. */
    get done() { return mix.done; },
    get voices() { return mix.voices; },
    /** May be set while the stream plays. */
    get loop() { return mix.loop; },
    set loop(value) { mix.loop = value; },
    /** 0..1. May be set while the stream plays; the next block has it. */
    get volume() { return mix.gain / MIDI_HEADROOM; },
    set volume(value) { mix.gain = level(value); },
    seek(seconds) { mix.seek(Math.max(0, sampleAt(seconds))); },
    render: mix.render,
  };
}

/**
 * A whole MIDI file as samples.
 *
 * With `loop` the buffer is exactly the file's length and the last notes'
 * ring-out is folded onto the opening, so it repeats without a seam: hand it
 * to `createMusic` as a track's `render` and a MIDI file is a level's theme.
 * A minute of it is about ten megabytes of samples, held for as long as the
 * track is cached.
 *
 * @param {ArrayBuffer | ArrayBufferView | import("./midi.js").MidiSequence} input
 * @param {object} [options]
 * @param {number} [options.sampleRate]
 * @param {boolean} [options.loop]
 * @param {number} [options.volume]
 * @param {(note: {program: number, channel: number, drums: boolean, key: number}) => unknown} [options.tones]
 * @returns {Float32Array}
 * @throws {DocumentError} As `parseMidi`, when handed bytes.
 */
export function renderMidi(input, { sampleRate = 44100, loop = false, volume = 1, tones } = {}) {
  return renderStream(createMidiStream(input, { sampleRate, volume, tones }), { loop });
}

/** The bytes of whatever a caller may reasonably call "a MIDI file". */
async function midiBytesOf(source, fetcher) {
  if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) return source;
  if (source && typeof source === "object" && typeof source.arrayBuffer === "function") return source.arrayBuffer(); // a File, a Blob, a Response
  if (typeof source === "string" || (typeof URL === "function" && source instanceof URL)) {
    if (typeof fetcher !== "function") throw new DocumentError("There is no fetch to load a MIDI file with.", "fetch-failed");
    const response = await fetcher(String(source));
    if (!response || !response.ok) throw new DocumentError(`The MIDI file could not be fetched (${response?.status ?? "no response"}).`, "fetch-failed");
    return response.arrayBuffer();
  }
  throw new DocumentError("This is not a MIDI file.", "invalid");
}

/**
 * A MIDI file player: load a file, play it, pause, seek, loop.
 *
 * It sounds through a song player — its own, or one the game already has, so
 * a game with designed songs, live keys and MIDI files keeps one audio
 * context between them. One piece plays at a time on a song player: starting
 * a MIDI file stops a song and the other way round.
 *
 * Like every audio module here it is silent until the page has had a
 * gesture; call `resume()` or `play()` from a click.
 *
 * @param {object} [options]
 * @param {ReturnType<typeof createSongPlayer>} [options.player] A song
 *        player to sound through. Without one the MIDI player makes its own,
 *        from the remaining options, and destroys it with itself.
 * @param {number} [options.volume] 0..1.
 * @param {boolean} [options.loop]
 * @param {(note: {program: number, channel: number, drums: boolean, key: number}) => unknown} [options.tones]
 *        See `createMidiStream`.
 * @param {() => void} [options.onEnd] A file that was not looping has finished.
 * @param {{event?: Function} | ((name: string, data?: unknown) => unknown)} [options.report]
 * @param {typeof fetch} [options.fetch]
 */
export function createMidiPlayer({
  player,
  volume = 1,
  loop = false,
  tones,
  onEnd,
  report,
  fetch: fetcher = globalThis.fetch?.bind(globalThis),
  ...playerOptions
} = {}) {
  const reportEvent = createReporter(report);
  const owned = !player;
  const output = player ?? createSongPlayer(playerOptions);
  /** @type {import("./midi.js").MidiSequence | null} */
  let sequence = null;
  /** @type {ReturnType<typeof createMidiStream> | null} */
  let stream = null;
  let restingAt = 0;
  let looping = Boolean(loop);
  let level = Math.max(0, Math.min(1, Number(volume) || 0));
  let loads = 0;

  const sounding = () => stream !== null && output.stream === stream;
  const clampTime = (seconds) => Math.max(0, Math.min(sequence ? sequence.duration : 0, Number(seconds) || 0));

  function halt() {
    if (sounding()) output.stop();
    stream = null;
  }

  function begin(from) {
    if (!sequence) return false;
    const piece = sequence;
    const at = from >= piece.duration ? 0 : from; // played to the end: play again from the top
    let made = null;
    const started = output.playStream((sampleRate) => {
      made = createMidiStream(piece, { sampleRate, from: at, loop: looping, volume: level, tones });
      return made;
    }, {
      onEnd: () => {
        stream = null;
        restingAt = 0;
        onEnd?.();
      },
    });
    stream = started ? made : null;
    return started;
  }

  return {
    /** Whether this browser can make sound at all. */
    get supported() { return output.supported; },

    /** The song player this one sounds through. */
    get player() { return output; },

    /** Whether a file is loaded. */
    get loaded() { return sequence !== null; },

    /** What the loaded file says: its name, length, tempo, parts and notes. Null until one is loaded. */
    get sequence() { return sequence; },

    /** The loaded file's length in seconds; 0 with nothing loaded. */
    get duration() { return sequence ? sequence.duration : 0; },

    /** Whether the file is sounding now. */
    get playing() { return sounding(); },

    /** Whether it was paused part-way, and `play()` would carry on from there. */
    get paused() { return !sounding() && restingAt > 0; },

    /** Seconds into the file: what is being heard now, or where it is paused. */
    get time() { return sounding() ? output.time : restingAt; },

    /**
     * Load a file. A URL is fetched; bytes, a `File` from a file picker, a
     * `Response` and a sequence from `parseMidi` are taken as they are.
     * Whatever was playing stops when the new file is ready, not before.
     *
     * Never rejects. A file that cannot be loaded is `{ ok: false, error }`
     * and a `midi.load-failed` report; the file already loaded stays loaded.
     *
     * @param {string | URL | ArrayBuffer | ArrayBufferView | Blob | import("./midi.js").MidiSequence} source
     * @returns {Promise<{ok: true, sequence: import("./midi.js").MidiSequence} | {ok: false, error: "fetch-failed" | "invalid" | "empty" | "superseded"}>}
     */
    async load(source) {
      loads += 1;
      const mine = loads;
      try {
        const next = midiIsSequence(source) ? source : parseMidi(await midiBytesOf(source, fetcher));
        if (mine !== loads) return { ok: false, error: "superseded" }; // a later load won
        halt();
        sequence = /** @type {import("./midi.js").MidiSequence} */ (next);
        restingAt = 0;
        return { ok: true, sequence };
      } catch (error) {
        if (mine !== loads) return { ok: false, error: "superseded" };
        const said = error instanceof DocumentError ? error.reason : "";
        /** @type {"fetch-failed" | "invalid" | "empty"} */
        const reason = said === "invalid" || said === "empty" ? said : "fetch-failed";
        reportEvent("midi.load-failed", { src: typeof source === "string" ? source : "(bytes)", reason, message: error?.message ?? String(error) });
        return { ok: false, error: reason };
      }
    },

    /**
     * Play the loaded file: from where it was paused, or from the top.
     *
     * @param {object} [options]
     * @param {number} [options.from] Seconds.
     * @param {boolean} [options.loop] Also sets `loop` from here on.
     * @returns {boolean} Whether playback started. False with nothing loaded, or no audio.
     */
    play({ from, loop: again } = {}) {
      if (again !== undefined) looping = Boolean(again);
      return begin(clampTime(from ?? restingAt));
    },

    /** Stop where it is; `play()` carries on from there. */
    pause() {
      if (!sounding()) return;
      restingAt = clampTime(output.time);
      halt();
    },

    /** Stop, and go back to the top. */
    stop() {
      halt();
      restingAt = 0;
    },

    /** Move to a moment in the file, in seconds. A playing file keeps playing from there. */
    seek(seconds) {
      const at = clampTime(seconds);
      if (sounding()) begin(at);
      else restingAt = at;
    },

    /** Whether the file starts again at its end. May be changed while it plays. */
    get loop() { return looping; },
    set loop(value) {
      looping = Boolean(value);
      if (stream) stream.loop = looping;
    },

    /** 0..1, this player's own fader, under the song player's master gain. */
    get volume() { return level; },
    set volume(value) {
      level = Math.max(0, Math.min(1, Number(value) || 0));
      if (stream) stream.volume = level;
    },

    /** Call from a real user gesture if you want the audio context warm early. */
    resume() { return output.resume(); },

    /** Stop and let go of the file. A song player that was handed in is left running. */
    destroy() {
      loads += 1;
      halt();
      sequence = null;
      restingAt = 0;
      if (owned) output.destroy();
    },
  };
}
