import assert from "node:assert/strict";
import test from "node:test";

import { createLoopbackPair, createWebSocketTransport } from "../net/transport.js";
import { createInputPlayer, createInputRecorder, createSeededRandom } from "../net/input-log.js";
import { resolveStick } from "../core/stick.js";

/** A WebSocket stand-in whose lifecycle the test drives by hand. */
function fakeSocketClass(instances) {
  return class FakeSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      instances.push(this);
    }
    send(frame) { this.sent.push(frame); }
    close() { this.onclose?.(); }
    open() { this.onopen?.(); }
    receive(data) { this.onmessage?.({ data }); }
  };
}

test("a transport connects, sends JSON and parses what comes back", async () => {
  const instances = [];
  const transport = createWebSocketTransport({ url: "wss://x.test", WebSocketImpl: fakeSocketClass(instances) });
  const connecting = transport.connect();
  instances[0].open();
  await connecting;

  assert.equal(transport.state, "open");
  transport.send({ kind: "join", room: "a" });
  assert.deepEqual(JSON.parse(instances[0].sent[0]), { kind: "join", room: "a" });

  const received = [];
  transport.onMessage((message) => received.push(message));
  instances[0].receive(JSON.stringify({ kind: "welcome" }));
  assert.deepEqual(received, [{ kind: "welcome" }]);
});

test("sends before the socket opens are queued, not dropped", async () => {
  const instances = [];
  const transport = createWebSocketTransport({ url: "wss://x.test", WebSocketImpl: fakeSocketClass(instances) });
  const connecting = transport.connect();
  assert.equal(transport.send({ early: true }), false, "reports that it was queued");
  instances[0].open();
  await connecting;
  assert.deepEqual(JSON.parse(instances[0].sent[0]), { early: true });
});

test("connecting twice while still connecting opens one socket", async () => {
  const instances = [];
  const transport = createWebSocketTransport({ url: "wss://x.test", WebSocketImpl: fakeSocketClass(instances) });
  const first = transport.connect();
  const second = transport.connect();
  assert.equal(instances.length, 1, "a second socket would orphan the first with its handlers live");
  assert.equal(first, second, "the in-flight attempt is shared, not raced");
  instances[0].open();
  await Promise.all([first, second]);
  assert.equal(transport.state, "open");
});

test("a socket abandoned by close is not handed to the next connect", async () => {
  const instances = [];
  const timers = [];
  const transport = createWebSocketTransport({
    url: "wss://x.test",
    WebSocketImpl: fakeSocketClass(instances),
    setTimeoutImpl: (callback) => timers.push(callback),
  });
  transport.connect();
  transport.close();
  const reconnecting = transport.connect();
  assert.equal(instances.length, 2, "a fresh attempt, not the abandoned one");
  instances[1].open();
  await reconnecting;
  assert.equal(transport.state, "open");
});

test("an unparseable frame does not tear down a working connection", async () => {
  const instances = [];
  const transport = createWebSocketTransport({ url: "wss://x.test", WebSocketImpl: fakeSocketClass(instances) });
  const connecting = transport.connect();
  instances[0].open();
  await connecting;

  const received = [];
  transport.onMessage((message) => received.push(message));
  instances[0].receive("{not json");
  instances[0].receive(JSON.stringify({ ok: true }));
  assert.deepEqual(received, [{ ok: true }]);
  assert.equal(transport.state, "open");
});

test("an unexpected close schedules a backoff reconnect", async () => {
  const instances = [];
  const timers = [];
  const transport = createWebSocketTransport({
    url: "wss://x.test",
    WebSocketImpl: fakeSocketClass(instances),
    setTimeoutImpl: (callback, delay) => { timers.push({ callback, delay }); },
  });
  const connecting = transport.connect();
  instances[0].open();
  await connecting;

  instances[0].close();
  assert.equal(timers.length, 1, "a reconnect was scheduled");
  assert.ok(timers[0].delay > 0);
  timers[0].callback();
  assert.equal(instances.length, 2, "a second socket was opened");
});

