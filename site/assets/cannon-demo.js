/*
 * The cannon siege demo: a complete round over the real genre package.
 *
 * Everything simulated here is packages/arcade/cannon — the import below is
 * the same module a game installs, which is the point of the page: the demo
 * cannot drift from the library because it IS the library. This file owns
 * only the three things every consumer owns: turning the pointer into a
 * quantized aim stick, drawing bodies, and answering drained events.
 *
 * That import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvas stays visible, the same stance as skins.js.
 */

const ARCADE_CANNON = "../../packages/arcade/cannon/index.js";
const ARCADE_CORE = "../../packages/arcade/core/index.js";

const host = document.getElementById("cannon-demo");

try {
  const { createSiege, emptyCannonLevel, makeCannonBlock, neutralCannonInput } = await import(ARCADE_CANNON);
  const { stickFromPointer } = await import(ARCADE_CORE);

  // -- the level is data: the same document a construction set would save --
  const buildLevel = () => {
    const level = emptyCannonLevel("First Keep");
    for (const cannon of level.cannons) cannon.shots = 8;
    level.blocks = [
      makeCannonBlock("stone", 520, 302, { width: 44 }),
      makeCannonBlock("stone", 566, 302, { width: 44 }),
      makeCannonBlock("wood", 520, 266),
      makeCannonBlock("wood", 566, 266),
      makeCannonBlock("glass", 543, 230, { target: true }),
      makeCannonBlock("wood", 543, 194),
      makeCannonBlock("glass", 630, 304, { target: true, shape: "circle", radius: 16 }),
      makeCannonBlock("tnt", 468, 302),
    ];
    return level;
  };

  let siege = createSiege(buildLevel());

  const WIDE = 720;
  const TALL = 360;
  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = TALL;
  canvas.style.width = "100%";
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute("aria-label", "Cannon siege demo. Aim with the pointer, click to fire, R restarts.");
  host.append(canvas);
  const brush = canvas.getContext("2d");

  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  // Material hues are identity, not skin: a page theme should not turn stone
  // into wood. The chrome around them reads the skin like every other page.
  const STYLES = new Map([
    ["wood", { fill: "#8a5a33", line: "#c98d55" }],
    ["stone", { fill: "#5d6b7c", line: "#93a4b8" }],
    ["glass", { fill: "#3f8fa8", line: "#9fe0f2" }],
    ["metal", { fill: "#39414e", line: "#6b7686" }],
    ["tnt", { fill: "#d95d45", line: "#ffb4a4" }],
  ]);
  const FALLBACK_STYLE = { fill: "#3f6288", line: "#7ea1c9" };

  // -- the pointer, at the edge, never inside the step --
  // The stick's angle points the barrel; its magnitude — pointer distance
  // over range — is the charge. Quantized by core/stick before it enters
  // the simulation, which is the genre's one input rule.
  let aim = { x: 0, y: 0 };
  let wantFire = false;
  const toWorld = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (WIDE / rect.width),
      y: (event.clientY - rect.top) * (TALL / rect.height),
    };
  };
  canvas.addEventListener("pointermove", (event) => {
    const gun = siege.level.cannons[0];
    const point = toWorld(event);
    aim = stickFromPointer(gun.x, gun.y, point.x, point.y, { range: 240 });
  });
  canvas.addEventListener("pointerleave", () => { aim = { x: 0, y: 0 }; });
  canvas.addEventListener("pointerdown", (event) => {
    canvas.focus({ preventScroll: true });
    if (siege.state.outcome) {
      siege = createSiege(buildLevel());
      flashes.length = 0;
      return;
    }
    const gun = siege.level.cannons[0];
    const point = toWorld(event);
    aim = stickFromPointer(gun.x, gun.y, point.x, point.y, { range: 240 });
    wantFire = true;
  });
  canvas.addEventListener("keydown", (event) => {
    if (event.code === "KeyR") {
      siege = createSiege(buildLevel());
      flashes.length = 0;
      event.preventDefault();
    }
  });

  const flashes = [];

  const draw = () => {
    const palette = {
      sunken: css("--game-surface-sunken", "#07070a"),
      text: css("--game-text-primary", "#f5f7ff"),
      primary: css("--game-action-primary", "#42f5ec"),
      warning: css("--game-status-warning", "#c9a227"),
      ground: css("--game-border-strong", "#294664"),
    };
    brush.fillStyle = palette.sunken;
    brush.fillRect(0, 0, WIDE, TALL);
    brush.fillStyle = palette.ground;
    brush.fillRect(0, 320, WIDE, 40);

    for (const body of siege.physics.bodies) {
      if (body.static) continue;
      const info = siege.blockInfo(body.id);
      brush.save();
      brush.translate(body.x, body.y);
      brush.rotate(body.angle);
      if (!info && body.shape === "circle") {
        brush.fillStyle = palette.primary;
        brush.beginPath();
        brush.arc(0, 0, body.radius ?? 9, 0, Math.PI * 2);
        brush.fill();
        brush.restore();
        continue;
      }
      const style = (info && STYLES.get(info.material)) ?? FALLBACK_STYLE;
      const bruise = 1 - siege.blockHealth(body.id);
      if (body.shape === "circle") {
        const radius = body.radius ?? 16;
        brush.fillStyle = style.fill;
        brush.beginPath(); brush.arc(0, 0, radius, 0, Math.PI * 2); brush.fill();
        if (bruise > 0) {
          brush.fillStyle = `rgba(0,0,0,${(bruise * 0.45).toFixed(3)})`;
          brush.beginPath(); brush.arc(0, 0, radius, 0, Math.PI * 2); brush.fill();
        }
        brush.strokeStyle = info && info.target ? palette.warning : style.line;
        brush.lineWidth = info && info.target ? 3 : 2;
        brush.beginPath(); brush.arc(0, 0, radius - 1, 0, Math.PI * 2); brush.stroke();
      } else {
        const w = body.width ?? 36;
        const h = body.height ?? 36;
        brush.fillStyle = style.fill;
        brush.fillRect(-w / 2, -h / 2, w, h);
        if (bruise > 0) {
          brush.fillStyle = `rgba(0,0,0,${(bruise * 0.45).toFixed(3)})`;
          brush.fillRect(-w / 2, -h / 2, w, h);
        }
        brush.strokeStyle = info && info.target ? palette.warning : style.line;
        brush.lineWidth = info && info.target ? 3 : 2;
        brush.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
        if (info && info.material === "tnt") {
          brush.fillStyle = "#ffe28a";
          brush.fillRect(-2, -h / 2 - 4, 4, 4);
        }
      }
      brush.restore();
    }

    const gun = siege.level.cannons[0];
    const seat = siege.state.players[0];
    brush.save();
    brush.translate(gun.x, gun.y);
    brush.fillStyle = "#1d3a55";
    brush.beginPath(); brush.arc(0, 0, 16, 0, Math.PI * 2); brush.fill();
    brush.rotate(seat.angle);
    brush.fillStyle = "#b9c8dd";
    brush.fillRect(0, -5, gun.barrel, 10);
    brush.restore();
    brush.fillStyle = "#12253c";
    brush.fillRect(gun.x - 20, gun.y + 18, 40, 5);
    brush.fillStyle = palette.primary;
    brush.fillRect(gun.x - 20, gun.y + 18, 40 * seat.power, 5);

    for (const flash of flashes) {
      const spread = flash.age / 0.45;
      brush.strokeStyle = `rgba(255, 226, 138, ${(1 - spread).toFixed(3)})`;
      brush.lineWidth = 4 - spread * 3;
      brush.beginPath();
      brush.arc(flash.x, flash.y, 16 + spread * flash.radius, 0, Math.PI * 2);
      brush.stroke();
    }

    brush.fillStyle = palette.text;
    brush.font = "12px ui-monospace, monospace";
    brush.fillText(
      `SHOTS ${seat.shotsLeft}   SCORE ${seat.score}   TARGETS ${siege.state.targetsLeft}`,
      10, 18,
    );
    const prompt = siege.state.outcome === "won" ? "THE KEEP HAS FALLEN — click to besiege it again"
      : siege.state.outcome === "lost" ? "OUT OF SHELLS — click to try again"
        : document.activeElement !== canvas ? "click to play — aim with the pointer, click to fire, R restarts"
          : "";
    if (prompt) {
      brush.fillStyle = "rgba(0,0,0,.55)";
      brush.fillRect(0, TALL / 2 - 16, WIDE, 32);
      brush.fillStyle = palette.text;
      brush.font = "13px ui-monospace, monospace";
      brush.fillText(prompt, WIDE / 2 - brush.measureText(prompt).width / 2, TALL / 2 + 4);
    }
  };

  // A plain fixed-step accumulator; core is already imported for the stick,
  // but the loop stays local so the sim only runs while the page can see it.
  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= 1 / 120) {
      if (document.activeElement === canvas) {
        const pad = neutralCannonInput();
        pad.aim = aim;
        pad.fire = wantFire;
        wantFire = false;
        siege.step(1 / 120, [pad]);
        for (const event of siege.drainEvents()) {
          if (event.type === "detonated") flashes.push({ x: event.x, y: event.y, radius: event.radius, age: 0 });
        }
        for (const flash of flashes) flash.age += 1 / 120;
        while (flashes.length && flashes[0].age >= 0.45) flashes.shift();
      }
      carry -= 1 / 120;
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("cannon demo could not start:", error);
}
