// The rollback lab's simulation, played headlessly.
//
// The page itself cannot be driven where this runs — the preview pane does not
// composite, so requestAnimationFrame never fires and the animation cannot be
// watched. That is an artifact of the environment rather than of a browser, but
// "I could not see it" is not a verification, so the simulation the page runs
// is a module and this plays twenty seconds of it.
//
// It is also the honest test of a demo. A demo that claims to show rollback
// working has to actually show rollback working, and the way to know is to run
// it and ask the same questions the page puts on screen.

import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createMatch, expectHealthy } from "../dist/index.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const { makeGame, VIEW } = await import(
  `file://${resolve(root, "site/demo/coop-pong.js")}`
);

/** Drive both paddles the way the page does: chasing the ball, out of phase. */
function play(match, games, ms, aim) {
  const steps = Math.round(ms / 16);
  for (let i = 0; i < steps; i += 1) {
    const phase = i * 0.03;
    const ball = games[0].state.ballY / 100;
    aim[0] = Math.max(20, Math.min(VIEW.height - 20, ball + Math.sin(phase) * 26));
    aim[1] = Math.max(20, Math.min(VIEW.height - 20, ball + Math.sin(phase * 0.7 + 1) * 34));
    match.advance(16);
  }
}

function lab({ link, rollback = true } = {}) {
  const games = [makeGame(), makeGame()];
  const aim = [VIEW.height / 2, VIEW.height / 2];
  games[0].hooks.localInput = () => Math.round(aim[0]);
  games[1].hooks.localInput = () => Math.round(aim[1]);
  const hooksFor = (seat) => {
    if (rollback) return games[seat].hooks;
    const { snapshot, restore, ...rest } = games[seat].hooks;
    void snapshot; void restore;
    return rest;
  };
  const match = createMatch({ hooks: hooksFor, seed: 20260822, link: { seed: 1234, ...link } });
  return { match, games, aim };
}

test("the demo's pong is deterministic over the same inputs", () => {
  // The precondition for everything else. Two of them, stepped identically,
  // must not diverge -- if this fails, the page would be demonstrating a bug in
  // the demo rather than a property of the netcode.
  const a = makeGame();
  const b = makeGame();
  a.hooks.start({ seed: 7 });
  b.hooks.start({ seed: 7 });
  for (let tick = 0; tick < 2000; tick += 1) {
    const inputs = [(tick % 97) + 20, (tick % 53) + 30];
    a.hooks.step(inputs);
    b.hooks.step(inputs);
  }
  assert.equal(a.hooks.fingerprint(), b.hooks.fingerprint());
  assert.ok(a.state.tick === 2000);
});

test("the ball is actually in play, so the demo demonstrates something", () => {
  // A pong where nothing moves would pass every netcode assertion below and
  // show a visitor a still picture.
  const { match, games, aim } = lab({ link: { latencyMs: 60 } });
  play(match, games, 12_000, aim);
  const total = games[0].state.score[0] + games[0].state.score[1];
  assert.ok(total > 0, `expected some rallies to end; scored ${total}`);
  assert.ok(games[0].state.tick > 600, `expected real play; got ${games[0].state.tick} ticks`);
  match.dispose();
});

test("the lab's own claim holds at every latency its slider offers", () => {
  // The slider runs 0 to 300ms in steps of 10. These are its ends and middle.
  for (const latencyMs of [0, 60, 150, 300]) {
    const { match, games, aim } = lab({ link: { latencyMs } });
    play(match, games, 12_000, aim);
    match.drain();

    assert.deepEqual(
      match.desyncs,
      [],
      `${latencyMs}ms: the page would show a desync it says should never happen`,
    );
    // What the page prints as "both runs agree".
    assert.equal(
      games[0].hooks.fingerprint(),
      games[1].hooks.fingerprint(),
      `${latencyMs}ms: the two screens would be showing different games`,
    );
    if (latencyMs > 0) expectHealthy(match);
    match.dispose();
  }
});

test("jitter and the rollback toggle are both survivable", () => {
  const jittery = lab({ link: { latencyMs: 90, jitterMs: 60 } });
  play(jittery.match, jittery.games, 10_000, jittery.aim);
  jittery.match.drain();
  assert.deepEqual(jittery.match.desyncs, [], "jitter should not desync");
  jittery.match.dispose();

  // Rollback off is the other half of the demonstration: still correct, just
  // waiting. The page says so; this checks it is true.
  const waiting = lab({ link: { latencyMs: 90 }, rollback: false });
  play(waiting.match, waiting.games, 10_000, waiting.aim);
  waiting.match.drain();
  assert.deepEqual(waiting.match.desyncs, [], "delay-based lockstep cannot drift");
  assert.equal(waiting.match.host.stats.rollbacks, 0, "and does not rewind");
  assert.ok(
    waiting.games[0].state.tick < jittery.games[0].state.tick,
    "and visibly runs behind, which is the point the toggle makes",
  );
  waiting.match.dispose();
});

test("the loss slider does what the page says it does", () => {
  // The page claims loss eventually desyncs ON PURPOSE, because the session
  // sends each input once and the real transport cannot lose a message. A
  // claim on a page is a claim, so it is checked.
  const { match, games, aim } = lab({ link: { latencyMs: 60, lossRate: 0.1 } });
  play(match, games, 12_000, aim);
  match.drain();
  assert.ok(match.link.dropped > 0, "the test is meaningless if nothing was dropped");
  assert.ok(
    match.desyncs.length > 0,
    "the page tells the visitor loss surfaces as an alarm; it must actually do so",
  );
  match.dispose();
});
