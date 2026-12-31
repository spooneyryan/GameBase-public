// The music player over a fake context and a fake fetch: track definitions,
// the per-level mapping, crossfades, the `next` chain, the disabled state,
// load failures, and the decode race. No audio device, no network — both are
// arguments, which is the whole reason they can be.

import test from "node:test";
import assert from "node:assert/strict";
import { createMusic } from "../platform/music.js";

class FakeParam {
  constructor(value = 0) {
    this.value = value;
    this.events = [];
  }
  setValueAtTime(value, at) { this.events.push(["set", value, at]); this.value = value; }
  linearRampToValueAtTime(value, at) { this.events.push(["ramp", value, at]); this.value = value; }
  cancelScheduledValues(at) { this.events.push(["cancel", at]); }
}

class FakeGainNode {
  constructor() { this.gain = new FakeParam(0); this.connections = []; }
  connect(node) { this.connections.push(node); }
}

class FakeSourceNode {
  constructor() {
    this.buffer = null;
    this.loop = false;
    this.loopStart = 0;
    this.loopEnd = 0;
    this.onended = null;
    this.startedAt = null;
    this.stoppedAt = null;
    this.connections = [];
  }
  connect(node) { this.connections.push(node); }
  start(at = 0) { this.startedAt = at; }
  stop(at = 0) { this.stoppedAt = at; }
}

class FakeAudioContext {
  static created = [];
  constructor() {
    this.currentTime = 0;
    this.state = "running";
    this.sampleRate = 44100;
    this.destination = { name: "speakers" };
    this.sources = [];
    this.decoded = 0;
    FakeAudioContext.created.push(this);
  }
  createGain() { return new FakeGainNode(); }
  createBufferSource() { const source = new FakeSourceNode(); this.sources.push(source); return source; }
  decodeAudioData(bytes) { this.decoded += 1; return Promise.resolve({ duration: 2, bytes }); }
  createBuffer(channels, length, sampleRate) {
    const data = new Float32Array(length);
    return { length, sampleRate, numberOfChannels: channels, getChannelData: () => data };
  }
  resume() { this.state = "running"; return Promise.resolve(); }
  suspend() { this.state = "suspended"; return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
}

/** A fetch that succeeds, remembering what it was asked for. */
function fakeFetch() {
  const requested = [];
  const impl = (src) => {
    requested.push(src);
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) });
  };
  impl.requested = requested;
  return impl;
}

