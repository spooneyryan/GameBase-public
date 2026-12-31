// MIDI files, read and played: the reader against files written byte by byte
// here (tempo changes, the sustain pedal, channel state across tracks, SMPTE
// time, damage), the stream against itself, and the player over a fake audio
// context and a hand-cranked timer. No device and no file on disk.

import test from "node:test";
import assert from "node:assert/strict";
import { DocumentError } from "../core/document.js";
import {
  MIDI_HEADROOM,
  createMidiPlayer,
  createMidiStream,
  createSongPlayer,
  createTonePreset,
  midiDrumTone,
  midiProgramTone,
  midiToSong,
  parseMidi,
  renderMidi,
  sampleSong,
  songToMidi,
} from "../song/index.js";

// -- writing test files -----------------------------------------------------

/** A variable-length quantity. */
function vlq(value) {
  const out = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) { out.unshift((rest & 0x7f) | 0x80); rest >>= 7; }
  return out;
}

/** One MIDI track from `[tick, ...bytes]` messages, in any order. */
function track(messages) {
  const body = [];
  let last = 0;
  for (const [tick, ...bytes] of [...messages].sort((a, b) => a[0] - b[0])) {
    body.push(...vlq(tick - last), ...bytes);
    last = tick;
  }
  body.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
}

/** A format-1 file. `division` is ticks a beat, or the two SMPTE bytes. */
function file(division, ...tracks) {
  const [high, low] = Array.isArray(division) ? division : [(division >> 8) & 255, division & 255];
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, high, low, ...tracks.flatMap(track)]);
}

