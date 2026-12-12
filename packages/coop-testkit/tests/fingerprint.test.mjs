// The desync alarm, on a link that got worse after the match began.
//
// Found by playing Burrow Brawl, a turn-based artillery game, over the real
// relay with `coop.lagMs = 150` set mid-match. The game stayed in sync, but
// the host's `stats.checked` sat at 40 while its settled ticks went from 1294
// to 3811, and came back the moment the lag was taken off. A tick used to be
// fingerprinted only when it was stepped with the peer's real input. Under
// lag nearly every tick is stepped on a guess first, and in a turn-based game
// the idle player's guess is nearly always right, so the guess was confirmed,
// dropped, and its tick never fingerprinted by anybody. The alarm was armed at
// the start of the match and quietly disarmed itself.
//
// Input delay is sized once, from the round trip at the start, so the same
// thing happens on a real link whose latency grows after the first ping.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch } from "../dist/index.js";

/**
 * A match, disposed however the test ends. A session runs a heartbeat
 * interval until it is disposed, so a test that fails before reaching its own
 * `dispose` leaves the process running instead of reporting the failure.
 */
const played = (options, run) => {
  const match = createMatch(options);
  try {
    run(match);
  } finally {
    match.dispose();
  }
};

/**
 * A turn-based game, as far as the netcode can tell: each player's input sits
 * still for seconds at a time. Every guess but the one at a change is right,
 * so almost nothing is rolled back and almost every tick is settled by a
 * guess being confirmed rather than by a step with the real input.
 *
 * `breakAt` makes the step on one seat start disagreeing with the other at a
 * given tick: the divergence the alarm exists to catch.
 */
const makeGame = (seat, breakAt = Infinity) => {
  const state = { x: 0, ticks: 0 };
  return {
    state,
    hooks: {
      localInput: (tick) => seat + 1 + (Math.floor(tick / 300) % 2),
      start: () => { state.x = 0; state.ticks = 0; },
      step: (inputs) => {
        const drift = state.ticks >= breakAt ? 1 : 0;
        state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13 + drift) | 0;
        state.ticks += 1;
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

test("fingerprints are still compared once lag is added mid-match", () => {
  const games = [makeGame(0), makeGame(1)];
  played({ hooks: (seat) => games[seat].hooks, link: { seed: 5 } }, (match) => {

  // A desk first, so the input delay is sized for a fast link, as it was
  // when the lag in the browser was switched on.
  match.advance(4_000);
  const before = match.sessions.map((s) => s.stats.checked);
  assert.ok(before[0] > 0 && before[1] > 0, `the alarm should be armed on a desk: ${before}`);

  match.reshape({ latencyMs: 150 });
  match.advance(12_000);
  // The lag did what it was added to do: both sides are running on guesses.
  const ahead = match.sessions.map((s) => s.stats.ahead);
  assert.ok(ahead[0] > 2 && ahead[1] > 2, `both sides should be predicting: ahead ${ahead}`);
  match.drain();

  const after = match.sessions.map((s) => s.stats.checked);
  // Twelve seconds at sixty ticks is 720 ticks. A fingerprint every thirty
  // ticks on each side is 24; the floor leaves room for the ones still in
  // flight when the drain began, and none for an alarm that went quiet.
  for (const seat of [0, 1]) {
    const gained = after[seat] - before[seat];
    assert.ok(
      gained >= 15,
      `seat ${seat} compared ${gained} fingerprints in 12 seconds of 150ms lag ` +
        `(checked ${before[seat]} -> ${after[seat]}, settled ${match.sessions[seat].settled})`,
    );
  }
  assert.deepEqual(match.desyncs, [], "the two runs agree, so nothing should fire");
  });
});

test("a divergence under lag added mid-match is still caught", () => {
  // Two seconds into the lag, the joiner's step starts disagreeing.
  const breakAt = 6 * 60;
  const games = [makeGame(0), makeGame(1, breakAt)];
  played({ hooks: (seat) => games[seat].hooks, link: { seed: 6 } }, (match) => {

  match.advance(4_000);
  assert.deepEqual(match.desyncs, [], "nothing has diverged yet");
  match.reshape({ latencyMs: 150 });
  match.advance(8_000);
  match.drain();

  const caught = match.desyncs.filter((d) => d.detail === "fingerprint");
  assert.ok(
    caught.length > 0,
    `a divergence at tick ${breakAt} must be reported; desyncs: ${JSON.stringify(match.desyncs)}`,
  );
  // On both sides: the alarm is not one-directional.
  assert.deepEqual([...new Set(caught.map((d) => d.seat))].sort(), [0, 1]);
  // Within a second or so of it, not whenever a rollback happened to land.
  const first = Math.min(...caught.map((d) => d.tick));
  assert.ok(first > breakAt, `reported at ${first}, before the divergence at ${breakAt}`);
  assert.ok(first <= breakAt + 60, `reported at ${first}, a second or more after ${breakAt}`);
  });
});

test("a report still holds the fingerprint of every tick it settled", () => {
  // The flight recorder walks fingerprints tick by tick to find where two
  // runs parted. Fingerprinting a confirmed guess must add to that record,
  // not thin it out to the ticks that are exchanged.
  const games = [makeGame(0), makeGame(1)];
  played({ hooks: (seat) => games[seat].hooks, link: { seed: 7 } }, (match) => {
  match.advance(3_000);
  match.drain();
  const report = match.host.report();
  const ticks = report.fingerprints.map(([t]) => t);
  const span = ticks[ticks.length - 1] - ticks[0] + 1;
  assert.ok(ticks.length > 100, `too few fingerprints in the report: ${ticks.length}`);
  assert.equal(ticks.length, span, "on a desk every settled tick is fingerprinted");
  });
});
