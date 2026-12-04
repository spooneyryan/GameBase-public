// Two clients, over links that behave like links.
//
// The suite this package exists to make writable in five lines. Everything
// here runs on a simulated clock, so a minute of play costs about a
// millisecond — which is what makes it reasonable to test twelve link
// conditions instead of one.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, expectHealthy } from "../dist/index.js";

/**
 * A simulation small enough to reason about and strictly deterministic:
 * integers, no clock, no randomness. Records what it held at the end of each
 * tick, so the two runs can be compared AT A TICK rather than at whichever
 * pumped last — which would only measure ordering.
 */
const makeGame = (seat) => {
  const state = { x: 0, ticks: 0 };
  const settled = new Map();
  return {
    state,
    settled,
    hooks: {
      // A repeating pattern, not a constant. A constant input is predicted
      // correctly every time, so rollback never runs and the test passes
      // without touching the path it is about.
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

/** Every tick both reached must hold the same value. */
const assertAgree = (games, label) => {
  const common = Math.min(
    Math.max(...games[0].settled.keys()),
    Math.max(...games[1].settled.keys()),
  );
  assert.ok(common > 30, `${label}: too little shared history to mean anything (${common})`);
  const diverged = [];
  for (let tick = 0; tick <= common; tick++) {
    if (games[0].settled.get(tick) !== games[1].settled.get(tick)) {
      diverged.push({ tick, host: games[0].settled.get(tick), join: games[1].settled.get(tick) });
    }
  }
  assert.deepEqual(
    diverged.slice(0, 3),
    [],
    `${label}: ${diverged.length} of ${common + 1} settled ticks differ`,
  );
  return common;
};

const LINKS = [
  { label: "a desk (no delay)", link: {}, rollback: false },
  { label: "same city, 30ms", link: { latencyMs: 30 } },
  { label: "coast to coast, 80ms", link: { latencyMs: 80 } },
  { label: "transatlantic, 150ms", link: { latencyMs: 150 } },
  { label: "jittery cellular, 90ms +/- 40", link: { latencyMs: 90, jitterMs: 40 } },
  { label: "asymmetric, 40 up 120 down", link: { upLatencyMs: 40, downLatencyMs: 120 } },
];

for (const { label, link, rollback = true } of LINKS) {
  test(`two clients agree over ${label}`, () => {
    const games = [makeGame(0), makeGame(1)];
    const match = createMatch({
      hooks: (seat) => games[seat].hooks,
      link: { seed: 4242, ...link },
    });

    match.advance(12_000);
    const drained = match.drain();

    assert.ok(drained, `${label}: the link never settled`);
    expectHealthy(match, { rollback });
    assertAgree(games, label);

    match.dispose();
  });
}

test("a link that loses frames is DETECTED, not survived", () => {
  // Worth being exact about, because "lockstep over a lossy link" is a thing
  // people assume either works or fails safely, and neither is quite right.
  //
  // `schedule()` in the session sends each tick's input exactly once --
  // `scheduled = upto + 1`, never re-sent -- so a dropped input frame is a
  // permanent hole. That is not an oversight: the transport is a WebSocket
  // over TCP, which cannot lose a message. If a real connection loses data it
  // breaks; it does not deliver a stream with a gap in it.
  //
  // So this asserts the property that actually matters when the assumption is
  // violated anyway: the divergence is CAUGHT. A netcode that quietly carried
  // on would leave two people playing different games, which is the one
  // outcome the whole design exists to rule out.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 60, lossRate: 0.05, seed: 99 },
  });

  match.advance(12_000);
  match.drain();
  assert.ok(match.link.dropped > 0, "the test is meaningless if nothing was dropped");
  assert.ok(
    match.desyncs.length > 0,
    "a lost input must surface as a desync rather than as two quietly different games",
  );
  match.dispose();
});

test("a link that reorders frames is DETECTED, not survived", () => {
  // Same argument as loss. TCP does not reorder within a connection, so this
  // models a transport nobody here has -- and the knob exists so that anyone
  // building one (a UDP transport, say) finds out at once rather than in the
  // field.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 60, jitterMs: 45, ordered: false, seed: 4242 },
  });
  match.advance(12_000);
  match.drain();
  assert.ok(match.desyncs.length > 0, "reordering must surface as a desync");
  match.dispose();
});

