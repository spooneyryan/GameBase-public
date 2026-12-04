/*
 * The top-down demo: three games over the real genre package.
 *
 * Everything simulated here is packages/arcade/topdown — the import below
 * is the same module a game installs, which is the point of the page: the
 * demo cannot drift from the library because it IS the library. This file
 * owns input, drawing, and answering drained events; the module owns
 * everything else.
 *
 * The three games are the package's own shipped samples, and nothing here
 * switches on which one is running: they are documents, `createRun`
 * normalizes whichever it is handed, and one loop draws all three. That is
 * the architecture claim, shown rather than said.
 *
 * That import needs a real module resolution, so this works when the site
 * is SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvas stays visible, the same stance as
 * skins.js.
 */

const ARCADE_TOPDOWN = "../../packages/arcade/topdown/index.js";
const ARCADE_CORE = "../../packages/arcade/core/index.js";

const host = document.getElementById("topdown-demo");
const picker = document.getElementById("topdown-picker");
const status = document.getElementById("topdown-status");

try {
  const {
    TOPDOWN_HAZARD, TOPDOWN_PIT, TOPDOWN_WALL, TOPDOWN_WATER,
    createRun, neutralTopdownInput, topdownSamples,
  } = await import(ARCADE_TOPDOWN);
  const { stickFromKeys } = await import(ARCADE_CORE);

  const WIDE = 640;
  const TALL = 480;
  const SCALE = 2;

  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = TALL;
  canvas.style.width = "100%";
  canvas.style.imageRendering = "pixelated";
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("aria-label", "Top-down action demo. Arrows or WASD move, Space swings, F casts, E uses doors.");
  host.append(canvas);
  const brush = canvas.getContext("2d");

  // -- the three shipped samples, as buttons --
  const samples = topdownSamples();
  let index = 0;
  let run = createRun(samples[0].build());
  let note = samples[0].label + " — go.";

  const buttons = samples.map((sample, at) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = sample.label;
    button.addEventListener("click", () => start(at));
    picker?.append(button);
    return button;
  });

  function start(at) {
    index = at;
    run = createRun(samples[at].build());
    note = samples[at].label + " — go.";
    down.clear();
    lastMove = { x: 0, y: 0 };
    lastRaw = { x: 0, y: 0 };
    buttons.forEach((button, which) => {
      button.disabled = which === at;
      button.setAttribute("aria-pressed", which === at ? "true" : "false");
    });
    canvas.focus({ preventScroll: true });
  }
  buttons.forEach((button, at) => {
    button.disabled = at === 0;
    button.setAttribute("aria-pressed", at === 0 ? "true" : "false");
  });

  // -- keyboard, at the edge, never inside the step --
  const down = new Set();
  const KEYS = [
    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
    "KeyA", "KeyD", "KeyW", "KeyS", "Space", "KeyZ", "KeyF", "KeyE", "KeyR",
  ];
  canvas.addEventListener("keydown", (event) => {
    if (!KEYS.includes(event.code)) return;
    event.preventDefault();
    if (event.code === "KeyR") { start(index); return; }
    down.add(event.code);
  });
  canvas.addEventListener("keyup", (event) => down.delete(event.code));
  canvas.addEventListener("blur", () => down.clear());
  canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

  // The gate's edge history: a key pressed over a held one turns at once.
  let lastMove = { x: 0, y: 0 };
  let lastRaw = { x: 0, y: 0 };
  const pad = () => {
    const left = down.has("ArrowLeft") || down.has("KeyA");
    const right = down.has("ArrowRight") || down.has("KeyD");
    const up = down.has("ArrowUp") || down.has("KeyW");
    const dn = down.has("ArrowDown") || down.has("KeyS");
    const frame = neutralTopdownInput();
    frame.move = stickFromKeys(left, right, up, dn, { previous: lastMove, previousRaw: lastRaw });
    lastMove = { x: frame.move.x, y: frame.move.y };
    lastRaw = { x: (right ? 1 : 0) - (left ? 1 : 0), y: (dn ? 1 : 0) - (up ? 1 : 0) };
    frame.attack = down.has("Space") || down.has("KeyZ");
    frame.cast = down.has("KeyF");
    frame.use = down.has("KeyE");
    return frame;
  };

  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  // Entity hues are identity rather than theme — a slime should not become
  // a guard when somebody changes the skin — while the chrome around them
  // reads the palette like every other page here.
  const ACTOR_FILLS = {
    statue: "#5d6b7c", guard: "#d95dd2", brute: "#b3452f",
    sentry: "#c9a227", wisp: "#9fe0f2", swarmer: "#ff9d6b", slime: "#ff7a61",
  };

  const draw = () => {
    const palette = {
      sunken: css("--game-surface-sunken", "#07070a"),
      text: css("--game-text-primary", "#f5f7ff"),
      primary: css("--game-action-primary", "#42f5ec"),
      wall: css("--game-border-strong", "#294664"),
      wallLip: css("--game-border-default", "#3c607f"),
      warning: css("--game-status-warning", "#c9a227"),
      success: css("--game-status-success", "#7bd88f"),
    };
    const state = run.state;
    const map = run.map;
    const size = map.tile * SCALE;
    const originX = state.camera.x * SCALE;
    const originY = state.camera.y * SCALE;
    brush.fillStyle = palette.sunken;
    brush.fillRect(0, 0, WIDE, TALL);

    const firstCol = Math.max(0, Math.floor(state.camera.x / map.tile));
    const firstRow = Math.max(0, Math.floor(state.camera.y / map.tile));
    const lastCol = Math.min(map.cols - 1, firstCol + map.camera.viewCols + 1);
    const lastRow = Math.min(map.rows - 1, firstRow + map.camera.viewRows + 1);
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let col = firstCol; col <= lastCol; col += 1) {
        const code = run.tileAt(col, row);
        const x = col * size - originX;
        const y = row * size - originY;
        if (code === TOPDOWN_WALL) {
          brush.fillStyle = palette.wall;
          brush.fillRect(x, y, size, size);
          brush.fillStyle = palette.wallLip;
          brush.fillRect(x, y, size, 5);
        } else if (code === TOPDOWN_HAZARD) {
          brush.fillStyle = "#3a1d2a";
          brush.fillRect(x, y, size, size);
          brush.fillStyle = "#ff7a61";
          for (let spike = 0; spike < 3; spike += 1) {
            brush.beginPath();
            brush.moveTo(x + 4 + spike * 9, y + size - 4);
            brush.lineTo(x + 8 + spike * 9, y + 6);
            brush.lineTo(x + 12 + spike * 9, y + size - 4);
            brush.fill();
          }
        } else {
          brush.fillStyle = code === TOPDOWN_WATER ? "#1b3a5c"
            : code === TOPDOWN_PIT ? "#05080d"
              : (col + row) % 2 === 0 ? "#101d2e" : "#0d1826";
          brush.fillRect(x, y, size, size);
        }
      }
    }

    for (const door of state.doors) {
      brush.fillStyle = door.open ? palette.success : palette.warning;
      brush.fillRect(door.col * size - originX + 4, door.row * size - originY + 2, size - 8, size - 4);
    }
    for (const item of state.items) {
      const x = item.x * SCALE - originX;
      const y = item.y * SCALE - originY;
      brush.fillStyle = item.pickup === "key" ? "#ffcf5c"
        : item.pickup === "heart" ? "#ff7a61"
          : item.pickup === "coin" ? "#e9d27a" : palette.primary;
      brush.beginPath();
      brush.moveTo(x + 8, y); brush.lineTo(x + 16, y + 8);
      brush.lineTo(x + 8, y + 16); brush.lineTo(x, y + 8);
      brush.closePath();
      brush.fill();
    }
    for (const shot of state.shots) {
      brush.fillStyle = shot.hostile ? "#ff9d6b" : "#9fe0f2";
      brush.beginPath();
      brush.arc(shot.x * SCALE - originX, shot.y * SCALE - originY, Math.max(2, shot.radius * SCALE * 0.7), 0, Math.PI * 2);
      brush.fill();
    }
    for (const actor of state.actors) {
      if (!actor.alive) continue;
      brush.fillStyle = ACTOR_FILLS[actor.defId] ?? "#ff7a61";
      brush.fillRect(actor.x * SCALE - originX, actor.y * SCALE - originY, actor.w * SCALE, actor.h * SCALE);
    }

    const hero = state.heroes[0];
    if (hero && hero.alive && (hero.invuln === 0 || state.tick % 6 < 3)) {
      const x = hero.x * SCALE - originX;
      const y = hero.y * SCALE - originY;
      brush.fillStyle = palette.primary;
      brush.fillRect(x, y, hero.w * SCALE, hero.h * SCALE);
      // The blade is drawn from the LIVE strike, so what the page shows and
      // what the simulation hit are the same thing.
      for (const strike of state.strikes) {
        brush.strokeStyle = palette.text;
        brush.lineWidth = 3;
        brush.beginPath();
        brush.arc(x + hero.w, y + hero.h, strike.radius * SCALE * 0.8,
          strike.angle - strike.halfAngle, strike.angle + strike.halfAngle);
        brush.stroke();
      }
    }

    brush.fillStyle = palette.text;
    brush.font = "14px ui-monospace, monospace";
    if (hero) {
      const hearts = "#".repeat(Math.max(0, hero.health)) + ".".repeat(Math.max(0, hero.maxHealth - hero.health));
      const wave = run.world.rules.victory === "waves" ? "   WAVE " + state.wave.index : "";
      brush.fillText("HEARTS " + hearts + "   KEYS " + hero.keys + "   SCORE " + hero.score + wave, 12, 22);
    }
    const prompt = state.outcome === "won" ? "CLEARED — press R to play again"
      : state.outcome === "lost" ? "DOWN YOU GO — press R to try again"
        : document.activeElement !== canvas ? "click to play — arrows move, Space swings, F casts, E uses"
          : "";
    if (prompt) {
      brush.fillStyle = "rgba(0,0,0,.55)";
      brush.fillRect(0, TALL / 2 - 18, WIDE, 36);
      brush.fillStyle = palette.text;
      brush.font = "15px ui-monospace, monospace";
      brush.fillText(prompt, WIDE / 2 - brush.measureText(prompt).width / 2, TALL / 2 + 5);
    }

    if (status) {
      const foes = state.actors.filter((actor) => actor.alive && actor.kind === "enemy").length;
      status.textContent = samples[index].label + " · " + note + " · foes " + foes +
        (state.outcome ? " · " + state.outcome.toUpperCase() : "");
    }
  };

  // A plain fixed-step accumulator; the simulation only runs while the
  // arena is focused, so the page costs nothing until somebody plays.
  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= 1 / 60) {
      if (document.activeElement === canvas) {
        run.step(1 / 60, [pad()]);
        for (const event of run.drainEvents()) {
          if (event.type === "locked") note = "Locked — find the key.";
          else if (event.type === "opened") note = "It opens.";
          else if (event.type === "map") note = "Down to " + event.name + ".";
          else if (event.type === "pickedUp") note = "Picked up " + event.pickup + ".";
          else if (event.type === "sealed") note = "The doors seal behind you!";
          else if (event.type === "cleared") note = "The room is clear.";
          else if (event.type === "wave") note = "Wave " + event.index + "!";
          else if (event.type === "died" && event.who === "hero") note = "Struck down.";
          else if (event.type === "won") note = "You win — " + event.score + " points.";
          else if (event.type === "lost") note = "Down you go.";
        }
      }
      carry -= 1 / 60;
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("topdown demo could not start:", error);
}
