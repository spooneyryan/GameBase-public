/*
 * The maze bomber demo: a complete round over the real genre package.
 *
 * Everything simulated here is packages/arcade/maze — the import below is
 * the same module a game installs, so the demo cannot drift from the
 * library. This file owns the consumer's three jobs: snapping the keys
 * through the four-way gate at the edge, drawing cells and entities, and
 * answering drained events.
 *
 * That import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvas stays visible, the same stance as skins.js.
 */

const ARCADE_MAZE = "../../packages/arcade/maze/index.js";
const ARCADE_CORE = "../../packages/arcade/core/index.js";

const host = document.getElementById("maze-demo");

try {
  const { MAZE_BRICK, MAZE_WALL, createMaze, emptyMazeLevel, neutralMazeInput } = await import(ARCADE_MAZE);
  const { stickFromKeys } = await import(ARCADE_CORE);

  // -- the level is data: bricks, three hidden pickups, one enemy per rule --
  const buildLevel = () => {
    const level = emptyMazeLevel("Arena One");
    const bricks = [
      [3, 1], [5, 1], [9, 1], [1, 5], [3, 5], [5, 5], [7, 5], [11, 3],
      [5, 7], [7, 7], [9, 7], [13, 5], [3, 11], [7, 11], [11, 11], [13, 7],
      [1, 7], [9, 3], [11, 9], [5, 3],
    ];
    for (const [col, row] of bricks) level.tiles[row * level.cols + col] = MAZE_BRICK;
    level.drops = [
      { col: 5, row: 1, kind: "range" },
      { col: 1, row: 7, kind: "bombs" },
      { col: 11, row: 9, kind: "speed" },
    ];
    level.enemies = [
      { kind: "walker", col: 13, row: 1 },
      { kind: "lefty", col: 1, row: 11 },
      { kind: "chaser", col: 13, row: 11 },
    ];
    level.rules = { ...level.rules, fuseTicks: 120, flameTicks: 30, range: 2 };
    return level;
  };

  let round = createMaze(buildLevel());
  const SCALE = 2;
  const WIDE = round.level.cols * round.level.rules.tile * SCALE;
  const TALL = round.level.rows * round.level.rules.tile * SCALE;

  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = TALL;
  canvas.style.width = "100%";
  canvas.style.imageRendering = "pixelated";
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("aria-label", "Maze bomber demo. Arrows or WASD move, Space or Z drops a bomb, R restarts.");
  host.append(canvas);
  const brush = canvas.getContext("2d");

  // -- keyboard, at the edge, never inside the step --
  const down = new Set();
  const KEYS = [
    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
    "KeyA", "KeyD", "KeyW", "KeyS", "KeyZ", "Space", "KeyR",
  ];
  canvas.addEventListener("keydown", (event) => {
    if (!KEYS.includes(event.code)) return;
    event.preventDefault();
    if (event.code === "KeyR") {
      round = createMaze(buildLevel());
      lastMove = { x: 0, y: 0 };
      lastRaw = { x: 0, y: 0 };
      return;
    }
    down.add(event.code);
  });
  canvas.addEventListener("keyup", (event) => down.delete(event.code));
  canvas.addEventListener("blur", () => down.clear());
  canvas.addEventListener("pointerdown", () => {
    canvas.focus({ preventScroll: true });
    if (round.state.outcome) {
      round = createMaze(buildLevel());
      lastMove = { x: 0, y: 0 };
      lastRaw = { x: 0, y: 0 };
    }
  });

  // The four-way gate's edge history: what it last returned, and which axes
  // were engaged last tick — that is what makes a key pressed over a held
  // one turn immediately, the maze-game rule.
  let lastMove = { x: 0, y: 0 };
  let lastRaw = { x: 0, y: 0 };
  const pad = () => {
    const left = down.has("ArrowLeft") || down.has("KeyA");
    const right = down.has("ArrowRight") || down.has("KeyD");
    const up = down.has("ArrowUp") || down.has("KeyW");
    const dn = down.has("ArrowDown") || down.has("KeyS");
    const input = neutralMazeInput();
    input.move = stickFromKeys(left, right, up, dn, {
      resolution: "four",
      previous: lastMove,
      previousRaw: lastRaw,
    });
    lastMove = { x: input.move.x, y: input.move.y };
    lastRaw = { x: (right ? 1 : 0) - (left ? 1 : 0), y: (dn ? 1 : 0) - (up ? 1 : 0) };
    input.bomb = down.has("Space") || down.has("KeyZ");
    return input;
  };

  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  const ENEMY_STYLES = new Map([
    ["walker", "#ff7a61"],
    ["lefty", "#ffcf5c"],
    ["chaser", "#d95dd2"],
  ]);

  const draw = () => {
    const palette = {
      sunken: css("--game-surface-sunken", "#07070a"),
      text: css("--game-text-primary", "#f5f7ff"),
      primary: css("--game-action-primary", "#42f5ec"),
      wall: css("--game-border-strong", "#294664"),
      wallLip: css("--game-border-default", "#3c607f"),
    };
    const level = round.level;
    const size = level.rules.tile * SCALE;
    brush.fillStyle = palette.sunken;
    brush.fillRect(0, 0, WIDE, TALL);

    for (let row = 0; row < level.rows; row += 1) {
      for (let col = 0; col < level.cols; col += 1) {
        const kind = round.tileAt(col, row);
        const x = col * size;
        const y = row * size;
        if (kind === MAZE_WALL) {
          brush.fillStyle = palette.wall;
          brush.fillRect(x, y, size, size);
          brush.fillStyle = palette.wallLip;
          brush.fillRect(x, y, size, 6);
        } else if (kind === MAZE_BRICK) {
          brush.fillStyle = "#8a5a33";
          brush.fillRect(x + 1, y + 1, size - 2, size - 2);
          brush.strokeStyle = "#c98d55";
          brush.lineWidth = 2;
          brush.strokeRect(x + 3, y + 3, size - 6, size - 6);
        }
      }
    }
    for (const pickup of round.state.pickups) {
      const x = pickup.col * size + size / 2;
      const y = pickup.row * size + size / 2;
      brush.fillStyle = pickup.kind === "range" ? "#ff7a61" : pickup.kind === "bombs" ? palette.primary : "#ffcf5c";
      brush.beginPath();
      brush.moveTo(x, y - 9); brush.lineTo(x + 9, y); brush.lineTo(x, y + 9); brush.lineTo(x - 9, y);
      brush.closePath();
      brush.fill();
    }
    for (const bomb of round.state.bombs) {
      const x = bomb.col * size + size / 2;
      const y = bomb.row * size + size / 2;
      brush.fillStyle = "#111a26";
      brush.beginPath(); brush.arc(x, y, 11, 0, Math.PI * 2); brush.fill();
      brush.strokeStyle = palette.primary;
      brush.lineWidth = 2;
      brush.beginPath(); brush.arc(x, y, 11, 0, Math.PI * 2); brush.stroke();
      if (Math.floor(bomb.ticksLeft / (bomb.ticksLeft > 60 ? 15 : 6)) % 2 === 0) {
        brush.fillStyle = "#ffe28a";
        brush.fillRect(x - 2, y - 15, 4, 6);
      }
    }
    for (const blast of round.state.blasts) {
      const heat = blast.ticksLeft / level.rules.flameTicks;
      brush.fillStyle = `rgba(255, 138, 76, ${(0.35 + heat * 0.5).toFixed(3)})`;
      for (const cell of blast.cells) {
        const col = cell % level.cols;
        const row = (cell - col) / level.cols;
        brush.fillRect(col * size + 2, row * size + 2, size - 4, size - 4);
      }
    }
    for (const enemy of round.state.enemies) {
      if (!enemy.alive) continue;
      brush.fillStyle = ENEMY_STYLES.get(enemy.kind) ?? "#ff7a61";
      brush.fillRect(enemy.x * SCALE - 11, enemy.y * SCALE - 11, 22, 22);
      brush.fillStyle = palette.sunken;
      brush.fillRect(enemy.x * SCALE - 5 + enemy.dir.x * 4, enemy.y * SCALE - 4 + enemy.dir.y * 4, 4, 4);
      brush.fillRect(enemy.x * SCALE + 1 + enemy.dir.x * 4, enemy.y * SCALE - 4 + enemy.dir.y * 4, 4, 4);
    }
    const seat = round.state.players[0];
    if (seat.alive) {
      brush.fillStyle = palette.primary;
      brush.fillRect(seat.x * SCALE - 10, seat.y * SCALE - 10, 20, 20);
      brush.fillStyle = palette.sunken;
      brush.fillRect(seat.x * SCALE - 3 + seat.facing.x * 6, seat.y * SCALE - 3 + seat.facing.y * 6, 6, 6);
    }

    const enemiesLeft = round.state.enemies.filter((enemy) => enemy.alive).length;
    brush.fillStyle = palette.text;
    brush.font = "12px ui-monospace, monospace";
    brush.fillText(
      `ENEMIES ${enemiesLeft}   SCORE ${seat.score}   BOMBS ${seat.stock - seat.active}   RANGE ${seat.range}`,
      10, 18,
    );
    const prompt = round.state.outcome === "won" ? "ARENA CLEARED — click to play again"
      : round.state.outcome === "lost" ? "THE ARENA WINS — click to try again"
        : document.activeElement !== canvas ? "click to play — arrows move, Space bombs, R restarts"
          : "";
    if (prompt) {
      brush.fillStyle = "rgba(0,0,0,.55)";
      brush.fillRect(0, TALL / 2 - 16, WIDE, 32);
      brush.fillStyle = palette.text;
      brush.font = "13px ui-monospace, monospace";
      brush.fillText(prompt, WIDE / 2 - brush.measureText(prompt).width / 2, TALL / 2 + 4);
    }
  };

  // A plain fixed-step accumulator, sim only while the arena is focused.
  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= 1 / 60) {
      if (document.activeElement === canvas) round.step(1 / 60, [pad()]);
      carry -= 1 / 60;
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("maze demo could not start:", error);
}
