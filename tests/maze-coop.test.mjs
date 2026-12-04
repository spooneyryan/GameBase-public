// The maze round over @ccllc/coop — AGENTS.md step 10, for the genre pack
// that exists to be the co-op flagship.
//
// Two simulated clients play the same scripted round over links with real
// latency and jitter, through the testkit's fake relay and manual clock.
// Health means more than "no desync fired": expectHealthy also demands that
// rollback actually ran and that fingerprints were actually compared, so a
// run that never predicted proves nothing. And the two clients are checked
// against a REFEREE — one plain createMaze on one machine holding both
// scripted inputs — because two clients agreeing with each other is
// necessary but not sufficient; they must agree with the game they claim to
// be playing.
//
// docs/MAZE.md M9. The world was built co-op-shaped from its first slice —
// quantized inputs, seat arrays, plain-data snapshots, the four-way gate's
// history carried as simulation state — so this file is wiring, not surgery.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, expectHealthy } from "@ccllc/coop-testkit";
import { createMaze, emptyMazeLevel, neutralMazeInput } from "@ccllc/arcade/maze";

const DT = 1 / 60;

/**
 * A round with something to do: bricks, drops, one enemy of each rule.
 *
 * The drops sit one cell BEYOND each seat's wander path — inside a blast
 * arm, so their bricks get broken, but never on a lane the script walks. A
 * first draft bricked the corridors beside the spawns; the players were
 * walled in one cell from their own bombs and both died on the first fuse,
 * which made a very quiet netcode test.
 */
function matchLevel() {
  const level = emptyMazeLevel("Coop Proof");
  level.drops = [
    { col: 5, row: 1, kind: "range" },
    { col: 9, row: 11, kind: "bombs" },
    { col: 7, row: 7, kind: "speed" },
  ];
  level.enemies = [
    { kind: "walker", col: 7, row: 1 },
    { kind: "lefty", col: 7, row: 11 },
    { kind: "chaser", col: 7, row: 5 },
  ];
  level.rules = { ...level.rules, fuseTicks: 90, flameTicks: 20, range: 1, bombs: 2 };
  return level;
}

// The input crosses the testkit's wire as JSON, so it travels the way a real
// game would send it: one small integer — a direction index and a bomb bit.
const DIRECTIONS = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
];
const packInput = (direction, bomb) => direction + (bomb ? 8 : 0);
function unpackInput(code) {
  const input = neutralMazeInput();
  const direction = DIRECTIONS[(code | 0) & 7] ?? DIRECTIONS[0];
  input.move = { x: direction.x, y: direction.y };
  input.bomb = ((code | 0) & 8) !== 0;
  return input;
}

/**
 * A pure function of (seat, tick), so the referee can replay it exactly.
 * Fifty-tick legs around the arena, out of phase per seat so prediction is
 * wrong at every leg boundary — a constant input would never roll back and
 * the test would pass without touching the path it is about — plus a
 * one-tick bomb pulse at a leg corner, so the bomb is dropped where the
 * walker is about to leave: by the fuse's end the path has carried them
 * two legs away, well outside a range-1 blast. (An earlier draft pulsed
 * mid-leg; the players kept walking back into their own flames, and the
 * round went quiet two bombs in.)
 */
function scriptedInput(seat, tick) {
  const legs = seat === 0 ? [1, 3, 2, 4] : [2, 4, 1, 3]; // right,down,left,up vs mirrored
  const direction = legs[Math.floor(tick / 50) % 4];
  const bomb = tick % 100 === (seat === 0 ? 0 : 50);
  return packInput(direction, bomb);
}

/**
 * A cheap value that moves when the state does. Positions at these speeds
 * are eighths of a pixel at worst, so ×8 keeps them integral; everything
 * else is already small integers.
 */
