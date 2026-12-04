// The top-down run over @ccllc/coop — AGENTS.md step 10, for the genre
// whose plan put co-op in version one.
//
// The world under test is deliberately **the horde**, not the dungeon.
// Waves roll dice, and dice are the thing this genre added that no
// previous pack had: if the seeded state were not inside the snapshot, a
// rollback would rewind the world and leave the generator where it was,
// and the two clients would disagree about the very next spawn. A quiet
// dungeon would never notice. This does.
//
// Health means more than "no desync fired": `expectHealthy` also demands
// that rollback actually ran and that fingerprints were actually compared.
// And the two clients are checked against a REFEREE — one plain
// `createRun` on one machine holding both scripted inputs — because two
// clients agreeing with each other is necessary and not sufficient.
//
// docs/TOPDOWN.md D2.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, expectHealthy } from "@ccllc/coop-testkit";
import { createRun, neutralTopdownInput, sampleLastStand } from "@ccllc/arcade/topdown";

const DT = 1 / 60;

/** The arena, with waves often enough that a twelve-second match sees
 *  several — every one of them a roll of the shared dice. */
function matchWorld() {
  const world = sampleLastStand(9090);
  world.rules = {
    ...world.rules,
    waves: { ...world.rules.waves, everyTicks: 90, count: 3, growth: 1, alive: 24, waves: 0 },
  };
  // Hearts enough to survive the match: the test is about agreement, and a
  // hero who dies early stops producing interesting divergence.
  world.hero = { ...world.hero, maxHearts: 20, hearts: 20, lives: 9 };
  return world;
}

// The input crosses the wire as JSON, so it travels as one small integer —
// two direction indices and three bits — the way a real game would send it.
const DIRECTIONS = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
  { x: 0.7071, y: 0.7071 }, { x: -0.7071, y: 0.7071 }, { x: 0.7071, y: -0.7071 }, { x: -0.7071, y: -0.7071 },
];
const packInput = (move, aim, attack, cast, use) =>
  move | (aim << 4) | (attack ? 256 : 0) | (cast ? 512 : 0) | (use ? 1024 : 0);

function unpackInput(code) {
  const value = code | 0;
  const input = neutralTopdownInput();
  input.move = DIRECTIONS[value & 15] ?? DIRECTIONS[0];
  input.aim = DIRECTIONS[(value >> 4) & 15] ?? DIRECTIONS[0];
  input.attack = (value & 256) !== 0;
  input.cast = (value & 512) !== 0;
  input.use = (value & 1024) !== 0;
  return input;
}

/**
 * A pure function of (seat, tick), so the referee replays it exactly.
 * The legs are out of phase per seat and short enough that prediction is
 * wrong at every boundary — a constant input would never roll back, and
 * the test would pass without touching the path it is about.
 */
function scriptedInput(seat, tick) {
  const legs = seat === 0 ? [1, 3, 2, 4] : [2, 4, 1, 3];
  const move = legs[Math.floor(tick / 37) % 4];
  const aim = 1 + ((Math.floor(tick / 23) + seat * 2) % 8);
  const attack = tick % 19 === (seat === 0 ? 0 : 9);
  return packInput(move, aim, attack, false, false);
}

/** A cheap value that moves when the state does — the dice included, which
 *  is the whole point of running the horde. */
function fingerprintRun(run) {
  const state = run.state;
  let hash = (state.tick * 31 + state.outcome.length * 7 + state.wave.index) | 0;
  const fold = (value) => { hash = (Math.imul(hash, 31) + (value | 0)) | 0; };
  fold(state.random.seed);
  fold(state.score);
  for (const hero of state.heroes) {
    fold(hero.x * 8);
    fold(hero.y * 8);
    fold(hero.health);
    fold(hero.alive ? 1 : 0);
    fold(Math.round(hero.aim * 1000));
  }
  for (const actor of state.actors) {
    fold(actor.x * 8);
    fold(actor.y * 8);
    fold(actor.health);
    fold(actor.alive ? 1 : 0);
  }
  fold(state.actors.length);
  fold(state.shots.length);
  fold(state.strikes.length);
  fold(state.items.length);
  return hash;
}

/** One seat's game and hooks. `settled` is the seat's confirmed history:
 *  rollback re-runs overwrite their own entries, so after a drain the map
 *  is comparable tick by tick rather than at whichever side pumped last. */
