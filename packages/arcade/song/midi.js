// Standard MIDI Files, in and out.
//
// MIDI is how a song arrives from, and leaves for, every other music program
// there is, and that is all it is here: interchange, the way WAV is for a
// rendered sound. The song document stays the identity. A MIDI file knows
// which key was pressed when and how hard, and nothing about what it sounded
// like, so writing one loses the tones and reading one has to choose them —
// from the General MIDI programme number where the file gives one, which is
// at least the instrument the author had in mind.
//
// Pure functions over bytes. No file picker, no download, no device:
// `platform/midi` is the keyboard, and the host owns the file. `parseMidi`
// is the one reader: `midiToSong` turns what it read into a document to
// edit, and `midi-player` plays it as it stands.

import { DocumentError } from "../core/document.js";
import {
  SONG_LIMITS,
  SONG_TICKS_PER_BEAT,
  normalizeSong,
  songBarTicks,
  songEvents,
} from "./contract.js";
import { createTonePreset } from "./tone.js";

const MIDI_DRUM_CHANNEL = 9;

// -- writing ----------------------------------------------------------------

/** A variable-length quantity: seven bits a byte, high bit set on all but the last. */
function pushMidiLength(bytes, value) {
  let rest = Math.max(0, Math.floor(value));
  const stack = [rest & 0x7f];
  while ((rest = Math.floor(rest / 128)) > 0) stack.push((rest & 0x7f) | 0x80);
  for (let i = stack.length - 1; i >= 0; i -= 1) bytes.push(stack[i]);
}

function pushMidiText(bytes, type, text) {
  const encoded = [...new TextEncoder().encode(String(text).slice(0, 64))];
  bytes.push(0, 0xff, type);
  pushMidiLength(bytes, encoded.length);
  bytes.push(...encoded);
}

