// The song player over a fake context and a hand-cranked timer: blocks queued
// end to end ahead of the clock, the position read from the clock, a document
// swapped mid-play, the end of a song, and keys held and let go. No audio
// device — the context and the timer are arguments, which is why they can be.

import test from "node:test";
import assert from "node:assert/strict";
import { createSongPlayer } from "../song/player.js";
import { SONG_HEADROOM, createDefaultSong, createTonePreset, sampleSong, toneReleaseConstant } from "../song/index.js";

class FakeParam {
  constructor(value = 0) { this.value = value; this.events = []; }
  setValueAtTime(value, at) { this.events.push(["set", value, at]); this.value = value; }
  setTargetAtTime(value, at, constant) { this.events.push(["target", value, at, constant]); }
  cancelScheduledValues(at) { this.events.push(["cancel", at]); }
}
class FakeGain {
  constructor() { this.gain = new FakeParam(1); this.connections = []; this.disconnected = false; }
  connect(node) { this.connections.push(node); }
  disconnect() { this.disconnected = true; }
}
class FakeSource {
  constructor() { this.buffer = null; this.startedAt = null; this.stopped = false; this.onended = null; this.output = null; }
  connect(node) { this.output = node; }
  start(at = 0) { this.startedAt = at; }
  stop() { this.stopped = true; }
}
class FakeContext {
  static created = [];
  constructor() {
    this.currentTime = 0;
    this.state = "running";
    this.sampleRate = 48000;
    this.destination = { name: "speakers" };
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
  const timers = { tick: null, cleared: 0 };
  const player = createSongPlayer({
    AudioContextClass: FakeContext,
    setTimer: (tick) => { timers.tick = tick; return 1; },
    clearTimer: () => { timers.tick = null; timers.cleared += 1; },
    ...options,
  });
  return { player, timers, context: () => FakeContext.created[0] };
}

const BLOCK = 2048;

test("nothing is created until something plays, and no device means no sound", () => {
  const { player } = setup();
  assert.equal(FakeContext.created.length, 0);
  assert.equal(player.playing, false);
  assert.equal(player.position, 0);

  const none = createSongPlayer({ AudioContextClass: undefined });
  assert.equal(none.supported, false);
  assert.equal(none.play(sampleSong()), false);
  assert.equal(none.noteOn(createTonePreset("Piano"), 60), 0);
});

test("a song is queued a fifth of a second ahead, in blocks that meet exactly", () => {
  const { player, context, timers } = setup();
  assert.equal(player.play(sampleSong()), true);
  assert.equal(player.playing, true);
  const audio = context();
  const first = audio.sources.slice();
  // The first block starts 30 ms out and each is 42.7 ms long, so the fourth
  // is the one that carries the queue past 0.2 s.
  assert.equal(first.length, 4);
  for (let i = 0; i < first.length; i += 1) {
    assert.equal(first[i].buffer.length, BLOCK);
    assert.ok(Math.abs(first[i].startedAt - (first[0].startedAt + i * BLOCK / 48000)) < 1e-9, "end to end");
  }
  assert.equal(Number.isInteger(Math.round(first[0].startedAt * 48000 * 1e6) / 1e6), true, "the first block starts on a sample frame");
  assert.ok(first.some((source) => source.buffer.getChannelData(0).some((sample) => sample !== 0)), "the blocks hold the song");

  // The clock moves; the timer tops the queue up.
  audio.currentTime = 0.1;
  timers.tick();
  assert.ok(audio.sources.length > first.length);
  const horizon = audio.sources.at(-1).startedAt + BLOCK / 48000;
  assert.ok(horizon >= 0.3, "still a fifth of a second ahead");
});

test("position follows the clock, in ticks, and wraps when looping", () => {
  const { player, context } = setup();
  player.play(sampleSong(), { from: 96, loop: true });
  const audio = context();
  const origin = audio.sources[0].startedAt;
  audio.currentTime = origin;
  assert.ok(Math.abs(player.position - 96) < 1e-6);
  audio.currentTime = origin + 1; // a second at 120 bpm is two beats
  assert.ok(Math.abs(player.position - (96 + 192)) < 1e-6);
  audio.currentTime = origin + 8; // the song is eight seconds: once round
  assert.ok(Math.abs(player.position - 96) < 1e-6);
});

test("a song that does not loop ends, says so, and stops its timer", () => {
  let ended = 0;
  const { player, context, timers } = setup({ onEnd: () => { ended += 1; } });
  const song = createDefaultSong(); // four seconds, silent
  player.play(song);
  const audio = context();
  for (let time = 0; time < 5 && timers.tick; time += 0.1) {
    audio.currentTime = time;
    timers.tick();
  }
  assert.equal(ended, 1);
  assert.equal(player.playing, false);
  assert.equal(timers.tick, null, "nothing left to pump");
  assert.equal(player.position, 0);
  const queued = audio.sources.reduce((total, source) => total + source.buffer.length, 0);
  assert.equal(queued, 4 * 48000, "exactly the song, the last block cut to fit");
});

test("stop silences what was queued and remembers where the song was", () => {
  const { player, context } = setup();
  player.play(sampleSong());
  const audio = context();
  audio.currentTime = audio.sources[0].startedAt + 0.5;
  player.stop();
  assert.equal(player.playing, false);
  assert.ok(audio.sources.every((source) => source.stopped));
  assert.ok(Math.abs(player.position - 96) < 1e-6, "half a second in is one beat");
  player.rewind();
  assert.equal(player.position, 0);
});

test("update swaps the document for the blocks not yet queued, and keeps the place", () => {
  const { player, context, timers } = setup();
  const song = sampleSong();
  player.play(song, { loop: true });
  const audio = context();
  const before = audio.sources.length;
  const faster = { ...song, bpm: 240 };
  player.update(faster);
  assert.equal(audio.sources.length, before, "what is queued plays out");

  const origin = audio.sources[0].startedAt;
  const swapAt = origin + before * BLOCK / 48000;
  audio.currentTime = swapAt - 0.01;
  const justBefore = player.position;
  assert.ok(Math.abs(justBefore - (swapAt - 0.01 - origin) * 192) < 1e-3, "the old tempo, until its audio has played");
  timers.tick();
  audio.currentTime = swapAt + 0.5;
  // Half a second at 240 bpm is two beats past the swap point.
  assert.ok(Math.abs(player.position - ((swapAt - origin) * 192 + 192)) < 1e-3);
});

test("a held key sounds at once, in its own blocks, until it is let go", () => {
  const { player, context, timers } = setup();
  const tone = createTonePreset("Organ");
  const id = player.noteOn(tone, 60, 0.9);
  assert.ok(id > 0);
  assert.equal(player.liveVoices, 1);
  const audio = context();
  assert.ok(audio.sources[0].startedAt <= 0.006, "within a few milliseconds");
  const output = audio.sources[0].output;
  assert.equal(output.gain.value, SONG_HEADROOM);

  audio.currentTime = 1;
  timers.tick();
  player.noteOff(id);
  const fade = output.gain.events.find((event) => event[0] === "target");
  assert.deepEqual(fade, ["target", 0, 1, toneReleaseConstant(tone)], "the tone's own release curve, from now");
  player.noteOff(id); // a second note-off is ignored
  assert.equal(output.gain.events.filter((event) => event[0] === "target").length, 1);

  audio.currentTime = 1 + tone.release + 0.1;
  timers.tick();
  assert.equal(player.liveVoices, 0);
  assert.equal(output.disconnected, true);
  assert.equal(timers.tick, null);
});

test("a struck tone ends its own line; allNotesOff lets every key go", () => {
  const { player, context, timers } = setup();
  player.noteOn(createTonePreset("Hi-Hat"), 84);
  const audio = context();
  for (let time = 0; time < 1 && timers.tick; time += 0.05) { audio.currentTime = time; timers.tick(); }
  assert.equal(player.liveVoices, 0, "rang out with no note-off");

  player.noteOn(createTonePreset("Organ"), 60);
  player.noteOn(createTonePreset("Organ"), 64);
  assert.equal(player.liveVoices, 2);
  player.allNotesOff();
  audio.currentTime += 1;
  timers.tick();
  assert.equal(player.liveVoices, 0);
});

test("a stalled clock resumes from now rather than queueing into the past", () => {
  const { player, context, timers } = setup();
  player.play(sampleSong(), { loop: true });
  const audio = context();
  audio.currentTime = 3; // the tab was asleep
  const before = audio.sources.length;
  timers.tick();
  assert.ok(audio.sources[before].startedAt >= 3, "the next block starts after now");
});

test("disabled plays nothing, and destroy closes the context", () => {
  const { player, context } = setup({ enabled: false });
  assert.equal(player.play(sampleSong()), false);
  assert.equal(FakeContext.created.length, 0);
  player.enabled = true;
  assert.equal(player.play(sampleSong()), true);
  player.destroy();
  assert.equal(context().state, "closed");
  assert.equal(player.playing, false);
});