function makeSeat(seat) {
  const holder = { run: null, settled: new Map() };
  holder.hooks = {
    localInput: (tick) => scriptedInput(seat, tick),
    start: () => {
      holder.run = createRun(matchWorld(), { players: 2 });
      holder.settled.clear();
    },
    step: (inputs) => {
      holder.run.step(DT, [unpackInput(inputs[0]), unpackInput(inputs[1])]);
      holder.settled.set(holder.run.state.tick - 1, fingerprintRun(holder.run));
    },
    isFinished: () => false,
    snapshot: () => holder.run.snapshot(),
    restore: (snap) => holder.run.restore(snap),
    fingerprint: () => fingerprintRun(holder.run),
  };
  return holder;
}

/** The single machine holding both inputs — the answer key. */
function referee(ticks) {
  const run = createRun(matchWorld(), { players: 2 });
  const settled = new Map();
  for (let tick = 0; tick < ticks; tick += 1) {
    run.step(DT, [unpackInput(scriptedInput(0, tick)), unpackInput(scriptedInput(1, tick))]);
    settled.set(tick, fingerprintRun(run));
  }
  return { run, settled };
}

const LINKS = [
  { label: "same city, 30ms", link: { latencyMs: 30 } },
  { label: "transatlantic, 150ms", link: { latencyMs: 150 } },
  { label: "jittery cellular, 90ms +/- 40", link: { latencyMs: 90, jitterMs: 40 } },
];

for (const { label, link } of LINKS) {
  test(`two top-down clients agree with each other and the referee over ${label}`, () => {
    const seats = [makeSeat(0), makeSeat(1)];
    const match = createMatch({
      hooks: (seat) => seats[seat].hooks,
      link: { seed: 4242, ...link },
    });
    // Dispose even on a failing assertion: an undisposed match keeps the
    // fake relay's resume window alive and the runner waits on it forever.
    try {
      match.advance(12_000);
      assert.ok(match.drain(), `${label}: the link never settled`);
      expectHealthy(match);

      const common = Math.min(
        Math.max(...seats[0].settled.keys()),
        Math.max(...seats[1].settled.keys()),
      );
      assert.ok(common > 500, `${label}: too little shared history to mean anything (${common})`);

      const truth = referee(common + 1);
      const diverged = [];
      for (let tick = 0; tick <= common; tick += 1) {
        const host = seats[0].settled.get(tick);
        const join = seats[1].settled.get(tick);
        const answer = truth.settled.get(tick);
        if (host !== join || host !== answer) diverged.push({ tick, host, join, answer });
      }
      assert.deepEqual(
        diverged.slice(0, 3),
        [],
        `${label}: ${diverged.length} of ${common + 1} settled ticks differ from each other or the referee`,
      );

      // The match must have been a match: waves rolled, bodies spawned,
      // swings landed. A quiet twelve seconds would prove nothing.
      assert.ok(truth.run.state.wave.index >= 4, `waves rolled during the match (${truth.run.state.wave.index})`);
      assert.ok(truth.run.state.actors.length > 0, "and the arena filled");
      assert.notEqual(truth.run.state.random.seed, 9090, "the shared dice actually advanced");
    } finally {
      match.dispose();
    }
  });
}

test("a top-down match survives the link degrading mid-round", () => {
  const seats = [makeSeat(0), makeSeat(1)];
  const match = createMatch({
    hooks: (seat) => seats[seat].hooks,
    link: { seed: 11, latencyMs: 30 },
  });
  try {
    match.advance(6_000);
    // A phone walking away from the router — inside the fourfold change
    // the prediction window absorbs (docs/future.md, 2026-08-22).
    match.reshape({ latencyMs: 110 });
    match.advance(6_000);
    assert.ok(match.drain(), "the reshaped link never settled");
    expectHealthy(match);

    const common = Math.min(
      Math.max(...seats[0].settled.keys()),
      Math.max(...seats[1].settled.keys()),
    );
    const truth = referee(common + 1);
    for (let tick = 0; tick <= common; tick += 1) {
      if (seats[0].settled.get(tick) !== truth.settled.get(tick)) {
        assert.fail(`tick ${tick} differs from the referee after the reshape`);
      }
    }
  } finally {
    match.dispose();
  }
});