function midiChunk(tag, body) {
  const length = body.length;
  return [
    ...[...tag].map((character) => character.charCodeAt(0)),
    (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff,
    ...body,
  ];
}

// The nearest General MIDI programme to a tone, by its wave. A guess, and
// only a courtesy to whatever opens the file: 80 and 81 are the square and
// sawtooth leads, and the rest are the closest relatives.
const MIDI_PROGRAM_BY_WAVE = { square: 80, saw: 81, triangle: 38, sine: 73, noise: 0 };

/**
 * The drum-channel key a tone is written on, or -1 for a tone that is not a
 * drum. A drum here is what the built-in three are: noise, or a struck sound
 * whose pitch falls. Each goes out as the General MIDI drum it stands for —
 * bass drum, snare, closed hi-hat — whatever key its notes were written on,
 * which is the half of the convention `midiToSong` reads back.
 */
function midiDrumKey(tone) {
  if (tone.wave === "noise") return tone.noiseMode === "short" ? 42 : 38;
  return tone.sustain === 0 && tone.pitchEnv > 0 ? 36 : -1;
}

/**
 * A song as a Standard MIDI File: format 1, one MIDI track per song track,
 * tempo and time signature in the conductor track. Muted tracks are left
 * out; what is written is what is heard. Drum tones go on the drum channel.
 *
 * @param {import("./contract.js").SongDefinition | unknown} definition
 * @returns {Uint8Array}
 */
export function songToMidi(definition) {
  const song = normalizeSong(definition);
  const events = songEvents(song);

  const conductor = [];
  pushMidiText(conductor, 0x03, song.name);
  const beatMicroseconds = Math.round(60000000 / song.bpm);
  conductor.push(0, 0xff, 0x51, 3, (beatMicroseconds >>> 16) & 0xff, (beatMicroseconds >>> 8) & 0xff, beatMicroseconds & 0xff);
  conductor.push(0, 0xff, 0x58, 4, song.beatsPerBar, 2, 24, 8);
  conductor.push(0, 0xff, 0x2f, 0);

  const chunks = [midiChunk("MTrk", conductor)];
  let melodic = 0;
  song.tracks.forEach((track, index) => {
    const notes = events.filter((event) => event.track === index);
    if (notes.length === 0) return;
    const tone = notes[0].tone;
    const drumKey = midiDrumKey(tone);
    const drums = drumKey >= 0;
    let channel = MIDI_DRUM_CHANNEL;
    if (!drums) {
      channel = melodic % 15;
      if (channel >= MIDI_DRUM_CHANNEL) channel += 1;
      melodic += 1;
    }

    // Offs before ons at the same tick, so a repeated note is two notes.
    const messages = [];
    for (const note of notes) {
      const key = drums ? drumKey : note.pitch;
      messages.push({ tick: note.at, on: true, pitch: key, velocity: Math.max(1, Math.round(note.velocity * 127)) });
      messages.push({ tick: note.at + note.length, on: false, pitch: key, velocity: 0 });
    }
    messages.sort((a, b) => a.tick - b.tick || Number(a.on) - Number(b.on) || a.pitch - b.pitch);

    const body = [];
    pushMidiText(body, 0x03, track.name);
    if (!drums) body.push(0, 0xc0 | channel, MIDI_PROGRAM_BY_WAVE[tone.wave] ?? 80);
    let last = 0;
    for (const message of messages) {
      pushMidiLength(body, message.tick - last);
      last = message.tick;
      body.push((message.on ? 0x90 : 0x80) | channel, message.pitch, message.velocity);
    }
    body.push(0, 0xff, 0x2f, 0);
    chunks.push(midiChunk("MTrk", body));
  });

  const header = midiChunk("MThd", [
    0, 1,
    (chunks.length >>> 8) & 0xff, chunks.length & 0xff,
    (SONG_TICKS_PER_BEAT >>> 8) & 0xff, SONG_TICKS_PER_BEAT & 0xff,
  ]);
  return Uint8Array.from([header, ...chunks].flat());
}

// -- reading ----------------------------------------------------------------

// General MIDI's sixteen families of eight programmes, to the built-in tone
// nearest each, with the handful of single programmes worth telling apart.
const MIDI_FAMILY_TONES = [
  "Piano", "Bell", "Organ", "Pluck", "Synth Bass", "Strings", "Strings", "Saw Lead",
  "Pulse Lead", "Flute", "Square Lead", "Pad", "Pad", "Pluck", "Marimba", "Square Lead",
];
const MIDI_PROGRAM_TONES = {
  4: "Electric Piano", 5: "Electric Piano", 12: "Marimba", 13: "Marimba", 33: "Triangle Bass",
  45: "Pluck", 46: "Pluck", 52: "Pad", 53: "Pad", 54: "Pad", 81: "Saw Lead",
  109: "Pulse Lead", 110: "Strings", 111: "Pulse Lead", 112: "Bell", 113: "Bell",
  116: "Kick", 117: "Kick", 118: "Kick", 119: "Hi-Hat",
};

/**
 * The built-in tone nearest a General MIDI programme (0..127), by name.
 * Eighteen tones stand in for a hundred and twenty-eight instruments, so this
 * is the family, not the instrument: every piano is "Piano".
 *
 * @param {number} program
 * @returns {string} One of `TONE_PRESETS`.
 */
export function midiProgramTone(program) {
  const number = Math.max(0, Math.min(127, Math.floor(Number(program) || 0)));
  return MIDI_PROGRAM_TONES[number] ?? MIDI_FAMILY_TONES[(number >> 3) & 15];
}

/**
 * The drum channel is one instrument per key, which a tone is not. Each
 * General MIDI drum key goes to the nearest of the three drum tones, at a
 * pitch that suits it.
 *
 * @param {number} key
 * @returns {{tone: string, pitch: number}}
 */
export function midiDrumTone(key) {
  if (key === 35 || key === 36) return { tone: "Kick", pitch: 36 };
  if (key === 37 || key === 38 || key === 39 || key === 40) return { tone: "Snare", pitch: 60 };
  if (key === 41 || key === 43 || key === 45 || key === 47 || key === 48 || key === 50) return { tone: "Kick", pitch: key + 4 }; // toms
  return { tone: "Hi-Hat", pitch: key === 46 || key === 49 || key === 51 || key === 57 ? 80 : 84 };
}

/** What a MIDI file's default tempo is when it states none: 120 beats a minute. */
const MIDI_DEFAULT_BEAT_MICROSECONDS = 500000;

/**
 * @typedef {object} MidiNote
 * @property {number} time Seconds from the start of the piece, by the file's tempo map.
 * @property {number} duration Seconds the key is down, the sustain pedal included.
 * @property {number} tick The same start, in the file's own ticks.
 * @property {number} ticks The same length, in the file's own ticks.
 * @property {number} key MIDI note number, 0..127.
 * @property {number} velocity 0..1.
 * @property {number} channel 0..15. Nine is the drum channel.
 * @property {number} program The General MIDI programme the channel was on when the key was struck.
 * @property {number} level 0..1: the channel's volume and expression when the key was struck.
 * @property {number} part Index into the sequence's `parts`.
 *
 * @typedef {object} MidiPart
 * @property {string} name The MIDI track's name, when it has one.
 * @property {number} track Which MIDI track of the file.
 * @property {number} channel
 * @property {number} program The programme of its first note.
 * @property {boolean} drums
 * @property {number} notes How many notes it plays.
 *
 * @typedef {object} MidiSequence
 * @property {string} name The file's own title, or "".
 * @property {number} format 0, 1 or 2, as the file says.
 * @property {number} ticksPerBeat The file's resolution; 0 for a file timed in SMPTE frames.
 * @property {number} duration Seconds: the end of the longest track, and never before the last key comes up.
 * @property {number} bpm The first tempo.
 * @property {number} beatsPerBar From the first time signature.
 * @property {{tick: number, time: number, bpm: number}[]} tempos Every tempo, in order.
 * @property {MidiPart[]} parts Each MIDI track and channel that plays notes, in the file's order.
 * @property {MidiNote[]} notes In the order they sound.
 */

/**
 * Read a Standard MIDI File as what it says to play: every note, in seconds.
 *
 * This is the whole of the reading — `midiToSong` and the MIDI player both
 * start here — and it reads a file the way an instrument would. All tracks
 * are heard on one clock, so a tempo change in the conductor track moves
 * every track and a programme change reaches a channel's notes whichever
 * track they are in. A key let go while the sustain pedal is down sounds
 * until the pedal comes up. Channel volume and expression are read where
 * each note starts. Pitch bend, pan and every other controller are ignored.
 *
 * @param {ArrayBuffer | ArrayBufferView} input
 * @returns {MidiSequence}
 * @throws {DocumentError} `invalid` for bytes that are not a MIDI file,
 *         `empty` for a file with no notes.
 */
export function parseMidi(input) {
  const bytes = input instanceof Uint8Array ? input
    : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : new Uint8Array(/** @type {ArrayBuffer} */ (input instanceof ArrayBuffer ? input : new ArrayBuffer(0)));
  const tag = (at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  const u32 = (at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  if (bytes.length < 14 || tag(0) !== "MThd") throw new DocumentError("This is not a MIDI file.", "invalid");
  const format = (bytes[8] << 8) | bytes[9];
  const division = (bytes[12] << 8) | bytes[13];
  if (division === 0) throw new DocumentError("This is not a MIDI file.", "invalid");
  // SMPTE time: frames a second (as a negative byte) and ticks a frame. Its
  // ticks are a fixed length, whatever the tempo says.
  const smpte = Boolean(division & 0x8000);
  const frames = 256 - (division >> 8);
  const smpteTickSeconds = smpte ? 1 / ((frames === 29 ? 29.97 : frames) * Math.max(1, division & 0xff)) : 0;

  // Pass one: every track's messages, each at its own tick.
  /** @type {{tick: number, order: number, kind: number, track: number, channel: number, a: number, b: number}[]} */
  const messages = [];
  const trackNames = [];
  const tempoChanges = [];
  let beatsPerBar = 0;
  let title = "";
  let endTick = 0;
  let order = 0;

  let offset = 8 + u32(4);
  let trackIndex = 0;
  while (offset + 8 <= bytes.length) {
    const length = u32(offset + 4);
    const isTrack = tag(offset) === "MTrk";
    const end = Math.min(bytes.length, offset + 8 + length);
    let at = offset + 8;
    offset = end;
    if (!isTrack) continue;

    let tick = 0;
    let status = 0;
    let trackName = "";
    const readLength = () => {
      let value = 0;
      for (let i = 0; i < 4 && at < end; i += 1) {
        const byte = bytes[at];
        at += 1;
        value = value * 128 + (byte & 0x7f);
        if (!(byte & 0x80)) break;
      }
      return value;
    };

    while (at < end) {
      tick += readLength();
      if (at >= end) break;
      if (bytes[at] & 0x80) { status = bytes[at]; at += 1; } // otherwise running status: the byte is data
      if (status === 0xff) {
        const type = bytes[at];
        at += 1;
        const size = readLength();
        if (type === 0x51 && size === 3) {
          const beat = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
          if (beat > 0) tempoChanges.push({ tick, order, beat });
        } else if (type === 0x58 && size >= 2 && !beatsPerBar) {
          beatsPerBar = Math.max(1, Math.round(bytes[at] * 4 / 2 ** bytes[at + 1]));
        } else if (type === 0x03 && !trackName) {
          trackName = new TextDecoder().decode(bytes.subarray(at, Math.min(end, at + size))).trim();
          if (trackIndex === 0 && !title) title = trackName;
        }
        at += size;
        status = 0; // a meta event cancels running status
      } else if (status === 0xf0 || status === 0xf7) {
        at += readLength();
        status = 0;
      } else if (status < 0x80) {
        at += 1; // data with no status before it: not a message, step over it
      } else if (status >= 0xf0) {
        status = 0; // system messages have no business in a file, and no data here
      } else {
        const kind = status & 0xf0;
        const channel = status & 0x0f;
        const a = bytes[at] & 0x7f;
        if (kind === 0xc0 || kind === 0xd0) {
          if (kind === 0xc0) messages.push({ tick, order, kind, track: trackIndex, channel, a, b: 0 });
          at += 1;
        } else {
          const b = bytes[at + 1] & 0x7f;
          if (kind === 0x80 || kind === 0x90 || kind === 0xb0) messages.push({ tick, order, kind, track: trackIndex, channel, a, b });
          at += 2;
        }
      }
      order += 1;
    }
    endTick = Math.max(endTick, tick);
    trackNames.push(trackName);
    trackIndex += 1;
  }

  // The tempo map: seconds at every tick, whichever track the tempo was in.
  tempoChanges.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const tempoMap = [{ tick: 0, time: 0, beat: MIDI_DEFAULT_BEAT_MICROSECONDS }];
  if (!smpte) {
    for (const change of tempoChanges) {
      const last = tempoMap[tempoMap.length - 1];
      if (change.tick === last.tick) { last.beat = change.beat; continue; }
      tempoMap.push({ tick: change.tick, time: last.time + (change.tick - last.tick) * last.beat / (division * 1e6), beat: change.beat });
    }
  }
  const secondsAt = (tick) => {
    if (smpte) return tick * smpteTickSeconds;
    let low = 0;
    let high = tempoMap.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (tempoMap[middle].tick <= tick) low = middle; else high = middle - 1;
    }
    const mark = tempoMap[low];
    return mark.time + (tick - mark.tick) * mark.beat / (division * 1e6);
  };

  // Pass two: all tracks on one clock. At one tick the controllers and
  // programme changes go first, whichever track holds them, so a set-up
  // track is heard before the notes it sets up.
  messages.sort((a, b) => a.tick - b.tick || Number(a.kind === 0x80 || a.kind === 0x90) - Number(b.kind === 0x80 || b.kind === 0x90) || a.order - b.order);
  const channels = Array.from({ length: 16 }, () => ({ program: 0, volume: 100, expression: 127, pedal: false }));
  const open = new Map(); // (track * 16 + channel) * 128 + key → the note being held
  /** @type {any[]} */
  const notes = [];
  const end = (note, tick) => {
    note.ticks = Math.max(1, tick - note.tick);
    note.held = false;
    note.sustained = false;
  };
  const liftPedal = (channel, tick) => {
    for (const [slot, note] of open) {
      if (note.channel === channel && note.sustained) { end(note, tick); open.delete(slot); }
    }
  };
  for (const message of messages) {
    const state = channels[message.channel];
    const slot = (message.track * 16 + message.channel) * 128 + message.a;
    if (message.kind === 0xc0) {
      state.program = message.a;
    } else if (message.kind === 0xb0) {
      if (message.a === 7) state.volume = message.b;
      else if (message.a === 11) state.expression = message.b;
      else if (message.a === 64) {
        state.pedal = message.b >= 64;
        if (!state.pedal) liftPedal(message.channel, message.tick);
      } else if (message.a === 121) {
        state.expression = 127;
        state.pedal = false;
        liftPedal(message.channel, message.tick);
      } else if (message.a === 120 || message.a === 123) {
        for (const [key, note] of open) {
          if (note.channel === message.channel) { end(note, message.tick); open.delete(key); }
        }
      }
    } else if (message.kind === 0x90 && message.b > 0) {
      const sounding = open.get(slot);
      if (sounding) end(sounding, message.tick); // a key struck again while down, or ringing on the pedal, starts a new note
      // Volume and expression are heard as the square of their setting, as
      // General MIDI asks of an instrument.
      const level = (state.volume * state.expression) / (127 * 127);
      const note = {
        tick: message.tick, ticks: 1, key: message.a, velocity: message.b / 127,
        channel: message.channel, program: state.program, level: level * level,
        track: message.track, order: notes.length, held: true, sustained: false,
      };
      open.set(slot, note);
      notes.push(note);
    } else {
      const sounding = open.get(slot);
      if (!sounding || !sounding.held) continue;
      // The drum channel has no pedal: a drum is struck, not held.
      if (state.pedal && message.channel !== MIDI_DRUM_CHANNEL) { sounding.held = false; sounding.sustained = true; }
      else { end(sounding, message.tick); open.delete(slot); }
    }
  }
  // A key still down when the file ends is let go there.
  for (const note of open.values()) end(note, Math.max(endTick, note.tick + 1));
  if (notes.length === 0) throw new DocumentError("This MIDI file has no notes in it.", "empty");

  // Parts in the file's order: track by track, each channel as first heard.
  /** @type {MidiPart[]} */
  const parts = [];
  const partOf = new Map();
  for (const note of [...notes].sort((a, b) => a.track - b.track || a.order - b.order)) {
    const key = note.track * 16 + note.channel;
    if (!partOf.has(key)) {
      partOf.set(key, parts.length);
      parts.push({
        name: trackNames[note.track] ?? "", track: note.track, channel: note.channel,
        program: note.program, drums: note.channel === MIDI_DRUM_CHANNEL, notes: 0,
      });
    }
    note.part = partOf.get(key);
    parts[note.part].notes += 1;
  }

  let lastTick = endTick;
  const sounded = notes.map((note) => {
    const time = secondsAt(note.tick);
    lastTick = Math.max(lastTick, note.tick + note.ticks);
    return {
      time, duration: secondsAt(note.tick + note.ticks) - time, tick: note.tick, ticks: note.ticks,
      key: note.key, velocity: note.velocity, channel: note.channel, program: note.program,
      level: note.level, part: note.part,
    };
  });

  const bpmOf = (beat) => 60000000 / beat;
  return {
    name: title,
    format,
    ticksPerBeat: smpte ? 0 : division,
    duration: secondsAt(lastTick),
    bpm: bpmOf(tempoChanges.length > 0 ? tempoChanges[0].beat : MIDI_DEFAULT_BEAT_MICROSECONDS),
    beatsPerBar: beatsPerBar || 4,
    tempos: tempoMap.map((mark) => ({ tick: mark.tick, time: mark.time, bpm: bpmOf(mark.beat) })),
    parts,
    notes: sounded,
  };
}

/**
 * A Standard MIDI File as a song, for the designer to open and edit.
 *
 * Every MIDI track and channel that holds notes becomes a song track with
 * one pattern as long as the piece, placed at the start. Tones are chosen
 * from the built-in set by General MIDI programme; the drum channel is split
 * into kick, snare and hat tracks. A song has one tempo, so only the file's
 * first is kept: to PLAY a file as it was written, tempo changes and all,
 * that is `createMidiPlayer`, which does not go through a song.
 *
 * @param {ArrayBuffer | ArrayBufferView} input
 * @param {object} [options]
 * @param {string} [options.name] The song's name. Defaults to the file's own, when it has one.
 * @returns {import("./contract.js").SongDefinition}
 * @throws {DocumentError} `invalid` for bytes that are not a MIDI file,
 *         `unsupported` for SMPTE time, `empty` for a file with no notes.
 */
export function midiToSong(input, { name } = {}) {
  const sequence = parseMidi(input);
  if (!sequence.ticksPerBeat) throw new DocumentError("MIDI files timed in SMPTE frames are not supported.", "unsupported");
  const scale = SONG_TICKS_PER_BEAT / sequence.ticksPerBeat;

  /** group key → { name, tone, notes } in the file's order */
  const groups = new Map();
  for (const note of [...sequence.notes].sort((a, b) => a.part - b.part || a.tick - b.tick)) {
    const part = sequence.parts[note.part];
    const drum = part.drums ? midiDrumTone(note.key) : null;
    const key = drum ? `drum:${drum.tone}` : `part:${note.part}`;
    if (!groups.has(key)) {
      const tone = drum ? drum.tone : midiProgramTone(part.program);
      groups.set(key, { name: drum ? drum.tone : part.name, tone, notes: [] });
    }
    groups.get(key).notes.push({
      at: Math.round(note.tick * scale),
      pitch: drum ? drum.pitch : note.key,
      length: Math.max(1, Math.round(note.ticks * scale)),
      velocity: note.velocity,
    });
  }
  const sounding = [...groups.values()].slice(0, SONG_LIMITS.tracks);

  const shape = { bpm: sequence.bpm, beatsPerBar: sequence.beatsPerBar };
  const barBeats = songBarTicks(shape) / SONG_TICKS_PER_BEAT;
  const tones = [];
  const toneIdFor = (preset) => {
    let tone = tones.find((candidate) => candidate.name === preset);
    if (!tone) { tone = { id: `tone${tones.length + 1}`, ...createTonePreset(preset) }; tones.push(tone); }
    return tone.id;
  };
  const tracks = [];
  const patterns = [];
  const clips = [];
  sounding.forEach((group, index) => {
    const endTick = group.notes.reduce((latest, note) => Math.max(latest, note.at + note.length), 0);
    const beats = Math.min(SONG_LIMITS.beats, Math.max(barBeats, Math.ceil(endTick / SONG_TICKS_PER_BEAT / barBeats) * barBeats));
    const label = group.name || group.tone;
    tracks.push({ id: `track${index + 1}`, name: label, tone: toneIdFor(group.tone) });
    patterns.push({ id: `pattern${index + 1}`, name: label, beats, notes: group.notes });
    clips.push({ id: `clip${index + 1}`, track: `track${index + 1}`, pattern: `pattern${index + 1}`, at: 0 });
  });

  return normalizeSong({ name: name ?? (sequence.name || "Imported"), ...shape, tones, tracks, patterns, clips });
}