test("closing on purpose does not reconnect", async () => {
  const instances = [];
  const timers = [];
  const transport = createWebSocketTransport({
    url: "wss://x.test",
    WebSocketImpl: fakeSocketClass(instances),
    setTimeoutImpl: (callback) => timers.push(callback),
  });
  const connecting = transport.connect();
  instances[0].open();
  await connecting;

  transport.close();
  assert.equal(timers.length, 0);
  assert.equal(transport.state, "closed");
});

test("a loopback pair delivers each side's messages to the other", async () => {
  const [a, b] = createLoopbackPair();
  const seen = [];
  b.onMessage((message) => seen.push(message));
  a.send({ tick: 1 });
  await Promise.resolve();
  assert.deepEqual(seen, [{ tick: 1 }]);
});

test("loopback delivery is asynchronous, like a real transport", () => {
  const [a, b] = createLoopbackPair();
  const seen = [];
  b.onMessage((message) => seen.push(message));
  a.send({ tick: 1 });
  assert.deepEqual(seen, [], "synchronous delivery would let callers depend on impossible ordering");
});

// -- input log --

const actions = ["left", "right", "fire"];

/** A stand-in for `createInput`'s read surface. */
function fakeInput(held = new Set()) {
  return { isDown: (name) => held.has(name), hold: (name) => held.add(name), let: (name) => held.delete(name) };
}

test("a recorder stores one frame per change, not one per step", () => {
  const input = fakeInput();
  const recorder = createInputRecorder({ actions });
  for (let step = 0; step < 100; step += 1) {
    if (step === 10) input.hold("left");
    if (step === 60) input.let("left");
    recorder.capture(input);
  }
  assert.equal(recorder.step, 100);
  assert.equal(recorder.frames, 3, "start, press, release");
});

test("a recording replays to exactly the same input each step", () => {
  const input = fakeInput();
  const recorder = createInputRecorder({ actions, seed: 7 });
  const live = [];
  for (let step = 0; step < 40; step += 1) {
    if (step === 5) input.hold("fire");
    if (step === 9) input.let("fire");
    if (step === 12) input.hold("right");
    recorder.capture(input);
    live.push(actions.map((name) => input.isDown(name)).join(""));
  }

  const player = createInputPlayer(recorder.toJSON());
  const replayed = [];
  for (let step = 0; step < 40; step += 1) {
    player.advance();
    replayed.push(actions.map((name) => player.isDown(name)).join(""));
  }
  assert.deepEqual(replayed, live);
  assert.equal(player.seed, 7);
  assert.equal(player.finished, true);
});

test("a player reports press and release edges", () => {
  const input = fakeInput();
  const recorder = createInputRecorder({ actions });
  for (let step = 0; step < 6; step += 1) {
    if (step === 2) input.hold("fire");
    if (step === 4) input.let("fire");
    recorder.capture(input);
  }
  const player = createInputPlayer(recorder.toJSON());
  const edges = [];
  for (let step = 0; step < 6; step += 1) {
    player.advance();
    if (player.pressed("fire")) edges.push(["press", step]);
    if (player.released("fire")) edges.push(["release", step]);
  }
  assert.deepEqual(edges, [["press", 2], ["release", 4]]);
});

test("a log from a newer version is refused", () => {
  const log = createInputRecorder({ actions }).toJSON();
  assert.throws(() => createInputPlayer({ ...log, version: 99 }), /newer version/);
});

test("something that is not a log is refused", () => {
  assert.throws(() => createInputPlayer({ format: "something-else" }), /not an input log/);
});

