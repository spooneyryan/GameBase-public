/*
 * The racing demo: two games over the real genre package.
 *
 * Everything simulated here is packages/arcade/racing — the import below is
 * the same module a game installs, which is the point of the page: the demo
 * cannot drift from the library because it IS the library. This file owns
 * input, drawing and answering drained events; the module owns everything
 * else, including the three computer cars, which it drives itself.
 *
 * The two games are the package's own shipped samples, and nothing here
 * switches on which one is running except the palette: they are documents,
 * `createRace` normalizes whichever it is handed, and one loop draws both.
 *
 * The three-quarter view is worth a look. It is the same state as the
 * overhead one — the simulation is flat, with a height channel for jumps —
 * projected through a different function below. RC Pro-Am's look is a
 * rendering decision, not an engine.
 *
 * The road this file draws is read straight off `race.route`: the SAME
 * samples the solver asks what a wheel is standing on. There is no second
 * copy of the track, so the road you can see and the road you can drive on
 * cannot disagree.
 *
 * That import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvas stays visible, the same stance as skins.js.
 */

const ARCADE_RACING = "../../packages/arcade/racing/index.js";
const ARCADE_CORE = "../../packages/arcade/core/index.js";

const host = document.getElementById("racing-demo");
const picker = document.getElementById("racing-picker");
const status = document.getElementById("racing-status");

