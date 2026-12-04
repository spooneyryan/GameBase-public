// A dropped socket, and a match that survives it.
//
// Until now any transport blip ended the match: the relay tore the pairing down
// in its `finally` and the survivor got `peer-gone`, even though their own
// simulation was perfectly intact and the only thing lost was a wire. The
// consumers here are browsers and, by our own documentation, phones — a
// cellular radio waking from idle is already why the round-trip sampler exists.
//
// What makes this recoverable at all is a property of lockstep worth stating:
// THE INPUTS ARE THE STATE. Nothing has to be transferred back to a returning
// player except the peer's inputs since they stopped hearing them, and the peer
// has those. The relay keeps none of it and could not — it does not know what
// an input is.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, expectHealthy } from "../dist/index.js";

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
  const diverged = [];
  for (let tick = 0; tick <= common; tick++) {
    if (games[0].settled.get(tick) !== games[1].settled.get(tick)) diverged.push(tick);
  }
  assert.deepEqual(
    diverged.slice(0, 3),
    [],
    `${label}: ${diverged.length} of ${common + 1} settled ticks differ`,
  );
  return common;
};

test("a dropped seat is taken back and the match continues", () => {
  const games = [makeGame(0), makeGame(1)];
  const events = [];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 60, seed: 21 },
    on: (seat, event) => { if (event.kind !== "status") events.push({ seat, ...event }); },
  });

  match.advance(5_000);
  const before = games[0].state.ticks;
  assert.ok(before > 200, "should have played for a while first");

  // The joiner's wire goes.
  match.drop(1);
  match.advance(2_000);
  match.drain();

  assert.equal(
    events.some((e) => e.kind === "ended"),
    false,
    "a dropped socket must not end the match",
  );

  match.advance(5_000);
  assert.ok(match.drain(), "the link should settle after the resume");

  assert.ok(
    games[0].state.ticks > before,
    `the host should have kept playing; ${before} then ${games[0].state.ticks}`,
  );
  assert.ok(
    games[1].state.ticks > before,
    `and so should the returning player; ${games[1].state.ticks}`,
  );
  expectHealthy(match);
  assertAgree(games, "after a resume");
  match.dispose();
});

test("both sides are told, and told again when it is over", () => {
  // The interruption has to be visible. A game that silently freezes is
  // indistinguishable from a game that broke -- and if the player has already
  // closed the tab, holding the seat bought nothing.
  const games = [makeGame(0), makeGame(1)];
  const interruptions = [];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 40, seed: 3 },
    on: (seat, event) => {
      if (event.kind === "interrupted") interruptions.push({ seat, on: event.interrupted });
    },
  });

  match.advance(3_000);
  match.drop(1);
  match.advance(2_000);
  match.drain();

  assert.ok(
    interruptions.some((i) => i.seat === 0 && i.on === true),
    "the survivor should be told the peer dropped",
  );
  assert.ok(
    interruptions.some((i) => i.seat === 1 && i.on === true),
    "and the dropped player should be told it is reconnecting",
  );
  assert.ok(
    interruptions.some((i) => i.on === false),
    "and both should be told when play resumes",
  );
  match.dispose();
});

test("a resume the relay refuses ends the match honestly", () => {
  // With the window at zero the relay behaves as it always did: a drop is
  // final. The client asks for its seat, is told `gone`, and ends -- rather
  // than sitting in a reconnect that can never succeed.
  const games = [makeGame(0), makeGame(1)];
  const ended = [];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 40, seed: 4 },
    resumeWindowMs: 0,
    on: (seat, event) => { if (event.kind === "ended") ended.push({ seat, reason: event.reason }); },
  });

  match.advance(2_000);
  match.drop(1);
  match.advance(1_000);
  match.drain();

  assert.ok(
    ended.some((e) => e.seat === 0 && e.reason === "peer-gone"),
    `the survivor should be told the match is over; got ${JSON.stringify(ended)}`,
  );
  match.dispose();
});

test("a session with resume switched off does not try", () => {
  const games = [makeGame(0), makeGame(1)];
  const ended = [];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 40, seed: 5 },
    resume: false,
    on: (seat, event) => { if (event.kind === "ended") ended.push({ seat, reason: event.reason }); },
  });

  match.advance(2_000);
  match.drop(1);
  match.advance(1_000);
  match.drain();

  assert.ok(
    ended.some((e) => e.seat === 1),
    "a session that opted out should end rather than reconnect",
  );
  match.dispose();
});

test("a long absence is not recoverable, and says so", () => {
  // The boundary. The relay holds the seat for its window and no longer; past
  // that the honest answer is that the match is over, not a reconnect that
  // hangs.
  const games = [makeGame(0), makeGame(1)];
  const ended = [];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 40, seed: 6 },
    resumeWindowMs: 1_000,
    on: (seat, event) => { if (event.kind === "ended") ended.push({ seat, reason: event.reason }); },
  });

  match.advance(2_000);
  // Cut the wire and let the window expire before anything can come back.
  match.link.reshape({ latencyMs: 5_000 });
  match.drop(1);
  match.advance(4_000);
  match.link.reshape({ latencyMs: 40 });
  match.advance(2_000);
  match.drain();

  assert.ok(
    ended.length > 0,
    `an expired seat should end the match; got ${JSON.stringify(ended)}`,
  );
  match.dispose();
});
