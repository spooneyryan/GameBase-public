// The song layer, in node, with no audio device: the tone voice (its
// envelope, its gate, its independence from how a render is chunked), the
// song contract's clamping, the stream against a whole-song render, the
// seamless loop, the document format, and MIDI files out and back in.

import test from "node:test";
import assert from "node:assert/strict";
import { DocumentError } from "../core/document.js";
import {
  SONG_LIMITS,
  SONG_TICKS_PER_BEAT,
  TONE_FIELD_LIST,
  TONE_PRESETS,
  TONE_RANGES,
  createDefaultSong,
  createSongStream,
  createTonePreset,
  createToneVoice,
  defineSongFormat,
  midiToSong,
  newSongDocument,
  nextSongId,
  normalizeSong,
  normalizeTone,
  pitchIsSharp,
  pitchName,
  pitchToFrequency,
  renderSong,
  renderTone,
  sampleSong,
  songBarTicks,
  songDuration,
  songEvents,
  songLength,
  songToMidi,
  songToWav,
  toneReleaseConstant,
} from "../song/index.js";

const RATE = 44100;
const peakOf = (samples, from = 0, to = samples.length) => {
  let peak = 0;
  for (let i = from; i < to; i += 1) peak = Math.max(peak, Math.abs(samples[i]));
  return peak;
};
/** A fold of every sample, so two renders can be compared by one number. */
const checksum = (samples) => {
  let hash = 2166136261;
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  return hash;
};

// -- tone -------------------------------------------------------------------

test("pitch: 69 is 440 Hz, an octave doubles, and names are scientific", () => {
  assert.equal(pitchToFrequency(69), 440);
  assert.equal(pitchToFrequency(81), 880);
  assert.ok(Math.abs(pitchToFrequency(60) - 261.6255653005986) < 1e-9);
  assert.equal(pitchName(60), "C4");
  assert.equal(pitchName(61), "C#4");
  assert.equal(pitchName(21), "A0");
  assert.equal(pitchIsSharp(61), true);
  assert.equal(pitchIsSharp(60), false);
});

test("normalizeTone clamps to the ranges and never throws", () => {
  const wild = normalizeTone({ wave: "kazoo", attack: -5, sustain: 9, release: "x", fmDepth: Infinity, name: 12 });
  assert.equal(wild.wave, "square");
  assert.equal(wild.attack, 0);
  assert.equal(wild.sustain, 1);
  assert.equal(wild.release, TONE_RANGES.release[2]);
  assert.equal(wild.fmDepth, TONE_RANGES.fmDepth[2]);
  assert.equal(wild.name, "Tone");
  assert.deepEqual(normalizeTone(null), normalizeTone(undefined));
  for (const key of Object.keys(TONE_RANGES)) {
    const [min, max, fallback] = TONE_RANGES[key];
    assert.ok(fallback >= min && fallback <= max, `${key}'s default is inside its range`);
  }
});

test("every numeric field in the table has a range, and every range but the seed has a field", () => {
  const fields = new Set(TONE_FIELD_LIST.filter((field) => field.type === "range").map((field) => field.key));
  for (const key of fields) assert.ok(TONE_RANGES[key], `${key} has a range`);
  for (const key of Object.keys(TONE_RANGES)) if (key !== "seed") assert.ok(fields.has(key), `${key} has a field`);
});

test("every preset makes a sound, stays in range, and is the tone it names", () => {
  assert.ok(TONE_PRESETS.length >= 12);
  for (const name of TONE_PRESETS) {
    const tone = createTonePreset(name);
    assert.equal(tone.name, name);
    const samples = renderTone(tone, { pitch: 60, seconds: 0.3 });
    const peak = peakOf(samples);
    assert.ok(peak > 0.05 && peak <= 1, `${name} peaks at ${peak}`);
    assert.ok(samples.every(Number.isFinite), `${name} has no NaN`);
  }
  assert.equal(createTonePreset("No Such Tone").wave, "square");
});