function fingerprintMaze(maze) {
  const state = maze.state;
  let hash = (state.tick * 31 + state.outcome.length * 7 + state.winner + 2) | 0;
  const fold = (value) => { hash = (Math.imul(hash, 31) + (value | 0)) | 0; };
  for (const player of state.players) {
    fold(player.x * 8);
    fold(player.y * 8);
    fold(player.alive ? 1 : 0);
    fold(player.score);
    fold(player.stock * 16 + player.range);
    fold(player.held.x * 4096 + player.held.y);
  }
  for (const enemy of state.enemies) {
    fold(enemy.x * 8);
    fold(enemy.y * 8);
    fold(enemy.alive ? 1 : 0);
  }
  fold(state.bombs.length);
  fold(state.blasts.length);
  fold(state.pickups.length);
  return hash;
}

/**
 * One seat's game and hooks. `settled` records the fingerprint the seat held
 * at the end of each tick — rollback re-runs overwrite their entries, so
 * after a drain the map is the seat's confirmed history, comparable tick by
 * tick instead of at whichever side pumped last.
 */
function makeSeat(seat) {
  const holder = { maze: null, settled: new Map() };
  holder.hooks = {
    localInput: (tick) => scriptedInput(seat, tick),
    start: () => {
      holder.maze = createMaze(matchLevel(), { players: 2 });
      holder.settled.clear();
    },
    step: (inputs) => {
      holder.maze.step(DT, [unpackInput(inputs[0]), unpackInput(inputs[1])]);
      holder.settled.set(holder.maze.state.tick - 1, fingerprintMaze(holder.maze));
    },
    isFinished: () => false,
    snapshot: () => holder.maze.snapshot(),
    restore: (snap) => holder.maze.restore(snap),
    fingerprint: () => fingerprintMaze(holder.maze),
  };
  return holder;
}

/** The single machine holding both inputs — the answer key. */
function referee(ticks) {
  const maze = createMaze(matchLevel(), { players: 2 });
  const settled = new Map();
  for (let tick = 0; tick < ticks; tick += 1) {
    maze.step(DT, [unpackInput(scriptedInput(0, tick)), unpackInput(scriptedInput(1, tick))]);
    settled.set(tick, fingerprintMaze(maze));
  }
  return { maze, settled };
}

const LINKS = [
  { label: "same city, 30ms", link: { latencyMs: 30 } },
  { label: "transatlantic, 150ms", link: { latencyMs: 150 } },
  { label: "jittery cellular, 90ms +/- 40", link: { latencyMs: 90, jitterMs: 40 } },
];

for (const { label, link } of LINKS) {
  test(`two maze clients agree with each other and the referee over ${label}`, () => {
    const seats = [makeSeat(0), makeSeat(1)];
    const match = createMatch({
      hooks: (seat) => seats[seat].hooks,
      link: { seed: 4242, ...link },
    });
    // Dispose even on a failing assertion: an undisposed match keeps the
    // fake relay's resume window alive, and the test runner then waits on
    // it forever — which read as a hang the first time this file ran.
    try {
      match.advance(12_000);
      const drained = match.drain();
      assert.ok(drained, `${label}: the link never settled`);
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

      // The round must have been a round, not a screensaver: the referee's
      // event stream says the scripted players really played.
      const events = truth.maze.drainEvents();
      const count = (type) => events.filter((event) => event.type === type).length;
      assert.ok(count("placed") >= 4, `bombs were placed (${count("placed")})`);
      assert.ok(count("exploded") >= 4, `and detonated (${count("exploded")})`);
      assert.ok(count("brickBroke") >= 1, `and broke bricks (${count("brickBroke")})`);
    } finally {
      match.dispose();
    }
  });
}

test("a maze match survives the link degrading mid-round", () => {
  const seats = [makeSeat(0), makeSeat(1)];
  const match = createMatch({
    hooks: (seat) => seats[seat].hooks,
    link: { seed: 7, latencyMs: 30 },
  });
  try {
    match.advance(6_000);
    // A phone walking away from the router — within the fourfold change the
    // window absorbs (see docs/future.md, 2026-08-22).
    match.reshape({ latencyMs: 110 });
    match.advance(6_000);
    const drained = match.drain();
    assert.ok(drained, "the reshaped link never settled");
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
