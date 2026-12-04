// The maze genre pack: the contract's repairs by themselves, then the
// promises — lane movement with the cornering assist, the four-way gate's
// hysteresis, bombs that block and blast and chain in one tick, flames that
// linger, authored drops, deterministic enemies (two mirrored walkers stay
// mirrored forever), all four endings, bit-identical pairs, exact restores,
// and a recorded round that replays to the run it claims to be.

import test from "node:test";
import assert from "node:assert/strict";
import {
  MAZE_BRICK,
  MAZE_FLOOR,
  MAZE_VERSION,
  MAZE_WALL,
  createMaze,
  createMazeRecorder,
  defineMazeFormat,
  emptyMazeLevel,
  neutralMazeInput,
  newMazeLevelDocument,
  normalizeMazeLevel,
  replayMaze,
} from "../maze/index.js";

const STEP = 1 / 60;

/** Advance by ticks, feeding `inputsAt(tick)` when given. Pure f(tick), so
 *  the restore and determinism tests can replay stretches of the script. */
function stepMaze(maze, ticks, inputsAt) {
  for (let index = 0; index < ticks; index += 1) {
    maze.step(STEP, inputsAt ? inputsAt(maze.state.tick) : []);
  }
}

const RIGHT = { x: 1, y: 0 };
const LEFT = { x: -1, y: 0 };
const UP = { x: 0, y: -1 };
const DOWN = { x: 0, y: 1 };
const HOLD = { x: 0, y: 0 };

/** One seat's frame. */
const frame = (move = HOLD, bomb = false) => [{ move, bomb }];

/**
 * A sealed single-corridor arena: border walls, row 2 open from col 1 to
 * cols-2, everything else wall. The enemy tests are staged in it.
 */
function corridorLevel({ cols = 7, rows = 5, spawns = [{ col: 1, row: 2 }], enemies = [], rules = {} } = {}) {
  const tiles = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const open = row === 2 && col >= 1 && col <= cols - 2;
      tiles.push(open ? MAZE_FLOOR : MAZE_WALL);
    }
  }
  return normalizeMazeLevel({
    name: "Corridor",
    cols,
    rows,
    tiles,
    playerSpawns: spawns,
    enemies,
    drops: [],
    rules: { ...rules },
  });
}

// --- the contract --------------------------------------------------------

test("emptyMazeLevel survives normalization unchanged and is a sealed arena", () => {
  const level = emptyMazeLevel("Arena");
  assert.deepEqual(normalizeMazeLevel(level), level);
  assert.equal(level.tiles.length, level.cols * level.rows);
  for (let col = 0; col < level.cols; col += 1) {
    assert.equal(level.tiles[col], MAZE_WALL, "the top border is wall");
    assert.equal(level.tiles[(level.rows - 1) * level.cols + col], MAZE_WALL, "the bottom border is wall");
  }
  assert.equal(level.tiles[2 * level.cols + 2], MAZE_WALL, "even-even interior cells are pillars");
  assert.equal(level.tiles[1 * level.cols + 1], MAZE_FLOOR, "the corner spawn is open");
});

test("a hostile document is clamped and repaired into a playable arena", () => {
  const level = normalizeMazeLevel({
    name: 9,
    cols: "9999",
    rows: 3,
    tiles: [7, -1, "wall", MAZE_BRICK],
    playerSpawns: [{ col: 0, row: 0 }],
    enemies: [{ kind: "dragon", col: -5, row: 2 }],
    drops: [
      { col: 3, row: 3, kind: "nuke" },
      { col: 1, row: 1, kind: "range" },
    ],
    rules: { tile: 4, speed: 1e9, bombs: 0, fuseTicks: 1, versus: "1" },
  });
  assert.equal(level.version, MAZE_VERSION);
  assert.equal(level.name, "Untitled Maze");
  assert.equal(level.cols, 99, "columns clamp");
  assert.equal(level.rows, 5, "rows clamp to the floor of the range");
  assert.equal(level.tiles[0], MAZE_WALL, "the border is forced to wall");
  assert.ok(level.tiles.every((value) => value === 0 || value === 1 || value === 2), "tile codes outside the vocabulary become floor");

  const [spawn] = level.playerSpawns;
  assert.deepEqual(spawn, { col: 1, row: 1 }, "a spawn on the border is pulled inside");
  const [enemy] = level.enemies;
  assert.equal(enemy.kind, "walker", "an unknown enemy kind becomes the default");
  assert.equal(level.tiles[enemy.row * level.cols + enemy.col], MAZE_FLOOR, "an enemy's cell is cleared");

  assert.equal(level.drops.length, 1, "a drop under a spawn is refused rather than bricking someone in");
  const [drop] = level.drops;
  assert.equal(drop.kind, "bombs", "an unknown pickup kind becomes the default");
  assert.equal(level.tiles[drop.row * level.cols + drop.col], MAZE_BRICK, "a drop grows its brick");

  assert.equal(level.rules.tile, 8);
  assert.equal(level.rules.speed, 240);
  assert.equal(level.rules.bombs, 1);
  assert.equal(level.rules.fuseTicks, 30);
  assert.equal(level.rules.versus, true);
});

