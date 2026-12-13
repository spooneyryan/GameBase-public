// createSettledEvents: what `step` reports, played once and only once a tick
// can no longer be simulated again.
//
// The unit tests pin the bookkeeping. The last test is the one that matters:
// two clients over the testkit's laggy link, each playing what it drains
// every frame, must hear exactly what one machine holding both inputs hears
// -- no event twice, none from a guess the truth overturned, none missing,
// in order. It also counts what the same clients would have heard playing
// straight out of `step`, so it is seen to be a test that could fail.

import test from "node:test";
import assert from "node:assert/strict";
import { createSettledEvents } from "@ccllc/coop";
import { createMatch, expectHealthy } from "@ccllc/coop-testkit";

test("plays filed ticks up to settled, oldest first, once", () => {
  const ledger = createSettledEvents();
  ledger.file(3, ["c"]);
  ledger.file(1, ["a"]);
  ledger.file(2, ["b1", "b2"]);
  ledger.file(5, ["e"]);
  const heard = [];
  assert.equal(ledger.drain(3, (events, tick) => heard.push([tick, ...events])), 3);
  assert.deepEqual(heard, [[1, "a"], [2, "b1", "b2"], [3, "c"]]);
  assert.equal(ledger.pending, 1);
  assert.equal(ledger.drain(3, () => assert.fail("played twice")), 0);
  ledger.drain(5, (events) => heard.push(events));
  assert.deepEqual(heard.at(-1), ["e"]);
  assert.equal(ledger.pending, 0);
});

test("undo forgets the ticks a rewind is about to simulate again", () => {
  const ledger = createSettledEvents();
  for (let tick = 0; tick < 6; tick += 1) ledger.file(tick, [`guess ${tick}`]);
  ledger.undo(3);
  ledger.file(3, ["truth 3"]);
  ledger.file(4, []); // the truth reported nothing this time
  const heard = [];
  ledger.drain(10, (events) => heard.push(...events));
  assert.deepEqual(heard, ["guess 0", "guess 1", "guess 2", "truth 3"]);
});

test("tick -1 holds what a match reports before its first tick, and it settles first", () => {
  const ledger = createSettledEvents();
  ledger.file(-1, ["opening"]);
  const heard = [];
  ledger.drain(-1, (events) => heard.push(...events));
  assert.deepEqual(heard, ["opening"]);
});

test("after a long gap only the last half second of the backlog plays", () => {
  const ledger = createSettledEvents({ tps: 60 });
  ledger.drain(-1, () => {}, 1000);
  for (let tick = 0; tick < 600; tick += 1) ledger.file(tick, [tick]);
  const heard = [];
  ledger.drain(599, (events) => heard.push(...events), 11_000); // ten seconds in the background
  assert.equal(heard.length, 31, "ticks 569..599");
  assert.equal(heard[0], 569);
  assert.equal(ledger.pending, 0, "the rest is dropped, not kept for later");

  // An ordinary frame plays everything that settled.
  for (let tick = 600; tick < 640; tick += 1) ledger.file(tick, [tick]);
  heard.length = 0;
  ledger.drain(639, (events) => heard.push(...events), 11_016);
  assert.equal(heard.length, 40);
});

test("the first frame is never a backlog, and without `now` there is no backlog rule", () => {
  const first = createSettledEvents();
  for (let tick = 0; tick < 300; tick += 1) first.file(tick, [tick]);
  assert.equal(first.drain(299, () => {}, 50_000), 300);

  const timeless = createSettledEvents();
  for (let tick = 0; tick < 300; tick += 1) timeless.file(tick, [tick]);
  assert.equal(timeless.drain(299, () => {}), 300);
});

test("clear forgets everything and restarts the frame clock", () => {
  const ledger = createSettledEvents();
  ledger.drain(0, () => {}, 0);
  ledger.file(1, ["x"]);
  ledger.clear();
  assert.equal(ledger.pending, 0);
  for (let tick = 0; tick < 100; tick += 1) ledger.file(tick, [tick]);
  assert.equal(ledger.drain(99, () => {}, 60_000), 100, "a cleared ledger's first frame is not a backlog");
});

// -- over a real session ---------------------------------------------------------

/** Each seat's input: a value that changes every 37 or 23 ticks, so prediction is wrong often. */
const scripted = (seat, tick) => (seat === 0 ? Math.floor(tick / 37) % 5 : Math.floor(tick / 23) % 4);

/** A tick's event depends on BOTH inputs, so a wrong guess reports a wrong event. */
function stepCounter(state, inputs) {
  const a = inputs[0] | 0;
  const b = inputs[1] | 0;
  state.total += a * 3 + b;
  const events = (a + b) % 3 === 0 ? [`t${state.tick}:${a}${b}:${state.total}`] : [];
  state.tick += 1;
  return events;
}

function makeSeat(seat) {
  const holder = { state: null, ledger: createSettledEvents({ tps: 60 }), heard: [], raw: 0 };
  holder.hooks = {
    localInput: (tick) => scripted(seat, tick),
    start: () => {
      holder.state = { tick: 0, total: 0 };
      holder.ledger.clear();
    },
    step: (inputs) => {
      const events = stepCounter(holder.state, inputs);
      holder.raw += events.length;
      holder.ledger.file(holder.state.tick - 1, events);
    },
    isFinished: () => false,
    snapshot: () => ({ ...holder.state }),
    restore: (snap) => {
      holder.state = { ...snap };
      holder.ledger.undo(holder.state.tick);
    },
    fingerprint: () => holder.state.total ^ (holder.state.tick << 20),
  };
  return holder;
}

test("two clients over a laggy link hear exactly what one machine with both inputs hears", () => {
  const seats = [makeSeat(0), makeSeat(1)];
  const match = createMatch({ hooks: (seat) => seats[seat].hooks, link: { seed: 77, latencyMs: 90, jitterMs: 40 } });
  try {
    let now = 0;
    for (let frame = 0; frame < 600; frame += 1) {
      match.advance(16);
      now += 16;
      for (let seat = 0; seat < 2; seat += 1) {
        seats[seat].ledger.drain(match.sessions[seat].settled, (events) => seats[seat].heard.push(...events), now);
      }
    }
    assert.ok(match.drain(), "the link never settled");
    expectHealthy(match);
    // What settled while the link drained, on one more ordinary frame.
    for (let seat = 0; seat < 2; seat += 1) {
      seats[seat].ledger.drain(match.sessions[seat].settled, (events) => seats[seat].heard.push(...events), now + 16);
    }

    // The answer key, as far as both seats have settled.
    const settled = Math.min(match.sessions[0].settled, match.sessions[1].settled);
    const truth = [];
    const state = { tick: 0, total: 0 };
    while (state.tick <= settled) truth.push(...stepCounter(state, [scripted(0, state.tick), scripted(1, state.tick)]));
    assert.ok(truth.length > 100, `too little happened to mean anything (${truth.length})`);

    for (let seat = 0; seat < 2; seat += 1) {
      const heard = seats[seat].heard.filter((event) => Number(event.slice(1, event.indexOf(":"))) <= settled);
      assert.deepEqual(heard, truth, `seat ${seat} heard something other than the truth`);
      // Played straight from `step`, every re-simulated tick would have been
      // heard again: the ledger is what made the difference.
      assert.ok(seats[seat].raw > truth.length, `seat ${seat} never re-simulated, so this proved nothing`);
    }
  } finally {
    match.dispose();
  }
});
