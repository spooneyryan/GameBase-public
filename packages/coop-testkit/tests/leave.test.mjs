// Leaving on purpose, which is not the same thing as dropping.
//
// Found by playing Burrow Brawl over the real relay. `leave()` only closed the
// socket, and a closed socket is what a tunnel looks like too, so the relay
// held the seat for its whole window as if for a reconnect. The player still
// there watched "the other player dropped — waiting for them…" for thirty
// seconds before being told the match was over, which it had been from the
// first of them.
//
// A session now says `bye` before it closes, and the relay ends the pairing at
// once. A drop is still a drop: resume.test.mjs holds that half.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch } from "../dist/index.js";

const makeGame = (seat) => {
  const state = { x: 0, ticks: 0 };
  return {
    localInput: (tick) => ((tick + seat) % 4) + 1,
    start: () => { state.x = 0; state.ticks = 0; },
    step: (inputs) => {
      state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13) | 0;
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
  };
};

/** A match over a 40ms link, its events by seat, disposed however the test ends. */
const played = (run) => {
  const events = [[], []];
  const match = createMatch({
    hooks: makeGame,
    link: { latencyMs: 40, seed: 8 },
    on: (seat, event) => {
      if (event.kind !== "status") events[seat].push(event);
    },
  });
  try {
    match.advance(2_000);
    run(match, events);
  } finally {
    match.dispose();
  }
};

for (const leaver of [0, 1]) {
  const who = leaver === 0 ? "host" : "joiner";
  test(`the ${who} leaving ends the match for the other player at once`, () => {
    played((match, events) => {
      const stayer = 1 - leaver;
      match.sessions[leaver].leave();
      // A round trip and a little more: far inside the relay's thirty seconds.
      match.advance(200);

      assert.deepEqual(
        events[stayer],
        [{ kind: "ended", reason: "peer-gone" }],
        "the other player should be told the match is over, not that it is waiting",
      );
      assert.equal(match.sessions[stayer].running, false);
      assert.equal(match.relay.pairCount, 0, "and the relay should hold nothing for either of them");
      assert.deepEqual(
        events[leaver],
        [{ kind: "ended", reason: "left" }],
        "the player who left hears that they left, and nothing else",
      );
    });
  });
}

test("a dropped socket is still waited for", () => {
  // The other half, so that the goodbye cannot be bought by ending every
  // match on any close: a socket that goes without saying goodbye is still a
  // seat worth holding.
  played((match, events) => {
    match.drop(1);
    match.advance(200);
    assert.ok(
      events[0].some((e) => e.kind === "interrupted" && e.interrupted === true),
      `the host should be told to wait; heard ${JSON.stringify(events[0])}`,
    );
    assert.equal(events[0].some((e) => e.kind === "ended"), false, "and the match should not be over");
  });
});