// --- movement ------------------------------------------------------------

test("a player walks a lane at speed, and a wall stops them dead", () => {
  const maze = createMaze(emptyMazeLevel());
  const player = maze.state.players[0];
  assert.deepEqual([player.x, player.y], [24, 24], "spawned at the corner cell's centre");
  stepMaze(maze, 32, () => frame(RIGHT));
  assert.deepEqual([player.x, player.y], [56, 24], "one pixel per tick at the default speed, lane held");
  stepMaze(maze, 50, () => frame(UP));
  assert.deepEqual([player.x, player.y], [56, 24], "the border wall gives nothing");
});

test("turning early rounds the corner: the assist aligns to the lane first", () => {
  const maze = createMaze(emptyMazeLevel());
  const player = maze.state.players[0];
  stepMaze(maze, 28, () => frame(DOWN)); // y 24 -> 52, four short of the row-3 lane
  stepMaze(maze, 20, () => frame(RIGHT));
  assert.equal(player.y, 56, "the assist finished the turn onto the lane");
  assert.equal(player.x, 40, "and the remaining distance went into the corridor");
});

test("the four-way gate holds its axis through a diagonal", () => {
  const maze = createMaze(emptyMazeLevel());
  const player = maze.state.players[0];
  stepMaze(maze, 5, () => frame(DOWN));
  assert.deepEqual([player.x, player.y], [24, 29]);
  // A diagonal must not shiver the gate: the held vertical wins.
  stepMaze(maze, 10, () => frame({ x: 0.7, y: 0.7 }));
  assert.equal(player.x, 24, "no horizontal leak");
  assert.equal(player.y, 39, "the vertical hold carried on");
});

// --- bombs, blasts, flames, drops ---------------------------------------

test("a placed bomb is solid to whoever left its cell", () => {
  const level = emptyMazeLevel();
  level.rules = { ...level.rules, fuseTicks: 1000 };
  const maze = createMaze(level);
  const player = maze.state.players[0];
  stepMaze(maze, 1, () => frame(HOLD, true));
  assert.equal(maze.state.bombs.length, 1);
  stepMaze(maze, 16, () => frame(RIGHT)); // walk off it freely
  assert.equal(player.x, 40);
  stepMaze(maze, 20, () => frame(LEFT)); // and never back onto it
  assert.equal(player.x, 40, "the bomb blocks re-entry from the neighbouring cell");
});

test("a blast stops at walls, breaks the brick it reaches, and reveals the authored drop", () => {
  const level = emptyMazeLevel();
  level.drops = [{ col: 2, row: 1, kind: "range" }];
  level.rules = { ...level.rules, fuseTicks: 30, flameTicks: 5, range: 1 };
  const maze = createMaze(level);
  assert.equal(maze.tileAt(2, 1), MAZE_BRICK, "the drop grew its brick");
  stepMaze(maze, 1, () => frame(HOLD, true));
  stepMaze(maze, 35);
  const events = maze.drainEvents();
  const exploded = events.find((event) => event.type === "exploded");
  assert.ok(exploded);
  const cols = 15;
  assert.deepEqual(
    [...exploded.cells].sort((a, b) => a - b),
    [1 * cols + 1, 1 * cols + 2, 2 * cols + 1].sort((a, b) => a - b),
    "centre, the brick to the right, the floor below — and nothing through a wall",
  );
  const broke = events.find((event) => event.type === "brickBroke");
  assert.deepEqual({ col: broke.col, row: broke.row, revealed: broke.revealed }, { col: 2, row: 1, revealed: "range" });
  assert.equal(maze.tileAt(2, 1), MAZE_FLOOR);
  assert.equal(maze.state.pickups.length, 1);
  assert.ok(events.some((event) => event.type === "died" && event.who === "player"), "standing on your own bomb is fatal");
  assert.equal(maze.state.outcome, "lost");
});