test("the seeded random is deterministic and stays in range", () => {
  const a = createSeededRandom(12345);
  const b = createSeededRandom(12345);
  const first = Array.from({ length: 500 }, () => a());
  const second = Array.from({ length: 500 }, () => b());
  assert.deepEqual(first, second, "replays depend on this");
  assert.equal(first.every((value) => value >= 0 && value < 1), true);
  assert.notDeepEqual(first, Array.from({ length: 500 }, createSeededRandom(999)));
});

test("different seeds diverge", () => {
  const a = createSeededRandom(1);
  const b = createSeededRandom(2);
  assert.notEqual(a(), b());
});

test("rewindTo drops the future and resumes without a duplicate entry", () => {
  const recorder = createInputRecorder({ actions: ["a", "b"] });
  const held = (a, b) => ({ isDown: (name) => (name === "a" ? a : b) });
  recorder.capture(held(false, false)); // step 0 -> entry "00"
  recorder.capture(held(true, false));  // step 1 -> entry "10"
  recorder.capture(held(true, false));  // step 2 -> no entry, unchanged
  recorder.capture(held(true, true));   // step 3 -> entry "11"
  assert.equal(recorder.step, 4);
  assert.equal(recorder.frames, 3);

  // Rewind to step 2: the "11" at step 3 is in a future that no longer happened.
  assert.equal(recorder.rewindTo(2), 2);
  assert.equal(recorder.step, 2);
  assert.equal(recorder.frames, 2);

  // The state at step 2 is still "10", so re-recording it writes nothing new...
  recorder.capture(held(true, false));
  assert.equal(recorder.frames, 2, "no duplicate entry for an unchanged state");
  // ...and a real change after the rewind is filed at the right step.
  recorder.capture(held(false, false));
  const log = recorder.toJSON();
  assert.equal(log.steps, 4);
  assert.deepEqual(log.frames, [[0, "00"], [1, "10"], [3, "00"]]);
});

test("rewindTo past the start clears the tape", () => {
  const recorder = createInputRecorder({ actions: ["a"] });
  recorder.capture({ isDown: () => true });
  recorder.capture({ isDown: () => true });
  assert.equal(recorder.rewindTo(-5), 0);
  assert.equal(recorder.frames, 0);
  // With nothing behind it, the next capture records the state afresh.
  recorder.capture({ isDown: () => true });
  assert.deepEqual(recorder.toJSON().frames, [[0, "1"]]);
});

// -- analogue channels --

/** A stand-in that also carries sticks, as a game's adapter would. */
function fakeStickInput(held = new Set(), vectors = new Map()) {
  return {
    isDown: (name) => held.has(name),
    stick: (name) => vectors.get(name) ?? { x: 0, y: 0 },
    hold: (name) => held.add(name),
    let: (name) => held.delete(name),
    aim: (name, x, y) => vectors.set(name, resolveStick(x, y)),
  };
}

test("a recording with no sticks is still a version 1 log", () => {
  // The compatibility promise: a build that predates channels reads every
  // tape it could read before, because a stickless tape did not change.
  const log = createInputRecorder({ actions }).toJSON();
  assert.equal(log.version, 1);
  assert.deepEqual(log.sticks, []);
});

test("a stickless recording is byte-identical to what version 1 wrote", () => {
  const input = fakeInput();
  const recorder = createInputRecorder({ actions });
  for (let step = 0; step < 20; step += 1) {
    if (step === 3) input.hold("left");
    if (step === 11) input.let("left");
    recorder.capture(input);
  }
  const log = recorder.toJSON();
  for (const [, state] of log.frames) {
    assert.ok(!state.includes("|"), `no analogue tail in "${state}"`);
    assert.equal(state.length, actions.length);
  }
});

test("declaring a stick stamps the log as version 2", () => {
  const log = createInputRecorder({ actions, sticks: ["move"] }).toJSON();
  assert.equal(log.version, 2);
  assert.deepEqual(log.sticks, ["move"]);
});