test("a voice holds at its sustain level until released, then fades over the release", () => {
  const tone = normalizeTone({ wave: "square", attack: 0, decay: 0.01, sustain: 0.5, release: 0.1, volume: 1 });
  const voice = createToneVoice(tone, { pitch: 69, sampleRate: RATE });
  const held = new Float32Array(RATE); // a second with the key down
  assert.equal(voice.render(held), true, "still sounding after a second held");
  assert.ok(Math.abs(peakOf(held, RATE / 2) - 0.5) < 0.01, "sits at the sustain level");

  voice.release();
  const tail = new Float32Array(RATE);
  assert.equal(voice.render(tail), false, "done once the release has run");
  assert.equal(voice.done, true);
  // 60 dB down at the release time: nothing audible after it.
  assert.equal(peakOf(tail, Math.ceil(0.1 * RATE) + 1), 0);
  assert.ok(peakOf(tail, 0, 100) > 0.4, "the fade starts from where the note was");
  // Half-way through the release the level has fallen five of its ten octaves.
  const midway = peakOf(tail, Math.round(0.05 * RATE), Math.round(0.05 * RATE) + 200);
  assert.ok(midway > 0.5 / 40 && midway < 0.5 / 25, `midway level ${midway}`);
});

test("a struck tone ends by itself with the key still down", () => {
  const voice = createToneVoice(createTonePreset("Hi-Hat"), { pitch: 84, sampleRate: RATE });
  const out = new Float32Array(RATE);
  assert.equal(voice.render(out), false);
  assert.equal(voice.done, true);
});

test("a voice mixes into the buffer rather than replacing it, and honours its gain", () => {
  const tone = normalizeTone({ wave: "square", attack: 0, sustain: 1, volume: 1 });
  const out = new Float32Array(64).fill(0.25);
  createToneVoice(tone, { pitch: 69, sampleRate: RATE }).render(out, 0, 64, 0.5);
  assert.equal(out[0], 0.75, "0.25 already there, plus a full-scale square at half gain");
});

test("a render does not depend on how it was chunked", () => {
  for (const name of ["Strings", "Bell", "Synth Bass", "Snare", "Kick"]) {
    const whole = new Float32Array(RATE / 2);
    createToneVoice(createTonePreset(name), { pitch: 57, sampleRate: RATE }).render(whole);
    const pieces = new Float32Array(RATE / 2);
    const voice = createToneVoice(createTonePreset(name), { pitch: 57, sampleRate: RATE });
    const sizes = [1, 31, 32, 33, 500, 4096];
    for (let at = 0, turn = 0; at < pieces.length && !voice.done; turn += 1) {
      const count = Math.min(sizes[turn % sizes.length], pieces.length - at);
      voice.render(pieces, at, count);
      at += count;
    }
    assert.equal(checksum(pieces), checksum(whole), `${name} renders the same in pieces`);
  }
});

test("the release constant is the release time over ten octaves of e-folding", () => {
  const constant = toneReleaseConstant({ release: 1 });
  assert.ok(Math.abs(constant - 1 / (10 * Math.LN2)) < 1e-12);
});

// -- contract ---------------------------------------------------------------

test("the default song has one of everything and two empty bars", () => {
  const song = createDefaultSong("Blank");
  assert.equal(song.name, "Blank");
  assert.equal(song.tones.length, 1);
  assert.equal(song.tracks[0].tone, song.tones[0].id);
  assert.equal(song.patterns[0].beats, 8);
  assert.equal(song.clips.length, 1);
  assert.equal(songLength(song), 8 * SONG_TICKS_PER_BEAT);
  assert.equal(songDuration(song), 4, "eight beats at 120");
});

test("normalizeSong repairs references and never throws", () => {
  const song = normalizeSong({
    bpm: 9999,
    beatsPerBar: 3.4,
    tones: [{ id: "a", wave: "saw" }, { id: "a", wave: "sine" }],
    tracks: [{ id: "t", tone: "gone" }, "junk", { id: "t", tone: "a", muted: true }],
    patterns: [{ id: "p", beats: 2, notes: [
      { at: 0, pitch: 60, length: 9999 },
      { at: 0, pitch: 60, length: 10 },          // same key, same moment
      { at: 5000, pitch: 60, length: 10 },       // off the end
      { at: "x", pitch: 60 },
      { at: 96, pitch: 300, velocity: 5 },
      null,
    ] }],
    clips: [
      { track: "t", pattern: "p", at: 100 },
      { track: "nobody", pattern: "p", at: 0 },
      { track: "t", pattern: "nothing", at: 0 },
    ],
  });
  assert.equal(song.bpm, 300);
  assert.equal(song.beatsPerBar, 3);
  assert.deepEqual(song.tones.map((tone) => tone.id), ["a", "tone1"], "a duplicate id is reissued");
  assert.equal(song.tracks.length, 2);
  assert.equal(song.tracks[0].tone, "a", "a missing tone falls back to the first");
  assert.notEqual(song.tracks[1].id, song.tracks[0].id);
  assert.deepEqual(song.patterns[0].notes, [
    { at: 0, pitch: 60, length: 192, velocity: 0.8 },
    { at: 96, pitch: 127, length: 24, velocity: 1 },
  ]);
  assert.equal(song.clips.length, 1, "clips that point nowhere are dropped");
  assert.equal(song.clips[0].at, 96, "a clip sits on a whole beat");

  const empty = normalizeSong("nonsense");
  assert.equal(empty.tones.length, 1);
  assert.equal(empty.tracks.length, 1);
  assert.equal(songLength(empty), songBarTicks(empty), "an empty song is one bar long");
});