test("flames linger: walking into a blast cell after the bang still kills", () => {
  const level = emptyMazeLevel();
  level.playerSpawns = [{ col: 1, row: 1 }, { col: 3, row: 1 }];
  level.rules = { ...level.rules, fuseTicks: 30, flameTicks: 20, range: 1 };
  const maze = createMaze(level, { players: 2 });
  const script = (tick) => [
    { move: HOLD, bomb: tick === 0 },
    { move: tick > 32 ? LEFT : HOLD, bomb: false },
  ];
  stepMaze(maze, 31, script);
  const [bomber, wanderer] = maze.state.players;
  assert.equal(bomber.alive, false, "the bomber stood on it");
  assert.equal(wanderer.alive, true, "two cells away was outside a range-1 blast");
  stepMaze(maze, 12, script); // walk left into the still-burning cell
  assert.equal(wanderer.alive, false, "the flame outlives the bang");
  assert.equal(maze.state.outcome, "lost");
});

test("a chain detonates through a bomb in the blast, in the same tick", () => {
  const level = emptyMazeLevel();
  level.rules = { ...level.rules, bombs: 2, range: 2, fuseTicks: 200, flameTicks: 5 };
  const maze = createMaze(level);
  const script = (tick) => {
    if (tick === 0) return frame(HOLD, true); // A at (1,1)
    if (tick <= 32) return frame(RIGHT);
    if (tick === 40) return frame(HOLD, true); // B at (3,1)
    if (tick <= 90) return frame(RIGHT); // out to col 6, past B's reach
    return frame(HOLD);
  };
  stepMaze(maze, 202, script);
  const exploded = maze.drainEvents().filter((event) => event.type === "exploded");
  assert.equal(exploded.length, 2, "A's blast reached B and both went off together");
  assert.equal(maze.state.bombs.length, 0);
  assert.equal(maze.state.players[0].alive, true, "col 6 is outside a range-2 blast from (3,1)");
});

test("a revealed pickup is collected and raises the stat", () => {
  const level = emptyMazeLevel();
  level.drops = [{ col: 2, row: 1, kind: "bombs" }];
  level.rules = { ...level.rules, fuseTicks: 60, flameTicks: 5, range: 1 };
  const maze = createMaze(level);
  const script = (tick) => {
    if (tick === 0) return frame(HOLD, true);
    if (tick <= 40) return frame(DOWN); // shelter at (1,4), below the blast arm
    if (tick < 70) return frame(HOLD);
    if (tick <= 110) return frame(UP);
    return frame(RIGHT);
  };
  stepMaze(maze, 140, script);
  const player = maze.state.players[0];
  assert.equal(player.alive, true, "the shelter held");
  assert.equal(player.stock, 2, "the bomb came back at detonation and the pickup added one");
  assert.equal(player.score, 10, "the brick scored");
  assert.ok(maze.drainEvents().some((event) => event.type === "pickedUp" && event.kind === "bombs"));
  assert.equal(maze.state.pickups.length, 0);
});

// --- enemies -------------------------------------------------------------

test("a walker paces its corridor between the end cells, exactly on the lane", () => {
  // The spawn pocket sits above the corridor's middle: the walker passes
  // beneath it without a junction (straight-ahead always wins) and without
  // touch range, so the round stays live for the whole measurement — a
  // spawn in the corridor ends the round on first contact and freezes the
  // enemy where it stood, which is how this test first failed.
  const maze = createMaze(corridorLevel({
    spawns: [{ col: 3, row: 1 }],
    enemies: [{ kind: "walker", col: 3, row: 2 }],
  }));
  const enemy = maze.state.enemies[0];
  let minX = enemy.x;
  let maxX = enemy.x;
  for (let tick = 0; tick < 400; tick += 1) {
    maze.step(STEP, []);
    assert.equal(enemy.y, 40, "never off the lane");
    minX = Math.min(minX, enemy.x);
    maxX = Math.max(maxX, enemy.x);
  }
  assert.equal(minX, 24, "reaches the west end cell centre exactly");
  assert.equal(maxX, 88, "and the east end cell centre exactly");
});