test("a stick replays to the same vector it was recorded at", () => {
  const input = fakeStickInput();
  const recorder = createInputRecorder({ actions, sticks: ["move", "aim"] });
  const live = [];
  for (let step = 0; step < 30; step += 1) {
    if (step === 4) input.aim("move", 0.8, -0.3);
    if (step === 9) input.aim("aim", -0.5, 0.5);
    if (step === 20) input.aim("move", 0, 0);
    recorder.capture(input);
    live.push([input.stick("move"), input.stick("aim")]);
  }

  const player = createInputPlayer(recorder.toJSON());
  const replayed = [];
  for (let step = 0; step < 30; step += 1) {
    player.advance();
    replayed.push([player.stick("move"), player.stick("aim")]);
  }
  assert.deepEqual(replayed, live, "exactly, not nearly -- the codes are integers");
});

test("a held stick is one entry, and the bits and the stick both trigger one", () => {
  const input = fakeStickInput();
  const recorder = createInputRecorder({ actions, sticks: ["move"] });
  for (let step = 0; step < 100; step += 1) {
    if (step === 10) input.aim("move", 1, 0);
    if (step === 50) input.hold("fire");
    recorder.capture(input);
  }
  assert.equal(recorder.frames, 3, "start, the stick moving, the button");
});

test("the stick and the buttons live in the same entry without colliding", () => {
  const input = fakeStickInput();
  const recorder = createInputRecorder({ actions, sticks: ["move"] });
  input.hold("left");
  input.aim("move", -1, 0);
  recorder.capture(input);
  const player = createInputPlayer(recorder.toJSON());
  player.advance();
  assert.equal(player.isDown("left"), true);
  assert.deepEqual(player.stick("move"), { x: -1, y: 0 });
});

test("a channel the tape does not carry reads as centred, not as a throw", () => {
  const recorder = createInputRecorder({ actions, sticks: ["move"] });
  recorder.capture(fakeStickInput());
  const player = createInputPlayer(recorder.toJSON());
  player.advance();
  assert.deepEqual(player.stick("aim"), { x: 0, y: 0 }, "a build that grew a channel");
});

test("a version 1 log still replays, sticks and all", () => {
  // The tape written before any of this existed. It must not merely load --
  // its bits must still be read correctly, which the `|` split could break.
  const legacy = {
    format: "arcade-input-log",
    version: 1,
    id: "old",
    seed: 3,
    actions,
    steps: 4,
    frames: [[0, "000"], [2, "100"]],
    meta: {},
  };
  const player = createInputPlayer(legacy);
  const seen = [];
  for (let step = 0; step < 4; step += 1) {
    player.advance();
    seen.push(player.isDown(actions[0]));
  }
  assert.deepEqual(seen, [false, false, true, true]);
  assert.deepEqual(player.stick("move"), { x: 0, y: 0 }, "and has no sticks to give");
});

test("rewinding a tape rewinds its sticks too", () => {
  const input = fakeStickInput();
  const recorder = createInputRecorder({ actions, sticks: ["move"] });
  for (let step = 0; step < 20; step += 1) {
    if (step === 5) input.aim("move", 1, 0);
    if (step === 15) input.aim("move", -1, 0);
    recorder.capture(input);
  }
  recorder.rewindTo(10);
  assert.equal(recorder.step, 10);
  // The entry at 15 is gone, and the state left in force is the one from 5,
  // so re-recording the same value writes no new entry.
  input.aim("move", 1, 0);
  recorder.capture(input);
  assert.equal(recorder.frames, 2, "start and the move at 5");
});

test("a player resets its sticks along with everything else", () => {
  const input = fakeStickInput();
  const recorder = createInputRecorder({ actions, sticks: ["move"] });
  input.aim("move", 1, 1);
  for (let step = 0; step < 3; step += 1) recorder.capture(input);
  const player = createInputPlayer(recorder.toJSON());
  player.advance();
  assert.ok(player.stick("move").x > 0);
  player.reset();
  assert.deepEqual(player.stick("move"), { x: 0, y: 0 });
});