test("a link that degrades by up to four times is survivable", () => {
  // Once the measured boundary: 30->150 and beyond desynced, which was put
  // down to the window growing one tick per stall. It was the pruning (see
  // the next test and docs/future.md), and this is now one survivable
  // degradation among several — the one that goes away and comes back.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 30, seed: 7 },
  });
  match.advance(6_000);
  match.reshape({ latencyMs: 120, jitterMs: 20 }); // the phone leaves wifi
  match.advance(10_000);
  match.reshape({ latencyMs: 30, jitterMs: 0 }); // and comes back
  match.advance(6_000);

  assert.ok(match.drain());
  expectHealthy(match);
  assertAgree(games, "degrading");
  match.dispose();
});

test("a sudden jump of six, ten, twenty times the latency is absorbed", () => {
  // This test used to assert the OPPOSITE — that a six-fold jump desyncs —
  // and said that the day it went red, the window had improved. It went red
  // for a better reason: the jump was never a window-sizing problem. While
  // the link changes, the window widens on stalls and then narrows on round
  // trips, and a session that had predicted out to the wide edge held
  // guesses past the narrow one. Those were pruned by the window, not by
  // what was confirmed, so their truth was dropped on arrival and the wrong
  // guess stood (docs/future.md, 2026-08-22 and its sequel). With history
  // kept until it is confirmed, the table in that entry is clean end to end.
  for (const [from, to] of [[30, 180], [80, 200], [20, 400]]) {
    const games = [makeGame(0), makeGame(1)];
    const match = createMatch({
      hooks: (seat) => games[seat].hooks,
      link: { latencyMs: from, seed: 7 },
    });
    try {
      match.advance(6_000);
      match.reshape({ latencyMs: to });
      match.advance(12_000);
      assert.ok(match.drain(), `${from} -> ${to}ms: the link settled`);
      assert.deepEqual(match.desyncs, [], `${from} -> ${to}ms: no desync`);
      expectHealthy(match);
    } finally {
      match.dispose();
    }
  }
});

test("after one side stops for a while, the two clocks come back together", () => {
  // A long pause — a tab in the background, a machine that froze — leaves
  // the side that stopped sprinting to catch up, and it overshoots. Its lead
  // then outruns the wire, and the other side's is floored at zero, which
  // hid it from the give-back entirely: the side in front predicted two or
  // three times the wire's depth for the rest of the match (13 ticks apart
  // at 60ms, for good). The give-back must not chase a peer while it is
  // still quiet either, or one hidden tab puts both players in slow motion,
  // and the pause then ends with a wider gap to close.
  for (const latencyMs of [5, 60]) {
    for (const [away, pace] of [["the joiner", [0, 1000]], ["the host", [1000, 0]]]) {
      const label = `${away} away at ${latencyMs}ms`;
      const games = [makeGame(0), makeGame(1)];
      const match = createMatch({
        hooks: (seat) => games[seat].hooks,
        link: { latencyMs, seed: 7 },
      });
      try {
        match.advance(3_000);
        match.advance(12_000, undefined, { pumpEveryMs: pace });
        match.advance(10_000);
        const apart = Math.abs(games[0].state.ticks - games[1].state.ticks);
        assert.ok(apart <= 2, `${label}: the clocks are still ${apart} ticks apart`);
        const [host, join] = match.sessions;
        const leads = `${host.stats.ahead} and ${join.stats.ahead}`;
        assert.ok(Math.abs(host.stats.ahead - join.stats.ahead) <= 3, `${label}: leads of ${leads}`);
        assert.ok(match.drain(), `${label}: the link settled`);
        assert.deepEqual(match.desyncs, [], `${label}: no desync`);
        assertAgree(games, label);
      } finally {
        match.dispose();
      }
    }
  }
});

test("expectHealthy refuses a run that never exercised rollback", () => {
  // The guard on the guard. A zero-latency run is the one where "no desync
  // fired" means nothing, and it must not read as a pass.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: {} });
  match.advance(5_000);
  match.drain();
  assert.equal(match.host.stats.rollbacks, 0, "a desk link should not predict");
  assert.throws(() => expectHealthy(match), /rewind path never ran/);
  match.dispose();
});