test("a pattern past its limits is trimmed, not refused", () => {
  const notes = Array.from({ length: SONG_LIMITS.notes + 50 }, (_, index) => ({ at: index, pitch: 60, length: 1 }));
  const song = normalizeSong({ patterns: [{ beats: 100000, notes }] });
  assert.equal(song.patterns[0].beats, SONG_LIMITS.beats);
  assert.equal(song.patterns[0].notes.length, SONG_LIMITS.notes);
});

test("nextSongId is the lowest number nobody has", () => {
  assert.equal(nextSongId([{ id: "clip1" }, { id: "clip3" }], "clip"), "clip2");
  assert.equal(nextSongId(null, "tone"), "tone1");
});

test("songEvents places every clip's notes on the timeline and leaves muted tracks out", () => {
  const song = sampleSong();
  const events = songEvents(song);
  assert.equal(events.length, 110);
  for (let i = 1; i < events.length; i += 1) assert.ok(events[i].at >= events[i - 1].at, "in time order");
  // The kick pattern is one bar, placed four times.
  const kicks = events.filter((event) => song.tracks[event.track].id === "kick");
  assert.deepEqual(kicks.map((event) => event.at / SONG_TICKS_PER_BEAT), [0, 2, 2.5, 4, 6, 6.5, 8, 10, 10.5, 12, 14, 14.5]);

  song.tracks.find((track) => track.id === "kick").muted = true;
  assert.equal(songEvents(song).length, 110 - 12);
});

// -- stream -----------------------------------------------------------------

test("the sample song renders, without clipping, to the same samples every time", () => {
  const first = renderSong(sampleSong());
  const second = renderSong(sampleSong());
  assert.equal(checksum(first), checksum(second));
  assert.ok(first.length >= 8 * RATE, "eight seconds, and the last notes ringing out");
  const peak = peakOf(first);
  assert.ok(peak > 0.3 && peak < 1, `peak ${peak}`);
});

test("a stream pulled in odd blocks equals the whole-song render", () => {
  const song = sampleSong();
  const whole = renderSong(song);
  const stream = createSongStream(song);
  const out = new Float32Array(whole.length);
  const sizes = [1, 7, 333, 2048, 5000, 64];
  let at = 0;
  for (let turn = 0; at < out.length && !stream.done; turn += 1) {
    at += stream.render(out, at, Math.min(sizes[turn % sizes.length], out.length - at));
  }
  assert.equal(checksum(out), checksum(whole));
});

test("a stream that does not loop finishes; one that loops never does", () => {
  const song = createDefaultSong();
  song.patterns[0].notes = [{ at: 0, pitch: 60, length: 48, velocity: 1 }];
  const once = createSongStream(song);
  const block = new Float32Array(RATE);
  let total = 0;
  for (let guard = 0; guard < 20 && !once.done; guard += 1) total += once.render(block);
  assert.equal(once.done, true);
  assert.ok(total >= once.lengthSamples);
  assert.equal(once.render(block), 0, "nothing more once done");

  const round = createSongStream(song, { loop: true });
  for (let turn = 0; turn < 12; turn += 1) assert.equal(round.render(block), block.length);
  assert.equal(round.done, false);
  assert.ok(round.cursor < round.lengthSamples, "the cursor wraps");
});

test("a looped render is exactly the song's length, with the ring-out folded onto the start", () => {
  const song = createDefaultSong();
  song.tones[0].release = 1;
  // One long note that ends on the last tick, so its release has to wrap.
  song.patterns[0].notes = [{ at: 7 * 96, pitch: 60, length: 96, velocity: 1 }];
  const stream = createSongStream(song);
  const looped = renderSong(song, { loop: true });
  const open = renderSong(song);
  assert.equal(looped.length, stream.lengthSamples);
  assert.ok(open.length > stream.lengthSamples, "played once, it rings past the end");
  assert.equal(peakOf(open, 0, 1000), 0, "the song opens in silence");
  assert.ok(peakOf(looped, 0, 1000) > 0.01, "the loop opens with the last note's tail under it");
  assert.equal(looped[500], open[stream.lengthSamples + 500]);
});