/** Lets `onended`-driven and enable-driven plays, which are not awaited, run out. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function build(options = {}) {
  FakeAudioContext.created = [];
  const fetchImpl = options.fetchImpl ?? fakeFetch();
  const music = createMusic({ AudioContextClass: FakeAudioContext, fetchImpl, ...options });
  return { music, fetchImpl, context: () => FakeAudioContext.created[0] };
}

test("plays a defined track, looping at its volume by default", async () => {
  const { music, fetchImpl, context } = build({ tracks: { theme: { src: "music/theme.ogg", volume: 0.8 } } });
  assert.equal(music.supported, true);
  assert.equal(await music.play("theme"), true);
  assert.deepEqual(fetchImpl.requested, ["music/theme.ogg"]);
  const [source] = context().sources;
  assert.equal(source.loop, true);
  assert.equal(source.startedAt, 0);
  const gain = source.connections[0];
  assert.equal(gain.gain.value, 0.8);
  assert.equal(music.current, "theme");
});

test("a bare string is a track — the src is the whole definition", async () => {
  const { music, fetchImpl } = build({ tracks: { one: "music/one.mp3" } });
  assert.equal(await music.play("one"), true);
  assert.deepEqual(fetchImpl.requested, ["music/one.mp3"]);
});

test("playing the piece already sounding is a no-op", async () => {
  const { music, context } = build({ tracks: { a: "a.mp3" } });
  await music.play("a");
  assert.equal(await music.play("a"), true);
  assert.equal(context().sources.length, 1);
  // restart is the explicit way to begin again.
  assert.equal(await music.play("a", { restart: true, fadeSeconds: 0 }), true);
  assert.equal(context().sources.length, 2);
});

test("switching pieces crossfades over the configured seconds", async () => {
  const { music, context } = build({ tracks: { a: "a.mp3", b: "b.mp3" }, crossfadeSeconds: 2 });
  await music.play("a");
  await music.play("b");
  const [first, second] = context().sources;
  // The old piece ramps to silence and its source ends just past the fade.
  const firstEvents = first.connections[0].gain.events;
  assert.deepEqual(firstEvents[firstEvents.length - 1], ["ramp", 0, 2]);
  assert.equal(first.stoppedAt, 2.05);
  // The new piece rises from silence to its level across the same window.
  assert.deepEqual(second.connections[0].gain.events, [["set", 0, 0], ["ramp", 1, 2]]);
  assert.equal(music.current, "b");
});

test("fadeSeconds 0 is a hard cut, and from silence a piece starts at level", async () => {
  const { music, context } = build({ tracks: { a: "a.mp3", b: "b.mp3" } });
  await music.play("a");
  // No previous fade-in: the first bar arrives at full level.
  assert.deepEqual(context().sources[0].connections[0].gain.events, [["set", 1, 0]]);
  await music.play("b", { fadeSeconds: 0 });
  const [first, second] = context().sources;
  assert.equal(first.stoppedAt, 0);
  assert.deepEqual(second.connections[0].gain.events, [["set", 1, 0]]);
});

test("a piece with next hands off when it ends", async () => {
  const { music, context } = build({ tracks: { intro: { src: "intro.mp3", next: "loop" }, loop: "loop.mp3" } });
  await music.play("intro");
  const [intro] = context().sources;
  assert.equal(intro.loop, false, "next implies the piece ends");
  intro.onended();
  await settle();
  assert.equal(context().sources.length, 2);
  assert.equal(context().sources[1].loop, true);
  assert.equal(music.current, "loop");
});

test("a finished piece with no next clears current", async () => {
  const { music, context } = build({ tracks: { solo: { src: "solo.mp3", loop: false } } });
  await music.play("solo");
  context().sources[0].onended();
  await settle();
  assert.equal(music.current, null);
  assert.equal(context().sources.length, 1);
});

test("stop fades out, and a stopped source does not chain", async () => {
  const { music, context } = build({ tracks: { intro: { src: "intro.mp3", next: "loop" }, loop: "loop.mp3" } });
  await music.play("intro");
  music.stop({ fadeSeconds: 1 });
  const [intro] = context().sources;
  assert.equal(intro.stoppedAt, 1.05);
  intro.onended();
  await settle();
  assert.equal(context().sources.length, 1, "the manual stop must not start the next piece");
  assert.equal(music.current, null);
});

test("levels map to pieces, and playFor on every level start is the integration", async () => {
  const { music, context } = build({
    tracks: { overworld: "over.mp3", caves: "caves.mp3" },
    levels: { 1: "overworld", 2: "overworld", 3: "caves", boss: null },
  });
  assert.equal(await music.playFor(1), true);
  assert.equal(context().sources.length, 1);
  // The next level shares the piece — the music must not restart.
  assert.equal(await music.playFor(2), true);
  assert.equal(context().sources.length, 1);
  // An unmapped level leaves the music alone.
  assert.equal(await music.playFor(99), false);
  assert.equal(music.current, "overworld");
  // A different piece crossfades in.
  assert.equal(await music.playFor(3), true);
  assert.equal(context().sources.length, 2);
  // null is deliberate silence.
  assert.equal(await music.playFor("boss", { fadeSeconds: 0 }), true);
  assert.equal(music.current, null);
});

test("assign accepts one level or a map, after construction", async () => {
  const { music } = build({ tracks: { a: "a.mp3", b: "b.mp3" } });
  music.assign(1, "a");
  music.assign({ 2: "b", 3: null });
  assert.equal(await music.playFor(1), true);
  assert.equal(music.current, "a");
  assert.equal(await music.playFor(2), true);
  assert.equal(music.current, "b");
  await music.playFor(3);
  assert.equal(music.current, null);
});

test("disabled remembers the request, and enabling catches up", async () => {
  const { music } = build({ tracks: { a: "a.mp3" }, enabled: false });
  assert.equal(await music.play("a"), false);
  assert.equal(FakeAudioContext.created.length, 0, "disabled creates no context");
  assert.equal(music.current, "a");
  music.enabled = true;
  await settle();
  assert.equal(FakeAudioContext.created[0].sources.length, 1);
});

test("disabling pauses in place; re-enabling the same piece resumes it", async () => {
  const { music, context } = build({ tracks: { a: "a.mp3" } });
  await music.play("a");
  music.enabled = false;
  assert.equal(context().state, "suspended");
  music.enabled = true;
  await settle();
  assert.equal(context().state, "running");
  assert.equal(context().sources.length, 1, "the same piece resumes rather than restarts");
});

test("a load failure reports, returns false, and the next play retries", async () => {
  const events = [];
  let calls = 0;
  const fetchImpl = (src) => {
    calls += 1;
    if (calls === 1) return Promise.resolve({ ok: false, status: 404 });
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) });
  };
  const { music, context } = build({ tracks: { a: "missing.mp3" }, fetchImpl, report: (name, data) => events.push([name, data]) });
  assert.equal(await music.play("a"), false);
  assert.deepEqual(events, [["music.load-failed", { src: "missing.mp3", reason: "HTTP 404" }]]);
  assert.equal(await music.play("a"), true);
  assert.equal(calls, 2, "the failure must not poison the cache");
  assert.equal(context().sources.length, 1);
});

test("an unknown track reports and plays nothing", async () => {
  const events = [];
  const { music } = build({ tracks: {}, report: (name, data) => events.push([name, data]) });
  assert.equal(await music.play("nope"), false);
  assert.deepEqual(events, [["music.unknown-track", { name: "nope" }]]);
  assert.equal(FakeAudioContext.created.length, 0);
});

test("a slow decode loses to the play that came after it", async () => {
  const resolvers = new Map();
  const fetchImpl = (src) => new Promise((resolve) => {
    resolvers.set(src, () => resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) }));
  });
  const { music, context } = build({ tracks: { a: "a.mp3", b: "b.mp3" }, fetchImpl });
  const first = music.play("a");
  const second = music.play("b");
  resolvers.get("b.mp3")();
  resolvers.get("a.mp3")();
  assert.equal(await second, true);
  assert.equal(await first, false, "the stale decode is discarded");
  assert.equal(context().sources.length, 1);
  assert.equal(music.current, "b");
});

test("volume clamps and the loop region reaches the source", async () => {
  const { music, context } = build({ tracks: { a: { src: "a.mp3", volume: 7, loopStart: 3, loopEnd: 9 } } });
  await music.play("a");
  const [source] = context().sources;
  assert.equal(source.connections[0].gain.value, 1);
  assert.equal(source.loopStart, 3);
  assert.equal(source.loopEnd, 9);
});

test("preload decodes without starting anything, and play then skips the network", async () => {
  const { music, fetchImpl, context } = build({ tracks: { a: "a.mp3", b: "b.mp3" } });
  assert.equal(await music.preload(), true);
  assert.deepEqual([...fetchImpl.requested].sort(), ["a.mp3", "b.mp3"]);
  assert.equal(context().sources.length, 0);
  await music.play("a");
  assert.equal(fetchImpl.requested.length, 2, "the cached decode is reused");
  assert.equal(context().sources.length, 1);
});

test("unsupported and destroyed players are quiet", async () => {
  const none = createMusic({ AudioContextClass: undefined, tracks: { a: "a.mp3" } });
  assert.equal(none.supported, false);
  assert.equal(await none.play("a"), false);
  assert.equal(await none.preload(), false);
  await none.resume();

  const { music, context } = build({ tracks: { a: "a.mp3" } });
  await music.play("a");
  music.destroy();
  assert.equal(context().state, "closed");
  assert.equal(music.current, null);
});

test("master gain clamps and applies live", async () => {
  const { music, context } = build({ tracks: { a: "a.mp3" }, masterGain: 0.4 });
  await music.play("a");
  const master = context().sources[0].connections[0].connections[0];
  assert.equal(master.gain.value, 0.4);
  music.setMasterGain(3);
  assert.equal(master.gain.value, 1);
  music.setMasterGain(-1);
  assert.equal(master.gain.value, 0);
});

test("a track can be rendered instead of fetched", async () => {
  let rendered = 0;
  const { music, fetchImpl, context } = build({
    tracks: {
      song: { render: (sampleRate) => { rendered += 1; return new Float32Array(sampleRate).fill(0.5); } },
      broken: { render: () => { throw new Error("no notes"); } },
    },
  });
  assert.equal(await music.play("song"), true);
  assert.equal(fetchImpl.requested.length, 0, "nothing was fetched");
  assert.equal(context().decoded, 0, "and nothing decoded");
  const source = context().sources[0];
  assert.equal(source.buffer.length, 44100, "rendered at the context's own rate");
  assert.equal(source.buffer.getChannelData(0)[100], 0.5);
  assert.equal(source.loop, true);

  music.stop({ fadeSeconds: 0 });
  assert.equal(await music.play("song"), true);
  assert.equal(rendered, 1, "rendered once, then kept");

  assert.equal(await music.play("broken"), false, "a render that throws is a failed load, not an exception");
});
