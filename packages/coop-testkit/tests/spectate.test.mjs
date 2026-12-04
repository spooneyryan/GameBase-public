// Watching a match, end to end.
//
// A spectator is a third socket that receives both input streams and sends
// none, and the simulation it runs is the same one the players run. No other
// netcode architecture gets this cheaply: where the server owns the world,
// spectating means a second serialisation of that world and a second thing to
// keep correct.
//
// The claim these hold to is exactly one: WHAT A WATCHER COMPUTES MATCHES WHAT
// THE PLAYERS COMPUTE, tick for tick. Everything else about spectating is
// presentation.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch } from "../dist/index.js";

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

/**
 * The same simulation with no session around it.
 *
 * Note there is no `localInput`, no `snapshot` and no `restore`: a watcher
 * never predicts, so it has nothing to rewind to. That is the whole reason
 * spectating is a separate, smaller module rather than a flag on the session.
 */
const makeWatcher = () => {
  const state = { x: 0, ticks: 0 };
  const settled = new Map();
  return {
    state,
    settled,
    hooks: {
      start: () => { state.x = 0; state.ticks = 0; settled.clear(); },
      step: (inputs) => {
        state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13) | 0;
        state.ticks += 1;
        settled.set(state.ticks - 1, state.x);
      },
      isFinished: () => false,
    },
  };
};

test("a watcher computes the same game the players do", () => {
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 60, seed: 31 },
  });

  const eyes = makeWatcher();
  const spectator = match.watch(eyes.hooks);

  match.advance(12_000);
  match.drain();

  assert.ok(spectator.running, "the watcher should have started");
  assert.ok(eyes.state.ticks > 300, `the watcher should have stepped; got ${eyes.state.ticks}`);

  // THE CLAIM. Every tick the watcher reached must hold what the players hold.
  let compared = 0;
  for (const [tick, value] of eyes.settled) {
    if (!games[0].settled.has(tick)) continue;
    assert.equal(value, games[0].settled.get(tick), `watcher differs at tick ${tick}`);
    compared += 1;
  }
  assert.ok(compared > 300, `too little overlap to mean anything: ${compared}`);
  match.dispose();
});

test("a watcher runs behind, and says how far", () => {
  // The trade, stated. A watcher waits for both seats' input for a tick before
  // stepping it -- plain lockstep, no prediction -- so it is a latency or so
  // behind the players. That is the right trade for somebody not playing, and
  // `behind` is how a UI can say so.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 120, seed: 32 },
  });
  const eyes = makeWatcher();
  const spectator = match.watch(eyes.hooks);

  match.advance(6_000);

  assert.ok(
    eyes.state.ticks < games[0].state.ticks,
    "a watcher should not be ahead of the players",
  );
  assert.ok(spectator.behind >= 0, "and should be able to say how far behind it is");
  match.dispose();
});

test("the players are told they have an audience", () => {
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: { latencyMs: 40, seed: 33 } });
  assert.equal(match.host.watchers, 0);

  const first = match.watch(makeWatcher().hooks);
  match.advance(500);
  assert.equal(match.host.watchers, 1, "the host should see one watcher");

  match.watch(makeWatcher().hooks);
  match.advance(500);
  assert.equal(match.host.watchers, 2);
  assert.equal(match.join.watchers, 2, "and so should the joiner");

  first.leave();
  match.advance(500);
  assert.equal(match.host.watchers, 1, "and the count should come back down");
  match.dispose();
});

test("two watchers who both arrived in time agree with each other", () => {
  // Cheap, and it catches a class the single-watcher test cannot: anything
  // stateful shared between watchers, or an ordering that depends on which
  // attached first.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: { latencyMs: 50, seed: 34 } });
  const a = makeWatcher();
  const b = makeWatcher();
  match.watch(a.hooks);
  match.watch(b.hooks);
  match.advance(8_000);
  match.drain();

  let compared = 0;
  for (const [tick, value] of b.settled) {
    if (!a.settled.has(tick)) continue;
    assert.equal(value, a.settled.get(tick), `two watchers differ at tick ${tick}`);
    compared += 1;
  }
  assert.ok(compared > 300, `the two watchers should overlap; got ${compared}`);
  match.dispose();
});

for (const seat of [1, 0]) {
  const who = seat === 0 ? "the host" : "the joiner";
  test(`a watcher keeps up when ${who} drops and comes back`, () => {
    // The one claim, across a resume. A watcher steps a tick only when it holds
    // BOTH seats' input for it, so a relay that put the returning socket back
    // in the pair and not back in the match froze every watcher at the tick of
    // the drop -- for good, with both players playing on. The host's case is
    // here as well as the joiner's because a relay that forwards the returning
    // frames without moving the seat tags a returning host as seat 1, and the
    // watcher then computes a different game instead of none.
    const games = [makeGame(0), makeGame(1)];
    const reasons = [];
    const match = createMatch({
      hooks: (s) => games[s].hooks,
      link: { latencyMs: 60, seed: 37 + seat },
    });
    try {
      const eyes = makeWatcher();
      const spectator = match.watch(eyes.hooks, { ended: (reason) => reasons.push(reason) });

      match.advance(3_000);
      const before = eyes.state.ticks;
      assert.ok(before > 100, `the watcher should be following before the drop; got ${before}`);

      match.drop(seat);
      match.advance(6_000);
      assert.ok(match.drain(), "the link should settle after the resume");

      assert.deepEqual(reasons, [], "the watcher should not have been ended");
      assert.ok(spectator.running, "and should still be watching");
      assert.ok(
        eyes.state.ticks > before + 300,
        `the watcher should have followed the match past the resume; ${before} then ${eyes.state.ticks}`,
      );

      let compared = 0;
      for (const [tick, value] of eyes.settled) {
        if (!games[0].settled.has(tick)) continue;
        assert.equal(value, games[0].settled.get(tick), `watcher differs at tick ${tick}`);
        compared += 1;
      }
      assert.ok(compared > before + 300, `too little overlap to mean anything: ${compared}`);
    } finally {
      match.dispose();
    }
  });
}

test("a watcher arriving too late says so rather than freezing", () => {
  // A REAL LIMIT, not a bug, and worth a test because the symptom without it is
  // indistinguishable from a broken game.
  //
  // A watcher builds the game by stepping it from tick zero, so it needs every
  // input from tick zero -- and the relay forwards frames, it does not keep
  // them. Attach to a match already well along and the early inputs simply do
  // not exist anywhere any more. Before this the watcher sat at tick zero
  // forever, receiving frames for ticks it could never reach.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: { latencyMs: 50, seed: 36 } });

  // Twenty seconds in: twelve hundred ticks, twice the catch-up limit.
  match.advance(20_000);

  const late = makeWatcher();
  const reasons = [];
  const spectator = match.watch(late.hooks, { ended: (reason) => reasons.push(reason) });
  match.advance(4_000);

  assert.equal(late.state.ticks, 0, "a late watcher cannot step a single tick");
  assert.equal(spectator.running, false, "and should not sit there pretending to watch");
  assert.deepEqual(reasons, ["too-late"], `should say why; got ${JSON.stringify(reasons)}`);
  match.dispose();
});

test("a watcher is told when the match ends", () => {
  const games = [makeGame(0), makeGame(1)];
  const ended = [];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: { latencyMs: 40, seed: 35 } });
  const spectator = match.watch({
    ...makeWatcher().hooks,
  });
  match.advance(2_000);

  match.host.leave();
  match.join.leave();
  match.advance(1_000);
  match.drain();

  assert.equal(spectator.running, false, "a watcher should not keep running after the match ends");
  void ended;
  match.dispose();
});