test("seeking starts from a tick, and a metronome adds its clicks", () => {
  const song = sampleSong();
  const whole = renderSong(song);
  const stream = createSongStream(song, { from: 4 * SONG_TICKS_PER_BEAT });
  assert.equal(stream.position, 4 * SONG_TICKS_PER_BEAT);
  const quiet = createSongStream(createDefaultSong());
  const clicked = createSongStream(createDefaultSong(), { click: true });
  const a = new Float32Array(2048);
  const b = new Float32Array(2048);
  quiet.render(a);
  clicked.render(b);
  assert.equal(peakOf(a), 0);
  assert.ok(peakOf(b) > 0.2, "an empty song with the click on is not silent");
  assert.ok(whole.length > 0);
});

test("a start before zero is a count-in: clicks on every beat, then the song", () => {
  const empty = createDefaultSong();
  const bar = empty.beatsPerBar * SONG_TICKS_PER_BEAT;
  const stream = createSongStream(empty, { from: -bar });
  assert.equal(stream.position, -bar);
  const beat = Math.round(SONG_TICKS_PER_BEAT * stream.samplesPerTick);
  assert.equal(stream.cursor, -4 * beat);

  // The metronome is not on, and the count-in clicks anyway: each beat opens
  // with a click and has gone quiet by its second half.
  const lead = new Float32Array(4 * beat);
  assert.equal(stream.render(lead), lead.length);
  assert.equal(stream.position, 0);
  for (let index = 0; index < 4; index += 1) {
    const head = lead.subarray(index * beat, index * beat + 2048);
    const tail = lead.subarray(index * beat + beat / 2, (index + 1) * beat);
    assert.ok(peakOf(head) > 0.2, `beat ${index + 1} of the count-in clicks`);
    assert.ok(peakOf(tail) < 0.001, `and is over before beat ${index + 2}`);
  }
  // Then the song, which is empty and has no metronome: nothing.
  const after = new Float32Array(2 * beat);
  stream.render(after);
  assert.equal(peakOf(after), 0);

  // A start that is not on a beat clicks on the beats that are left.
  const late = createSongStream(empty, { from: -1.5 * SONG_TICKS_PER_BEAT });
  const half = new Float32Array(beat / 2);
  late.render(half);
  assert.equal(peakOf(half), 0, "half a beat of nothing before the first click");
  late.render(half);
  assert.ok(peakOf(half) > 0.2);
});

test("after a count-in the song is the song, and a loop does not count in again", () => {
  const song = sampleSong();
  const bar = song.beatsPerBar * SONG_TICKS_PER_BEAT;
  const plain = createSongStream(song);
  const counted = createSongStream(song, { from: -bar });
  const lead = new Float32Array(-counted.cursor);
  counted.render(lead);
  const a = new Float32Array(8192);
  const b = new Float32Array(8192);
  plain.render(a);
  counted.render(b);
  assert.deepEqual(b, a, "the first bar is sample for sample what it is without one");

  const empty = createDefaultSong();
  const round = createSongStream(empty, { from: -bar, loop: true });
  round.render(new Float32Array(-round.cursor));
  assert.equal(round.cursor, 0);
  const passes = new Float32Array(round.lengthSamples * 3 + 1000);
  assert.equal(round.render(passes), passes.length);
  assert.equal(peakOf(passes), 0, "three times round an empty song, and no click");
  assert.equal(round.cursor, 1000);

  // With the metronome on it carries straight through the bar line.
  const clicked = createSongStream(empty, { from: -bar, click: true });
  const across = new Float32Array(-clicked.cursor + 2048);
  clicked.render(across);
  assert.ok(peakOf(across.subarray(across.length - 2048)) > 0.2);
});

test("a stream takes over another's sounding notes", () => {
  const song = createDefaultSong();
  song.tones[0].sustain = 1;
  song.patterns[0].notes = [{ at: 0, pitch: 60, length: 4 * 96, velocity: 1 }];
  const first = createSongStream(song);
  const block = new Float32Array(4096);
  first.render(block);
  assert.equal(first.voices, 1);
  const bare = createSongStream(song, { from: first.position });
  const carried = createSongStream(song, { from: first.position, carry: first });
  assert.equal(first.voices, 0, "handed off");
  const silent = new Float32Array(4096);
  const sounding = new Float32Array(4096);
  bare.render(silent);
  carried.render(sounding);
  assert.equal(peakOf(silent), 0, "a fresh stream does not pick a note up part-way");
  assert.ok(peakOf(sounding) > 0.1, "a carried note goes on sounding");
});

