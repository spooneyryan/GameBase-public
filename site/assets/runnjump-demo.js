/*
 * The 2DRunNJump demo: a playable level over the real generator.
 *
 * Everything simulated here is packages/arcade/runnjump — the import below is
 * the same module a game installs, which is the point of the page: the demo
 * cannot drift from the library because it IS the library. Drawing stays in
 * this file, as it does in every consumer, because the generator draws
 * nothing.
 *
 * That import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvas stays visible, the same stance as skins.js.
 */

const ARCADE_RUNNJUMP = "../../packages/arcade/runnjump/index.js";
const ARCADE_RENDER = "../../packages/arcade/render/index.js";

const host = document.getElementById("runnjump-demo");

try {
  const {
    createStage, normalizeGame, neutralInput, tileSurfaceAt,
  } = await import(ARCADE_RUNNJUMP);
  const { createTileLayer } = await import(ARCADE_RENDER);

  // -- a compact game, authored inline: girders, a ladder, walkers, a goal --
  const G = { ".": 0, "#": 1, "-": 2, "H": 3, "^": 4, "/": 5, "\\": 6, "1": 7, "2": 8, "B": 12, "X": 13 };
  const rows = [
    "....................",
    "....................",
    "..................X.",
    "........12#########.",
    "....................",
    ".....H..............",
    "#####H#####12###....",
    ".....H..............",
    ".....H........^^....",
    "####################",
  ];
  const cells = [];
  for (const row of rows) for (const glyph of row) cells.push(G[glyph] ?? 0);

  const game = normalizeGame({
    name: "Demo",
    player: { health: { model: "oneHit" }, abilities: { shoot: false } },
    rules: { lives: 3 },
    levels: [{
      name: "Girders",
      cols: 20, rows: 10, tiles: cells, walls: "solid",
      camera: { mode: "fixed", viewCols: 20, viewRows: 10 },
      spawns: [{ x: 20, y: 120 }],
      actors: [
        { id: "w1", defId: "walker", x: 130, y: 82, dir: -1 },
        { id: "lw", defId: "ledge-walker", x: 190, y: 34, dir: -1 },
        { id: "c1", defId: "coin", x: 100, y: 80, dir: 1 },
        { id: "c2", defId: "coin", x: 160, y: 30, dir: 1 },
        { id: "sp", defId: "spring", x: 246, y: 134, dir: 1 },
        { id: "g", defId: "goal", x: 288, y: 16, dir: 1 },
      ],
    }],
  });

  let stage = createStage(game, { players: 1 });

  // -- canvas, sized to the level, crisp --
  const canvas = document.createElement("canvas");
  const VIEW_WIDE = 320;
  const VIEW_TALL = 160;
  const SCALE = 3;
  canvas.width = VIEW_WIDE * SCALE;
  canvas.height = VIEW_TALL * SCALE;
  canvas.style.width = "100%";
  canvas.style.imageRendering = "pixelated";
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("aria-label", "2DRunNJump demo. Arrows move, Z jumps.");
  host.append(canvas);
  const brush = canvas.getContext("2d");

  // -- keyboard, at the edge, never inside the step --
  const down = new Set();
  const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyZ", "KeyX", "Space"];
  canvas.addEventListener("keydown", (event) => {
    if (KEYS.includes(event.code)) { down.add(event.code); event.preventDefault(); }
  });
  canvas.addEventListener("keyup", (event) => down.delete(event.code));
  canvas.addEventListener("blur", () => down.clear());

  const pad = () => ({
    ...neutralInput(),
    left: down.has("ArrowLeft"),
    right: down.has("ArrowRight"),
    up: down.has("ArrowUp"),
    down: down.has("ArrowDown"),
    jump: down.has("KeyZ") || down.has("Space"),
    run: down.has("KeyX"),
  });

  // -- drawing: the consumer's half, condensed --
  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  // The palette, read once a frame rather than once a tile.
  //
  // `css` is `getComputedStyle`, which resolves style: calling it per tile per
  // frame was two hundred style resolutions a frame to fetch five values that
  // change only when somebody uses the skin picker. `key` is what tells the
  // cached tile layer below that they HAVE changed.
  const readPalette = () => {
    const strong = css("--game-border-strong", "#44506b");
    const primary = css("--game-action-primary", "#42f5ec");
    const warning = css("--game-status-warning", "#c9a227");
    const danger = css("--game-status-danger", "#ff45df");
    const success = css("--game-status-success", "#7bd88f");
    return {
      strong, primary, warning, danger, success,
      sunken: css("--game-surface-sunken", "#07070a"),
      text: css("--game-text-primary", "#f5f7ff"),
      key: `${strong}|${primary}|${warning}|${danger}|${success}`,
    };
  };
  let palette = readPalette();

  const drawTileShape = (ctx, def, px, py, ts) => {
    if (def.shape === "solid" || def.shape === "breakable") {
      ctx.fillStyle = def.shape === "breakable" ? palette.warning : palette.strong;
      ctx.fillRect(px, py, ts, ts);
      ctx.fillStyle = "rgba(255,255,255,.14)";
      ctx.fillRect(px, py, ts, 2);
    } else if (def.shape === "oneWay") {
      ctx.fillStyle = palette.primary;
      ctx.fillRect(px, py, ts, 3);
    } else if (def.shape === "ladder") {
      ctx.strokeStyle = palette.primary;
      ctx.beginPath();
      ctx.moveTo(px + 3, py); ctx.lineTo(px + 3, py + ts);
      ctx.moveTo(px + ts - 3, py); ctx.lineTo(px + ts - 3, py + ts);
      ctx.moveTo(px + 3, py + 5); ctx.lineTo(px + ts - 3, py + 5);
      ctx.moveTo(px + 3, py + 12); ctx.lineTo(px + ts - 3, py + 12);
      ctx.stroke();
    } else if (def.shape === "hazard") {
      ctx.fillStyle = palette.danger;
      ctx.beginPath();
      for (let i = 0; i < 4; i += 1) {
        ctx.moveTo(px + i * 4, py + ts);
        ctx.lineTo(px + i * 4 + 2, py + 6);
        ctx.lineTo(px + i * 4 + 4, py + ts);
      }
      ctx.fill();
    } else if (def.shape === "slope") {
      ctx.fillStyle = palette.strong;
      ctx.beginPath();
      ctx.moveTo(px, py + tileSurfaceAt(def, 0, ts));
      ctx.lineTo(px + ts, py + tileSurfaceAt(def, ts - 1, ts));
      ctx.lineTo(px + ts, py + ts);
      ctx.lineTo(px, py + ts);
      ctx.fill();
    } else if (def.shape === "bounce") {
      ctx.fillStyle = palette.success;
      ctx.fillRect(px, py + ts / 2, ts, ts / 2);
    }
  };

  // The tilemap, painted once and blitted after.
  //
  // Nothing in this level moves, so redrawing two hundred tiles sixty times a
  // second was drawing the same picture 59 times too often — and the ladder,
  // hazard and slope shapes are paths, which are the expensive kind. The layer
  // repaints only when the palette key moves, i.e. when the skin picker is
  // used. See @ccllc/arcade/render for the measurements.
  const tiles = createTileLayer({
    tileSize: stage.field.tileSize,
    cols: stage.field.cols,
    rows: stage.field.rows,
    viewWidth: VIEW_WIDE,
    viewHeight: VIEW_TALL,
    margin: 0,
    // The canvas is drawn through `setTransform(SCALE, ...)`, so a design pixel
    // is SCALE real ones. Cached at design size the tilemap would be rasterised
    // small and magnified back up on every blit -- pixel art turned to mush by
    // the very thing meant to speed it up.
    resolution: SCALE,
    paintTile: (ctx, col, row) => {
      const index = stage.field.tiles[row * stage.field.cols + col];
      if (!index) return;
      const ts = stage.field.tileSize;
      drawTileShape(ctx, stage.field.tileset.tiles[index], col * ts, row * ts, ts);
    },
  });

  const draw = () => {
    const state = stage.state;
    palette = readPalette();
    brush.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    brush.fillStyle = palette.sunken;
    brush.fillRect(0, 0, VIEW_WIDE, VIEW_TALL);

    // The camera is fixed, so the only things that move this are the skin
    // picker and the tilemap changing under it.
    tiles.draw(brush, 0, 0, `${palette.key}|${terrain}`);

    for (const actor of state.actors) {
      if (!actor.alive || !actor.started || actor.hidden) continue;
      brush.fillStyle = actor.kind === "pickup" ? palette.warning
        : actor.defId === "goal" ? palette.success
          : palette.danger;
      brush.fillRect(actor.x, actor.y, actor.w, actor.h);
      if (actor.kind === "enemy" && actor.touchDamage > 0) {
        brush.fillStyle = "#fff";
        brush.fillRect(actor.facing > 0 ? actor.x + actor.w - 5 : actor.x + 1, actor.y + 3, 4, 3);
      }
    }
    for (const player of state.players) {
      if (!player.alive) continue;
      if (player.invuln > 0 && Math.floor(state.elapsed * 20) % 2 === 0) continue;
      brush.fillStyle = palette.primary;
      brush.fillRect(player.x, player.y, player.w, player.h);
      brush.fillStyle = "#fff";
      brush.fillRect(player.facing > 0 ? player.x + player.w - 5 : player.x + 1, player.y + 3, 4, 4);
    }
    brush.fillStyle = palette.text;
    brush.font = "6px ui-monospace, monospace";
    brush.fillText(`COINS ${state.coins}  LIVES ${state.lives}`, 4, 8);
    if (state.outcome) {
      brush.fillStyle = "rgba(0,0,0,.55)";
      brush.fillRect(0, VIEW_TALL / 2 - 14, VIEW_WIDE, 28);
      brush.fillStyle = palette.text;
      brush.font = "10px ui-monospace, monospace";
      const line = state.outcome.result === "cleared" ? "CLEAR — click to go again" : "DOWN — click to retry";
      brush.fillText(line, VIEW_WIDE / 2 - brush.measureText(line).width / 2, VIEW_TALL / 2 + 3);
    } else if (document.activeElement !== canvas) {
      brush.fillStyle = "rgba(0,0,0,.45)";
      brush.fillRect(0, VIEW_TALL / 2 - 14, VIEW_WIDE, 28);
      brush.fillStyle = palette.text;
      brush.font = "10px ui-monospace, monospace";
      const line = "click to play — arrows move, Z jumps";
      brush.fillText(line, VIEW_WIDE / 2 - brush.measureText(line).width / 2, VIEW_TALL / 2 + 3);
    }
  };

  // Bumped whenever the tilemap itself changes, which is the other half of the
  // cache key: a broken tile or a fresh stage has to repaint, and neither
  // moves the camera or the palette.
  let terrain = 0;

  canvas.addEventListener("pointerdown", () => {
    canvas.focus();
    if (stage.state.outcome) {
      stage = createStage(game, { players: 1 });
      terrain += 1;
    }
  });

  // A plain fixed-step accumulator; core/loop exists, but one import keeps
  // the build's repoint list at a single entry per demo.
  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= 1 / 60) {
      if (document.activeElement === canvas && !stage.state.outcome) {
        stage.step(1 / 60, [pad()]);
        for (const event of stage.drainEvents()) {
          if (event.type === "tile-break") terrain += 1;
        }
      }
      carry -= 1 / 60;
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("runnjump demo could not start:", error);
}