test("a walker and a lefty from mirrored spawns stay mirrored forever", () => {
  const maze = createMaze(corridorLevel({
    spawns: [{ col: 3, row: 1 }], // out of the corridor, so the round stays live
    enemies: [
      { kind: "walker", col: 2, row: 2 },
      { kind: "lefty", col: 4, row: 2 },
    ],
  }));
  const [walker, lefty] = maze.state.enemies;
  for (let tick = 0; tick < 300; tick += 1) {
    maze.step(STEP, []);
    assert.equal(walker.x + lefty.x, 112, `mirror broken at tick ${tick}`);
    assert.equal(walker.y, lefty.y);
  }
});

test("a chaser closes on the player and the touch is lethal", () => {
  const maze = createMaze(corridorLevel({
    cols: 9,
    spawns: [{ col: 1, row: 2 }],
    enemies: [{ kind: "chaser", col: 7, row: 2 }],
  }));
  stepMaze(maze, 150);
  assert.equal(maze.state.players[0].alive, false);
  assert.equal(maze.state.outcome, "lost");
  assert.ok(maze.drainEvents().some((event) => event.type === "died" && event.who === "player"));
});

test("clearing the enemies wins the co-op round, and the kill scores to the bomb's seat", () => {
  // A nine-wide corridor with a pocket: the bomb at (3,2) seals the lane,
  // the walker paces the far side, and the long flame catches its return.
  const level = corridorLevel({
    cols: 9,
    spawns: [{ col: 1, row: 2 }],
    enemies: [{ kind: "walker", col: 7, row: 2 }],
    rules: { fuseTicks: 150, flameTicks: 100, range: 1 },
  });
  const maze = createMaze(level);
  const script = (tick) => {
    if (tick <= 32) return frame(RIGHT); // to (3,2)
    if (tick === 40) return frame(HOLD, true);
    if (tick <= 75) return frame(LEFT); // back to the spawn, behind the arm
    return frame(HOLD);
  };
  stepMaze(maze, 320, script);
  assert.equal(maze.state.enemies[0].alive, false, "the pacing walker met the lingering flame");
  assert.equal(maze.state.players[0].alive, true);
  assert.equal(maze.state.outcome, "won");
  assert.equal(maze.state.winner, -1, "a co-op win has no single winner");
  assert.equal(maze.state.players[0].score, 100);
});

// --- versus --------------------------------------------------------------

test("versus: the last seat standing wins, and a double knockout is a draw", () => {
  const survive = emptyMazeLevel();
  survive.playerSpawns = [{ col: 1, row: 1 }, { col: 3, row: 1 }];
  survive.rules = { ...survive.rules, versus: true, fuseTicks: 30, flameTicks: 5, range: 1 };
  const round = createMaze(survive, { players: 2 });
  stepMaze(round, 35, (tick) => [
    { move: HOLD, bomb: tick === 0 },
    { move: HOLD, bomb: false },
  ]);
  assert.equal(round.state.outcome, "won");
  assert.equal(round.state.winner, 1);

  const both = emptyMazeLevel();
  both.playerSpawns = [{ col: 1, row: 1 }];
  both.rules = { ...both.rules, versus: true, fuseTicks: 30, flameTicks: 5, range: 1 };
  const wreck = createMaze(both, { players: 2 }); // both seats wrap onto one spawn
  stepMaze(wreck, 35, (tick) => [
    { move: HOLD, bomb: tick === 0 },
    { move: HOLD, bomb: false },
  ]);
  assert.equal(wreck.state.outcome, "draw");
  assert.equal(wreck.state.winner, -1);
});

test("a co-op level with no enemies is a sandbox: it neither wins nor loses while anyone stands", () => {
  const maze = createMaze(emptyMazeLevel());
  stepMaze(maze, 120, () => frame(RIGHT));
  assert.equal(maze.state.outcome, "");
});

// --- the promises --------------------------------------------------------

const fingerprint = (maze) => JSON.stringify(maze.snapshot());