try {
  const R = await import(ARCADE_RACING);
  const { stickFromKeys } = await import(ARCADE_CORE);

  const WIDE = 720;
  const TALL = 405;
  const STEP = 1 / 60;

  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = TALL;
  canvas.style.width = "100%";
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute(
    "aria-label",
    "Racing demo. Arrow keys drive: up accelerates, down brakes, left and right steer. Z fires, X drops a bomb, Space is the handbrake.",
  );
  host.append(canvas);
  const brush = canvas.getContext("2d");

  // -- what is being played -------------------------------------------
  const samples = R.racingSamples();
  const choice = { track: 0, duel: false, iso: true };
  let race = null;
  let note = "";
  let banner = { text: "", until: 0 };

  const flash = (text, seconds = 1.2) => {
    banner = { text, until: performance.now() + seconds * 1000 };
  };

  function start() {
    const sample = samples[choice.track];
    race = R.createRace(sample.build(), choice.duel
      ? { players: 2, cpu: 0, rules: { mode: "elimination", target: 3 } }
      : { players: 1 });
    note = choice.duel
      ? "Head-to-head: first to three. Fall out of the picture and the round is theirs."
      : sample.flavour === "circuit"
        ? "Finish in the top three. Pick up missiles and bombs on the way round."
        : "Finish in the top two. Mind the edge of the table.";
    down.clear();
    refreshButtons();
    canvas.focus({ preventScroll: true });
  }

  // -- the controls under the canvas ----------------------------------
  const buttons = [];
  const addButton = (label, onClick) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = label;
    button.addEventListener("click", onClick);
    picker?.append(button);
    buttons.push(button);
    return button;
  };
  const trackButtons = samples.map((sample, at) => addButton(sample.label, () => {
    choice.track = at;
    choice.iso = sample.flavour === "circuit";
    start();
  }));
  const duelButton = addButton("Two players", () => {
    choice.duel = !choice.duel;
    start();
  });
  const viewButton = addButton("Three-quarter view", () => {
    choice.iso = !choice.iso;
    refreshButtons();
    canvas.focus({ preventScroll: true });
  });
  function refreshButtons() {
    trackButtons.forEach((button, at) => {
      button.disabled = at === choice.track;
      button.setAttribute("aria-pressed", at === choice.track ? "true" : "false");
    });
    duelButton.setAttribute("aria-pressed", choice.duel ? "true" : "false");
    duelButton.textContent = choice.duel ? "Two players: on" : "Two players";
    viewButton.setAttribute("aria-pressed", choice.iso ? "true" : "false");
    viewButton.textContent = choice.iso ? "View: three-quarter" : "View: overhead";
  }

  // -- keyboard, at the edge, never inside the step --------------------
  const down = new Set();
  const KEYS = new Set([
    "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyW", "KeyA", "KeyS", "KeyD",
    "KeyZ", "KeyX", "Space", "KeyQ", "KeyE", "Comma", "Period", "ShiftLeft", "ShiftRight", "KeyR",
  ]);
  canvas.addEventListener("keydown", (event) => {
    if (!KEYS.has(event.code)) return;
    event.preventDefault();
    if (event.code === "KeyR") {
      start();
      return;
    }
    down.add(event.code);
  });
  canvas.addEventListener("keyup", (event) => down.delete(event.code));
  canvas.addEventListener("blur", () => down.clear());
  canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

  // One player: arrows or WASD. Two: WASD with Q and E against the arrows
  // with comma and full stop. Through core/stick rather than straight off
  // the keys, because the replay recorder quantizes analogue channels and a
  // game that skipped this would replay to a different race.
  const LAYOUTS = {
    solo: { up: ["ArrowUp", "KeyW"], downKey: ["ArrowDown", "KeyS"], left: ["ArrowLeft", "KeyA"], right: ["ArrowRight", "KeyD"], fire: ["KeyZ"], drop: ["KeyX"], handbrake: ["Space", "ShiftLeft", "ShiftRight"] },
    left: { up: ["KeyW"], downKey: ["KeyS"], left: ["KeyA"], right: ["KeyD"], fire: ["KeyQ"], drop: ["KeyE"], handbrake: ["ShiftLeft"] },
    right: { up: ["ArrowUp"], downKey: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"], fire: ["Comma"], drop: ["Period"], handbrake: ["ShiftRight"] },
  };
  const held = (codes) => codes.some((code) => down.has(code));
  const pad = (layout) => {
    const frame = R.neutralRacingInput();
    frame.drive = stickFromKeys(held(layout.downKey), held(layout.up), false, false);
    frame.steer = stickFromKeys(held(layout.left), held(layout.right), false, false);
    frame.fire = held(layout.fire);
    frame.drop = held(layout.drop);
    frame.handbrake = held(layout.handbrake);
    return frame;
  };
  const inputs = () => (choice.duel ? [pad(LAYOUTS.left), pad(LAYOUTS.right)] : [pad(LAYOUTS.solo)]);

  // -- colours -----------------------------------------------------------
  // Surfaces are identity rather than theme — ice should not stop reading as
  // ice when somebody changes the skin — and each game names its own: the
  // stadium's sand is the table's jam. The chrome round the canvas reads the
  // site palette like every other page here.
  const PALETTES = {
    circuit: {
      beyond: "#233520", [R.RACING_TARMAC]: "#4b4f5c", [R.RACING_GRASS]: "#3d6e37", [R.RACING_DIRT]: "#8a6440",
      [R.RACING_ICE]: "#cfefff", [R.RACING_OIL]: "#111116", [R.RACING_WATER]: "#3a70c4", [R.RACING_SAND]: "#c9a76a",
      [R.RACING_BOOST]: "#58d27a", [R.RACING_RAMP]: "#e9b949", [R.RACING_HOLE]: "#060608",
      wall: "#c8423a", wallTop: "#f06a5f", kerb: "#e9e9e9",
    },
    tabletop: {
      beyond: "#07070a", [R.RACING_TARMAC]: "#e2d2ad", [R.RACING_GRASS]: "#3d6e37", [R.RACING_DIRT]: "#a8764a",
      [R.RACING_ICE]: "#f5fbff", [R.RACING_OIL]: "#111116", [R.RACING_WATER]: "#3a70c4", [R.RACING_SAND]: "#8e2230",
      [R.RACING_BOOST]: "#58d27a", [R.RACING_RAMP]: "#c9c3b5", [R.RACING_HOLE]: "#07070a",
      wall: "#6b4a2e", wallTop: "#8b6a4e", kerb: "#fff6de",
    },
  };
  const CAR_COLOURS = ["#ff5a4f", "#4fa3ff", "#ffd23f", "#b388ff", "#7ee081", "#ff9f43", "#f78fb3", "#9ad1d4"];
  const PROP_COLOURS = { bowl: "#f3efe6", glass: "#bfe3f5", grape: "#6b2f8a", cereal: "#e8b75a" };
  const PICKUP_COLOURS = { missile: "#ff7a61", bomb: "#222", turbo: "#58d27a", bonus: "#ffd23f", upgrade: "#9ad1ff" };

  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  // -- the projection ---------------------------------------------------
  // World to screen, about the camera. Overhead is a scale. Three-quarter
  // turns the world forty-five degrees and squashes it, and height lifts
  // things up the screen — which is all RC Pro-Am's look amounts to.
  const view = { cx: 0, cy: 0, zoom: 1, iso: false };
  const project = (x, y, z = 0) => {
    const dx = x - view.cx;
    const dy = y - view.cy;
    if (!view.iso) return [WIDE / 2 + dx * view.zoom, TALL / 2 + dy * view.zoom - z * view.zoom * 0.35];
    return [
      WIDE / 2 + (dx - dy) * 0.7071 * view.zoom,
      TALL / 2 + (dx + dy) * 0.7071 * 0.56 * view.zoom - z * view.zoom * 0.9,
    ];
  };
  const polygon = (points, fill) => {
    brush.beginPath();
    points.forEach(([x, y], at) => (at === 0 ? brush.moveTo(x, y) : brush.lineTo(x, y)));
    brush.closePath();
    brush.fillStyle = fill;
    brush.fill();
  };
  // The on-screen footprint of a world disc, for circular things.
  const ellipse = (x, y, z, radius, fill) => {
    const [sx, sy] = project(x, y, z);
    brush.beginPath();
    const r = radius * view.zoom;
    brush.ellipse(sx, sy, r, view.iso ? r * 0.56 : r, 0, 0, Math.PI * 2);
    brush.fillStyle = fill;
    brush.fill();
  };

  // -- drawing ----------------------------------------------------------
  function drawRoute(palette) {
    const route = race.route;
    const { roadLeft, roadRight, outerLeft, outerRight } = route.edges;
    const margin = 260 / view.zoom;
    const near = (i) => Math.abs(route.xs[i] - view.cx) < WIDE / view.zoom + margin &&
      Math.abs(route.ys[i] - view.cy) < WIDE / view.zoom + margin;
    const quad = (edgeA, edgeB, i, j) => [
      project(edgeA[i * 2], edgeA[i * 2 + 1]), project(edgeA[j * 2], edgeA[j * 2 + 1]),
      project(edgeB[j * 2], edgeB[j * 2 + 1]), project(edgeB[i * 2], edgeB[i * 2 + 1]),
    ];
    // Verges, then the road over them, then the kerb lines, so a surface
    // change shows exactly where the route says it does. Each colour is one
    // path filled once: filled quad by quad, every seam between two of them
    // is antialiased on its own and the road comes out pinstriped.
    const fillStrip = (edgeA, edgeB, colourOf) => {
      const paths = new Map();
      for (let i = 0; i < route.count; i += 1) {
        if (!near(i)) continue;
        const j = (i + 1) % route.count;
        const colour = colourOf(i);
        if (!paths.has(colour)) paths.set(colour, new Path2D());
        const path = paths.get(colour);
        quad(edgeA, edgeB, i, j).forEach(([x, y], at) => (at === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
        path.closePath();
      }
      for (const [colour, path] of paths) {
        brush.fillStyle = colour;
        brush.fill(path, "nonzero");
      }
    };
    fillStrip(outerLeft, outerRight, () => palette[route.offroad] ?? palette[R.RACING_GRASS]);
    fillStrip(roadLeft, roadRight, (i) => palette[route.surface[i]] ?? palette[R.RACING_TARMAC]);
    brush.lineWidth = Math.max(1, view.zoom);
    brush.strokeStyle = palette.kerb;
    for (const edge of [roadLeft, roadRight]) {
      brush.beginPath();
      let open = false;
      for (let i = 0; i <= route.count; i += 1) {
        const at = i % route.count;
        if (!near(at)) {
          open = false;
          continue;
        }
        const [x, y] = project(edge[at * 2], edge[at * 2 + 1]);
        if (open) brush.lineTo(x, y);
        else brush.moveTo(x, y);
        open = true;
      }
      brush.stroke();
    }
    // The start line, chequered.
    const start = R.racingPointAt(route, 0, 0);
    const cells = 8;
    for (let k = 0; k < cells; k += 1) {
      const a = -start.half + (k * 2 * start.half) / cells;
      const b = a + (2 * start.half) / cells;
      for (let row = 0; row < 2; row += 1) {
        const f0 = row * 5;
        const f1 = f0 + 5;
        const corner = (along, across) => project(
          start.x + start.tx * along - start.ty * across,
          start.y + start.ty * along + start.tx * across,
        );
        polygon([corner(f0, a), corner(f1, a), corner(f1, b), corner(f0, b)], (k + row) % 2 ? "#111" : "#f4f4f4");
      }
    }
  }

  // A wall is drawn as a rail at the inner face of its band. The band is as
  // thick as it is for the solver's sake — nothing can cross half of it in
  // a substep — and drawing all of it read as a red motorway beside the
  // road. A drop is drawn whole, because all of it is somewhere to fall.
  function drawWalls(palette) {
    const route = race.route;
    const tall = 9;
    const rail = Math.min(route.band, 9);
    for (let i = 0; i < route.count; i += 1) {
      const j = (i + 1) % route.count;
      if (Math.abs(route.xs[i] - view.cx) > WIDE / view.zoom + 200 || Math.abs(route.ys[i] - view.cy) > WIDE / view.zoom + 200) continue;
      for (const side of [-1, 1]) {
        const code = side < 0 ? route.edgeLeft[i] : route.edgeRight[i];
        if (code === R.RACING_EDGE_OPEN) continue;
        const reach = (k) => route.half[k] + route.verge[k];
        const at = (k, extra) => [
          route.xs[k] - route.tys[k] * side * (reach(k) + extra),
          route.ys[k] + route.txs[k] * side * (reach(k) + extra),
        ];
        const [ax, ay] = at(i, 0);
        const [bx, by] = at(j, 0);
        if (code === R.RACING_EDGE_DROP) {
          const [ex, ey] = at(j, route.band);
          const [fx, fy] = at(i, route.band);
          polygon([project(ax, ay), project(bx, by), project(ex, ey), project(fx, fy)], palette[R.RACING_HOLE]);
          continue;
        }
        const [cx, cy] = at(j, rail);
        const [dx, dy] = at(i, rail);
        // A wall: its footprint, then its face, then its top.
        polygon([project(ax, ay), project(bx, by), project(cx, cy), project(dx, dy)], palette.wall);
        polygon([project(ax, ay, 0), project(bx, by, 0), project(bx, by, tall), project(ax, ay, tall)], palette.wall);
        polygon([project(ax, ay, tall), project(bx, by, tall), project(cx, cy, tall), project(dx, dy, tall)], palette.wallTop);
      }
    }
  }

  function drawPatches(palette) {
    const route = race.route;
    route.patches.forEach((patch) => {
      const fill = palette[patch.surface] ?? "#f0f";
      if (patch.circle) {
        ellipse(patch.x, patch.y, 0, patch.radius, fill);
        return;
      }
      const ux = patch.dirX;
      const uy = patch.dirY;
      const corner = (along, across) => project(
        patch.x + ux * along - uy * across,
        patch.y + uy * along + ux * across,
      );
      const L = patch.halfLength;
      const W = patch.halfWidth;
      polygon([corner(-L, -W), corner(L, -W), corner(L, W), corner(-L, W)], fill);
      // Chevrons on a zipper and stripes on a ramp, pointing the way they act.
      if (patch.surface === R.RACING_BOOST || patch.surface === R.RACING_RAMP) {
        brush.strokeStyle = patch.surface === R.RACING_BOOST ? "#eafff0" : "#6b5316";
        brush.lineWidth = Math.max(1, 2 * view.zoom);
        for (let k = -2; k <= 2; k += 1) {
          const along = (k * L) / 2.5;
          brush.beginPath();
          const [x0, y0] = corner(along - 5, -W * 0.7);
          const [x1, y1] = corner(along + 5, 0);
          const [x2, y2] = corner(along - 5, W * 0.7);
          brush.moveTo(x0, y0);
          brush.lineTo(x1, y1);
          brush.lineTo(x2, y2);
          brush.stroke();
        }
      }
    });
  }

  // Everything that stands up, sorted back to front so nearer things cover
  // farther ones in the three-quarter view.
  function drawThings() {
    const state = race.state;
    const things = [];
    state.props.forEach((prop, at) => {
      if (!prop.alive) return;
      const def = race.track.props[at];
      things.push({ depth: prop.x + prop.y, draw: () => {
        ellipse(prop.x + 3, prop.y + 3, 0, def.radius, "rgba(0,0,0,.28)");
        ellipse(prop.x, prop.y, Math.min(def.tall, 30) * 0.5, def.radius, PROP_COLOURS[def.kind] ?? "#9aa");
      } });
    });
    state.pickups.forEach((pickup, at) => {
      if (!pickup.active) return;
      const spot = race.route.pickups[at];
      const def = race.track.pickups[at];
      things.push({ depth: spot.x + spot.y, draw: () => {
        const bob = 4 + Math.sin(performance.now() / 200 + at) * 2;
        const [sx, sy] = project(spot.x, spot.y, bob);
        const r = 7 * view.zoom;
        polygon([[sx, sy - r], [sx + r, sy], [sx, sy + r], [sx - r, sy]], PICKUP_COLOURS[def.kind] ?? "#fff");
        const label = def.label || { missile: "M", bomb: "B", turbo: "T", bonus: "$", upgrade: "U" }[def.kind];
        brush.fillStyle = def.kind === "bomb" ? "#fff" : "#111";
        brush.font = `bold ${Math.round(8 * view.zoom)}px ui-monospace, monospace`;
        const text = label.slice(0, 1);
        brush.fillText(text, sx - brush.measureText(text).width / 2, sy + 3 * view.zoom);
      } });
    });
    for (const mine of state.mines) {
      things.push({ depth: mine.x + mine.y, draw: () => {
        ellipse(mine.x, mine.y, 0, 7, "#1a1a1a");
        ellipse(mine.x, mine.y, 1, 3, mine.arm > 0 ? "#888" : "#ff3b30");
      } });
    }
    for (const shot of state.shots) {
      things.push({ depth: shot.x + shot.y, draw: () => ellipse(shot.x, shot.y, 6, 4, "#fff3b0") });
    }
    state.cars.forEach((car) => {
      if (car.out) return;
      things.push({ depth: car.x + car.y, draw: () => drawCar(car) });
    });
    things.sort((a, b) => a.depth - b.depth);
    for (const thing of things) thing.draw();
  }

  function drawCar(car) {
    const corners = race.corners(car);
    const colour = CAR_COLOURS[car.index % CAR_COLOURS.length];
    const falling = car.falling > 0;
    // A fall shrinks the car into the hole; a ghost after a respawn blinks.
    const shrink = falling ? car.falling / race.track.feel.fallTicks : 1;
    if (!falling && car.grace > 0 && Math.floor(performance.now() / 90) % 2 === 0) return;
    const scaled = corners.map((corner) => ({
      x: car.x + (corner.x - car.x) * shrink,
      y: car.y + (corner.y - car.y) * shrink,
    }));
    const lift = car.z;
    // The shadow stays on the ground; the body rises with the jump.
    polygon(scaled.map((corner) => project(corner.x + 2, corner.y + 2, 0)), "rgba(0,0,0,.35)");
    polygon(scaled.map((corner) => project(corner.x, corner.y, lift)), shade(colour, -0.35));
    polygon(scaled.map((corner) => project(corner.x, corner.y, lift + 5)), colour);
    // The windscreen, so the nose reads at a glance.
    const nose = [scaled[0], scaled[1]].map((corner) => ({
      x: car.x + (corner.x - car.x) * 0.55,
      y: car.y + (corner.y - car.y) * 0.55,
    }));
    polygon([nose[0], nose[1], scaled[1], scaled[0]].map((corner) => project(corner.x, corner.y, lift + 5.2)), "rgba(20,24,34,.75)");
    if (car.spinTicks > 0) ellipse(car.x, car.y, lift + 14, 5, "#fff3b0");
  }

  function shade(hex, amount) {
    const value = parseInt(hex.slice(1), 16);
    const channel = (shift) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * (1 + amount))));
    return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
  }

  // The whole lap, small, with every car on it.
  let mini = null;
  function drawMinimap() {
    const route = race.route;
    if (!mini || mini.route !== route) {
      const box = 120;
      const scale = box / Math.max(route.maxX - route.minX, route.maxY - route.minY);
      mini = { route, scale, x0: route.minX, y0: route.minY, w: (route.maxX - route.minX) * scale, h: (route.maxY - route.minY) * scale };
    }
    const left = WIDE - mini.w - 14;
    const top = 12;
    brush.fillStyle = "rgba(0,0,0,.45)";
    brush.fillRect(left - 6, top - 6, mini.w + 12, mini.h + 12);
    brush.strokeStyle = "rgba(255,255,255,.75)";
    brush.lineWidth = 2;
    brush.beginPath();
    for (let i = 0; i <= route.count; i += 2) {
      const at = i % route.count;
      const x = left + (route.xs[at] - mini.x0) * mini.scale;
      const y = top + (route.ys[at] - mini.y0) * mini.scale;
      if (i === 0) brush.moveTo(x, y);
      else brush.lineTo(x, y);
    }
    brush.closePath();
    brush.stroke();
    for (const car of race.state.cars) {
      if (car.out) continue;
      brush.fillStyle = CAR_COLOURS[car.index % CAR_COLOURS.length];
      brush.beginPath();
      brush.arc(left + (car.x - mini.x0) * mini.scale, top + (car.y - mini.y0) * mini.scale, car.seat >= 0 ? 3.5 : 2.5, 0, Math.PI * 2);
      brush.fill();
    }
  }

  const ordinal = (n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");

  function drawHud(text) {
    const state = race.state;
    brush.font = "14px ui-monospace, monospace";
    const lines = [];
    if (choice.duel) {
      const dots = (car) => "●".repeat(car.points) + "○".repeat(Math.max(0, race.rules.target - car.points));
      lines.push(`P1 ${dots(state.cars[0])}   P2 ${dots(state.cars[1])}   ROUND ${state.round}`);
    } else {
      const car = state.cars[0];
      const laps = race.rules.laps;
      lines.push(`LAP ${Math.min(laps, car.lap + 1)}/${laps}   ${ordinal(car.position)} of ${state.cars.length}   ${Math.max(0, state.time - state.raceStart).toFixed(1)}s`);
      if (race.rules.weapons) lines.push(`MISSILES ${car.ammo.missile}   BOMBS ${car.ammo.bomb}   SCORE ${car.score}`);
      if (car.bestLap > 0) lines.push(`BEST LAP ${car.bestLap.toFixed(2)}s`);
    }
    lines.forEach((line, at) => {
      brush.fillStyle = "rgba(0,0,0,.5)";
      brush.fillRect(8, 8 + at * 20, brush.measureText(line).width + 12, 19);
      brush.fillStyle = text;
      brush.fillText(line, 14, 22 + at * 20);
    });
  }

  function drawBanner(text) {
    const state = race.state;
    let message = "";
    if (state.phase === "countdown" && state.countdown > 0) message = String(Math.ceil(state.countdown));
    else if (performance.now() < banner.until) message = banner.text;
    if (state.outcome !== "playing") {
      const won = state.outcome === "won";
      message = choice.duel
        ? `PLAYER ${state.winner + 1} WINS — R to go again`
        : won ? `${ordinal(state.cars[0].position)} — QUALIFIED! R to race again` : `${ordinal(state.cars[0].position)} — not this time. R to retry`;
    } else if (document.activeElement !== canvas) {
      message = "click to play — arrows drive";
    }
    if (!message) return;
    brush.font = message.length < 4 ? "bold 64px ui-monospace, monospace" : "bold 20px ui-monospace, monospace";
    const width = brush.measureText(message).width;
    brush.fillStyle = "rgba(0,0,0,.55)";
    brush.fillRect(WIDE / 2 - width / 2 - 18, TALL / 2 - 46, width + 36, message.length < 4 ? 84 : 40);
    brush.fillStyle = text;
    brush.fillText(message, WIDE / 2 - width / 2, TALL / 2 + (message.length < 4 ? 22 : -18));
  }

  function draw() {
    const palette = PALETTES[race.flavour];
    const text = css("--game-text-primary", "#f5f7ff");
    view.iso = choice.iso;
    view.zoom = WIDE / race.rules.view.w;
    // The camera is the simulation's own, which is not a nicety in the
    // head-to-head: what it can see is who is still in the round, so the
    // picture has to be exactly its rectangle.
    view.cx = race.state.camera.x;
    view.cy = race.state.camera.y;

    brush.fillStyle = palette.beyond;
    brush.fillRect(0, 0, WIDE, TALL);
    // The table, when there is one: the world's edge is a drop.
    const bounds = race.route.bounds;
    if (bounds.beyond === "drop") {
      polygon([
        project(bounds.x0, bounds.y0), project(bounds.x1, bounds.y0),
        project(bounds.x1, bounds.y1), project(bounds.x0, bounds.y1),
      ], palette[race.route.offroad]);
    } else {
      brush.fillStyle = palette[race.route.offroad] ?? palette.beyond;
      brush.fillRect(0, 0, WIDE, TALL);
    }
    drawRoute(palette);
    drawPatches(palette);
    drawWalls(palette);
    drawThings();
    drawMinimap();
    drawHud(text);
    drawBanner(text);

    if (status) {
      const car = race.state.cars[0];
      status.textContent = `${samples[choice.track].label} · ${note} · ${Math.round(race.speedOf(car))} px/s`;
    }
  }

  // -- what the drained events mean to a player -------------------------
  function answer(event) {
    const mine = event.seat === 0 || (choice.duel && event.seat >= 0);
    const who = choice.duel ? `P${event.seat + 1} ` : "";
    if (event.type === "go") flash("GO!", 0.8);
    else if (event.type === "lap" && mine && event.lap < race.rules.laps) flash(`${who}LAP ${event.lap + 1} — ${event.time.toFixed(2)}s`, 1.5);
    else if (event.type === "hit" && mine) flash(`${who}HIT BY A ${event.weapon.toUpperCase()}`);
    else if (event.type === "spin" && event.reason === "oil" && mine) flash(`${who}OIL!`, 0.8);
    else if (event.type === "fall" && mine) flash(event.reason === "leash" ? `${who}OFF THE TRACK` : `${who}OVER THE EDGE`, 1);
    else if (event.type === "wrongWay" && mine) flash(`${who}WRONG WAY`, 1.2);
    else if (event.type === "pickup" && mine) flash(`${who}${event.kind.toUpperCase()}`, 0.7);
    else if (event.type === "eliminated") flash(`P${event.seat + 1} IS OUT OF THE PICTURE`, 1.2);
    else if (event.type === "point") flash(`POINT TO P${event.seat + 1}`, 1.4);
  }

  // A plain fixed-step accumulator. The race only runs while the canvas has
  // focus, so the page costs nothing until somebody plays.
  start();
  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= STEP) {
      if (document.activeElement === canvas) {
        race.step(STEP, inputs());
        for (const event of race.drainEvents()) answer(event);
      }
      carry -= STEP;
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("racing demo could not start:", error);
}
