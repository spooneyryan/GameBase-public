// @ccllc/coop/direct on the simulated link: a direct route beside the relay.
//
// The scenarios of docs/COOP-DIRECT.md §4.1, each ending in expectHealthy and
// a tick-by-tick comparison of the two runs. What this cannot prove is the
// WebRTC stack itself; the fake peer connection in src/peer.ts says why.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, expectHealthy } from "../dist/index.js";

/** The same strictly deterministic game match.test.mjs uses. */
const makeGame = (seat) => {
  const state = { x: 0, ticks: 0 };
  const settled = new Map();
  return {
    state,
    settled,
    hooks: {
      localInput: (tick) => ((tick + seat) % 4) + 1,
      start: () => { state.x = 0; state.ticks = 0; settled.clear(); },
      step: (inputs) => {
        state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13) | 0;
        state.ticks += 1;
        settled.set(state.ticks - 1, state.x);
      },
      isFinished: () => false,
      snapshot: (reuse) => {
        const snap = reuse ?? { x: 0, ticks: 0 };
        snap.x = state.x;
        snap.ticks = state.ticks;
        return snap;
      },
      restore: (snap) => { state.x = snap.x; state.ticks = snap.ticks; },
      fingerprint: () => state.x,
    },
  };
};

const assertAgree = (games, label) => {
  const common = Math.min(
    Math.max(...games[0].settled.keys()),
    Math.max(...games[1].settled.keys()),
  );
  assert.ok(common > 30, `${label}: too little shared history (${common})`);
  let differ = 0;
  for (let tick = 0; tick <= common; tick++) {
    if (games[0].settled.get(tick) !== games[1].settled.get(tick)) differ += 1;
  }
  assert.equal(differ, 0, `${label}: ${differ} of ${common + 1} settled ticks differ`);
  return common;
};

/** A relay link with real latency, so the direct route has something to beat. */
const RELAY = { latencyMs: 40, jitterMs: 10, seed: 3 };

/**
 * A direct route that is faster than the relay but not perfect: jitter is
 * what makes the session predict, so rollback runs and the comparison means
 * something.
 */
const ROUTE = { latencyMs: 15, jitterMs: 12, seed: 5 };

/** Every match made, so a failing test still disposes of its sessions' timers. */
const made = [];
test.afterEach(() => {
  while (made.length) made.pop().dispose();
});

const play = (direct, { link = RELAY, ms = 8_000, ...rest } = {}) => {
  const games = [makeGame(0), makeGame(1)];
  const events = [];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link,
    direct: direct && { route: ROUTE, ...direct },
    on: (seat, event) => events.push({ seat, ...event }),
    ...rest,
  });
  made.push(match);
  if (ms > 0) match.advance(ms);
  return { match, games, events };
};

const finish = (run, label, healthy = {}) => {
  assert.ok(run.match.drain(), `${label}: the match should drain`);
  expectHealthy(run.match, healthy);
  assertAgree(run.games, label);
};

test("1. the channel opens and carries the partner's frames", () => {
  const run = play({});
  assert.deepEqual(run.match.direct.map((s) => [s.path, s.reason]), [["direct", null], ["direct", null]]);
  assert.equal(run.match.peers.opened, 1, "one channel, for the pair");
  const onRoute = run.match.link.routeStats("direct").delivered;
  assert.ok(onRoute > 400, `the direct route should carry the play (${onRoute} frames)`);
  finish(run, "direct");
});

test("1b. after the channel opens, the direct copy is the one played", () => {
  const run = play({});
  const { relay, direct } = run.match.direct[0].delivered;
  assert.ok(direct > relay * 3, `direct should win most frames: ${direct} direct, ${relay} relay`);
  finish(run, "race");
});

test("2. ICE fails: the match plays on the relay", () => {
  const run = play({ ice: "fail" });
  assert.deepEqual(
    run.match.direct.map((s) => [s.path, s.reason]),
    [["relay", "failed"], ["relay", "failed"]],
  );
  assert.equal(run.match.peers.opened, 0);
  assert.equal(run.match.direct[1].delivered.direct, 0);
  finish(run, "ice failed");
});

test("2b. a negotiation that never finishes times out to the relay", () => {
  const run = play({ ice: "slow", slowMs: 60_000 }, { ms: 14_000 });
  assert.deepEqual(run.match.direct.map((s) => s.reason), ["failed", "failed"]);
  finish(run, "too slow");
});

test("3. the channel dies mid-match on a lossy route: no desync, no interruption, and it comes back", () => {
  const run = play({ route: { ...ROUTE, lossRate: 0.1 } }, { ms: 3_000 });
  assert.equal(run.match.direct[0].path, "direct");
  assert.ok(run.match.link.routeStats("direct").dropped > 10, "the route should really have lost frames");
  run.match.peers.drop();
  assert.deepEqual(run.match.direct.map((s) => s.reason), ["lost", "lost"]);
  run.match.advance(6_000);
  assert.equal(run.match.peers.opened, 2, "seat 0 should have renegotiated once");
  assert.deepEqual(run.match.direct.map((s) => s.path), ["direct", "direct"]);
  assert.deepEqual(run.events.filter((e) => e.kind === "interrupted"), [], "play never stopped");
  finish(run, "lost and back");
});

