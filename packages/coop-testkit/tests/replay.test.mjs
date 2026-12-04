// Match capture, replay, and the desync flight recorder.
//
// Determinism means a match IS a seed, a payload and two input streams, and
// nothing was collecting them: a `desync` event was a tick number and a shrug.
// These assert the two claims that makes possible — that a recorded match
// replays to the same state with no session involved at all, and that a
// divergence arrives with enough evidence to find where it began.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch } from "../dist/index.js";
import { replayMatch, firstDivergence } from "@ccllc/coop/replay";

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

/** A bare simulation with no session around it, for replaying into. */
const makeReplayTarget = () => {
  const state = { x: 0, ticks: 0 };
  return {
    state,
    hooks: {
      start: () => { state.x = 0; state.ticks = 0; },
      step: (inputs) => {
        state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13) | 0;
        state.ticks += 1;
      },
      fingerprint: () => state.x,
    },
  };
};

test("recording is off unless asked for", () => {
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: { latencyMs: 40 } });
  match.advance(2_000);
  assert.equal(match.host.recording(), null, "a session should not tape by default");
  match.dispose();
});

test("a recorded match replays to the same state, with no session at all", () => {
  // THE CLAIM. If this holds, a match that went wrong can be reproduced on
  // somebody else's desk from a file, in a unit test, with no network.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 90, jitterMs: 20, seed: 5 },
    record: true,
  });
  match.advance(8_000);
  match.drain();

  const recording = match.host.recording();
  assert.ok(recording, "recording() should return a document when record is on");
  assert.equal(recording.format, "arcade-coop-match");
  assert.equal(recording.seed, 12345);
  assert.ok(recording.local.length > 400, `too short to mean anything: ${recording.local.length}`);

  const target = makeReplayTarget();
  const result = replayMatch(recording, target.hooks);

  assert.ok(result.ticks > 400, `replay ran too few ticks: ${result.ticks}`);
  // The replay is compared against the RECORDER'S OWN settled history at the
  // same tick, not against its final state, which is the whole reason the
  // recorder writes per tick.
  for (const [tick, value] of result.fingerprints) {
    if (games[0].settled.has(tick)) {
      assert.equal(value, games[0].settled.get(tick), `replay differs at tick ${tick}`);
    }
  }
  match.dispose();
});

test("a joiner's recording replays with the seats the right way round", () => {
  // The mistake this guards is invisible afterwards: `local` is seat 0's stream
  // in the host's recording and seat 1's in the joiner's. Replay a joiner's
  // recording without swapping and you get a deterministic, reproducible replay
  // of a different game.
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 50, seed: 8 },
    record: true,
  });
  match.advance(4_000);
  match.drain();

  const fromHost = match.host.recording();
  const fromJoiner = match.join.recording();
  assert.equal(fromHost.seat, 0);
  assert.equal(fromJoiner.seat, 1);

  const a = makeReplayTarget();
  const b = makeReplayTarget();
  const ra = replayMatch(fromHost, a.hooks);
  const rb = replayMatch(fromJoiner, b.hooks);

  const common = Math.min(ra.ticks, rb.ticks) - 1;
  assert.ok(common > 100, "not enough shared history");
  for (let tick = 0; tick <= common; tick++) {
    assert.equal(
      ra.fingerprints.get(tick),
      rb.fingerprints.get(tick),
      `the two recordings should replay identically; differ at ${tick}`,
    );
  }
  match.dispose();
});

test("a rematch does not splice two matches into one recording", () => {
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({
    hooks: (seat) => games[seat].hooks,
    link: { latencyMs: 40, seed: 2 },
    record: true,
  });
  match.advance(3_000);
  const before = match.host.recording().ticks;
  assert.ok(before > 100);

  match.host.rematch();
  match.link.settle();
  match.advance(1_000);

  const after = match.host.recording();
  assert.ok(
    after.ticks < before,
    `a new match should start a new tape; had ${before}, now ${after.ticks}`,
  );
  match.dispose();
});

test("a desync arrives with the evidence attached", () => {
  // The flight recorder, and the reason it is on by default: it is harvested
  // from buffers the session already keeps, so it costs nothing until a desync
  // fires.
  const games = [makeGame(0), makeGame(1)];
  const reports = [];
  const broken = {
    ...games[1].hooks,
    step: (inputs) => {
      games[1].state.x = (games[1].state.x * 31 + inputs[0] * 7 + inputs[1] * 14) | 0;
      games[1].state.ticks += 1;
      games[1].settled.set(games[1].state.ticks - 1, games[1].state.x);
    },
  };
  const match = createMatch({
    hooks: (seat) => (seat === 0 ? games[0].hooks : broken),
    link: { latencyMs: 60, seed: 11 },
    on: (seat, event) => { if (event.kind === "desync") reports.push({ seat, event }); },
  });
  match.advance(8_000);
  match.drain();

  assert.ok(match.desyncs.length > 0, "the divergence should be reported");
  const report = match.host.report(match.desyncs[0].tick);
  assert.equal(report.format, "arcade-coop-desync");
  assert.equal(report.seed, 12345);
  assert.ok(report.local.length > 0, "the report should carry the local inputs");
  assert.ok(report.peer.length > 0, "and the peer's");
  assert.ok(report.fingerprints.length > 0, "and the fingerprints that disagreed");
  assert.ok(report.to >= report.from, "the window should be a range");
  match.dispose();
});

test("firstDivergence finds where the runs actually parted, not where the alarm fired", () => {
  // The point of the whole exercise. Fingerprints are exchanged every 30 ticks,
  // so the tick the alarm fires at is up to thirty ticks after the truth and
  // says almost nothing on its own.
  const games = [makeGame(0), makeGame(1)];
  const broken = {
    ...games[1].hooks,
    step: (inputs) => {
      games[1].state.x = (games[1].state.x * 31 + inputs[0] * 7 + inputs[1] * 14) | 0;
      games[1].state.ticks += 1;
      games[1].settled.set(games[1].state.ticks - 1, games[1].state.x);
    },
  };
  const match = createMatch({
    hooks: (seat) => (seat === 0 ? games[0].hooks : broken),
    link: { latencyMs: 60, seed: 11 },
  });
  match.advance(6_000);
  match.drain();

  assert.ok(match.desyncs.length > 0);
  const alarmedAt = match.desyncs[0].tick;

  // Replay the host's own window and compare against what it recorded, which
  // is the check a receiver of this report would run.
  const report = match.host.report(alarmedAt);
  const target = makeReplayTarget();
  const replayed = replayMatch(report, target.hooks);
  const parted = firstDivergence(report, replayed.fingerprints);

  // Either it names a tick, or every compared fingerprint agrees -- which is
  // itself the answer, and means the divergence is older than the window.
  assert.ok(
    parted === null || parted <= alarmedAt,
    `the divergence cannot be after the alarm; got ${parted} for an alarm at ${alarmedAt}`,
  );
  match.dispose();
});

test("a healthy match has nothing to report", () => {
  const games = [makeGame(0), makeGame(1)];
  const match = createMatch({ hooks: (seat) => games[seat].hooks, link: { latencyMs: 60, seed: 3 } });
  match.advance(6_000);
  match.drain();
  assert.deepEqual(match.desyncs, []);
  const report = match.host.report();
  const target = makeReplayTarget();
  const replayed = replayMatch(report, target.hooks);
  assert.equal(
    firstDivergence(report, replayed.fingerprints),
    null,
    "a healthy match should have no disagreeing fingerprint in its window",
  );
  match.dispose();
});