test("expectHealthy refuses a run whose alarm was never armed", () => {
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    // No fingerprint hook: the desync alarm cannot fire, so an empty desync
    // list is worth nothing and must not read as health.
    hooks: (seat) => {
      const { fingerprint, ...rest } = games[seat].hooks;
      void fingerprint;
      return rest;
    },
    link: { latencyMs: 80, seed: 3 },
  });
  match.advance(5_000);
  match.drain();
  assert.throws(() => expectHealthy(match), /no fingerprint was ever compared/);
  match.dispose();
});

test("a genuinely divergent simulation is caught", () => {
  // The suite's own falsification. If this passes, nothing above means
  // anything: it would show the harness cannot see a desync even when one is
  // deliberately introduced.
  const games = [makeGame(0), makeGame(1)];
  const broken = {
    ...games[1].hooks,
    step: (inputs) => {
      // One constant different on one seat.
      games[1].state.x = (games[1].state.x * 31 + inputs[0] * 7 + inputs[1] * 14) | 0;
      games[1].state.ticks += 1;
      games[1].settled.set(games[1].state.ticks - 1, games[1].state.x);
    },
  };
  const match = createMatch({
    hooks: (seat) => (seat === 0 ? games[0].hooks : broken),
    link: { latencyMs: 60, seed: 11 },
  });
  match.advance(12_000);
  match.drain();

  assert.ok(match.desyncs.length > 0, "a divergence must be reported");
  assert.throws(() => expectHealthy(match), /diverged/);
  match.dispose();
});

test("the same seed gives the same link, twice", () => {
  // Reproducibility is the difference between a failing netcode test and a
  // flaky one, and a flaky one is indistinguishable from a netcode bug.
  const run = () => {
    const games = [makeGame(0), makeGame(1)];
    const match = createMatch({
      hooks: (seat) => games[seat].hooks,
      link: { latencyMs: 70, jitterMs: 30, lossRate: 0.02, seed: 12345 },
    });
    match.advance(8_000);
    match.drain();
    const result = {
      dropped: match.link.dropped,
      delivered: match.link.delivered,
      rollbacks: match.host.stats.rollbacks,
      x: games[0].state.x,
    };
    match.dispose();
    return result;
  };
  assert.deepEqual(run(), run());
});

test("alpha reports sub-tick progress, saturates in a stall, and zeroes when the run ends", () => {
  // The interpolation factor for rendering between ticks — the number a
  // fixed-step loop computes for itself, provided by the session because
  // during a match the session owns the clock. Nothing here asserts an
  // absolute phase: startup banking legitimately leaves a residue in the
  // accumulator, so the properties tested are the ones a renderer needs —
  // bounded, advancing with the clock, wrapping at a tick, pegged while
  // stalled, and dead when the run is.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 30, seed: 7 },
  });

  match.advance(2_000);
  const settled = match.host.alpha;
  assert.ok(settled >= 0 && settled <= 1, `alpha out of range: ${settled}`);

  // A quarter-tick of clock moves alpha a quarter tick — or wraps it, if the
  // boundary was closer than that. Both are correct; sliding is not.
  const quarter = 1000 / 60 / 4;
  match.advance(quarter, quarter);
  const later = match.host.alpha;
  if (later > settled) {
    assert.ok(Math.abs(later - settled - 0.25) < 0.05, `grew by ${later - settled}, wanted ~0.25`);
  } else {
    assert.ok(settled > 0.7, `wrapped from ${settled}, which was not near a boundary`);
  }

  // A link suddenly slower than the prediction window stalls the session at
  // the window's edge while the clock keeps crediting it. Banked time must
  // saturate the read at exactly 1 — held on the newest pose — never beyond
  // it, because past 1 an interpolating renderer extrapolates.
  match.reshape({ latencyMs: 400 });
  match.advance(400);
  assert.equal(match.host.alpha, 1, "a stalled session holds the current pose");

  match.dispose();
  assert.equal(match.host.alpha, 0, "no run, no fraction of a tick");
});