test("3b. a second loss stays on the relay for the rest of the match", () => {
  const run = play({}, { ms: 2_000 });
  run.match.peers.drop();
  run.match.advance(5_000);
  assert.equal(run.match.direct[0].path, "direct", "back after the first loss");
  run.match.peers.drop();
  run.match.advance(20_000);
  assert.deepEqual(run.match.direct.map((s) => [s.path, s.reason]), [["relay", "lost"], ["relay", "lost"]]);
  assert.equal(run.match.peers.opened, 2, "no third channel");
  finish(run, "lost twice");
});

test("4. a direct route slower than the relay: the relay copies win, nothing stalls", () => {
  const run = play({ route: { latencyMs: 200, seed: 9 } }, { link: { latencyMs: 15, jitterMs: 10, seed: 4 } });
  assert.equal(run.match.direct[0].path, "direct");
  const { relay, direct } = run.match.direct[1].delivered;
  assert.ok(relay > direct * 3, `relay should win most frames: ${relay} relay, ${direct} direct`);
  assert.deepEqual(run.events.filter((e) => e.kind === "interrupted"), []);
  finish(run, "slow direct");
});

test("5. a partner without ./direct: relay, and the reason is no-answer", () => {
  const run = play({ seats: [true, false] });
  assert.deepEqual(run.match.direct, [
    { path: "relay", reason: "no-answer", delivered: run.match.direct[0].delivered },
    null,
  ]);
  assert.equal(run.match.peers.created, 0);
  finish(run, "old partner");
});

test("6. a relay from before sig: relay, and the reason is no-answer", () => {
  const run = play({ legacyRelay: true });
  assert.deepEqual(run.match.direct.map((s) => s.reason), ["no-answer", "no-answer"]);
  assert.deepEqual(run.match.relay.signals, []);
  assert.equal(run.match.peers.created, 0);
  finish(run, "old relay");
});

for (const consent of [[true, false], [false, true], [false, false]]) {
  test(`7. consent ${consent}: nothing but hello crosses the relay, and no address is gathered`, () => {
    const run = play({ consent });
    assert.deepEqual(run.match.relay.signals, ["hello", "hello"], "two hellos and nothing else");
    assert.equal(run.match.peers.created, 0, "no peer connection, so no candidate, on either side");
    const expected = consent.map((mine, seat) => (mine ? (consent[1 - seat] ? null : "peer-off") : "off"));
    assert.deepEqual(run.match.direct.map((s) => s.reason), expected);
    finish(run, "declined");
  });
}

test("8. seat 1's relay socket is cut while the channel is up: resumed, renegotiated, healthy", () => {
  const run = play({}, { ms: 3_000 });
  assert.equal(run.match.direct[1].path, "direct");
  run.match.drop(1);
  run.match.advance(4_000);
  assert.deepEqual(run.match.direct.map((s) => s.path), ["direct", "direct"]);
  assert.equal(run.match.peers.opened, 2, "a new channel for the resumed socket");
  assert.ok(run.events.some((e) => e.kind === "interrupted" && e.interrupted), "the drop itself was seen");
  run.match.advance(3_000);
  finish(run, "resumed");
});

test("9. a watcher hears both seats in full and computes the players' game", () => {
  const run = play({}, { ms: 0 });
  const state = { x: 0, ticks: 0 };
  const seen = new Map();
  run.match.watch({
    start: () => { state.x = 0; state.ticks = 0; seen.clear(); },
    step: (inputs) => {
      state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13) | 0;
      state.ticks += 1;
      seen.set(state.ticks - 1, state.x);
    },
    isFinished: () => false,
  });
  run.match.advance(8_000);
  assert.equal(run.match.direct[0].path, "direct");
  run.match.drain();
  let compared = 0;
  for (const [tick, value] of seen) {
    if (!run.games[0].settled.has(tick)) continue;
    assert.equal(value, run.games[0].settled.get(tick), `the watcher differs at tick ${tick}`);
    compared += 1;
  }
  assert.ok(compared > 300, `too little overlap to mean anything: ${compared}`);
  finish(run, "watched");
});

test("10. the round trip is the direct route's while it is up, and the relay's when it is not", () => {
  const run = play({ route: { latencyMs: 10, seed: 2 } }, { link: { latencyMs: 60, seed: 6 }, ms: 14_000 });
  assert.ok(run.match.host.stats.rtt < 50, `direct: ${run.match.host.stats.rtt}`);
  run.match.peers.set({ ice: "fail" });
  run.match.peers.drop();
  run.match.advance(30_000);
  assert.equal(run.match.direct[0].path, "relay");
  assert.ok(run.match.host.stats.rtt >= 110, `relay: ${run.match.host.stats.rtt}`);
  finish(run, "rtt", { rollback: false });
});

test("11. a rematch plays over the same channel", () => {
  const run = play({}, { ms: 3_000 });
  run.match.host.rematch();
  run.match.link.settle();
  run.match.advance(8_000);
  assert.equal(run.match.peers.opened, 1, "no new negotiation");
  assert.deepEqual(run.match.direct.map((s) => s.path), ["direct", "direct"]);
  // Rollback is not asked for: the stats start again with the new match, and
  // a window sized for a 15 ms route can cover its jitter for a whole match.
  // The claim here is that the two runs agree, fingerprints compared.
  finish(run, "rematch", { rollback: false });
});