test("songToWav is a RIFF file of the render", () => {
  const wav = new Uint8Array(songToWav(createDefaultSong()));
  assert.equal(String.fromCharCode(...wav.subarray(0, 4)), "RIFF");
  assert.equal(wav.length, 44 + renderSong(createDefaultSong()).length * 2);
});

// -- document ---------------------------------------------------------------

test("the song format round-trips, refuses a stranger, and carries one version", () => {
  const format = defineSongFormat();
  const document = format.parse(sampleSong());
  assert.equal(document.format, "arcade-song");
  assert.equal(document.version, 1);
  const again = format.parse(format.serialize(document));
  assert.deepEqual(again.patterns, document.patterns);
  assert.deepEqual(again.tones, document.tones);
  assert.throws(() => format.parse({ format: "arcade-sfx", version: 1 }), DocumentError);
  assert.throws(() => format.parse({ format: "arcade-song", version: 99 }), (error) => error.reason === "future");
  assert.equal(newSongDocument(format, "New").name, "New");
});

// -- midi -------------------------------------------------------------------

test("a song written as MIDI reads back with the same notes in the same places", () => {
  const song = sampleSong();
  const bytes = songToMidi(song);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "MThd");
  assert.equal((bytes[12] << 8) | bytes[13], SONG_TICKS_PER_BEAT, "the file's division is the song's ticks");

  const back = midiToSong(bytes);
  assert.equal(back.name, "First Light");
  assert.equal(back.bpm, 120);
  assert.equal(back.beatsPerBar, 4);
  assert.deepEqual(back.tracks.map((track) => track.name), ["Lead", "Arpeggio", "Bass", "Kick", "Snare", "Hi-Hat"]);
  const toneOf = (track) => back.tones.find((tone) => tone.id === track.tone).name;
  assert.deepEqual(back.tracks.slice(3).map(toneOf), ["Kick", "Snare", "Hi-Hat"], "drums come back as drums");

  const melodic = (s) => songEvents(s).filter((event) => event.track < 3).map((event) => [event.at, event.pitch, event.length, event.track]);
  assert.deepEqual(melodic(back), melodic(song));
  assert.equal(songEvents(back).length, songEvents(song).length);
  assert.equal(songLength(back), songLength(song));
});

test("a MIDI file in another resolution, with running status, is scaled to the song's ticks", () => {
  // Format 0, 480 ticks a beat, 90 bpm, 3/4: C4 for a beat, then E4 for half
  // a beat by running status with a velocity-0 note-off.
  const track = [
    0x00, 0xff, 0x51, 0x03, 0x0a, 0x2c, 0x2b,      // 666,667 µs a beat
    0x00, 0xff, 0x58, 0x04, 0x03, 0x02, 0x18, 0x08,
    0x00, 0xc0, 0x00,
    0x00, 0x90, 60, 100,
    0x83, 0x60, 60, 0,                             // delta 480, running status
    0x00, 64, 64,
    0x81, 0x70, 64, 0,                             // delta 240
    0x00, 0xff, 0x2f, 0x00,
  ];
  const file = Uint8Array.from([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track,
  ]);
  const song = midiToSong(file, { name: "Tiny" });
  assert.equal(song.name, "Tiny");
  assert.ok(Math.abs(song.bpm - 90) < 0.01);
  assert.equal(song.beatsPerBar, 3);
  assert.equal(song.tones[0].name, "Piano");
  assert.equal(song.patterns[0].beats, 3, "rounded up to a whole bar");
  assert.deepEqual(song.patterns[0].notes.map((note) => [note.at, note.pitch, note.length]), [[0, 60, 96], [96, 64, 48]]);
  assert.ok(Math.abs(song.patterns[0].notes[0].velocity - 100 / 127) < 1e-9);
});

test("bytes that are not a MIDI file, or hold no notes, are refused with a reason", () => {
  assert.throws(() => midiToSong(new Uint8Array([1, 2, 3])), (error) => error instanceof DocumentError && error.reason === "invalid");
  assert.throws(() => midiToSong(new TextEncoder().encode("RIFF....WAVEfmt ")), (error) => error.reason === "invalid");
  const silent = createDefaultSong();
  assert.throws(() => midiToSong(songToMidi(silent)), (error) => error.reason === "empty");
  const smpte = songToMidi(sampleSong());
  smpte[12] = 0xe7; // SMPTE division
  assert.throws(() => midiToSong(smpte), (error) => error.reason === "unsupported");
});