/** The scripted two-seat round the determinism and restore tests share. */
function promisesLevel() {
  const level = emptyMazeLevel();
  level.drops = [
    { col: 3, row: 1, kind: "range" },
    { col: 1, row: 3, kind: "speed" },
  ];
  level.enemies = [
    { kind: "walker", col: 7, row: 1 },
    { kind: "chaser", col: 7, row: 11 },
  ];
  level.rules = { ...level.rules, fuseTicks: 90, flameTicks: 20, range: 1, bombs: 2 };
  return level;
}

function promisesScript(tick) {
  return [
    { move: tick < 100 ? RIGHT : tick < 200 ? DOWN : HOLD, bomb: tick >= 60 && tick < 63 },
    { move: tick < 120 ? LEFT : tick < 240 ? UP : HOLD, bomb: tick >= 150 && tick < 153 },
  ];
}

test("two rounds fed the same inputs agree bit for bit", () => {
  const first = createMaze(promisesLevel(), { players: 2 });
  const second = createMaze(promisesLevel(), { players: 2 });
  for (let tick = 0; tick < 600; tick += 1) {
    first.step(STEP, promisesScript(first.state.tick));
    second.step(STEP, promisesScript(second.state.tick));
  }
  assert.equal(fingerprint(first), fingerprint(second));
});

test("a snapshot restores exactly: the continuation is the same bits", () => {
  const maze = createMaze(promisesLevel(), { players: 2 });
  stepMaze(maze, 150, promisesScript);
  const saved = JSON.parse(JSON.stringify(maze.snapshot()));
  stepMaze(maze, 150, promisesScript);
  const after = fingerprint(maze);
  maze.restore(saved);
  stepMaze(maze, 150, promisesScript);
  assert.equal(fingerprint(maze), after, "replaying from the snapshot lands on identical state");
});

test("a recorded round replays to the identical snapshot", () => {
  const level = promisesLevel();
  const recorder = createMazeRecorder({ players: 2, meta: { level: level.name } });
  const maze = createMaze(level, { players: 2 });
  for (let tick = 0; tick < 400; tick += 1) {
    const inputs = promisesScript(maze.state.tick);
    recorder.capture(inputs);
    maze.step(STEP, inputs);
  }
  const replayed = replayMaze(level, JSON.parse(JSON.stringify(recorder.toJSON())), { dt: STEP });
  assert.equal(replayed.state.tick, maze.state.tick);
  assert.equal(fingerprint(replayed), fingerprint(maze));
});

test("documents round-trip through the format and hostile ones come out repaired", () => {
  const format = defineMazeFormat();
  const doc = newMazeLevelDocument(format, "Arena");
  assert.equal(doc.name, "Arena");
  assert.equal(doc.format, "arcade-maze-level");
  const reparsed = format.decodeShare(format.encodeShare(doc));
  assert.deepEqual(reparsed.tiles, doc.tiles);
  const hostile = format.parse({ name: "Sly", tiles: [9], playerSpawns: [{ col: -1, row: 99 }] });
  assert.equal(hostile.tiles[0], MAZE_WALL, "the border repair survives the envelope");
  assert.deepEqual(hostile.playerSpawns[0], { col: 1, row: 11 });
});

test("no banned Math function and no clock is reachable from a full round", () => {
  const BANNED = [
    "random", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
    "hypot", "pow", "cbrt", "exp", "expm1", "log", "log2", "log10", "log1p",
    "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
  ];
  const originals = {};
  for (const name of BANNED) {
    originals[name] = Math[name];
    Math[name] = () => { throw new Error(`the simulation called Math.${name}`); };
  }
  const dateNow = Date.now;
  Date.now = () => { throw new Error("the simulation called Date.now"); };
  try {
    const maze = createMaze(promisesLevel(), { players: 2 });
    // The script exercises the gate (diagonals included), bombs, chains,
    // flames, pickups, both enemy rules, and a restore.
    stepMaze(maze, 300, (tick) => [
      { move: tick % 90 < 45 ? RIGHT : { x: 0.7, y: 0.7 }, bomb: tick >= 30 && tick < 33 },
      { move: tick % 70 < 35 ? LEFT : UP, bomb: tick >= 140 && tick < 143 },
    ]);
    maze.restore(maze.snapshot());
    stepMaze(maze, 60);
    assert.ok(maze.state.tick > 0);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});