const tempo = (tick, bpm) => {
  const beat = Math.round(60000000 / bpm);
  return [tick, 0xff, 0x51, 3, (beat >> 16) & 255, (beat >> 8) & 255, beat & 255];
};
const on = (tick, key, velocity = 100, channel = 0) => [tick, 0x90 | channel, key, velocity];
const off = (tick, key, channel = 0) => [tick, 0x80 | channel, key, 0];
const cc = (tick, controller, value, channel = 0) => [tick, 0xb0 | channel, controller, value];
const program = (tick, number, channel = 0) => [tick, 0xc0 | channel, number];
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? "value"}: ${actual} is not ${expected}`);

// -- the reader -------------------------------------------------------------

test("a tempo change moves every note after it, and only those", () => {
  // 480 ticks a beat. A beat at 120 bpm, then the tempo halves.
  const bytes = file(480,
    [tempo(0, 120), tempo(480, 60), [0, 0xff, 0x03, 4, 0x54, 0x65, 0x73, 0x74]],
    [on(0, 60), off(480, 60), on(480, 64), off(960, 64), on(960, 67), off(1200, 67)]);
  const sequence = parseMidi(bytes);
  assert.equal(sequence.name, "Test");
  assert.equal(sequence.ticksPerBeat, 480);
  assert.equal(sequence.bpm, 120, "the first tempo");
  assert.deepEqual(sequence.tempos.map((mark) => [mark.tick, mark.bpm]), [[0, 120], [480, 60]]);
  near(sequence.tempos[1].time, 0.5);
  assert.deepEqual(sequence.notes.map((note) => note.key), [60, 64, 67]);
  near(sequence.notes[0].time, 0); near(sequence.notes[0].duration, 0.5);
  near(sequence.notes[1].time, 0.5); near(sequence.notes[1].duration, 1, "a beat at 60 bpm");
  near(sequence.notes[2].time, 1.5); near(sequence.notes[2].duration, 0.5);
  near(sequence.duration, 2);

  // A song has one tempo: the designer's import keeps the first and the ticks.
  const song = midiToSong(bytes);
  assert.equal(song.bpm, 120);
  assert.deepEqual(song.patterns[0].notes.map((note) => [note.at, note.length]), [[0, 96], [96, 96], [192, 48]]);
});

test("a file with no tempo plays at 120, and one with no notes is refused", () => {
  const sequence = parseMidi(file(96, [on(0, 60), off(96, 60)]));
  assert.equal(sequence.bpm, 120);
  assert.equal(sequence.beatsPerBar, 4);
  near(sequence.notes[0].duration, 0.5);
  assert.throws(() => parseMidi(file(96, [tempo(0, 100)])), (error) => error instanceof DocumentError && error.reason === "empty");
  assert.throws(() => parseMidi(new Uint8Array([1, 2, 3])), (error) => error.reason === "invalid");
  assert.throws(() => parseMidi(null), (error) => error.reason === "invalid");
});

test("a key let go under the sustain pedal sounds until the pedal comes up", () => {
  const sequence = parseMidi(file(96, [
    on(0, 60), cc(10, 64, 127), off(20, 60),          // held by the pedal
    on(30, 64), off(40, 64),                           // and this one
    on(50, 60), off(60, 60),                           // struck again: the first ends here
    cc(90, 64, 0),                                     // pedal up: everything ringing stops
    on(100, 72), off(110, 72),                         // no pedal: its own length
    cc(120, 64, 127, 9), on(120, 36, 100, 9), off(125, 36, 9), cc(200, 64, 0, 9), // drums have no pedal
  ]));
  const length = (key, index = 0) => sequence.notes.filter((note) => note.key === key)[index].ticks;
  assert.equal(length(60, 0), 50, "ended by the second strike");
  assert.equal(length(60, 1), 40, "to the pedal's release");
  assert.equal(length(64), 60);
  assert.equal(length(72), 10);
  assert.equal(length(36), 5);
});

test("all tracks are heard on one clock: a set-up track's programme and volume reach the notes", () => {
  const bytes = file(96,
    [program(0, 40, 2), cc(0, 7, 64, 2), cc(0, 11, 127, 2), [0, 0xff, 0x58, 4, 3, 2, 24, 8]],
    [[0, 0xff, 0x03, 5, 0x56, 0x69, 0x6f, 0x6c, 0x61], on(0, 60, 127, 2), off(96, 60, 2), program(96, 0, 2), cc(96, 7, 127, 2), on(96, 62, 64, 2), off(192, 62, 2)],
    [on(0, 36, 100, 9), off(10, 36, 9)]);
  const sequence = parseMidi(bytes);
  assert.equal(sequence.beatsPerBar, 3);
  assert.deepEqual(sequence.parts, [
    { name: "Viola", track: 1, channel: 2, program: 40, drums: false, notes: 2 },
    { name: "", track: 2, channel: 9, drums: true, program: 0, notes: 1 },
  ]);
  const [first, drum, second] = sequence.notes;
  assert.equal(first.program, 40);
  near(first.level, (64 / 127) ** 2, "volume is heard as its square");
  assert.equal(first.velocity, 1);
  assert.equal(drum.channel, 9);
  assert.equal(second.program, 0, "the programme in force when the key was struck");
  near(second.level, 1);
  near(second.velocity, 64 / 127);
  assert.equal(second.part, 0);
});

test("running status, a note-on at velocity zero, and SMPTE time", () => {
  // 25 frames a second, 40 ticks a frame: a tick is a millisecond, whatever the tempo.
  const body = [0x00, 0xff, 0x51, 0x03, 0x0f, 0x42, 0x40, 0x83, 0x74, 0x90, 60, 100, 0x81, 0x48, 60, 0, 0x00, 0xff, 0x2f, 0x00];
  const bytes = Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0xe7, 40, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body]);
  const sequence = parseMidi(bytes);
  assert.equal(sequence.ticksPerBeat, 0);
  assert.equal(sequence.format, 0);
  near(sequence.notes[0].time, 0.5);
  near(sequence.notes[0].duration, 0.2);
  assert.throws(() => midiToSong(bytes), (error) => error.reason === "unsupported", "a song counts in beats");
});

test("a damaged file is refused or read, and never anything else", () => {
  const whole = songToMidi(sampleSong());
  let read = 0;
  for (let length = 0; length < whole.length; length += 7) {
    try {
      const sequence = parseMidi(whole.subarray(0, length));
      assert.ok(sequence.notes.every((note) => Number.isFinite(note.time) && note.duration > 0 && note.key >= 0 && note.key <= 127));
      read += 1;
    } catch (error) {
      assert.ok(error instanceof DocumentError, `cut at ${length}: ${error?.stack}`);
    }
  }
  assert.ok(read > 10, "a file cut short still plays what it has");
  // And noise after a valid header.
  let seed = 12345;
  for (let round = 0; round < 50; round += 1) {
    const junk = Uint8Array.from(whole);
    for (let i = 22; i < junk.length; i += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      if (seed % 9 === 0) junk[i] = seed & 0xff;
    }
    try { parseMidi(junk); } catch (error) { assert.ok(error instanceof DocumentError, error?.stack); }
  }
});

test("General MIDI programmes and drum keys go to the nearest built-in tone", () => {
  assert.equal(midiProgramTone(0), "Piano");
  assert.equal(midiProgramTone(33), "Triangle Bass");
  assert.equal(midiProgramTone(48), "Strings");
  assert.equal(midiProgramTone(73), "Flute");
  assert.equal(midiProgramTone(110), "Strings", "a fiddle is not plucked");
  assert.equal(midiProgramTone(999), midiProgramTone(127));
  assert.deepEqual(midiDrumTone(36), { tone: "Kick", pitch: 36 });
  assert.equal(midiDrumTone(38).tone, "Snare");
  assert.equal(midiDrumTone(42).tone, "Hi-Hat");
});

// -- the stream -------------------------------------------------------------

const sampleMidi = () => songToMidi(sampleSong());

test("a MIDI stream renders the same samples however it is asked for them", () => {
  const sequence = parseMidi(sampleMidi());
  const whole = renderMidi(sequence, { sampleRate: 22050 });
  assert.ok(whole.length >= Math.round(sequence.duration * 22050), "runs on until the last note has faded");
  assert.ok(whole.every((sample) => Number.isFinite(sample) && sample >= -1 && sample <= 1));
  assert.ok(whole.some((sample) => Math.abs(sample) > 0.05), "audible");

  const stream = createMidiStream(sequence, { sampleRate: 22050 });
  const pieces = new Float32Array(whole.length);
  let at = 0;
  for (const size of [1, 7, 333, 4096, 1024, 50000]) {
    while (at < pieces.length && !stream.done) {
      at += stream.render(pieces, at, Math.min(size, pieces.length - at));
      if (size !== 50000) break;
    }
  }
  assert.deepEqual(pieces.subarray(0, 60000), whole.subarray(0, 60000));
  assert.deepEqual(renderMidi(sampleMidi(), { sampleRate: 22050 }), whole, "bytes and a sequence are the same file");
});

test("a stream counts in seconds, seeks, and turns round when looping", () => {
  const sequence = parseMidi(file(96, [tempo(0, 120), on(0, 60), off(96, 60), on(96, 64), off(192, 64)]));
  near(sequence.duration, 1);
  const stream = createMidiStream(sequence, { sampleRate: 8000, from: 0.5, loop: true });
  assert.equal(stream.duration, 1);
  assert.equal(stream.lengthSamples, 8000);
  near(stream.position, 0.5);
  const block = new Float32Array(3000);
  for (let i = 0; i < 20; i += 1) {
    assert.equal(stream.render(block), 3000, "a looping stream never runs out");
    assert.ok(stream.cursor < 8000, "and its position is never the file's length");
  }
  stream.seek(0.25);
  near(stream.position, 0.25);
  assert.equal(stream.voices, 0, "a seek drops what was sounding");
  stream.loop = false;
  let total = 0;
  for (let i = 0; i < 100 && !stream.done; i += 1) total += stream.render(block);
  assert.ok(stream.done);
  assert.ok(total >= 6000, "the rest of the file, and its ring-out");

  const looped = renderMidi(sequence, { sampleRate: 8000, loop: true });
  assert.equal(looped.length, 8000, "exactly the file's length, to repeat without a seam");
});

test("tones chooses the instrument, by name, by definition, or silence", () => {
  const bytes = file(96, [program(0, 0), on(0, 60), off(96, 60), on(0, 36, 100, 9), off(10, 36, 9), program(0, 122, 1), on(0, 72, 100, 1), off(96, 72, 1)]);
  const plain = renderMidi(bytes, { sampleRate: 8000 });
  const asked = [];
  const organ = renderMidi(bytes, { sampleRate: 8000, tones: (note) => { asked.push(note); return note.drums ? undefined : "Organ"; } });
  assert.deepEqual(asked.map((note) => [note.program, note.channel, note.drums, note.key]), [[0, 0, false, 60], [0, 9, true, 36], [122, 1, false, 72]]);
  assert.notDeepEqual(organ.subarray(0, 4000), plain.subarray(0, 4000));

  const defined = renderMidi(bytes, { sampleRate: 8000, tones: (note) => (note.drums ? null : createTonePreset("Organ")) });
  const named = renderMidi(bytes, { sampleRate: 8000, tones: (note) => (note.drums ? null : "Organ") });
  assert.deepEqual(defined, named);
  assert.ok(renderMidi(bytes, { sampleRate: 8000, tones: () => null }).every((sample) => sample === 0), "null is silence");

  // General MIDI's sound effects have no stand-in, so they are left out
  // rather than played as a lead.
  const effect = file(96, [program(0, 122), on(0, 72), off(96, 72)]);
  assert.ok(renderMidi(effect, { sampleRate: 8000 }).every((sample) => sample === 0));
  assert.ok(renderMidi(effect, { sampleRate: 8000, tones: () => "Pad" }).some((sample) => sample !== 0));
});

test("volume scales the mix, and may change while the stream plays", () => {
  const bytes = file(96, [on(0, 60), off(960, 60)]);
  const full = renderMidi(bytes, { sampleRate: 8000 });
  const half = renderMidi(bytes, { sampleRate: 8000, volume: 0.5 });
  for (let i = 100; i < 2000; i += 97) near(half[i], Math.fround(full[i] / 2) === half[i] ? half[i] : full[i] / 2, "half");
  const stream = createMidiStream(bytes, { sampleRate: 8000 });
  near(stream.volume, 1);
  stream.volume = 0.25;
  near(stream.volume, 0.25);
  const block = new Float32Array(2000);
  stream.render(block);
  assert.ok(Math.abs(block[500] - full[500] / 4) < 1e-6);
  assert.ok(MIDI_HEADROOM > 0 && MIDI_HEADROOM < 1);
});

// -- the player -------------------------------------------------------------

class FakeParam {
  constructor(value = 0) { this.value = value; }
  setValueAtTime(value) { this.value = value; }
  setTargetAtTime() {}
  cancelScheduledValues() {}
}
class FakeGain {
  constructor() { this.gain = new FakeParam(1); this.disconnected = false; }
  connect() {}
  disconnect() { this.disconnected = true; }
}
class FakeSource {
  constructor() { this.buffer = null; this.startedAt = null; this.stopped = false; this.onended = null; }
  connect() {}
  start(at = 0) { this.startedAt = at; }
  stop() { this.stopped = true; }
}
class FakeContext {
  static created = [];
  constructor() {
    this.currentTime = 0;
    this.state = "running";
    this.sampleRate = 48000;
    this.destination = {};
    this.sources = [];
    FakeContext.created.push(this);
  }
  createGain() { return new FakeGain(); }
  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { length, sampleRate, numberOfChannels: channels, getChannelData: () => data };
  }
  createBufferSource() { const source = new FakeSource(); this.sources.push(source); return source; }
  resume() { this.state = "running"; return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
}

function setup(options = {}) {
  FakeContext.created = [];
  const timers = { tick: null };
  const reports = [];
  const audio = {
    AudioContextClass: FakeContext,
    setTimer: (tick) => { timers.tick = tick; return 1; },
    clearTimer: () => { timers.tick = null; },
  };
  const midi = createMidiPlayer({ ...audio, report: (name, data) => reports.push([name, data]), ...options });
  return { midi, timers, reports, audio, context: () => FakeContext.created[0] };
}

/** Two seconds: a note a second. */
const twoSeconds = () => file(96, [tempo(0, 120), on(0, 60), off(96, 60), on(192, 64), off(288, 64), [384, 0xb0, 7, 100]]);

test("nothing loaded plays nothing, and a loaded file says what it is", async () => {
  const { midi } = setup();
  assert.equal(midi.loaded, false);
  assert.equal(midi.sequence, null);
  assert.equal(midi.duration, 0);
  assert.equal(midi.play(), false);
  assert.equal(FakeContext.created.length, 0, "and no audio context is made to say so");

  const result = await midi.load(twoSeconds());
  assert.equal(result.ok, true);
  assert.equal(result.sequence, midi.sequence);
  assert.equal(midi.loaded, true);
  near(midi.duration, 2);
  assert.equal(midi.sequence.notes.length, 2);
  assert.equal(midi.playing, false);
  assert.equal(midi.time, 0);
});

test("play, pause, carry on, seek and stop, in seconds on the audio clock", async () => {
  const { midi, context, timers } = setup();
  await midi.load(twoSeconds());
  assert.equal(midi.play(), true);
  assert.equal(midi.playing, true);
  const audio = context();
  assert.ok(audio.sources.length >= 4, "queued ahead of the clock");
  assert.ok(audio.sources[0].buffer.getChannelData(0).some((sample) => sample !== 0), "and it is the file");
  const origin = audio.sources[0].startedAt;
  audio.currentTime = origin + 0.75;
  timers.tick();
  near(midi.time, 0.75);

  midi.pause();
  assert.equal(midi.playing, false);
  assert.equal(midi.paused, true);
  near(midi.time, 0.75);
  assert.ok(audio.sources.every((source) => source.stopped), "what was queued is silenced");

  const before = audio.sources.length;
  assert.equal(midi.play(), true);
  const resumed = audio.sources[before].startedAt;
  audio.currentTime = resumed + 0.25;
  near(midi.time, 1, "carried on from where it paused");

  midi.seek(0.2);
  assert.equal(midi.playing, true, "a playing file keeps playing");
  audio.currentTime = audio.sources.at(-1).startedAt; // the newest queue's blocks are all ahead of now
  assert.ok(midi.time >= 0.2 && midi.time < 0.5);

  midi.stop();
  assert.equal(midi.playing, false);
  assert.equal(midi.paused, false);
  assert.equal(midi.time, 0);
  midi.seek(1.5);
  near(midi.time, 1.5);
  assert.equal(midi.paused, true, "a seek while stopped is where play starts");
  midi.seek(99);
  near(midi.time, 2, "clamped to the file");
  assert.equal(midi.play(), true);
  audio.currentTime = audio.sources.at(-1).startedAt;
  assert.ok(midi.time < 0.5, "played to the end already: from the top");
});

test("a file that does not loop ends and says so; one that loops goes round", async () => {
  let ended = 0;
  const { midi, context, timers } = setup({ onEnd: () => { ended += 1; } });
  await midi.load(twoSeconds());
  midi.play();
  const audio = context();
  for (let time = 0; time < 12 && timers.tick; time += 0.1) {
    audio.currentTime = time;
    timers.tick();
  }
  assert.equal(ended, 1);
  assert.equal(midi.playing, false);
  assert.equal(midi.time, 0);
  assert.equal(timers.tick, null, "nothing left to pump");

  const queuedBefore = audio.sources.length;
  midi.play({ loop: true });
  assert.equal(midi.loop, true);
  const origin = audio.sources[queuedBefore].startedAt;
  for (let time = audio.currentTime; time < origin + 5.3; time += 0.1) {
    audio.currentTime = time;
    timers.tick();
  }
  audio.currentTime = origin + 5.25;
  assert.equal(midi.playing, true);
  near(midi.time, 1.25, "twice round and a bit");
  assert.equal(ended, 1);
  midi.loop = false;
  assert.equal(midi.loop, false);
  for (let time = audio.currentTime; time < origin + 20 && timers.tick; time += 0.1) {
    audio.currentTime = time;
    timers.tick();
  }
  assert.equal(ended, 2, "unlooped while playing: it runs out");
});

test("volume is the player's own fader and reaches a playing file", async () => {
  const { midi } = setup({ volume: 0.5 });
  assert.equal(midi.volume, 0.5);
  await midi.load(twoSeconds());
  midi.play();
  near(midi.player.stream.volume, 0.5);
  midi.volume = 2;
  assert.equal(midi.volume, 1);
  near(midi.player.stream.volume, 1);
});

test("load takes a URL, a File, bytes or a sequence, and never rejects", async () => {
  const bytes = twoSeconds();
  const fetched = [];
  const fetcher = async (url) => {
    fetched.push(url);
    if (url.endsWith("missing.mid")) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    if (url.endsWith("offline.mid")) throw new TypeError("Failed to fetch");
    return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer };
  };
  const { midi, reports } = setup({ fetch: fetcher });

  assert.equal((await midi.load("music/theme.mid")).ok, true);
  assert.deepEqual(fetched, ["music/theme.mid"]);
  assert.equal((await midi.load({ arrayBuffer: async () => bytes.buffer })).ok, true, "a File, a Blob, a Response");
  assert.equal((await midi.load(bytes.buffer)).ok, true);
  assert.equal((await midi.load(new DataView(bytes.buffer))).ok, true);
  assert.equal((await midi.load(parseMidi(bytes))).ok, true);
  assert.deepEqual(reports, []);

  const kept = midi.sequence;
  assert.deepEqual(await midi.load("music/missing.mid"), { ok: false, error: "fetch-failed" });
  assert.deepEqual(await midi.load("music/offline.mid"), { ok: false, error: "fetch-failed" });
  assert.deepEqual(await midi.load(new Uint8Array([1, 2, 3, 4])), { ok: false, error: "invalid" });
  assert.deepEqual(await midi.load(file(96, [tempo(0, 90)])), { ok: false, error: "empty" });
  assert.deepEqual(await midi.load(42), { ok: false, error: "invalid" });
  assert.equal(midi.sequence, kept, "the file already loaded stays loaded");
  assert.deepEqual(reports.map(([name, data]) => [name, data.reason, data.src]), [
    ["midi.load-failed", "fetch-failed", "music/missing.mid"],
    ["midi.load-failed", "fetch-failed", "music/offline.mid"],
    ["midi.load-failed", "invalid", "(bytes)"],
    ["midi.load-failed", "empty", "(bytes)"],
    ["midi.load-failed", "invalid", "(bytes)"],
  ]);
});

test("of two loads in flight the later wins, and a playing file plays until the new one is ready", async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const fast = file(96, [on(0, 72), off(96, 72)]);
  const fetcher = async (url) => ({ ok: true, arrayBuffer: async () => (url === "slow.mid" ? slow : fast.buffer) });
  const { midi } = setup({ fetch: fetcher });
  await midi.load(twoSeconds());
  midi.play();

  const first = midi.load("slow.mid");
  assert.equal(midi.playing, true, "still the old file while the new one loads");
  const second = midi.load("fast.mid");
  release(twoSeconds().buffer);
  assert.deepEqual(await first, { ok: false, error: "superseded" });
  assert.equal((await second).ok, true);
  assert.equal(midi.sequence.notes[0].key, 72);
  assert.equal(midi.playing, false, "the new file is loaded, not started");
});

test("a shared song player plays one piece at a time and outlives the MIDI player", async () => {
  FakeContext.created = [];
  const timers = { tick: null };
  const player = createSongPlayer({ AudioContextClass: FakeContext, setTimer: (tick) => { timers.tick = tick; return 1; }, clearTimer: () => { timers.tick = null; } });
  let ended = 0;
  const midi = createMidiPlayer({ player, onEnd: () => { ended += 1; } });
  assert.equal(midi.player, player);
  await midi.load(twoSeconds());
  midi.play();
  assert.equal(FakeContext.created.length, 1, "one audio context between them");
  assert.equal(player.playing, true);
  FakeContext.created[0].currentTime = FakeContext.created[0].sources[0].startedAt + 0.5;
  near(player.time, 0.5);
  near(player.position, 0.5, "a stream with no ticks is counted in seconds");

  // The game starts a song: the MIDI file is no longer what is playing.
  player.play(sampleSong());
  assert.equal(midi.playing, false);
  assert.equal(player.playing, true);
  midi.pause(); // nothing of its own to pause: the song is left alone
  assert.equal(player.playing, true);
  player.update(sampleSong());

  midi.play();
  assert.equal(midi.playing, true);
  player.update(sampleSong()); // not a song: ignored, not swapped in
  assert.equal(midi.playing, true);
  midi.destroy();
  assert.equal(midi.loaded, false);
  assert.equal(player.playing, false);
  assert.equal(player.play(sampleSong()), true, "the shared player is still alive");
  assert.equal(ended, 0, "stopped and replaced are not ended");
});

test("with no audio a file still loads, and play says no", async () => {
  const midi = createMidiPlayer({ AudioContextClass: undefined });
  assert.equal(midi.supported, false);
  assert.equal((await midi.load(twoSeconds())).ok, true);
  assert.equal(midi.play(), false);
  assert.equal(midi.playing, false);
  midi.destroy();
});
