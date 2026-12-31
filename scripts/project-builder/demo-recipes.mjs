// Focused demo recipes. Each generated page owns a public package import, a
// visible result, and the guide sections needed to carry the code into a game.

const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;");

/**
 * Every arcade subpath a plain-ESM page may import bare, in one list. The
 * root page and every demo page render their import maps from it — it was
 * two hand-kept copies until the cannon module's entry was added to one and
 * not the other: the demo page's bare `@ccllc/arcade/cannon` then fell
 * through to the `@ccllc/arcade/` prefix mapping, the browser requested a
 * directory with no extension, and the generated static server died on the
 * read. A test derives this list's expectations from the arcade manifest,
 * so a future module cannot repeat the drift.
 */
export const ARCADE_BARE_SUBPATHS = Object.freeze([
  "core", "platform", "editor", "sprite", "patterns", "physics", "burst",
  "cannon", "maze", "topdown", "runnjump", "wheels", "racing", "render", "sfx", "song", "skin", "hud", "shmup",
  "telemetry", "net",
]);

/**
 * The plain-ESM import map, rendered for a page whose path to the staged
 * files is `vendor` ("./vendor/" for the root page, "../../vendor/" for a
 * demo page). Exact entries win over the prefix mapping, which is what
 * turns a bare `@ccllc/arcade/maze` into a real file instead of a
 * directory request.
 */
export function arcadeImportMap(vendor) {
  const imports = {
    "@ccllc/arcade": vendor + "arcade/index.js",
    "@ccllc/arcade/": vendor + "arcade/",
  };
  for (const subpath of ARCADE_BARE_SUBPATHS) {
    imports["@ccllc/arcade/" + subpath] = vendor + "arcade/" + subpath + "/index.js";
  }
  return imports;
}

/**
 * The rover demo and the stunt-bike demo, from one function.
 *
 * That is not a saving; it is the module's own claim, made where a reader
 * can check it. Both games are `createRide` over a course document, and
 * everything below that differs between them -- the sample, the palette,
 * whether the guns are wired -- is an argument to this function. If a
 * flavour needed its own loop, this function could not exist.
 */
function wheelsDemo({ sample, flavour, title, hint, sky, ground, groundEdge, body, wheel, accent }) {
  const guns = flavour === "patrol";
  const hud = guns
    ? `      "   LIVES " + rider.lives + "   SCORE " + rider.score + "   TIME " + ride.state.time.toFixed(1),`
    : `      "   FAULTS " + rider.faults + "   TIME " + ride.state.time.toFixed(1),`;
  const shooting = guns
    ? `    frame.fireForward = input.isDown("fireForward");\n    frame.fireUp = input.isDown("fireUp");\n`
    : "";
  return {
    stage: `<p class="play-hint">${hint}</p>
<div class="demo-controls"><button id="restart">Restart (R)</button></div>
<canvas id="game" width="640" height="360" tabindex="0" aria-label="${title} demo."></canvas>
<p id="output" class="status">Loading&hellip;</p>`,
    source: `// ${title} over the wheels genre package.
//
// The package owns the game: the ground as a line, a rigid chassis on
// spring-damper wheels, the tyres, the crash rules, checkpoints and the
// clock. This page owns input, drawing, and answering events -- and the
// drawing is worth reading, because the terrain it strokes is the SAME
// polyline the solver puts wheels on. There is no second copy of the
// level and no chance of the two disagreeing.
import { createLoop, stickFromKeys } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import {
  WHEELS_BOOST,
  WHEELS_FATAL,
  WHEELS_ICE,
  WHEELS_SAND,
  createRide,
  neutralWheelsInput,
  ${sample},
  wheelsWheelPoint,
} from "@ccllc/arcade/wheels";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restartButton = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputLine = output;
const playfield = canvas;

const VIEW_W = 640;
const VIEW_H = 360;
const display = createDisplay(canvas, { designWidth: VIEW_W, designHeight: VIEW_H });
const input = createInput({ target: canvas, actions: {
  throttle: { keys: ["ArrowRight", "KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  brake: { keys: ["ArrowLeft", "KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  leanBack: { keys: ["ArrowUp", "KeyW"], pad: { axis: { index: 1, dir: -1 } } },
  leanForward: { keys: ["ArrowDown", "KeyS"], pad: { axis: { index: 1, dir: 1 } } },
  hop: { keys: ["Space"], pad: { buttons: [0] } },
  fireForward: { keys: ["KeyZ"], pad: { buttons: [2] } },
  fireUp: { keys: ["KeyX"], pad: { buttons: [3] } },
  restart: { keys: ["KeyR"] },
} });

let ride = createRide(${sample}());
let note = "Go.";

function restart() {
  ride = createRide(${sample}());
  note = "Go.";
  // playfield, not canvas: the narrowing above does not survive into a
  // function body, which is the oldest lesson in these recipes.
  playfield.focus({ preventScroll: true });
}
restartButton.addEventListener("click", restart);
input.onPress("restart", restart);
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

function firstSeat() {
  const rider = ride.state.riders[0];
  if (!rider) throw new Error("The ride lost its rider");
  return rider;
}

/** The colour of a span, by the surface code the document gave it. */
function surfaceColor(code = 0) {
  if (code === WHEELS_ICE) return "#bfe6ff";
  if (code === WHEELS_SAND) return "#c9a76a";
  if (code === WHEELS_BOOST) return "#7bd88f";
  if (code === WHEELS_FATAL) return "#2a1017";
  return "${ground}";
}

createLoop({
  fixedStep: 1 / 60,
  update(step) {
    input.poll();
    const frame = neutralWheelsInput();
    // Through core/stick, not straight off the keys. The recorder in
    // wheels/replay quantizes analogue channels, so a game that fed raw
    // values to the simulation and quantized ones to the tape would
    // replay to a different ride.
    frame.drive = stickFromKeys(input.isDown("brake"), input.isDown("throttle"), false, false);
    frame.lean = stickFromKeys(input.isDown("leanBack"), input.isDown("leanForward"), false, false);
    frame.jump = input.isDown("hop");
${shooting}    ride.step(step, [frame]);
    for (const event of ride.drainEvents()) {
      if (event.type === "wreck") note = "Wreck -- " + event.reason + ".";
      else if (event.type === "respawn") note = "Back at the checkpoint.";
      else if (event.type === "checkpoint") note = "Checkpoint " + event.index + ".";
      else if (event.type === "destroyed") note = "Got the " + event.kind + ".";
      else if (event.type === "land" && event.impact > 700) note = "Heavy landing.";
      else if (event.type === "won") note = "Home. R restarts.";
      else if (event.type === "lost") note = "Out. R restarts.";
    }
  },
  render() {
    display.clear("${sky}");
    const draw = display.context;
    const state = ride.state;
    const terrain = ride.terrain;
    const originX = state.camera.x - VIEW_W / 2;
    const originY = state.camera.y - VIEW_H / 2;
    const left = originX - 40;
    const right = originX + VIEW_W + 40;

    // The ground, span by span, straight off the polyline the wheels use.
    // Each span is its own quad so a surface change is visible where it
    // actually happens rather than at the nearest whole segment.
    for (let index = 0; index + 1 < terrain.xs.length; index += 1) {
      const ax = terrain.xs[index];
      const bx = terrain.xs[index + 1];
      const ay = terrain.ys[index];
      const by = terrain.ys[index + 1];
      // The loop bound keeps every read in range; a project's strict tsc
      // (noUncheckedIndexedAccess) cannot see that, so this says it.
      if (ax === undefined || bx === undefined || ay === undefined || by === undefined) continue;
      if (bx < left || ax > right) continue;
      draw.fillStyle = surfaceColor(terrain.surfaces[index]);
      draw.beginPath();
      draw.moveTo(ax - originX, ay - originY);
      draw.lineTo(bx - originX, by - originY);
      draw.lineTo(bx - originX, VIEW_H + 80);
      draw.lineTo(ax - originX, VIEW_H + 80);
      draw.closePath();
      draw.fill();
      draw.strokeStyle = "${groundEdge}";
      draw.lineWidth = 2;
      draw.beginPath();
      draw.moveTo(ax - originX, ay - originY);
      draw.lineTo(bx - originX, by - originY);
      draw.stroke();
    }

    // The finish, and every checkpoint between here and it.
    draw.strokeStyle = "${accent}";
    draw.lineWidth = 2;
    for (const at of ride.course.checkpoints.concat([ride.finishX])) {
      if (at < left || at > right) continue;
      draw.beginPath();
      draw.moveTo(at - originX, 0);
      draw.lineTo(at - originX, VIEW_H);
      draw.stroke();
    }

    for (const live of state.props) {
      if (!live.alive || !live.awake) continue;
      const def = ride.propDef(live);
      const x = live.x - originX;
      const y = live.y - originY;
      draw.fillStyle = def.kind === "ufo" ? "#9fe0f2"
        : def.kind === "tank" ? "#d95dd2"
          : def.kind === "mine" ? "#ff7a61" : "#6b7c8c";
      draw.fillRect(x - def.width / 2, y - def.tall / 2, def.width, def.tall);
    }

    for (const shot of state.shots) {
      draw.fillStyle = shot.hostile ? "#ff9d6b" : "#e9f0ff";
      draw.fillRect(shot.x - originX - 2, shot.y - originY - 2, 5, 5);
    }

    const rider = firstSeat();
    if (rider.wreckTicks === 0 || state.tick % 6 < 3) {
      // The wheels first, so the body reads as sitting on them. Their
      // positions are DERIVED from the chassis and the suspension's
      // current length, so what is drawn is where the solver put them.
      for (let index = 0; index < ride.vehicle.wheels.length; index += 1) {
        const point = wheelsWheelPoint(rider, ride.vehicle, index);
        const x = point.x - originX;
        const y = point.y - originY;
        draw.strokeStyle = "${wheel}";
        draw.lineWidth = 3;
        draw.beginPath();
        draw.arc(x, y, point.radius, 0, Math.PI * 2);
        draw.stroke();
        // One spoke, so the tyre visibly spins -- and visibly locks under
        // the brake, and visibly spins up on ice while the rider does not.
        draw.beginPath();
        draw.moveTo(x, y);
        draw.lineTo(x + Math.cos(point.spin * 0.08) * point.radius,
          y + Math.sin(point.spin * 0.08) * point.radius);
        draw.stroke();
      }
      const outline = ride.outline(rider);
      draw.fillStyle = "${body}";
      draw.beginPath();
      outline.forEach((corner, at) => {
        if (at === 0) draw.moveTo(corner.x - originX, corner.y - originY);
        else draw.lineTo(corner.x - originX, corner.y - originY);
      });
      draw.closePath();
      draw.fill();
    }

    draw.fillStyle = "#e9f0ff";
    draw.font = "14px ui-monospace, monospace";
    const speed = Math.round(ride.speedOf(rider));
    const done = Math.max(0, Math.min(100, Math.round(
      ((rider.x - ride.startX) / (ride.finishX - ride.startX)) * 100)));
    draw.fillText(
      "SPEED " + speed + "   " + done + "%" +
${hud}
      12, 22);
    if (document.activeElement !== playfield) {
      draw.fillStyle = "#07111fcc";
      draw.fillRect(60, 150, 520, 44);
      draw.fillStyle = "#e9f0ff";
      draw.fillText("click to play -- right accelerates, left brakes, up and down lean", 84, 177);
    }
    outputLine.textContent = ride.course.name + " · " + note + " · " + speed + " px/s" +
      (state.outcome === "playing" ? "" : " · " + state.outcome.toUpperCase());
  },
}).start();
`,
  };
}

/**
 * The circuit demo and the tabletop demo, from one function — for the same
 * reason `wheelsDemo` is one function: both games are `createRace` over a
 * track document, and everything below that differs between them is an
 * argument. If a flavour needed its own loop, this could not exist.
 */
function racingDemo({ sample, title, hint, weapons, beyond, colours, kerb, rail }) {
  const hud = weapons
    ? `      "   MISSILES " + car.ammo.missile + "   BOMBS " + car.ammo.bomb +`
    : `      "" +`;
  return {
    stage: `<p class="play-hint">${hint}</p>
<div class="demo-controls"><button id="restart">Restart (R)</button></div>
<canvas id="game" width="640" height="360" tabindex="0" aria-label="${title} demo."></canvas>
<p id="output" class="status">Loading&hellip;</p>`,
    source: `// ${title} over the racing genre package.
//
// The package owns the game: the route, the cars and their tyres, the
// computer field -- which it drives itself, as part of the simulation --
// laps, positions, jumps, falls and the finish. This page owns input,
// drawing and answering events. The drawing is worth reading, because the
// road it fills is read straight off race.route: the SAME samples the
// solver asks what a wheel is standing on. There is no second copy of the
// track and no chance of the two disagreeing.
import { createLoop, stickFromKeys } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import {
  RACING_EDGE_WALL,
  createRace,
  neutralRacingInput,
  ${sample},
} from "@ccllc/arcade/racing";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restartButton = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputLine = output;
const playfield = canvas;

const VIEW_W = 640;
const VIEW_H = 360;
const display = createDisplay(canvas, { designWidth: VIEW_W, designHeight: VIEW_H });
const input = createInput({ target: canvas, actions: {
  throttle: { keys: ["ArrowUp", "KeyW"], pad: { buttons: [7, 0] } },
  brake: { keys: ["ArrowDown", "KeyS"], pad: { buttons: [6, 1] } },
  left: { keys: ["ArrowLeft", "KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  fire: { keys: ["KeyZ"], pad: { buttons: [2] } },
  drop: { keys: ["KeyX"], pad: { buttons: [3] } },
  handbrake: { keys: ["Space"], pad: { buttons: [5] } },
  restart: { keys: ["KeyR"] },
} });

let race = createRace(${sample}(), { players: 1 });
let note = "Go.";

function restart() {
  race = createRace(${sample}(), { players: 1 });
  note = "Go.";
  // playfield, not canvas: the narrowing above does not survive into a
  // function body, which is the oldest lesson in these recipes.
  playfield.focus({ preventScroll: true });
}
restartButton.addEventListener("click", restart);
input.onPress("restart", restart);
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

function firstSeat() {
  const car = race.state.cars[0];
  if (!car) throw new Error("The race lost its player");
  return car;
}

/** The colour of a surface code. Identity, not theme: ice stays ice. */
const SURFACE_COLOURS = ${JSON.stringify(colours)};
function surfaceColour(code = 0) {
  return SURFACE_COLOURS[code] ?? "${beyond}";
}

createLoop({
  fixedStep: 1 / 60,
  update(step) {
    input.poll();
    const frame = neutralRacingInput();
    // Through core/stick, not straight off the keys. The recorder in
    // racing/replay quantizes analogue channels, so a game that fed raw
    // values to the simulation and quantized ones to the tape would replay
    // to a different race.
    frame.drive = stickFromKeys(input.isDown("brake"), input.isDown("throttle"), false, false);
    frame.steer = stickFromKeys(input.isDown("left"), input.isDown("right"), false, false);
    frame.fire = input.isDown("fire");
    frame.drop = input.isDown("drop");
    frame.handbrake = input.isDown("handbrake");
    race.step(step, [frame]);
    for (const event of race.drainEvents()) {
      if (event.type === "countdown") note = String(event.count) + "...";
      else if (event.type === "go") note = "Go!";
      else if (event.type === "lap" && event.seat === 0) note = "Lap " + event.lap + " in " + event.time.toFixed(2) + "s.";
      else if (event.type === "fall" && event.seat === 0) note = "Over the edge.";
      else if (event.type === "hit" && event.seat === 0) note = "Hit by a " + event.weapon + ".";
      else if (event.type === "pickup" && event.seat === 0) note = "Picked up: " + event.kind + ".";
      else if (event.type === "wrongWay" && event.seat === 0) note = "Wrong way!";
      else if (event.type === "won") note = "Qualified. R to race again.";
      else if (event.type === "lost") note = "Not this time. R to retry.";
    }
  },
  render() {
    display.clear("${beyond}");
    const draw = display.context;
    const route = race.route;
    const state = race.state;
    // The view is the track's own shared-screen size, centred on the
    // simulation's camera -- the rectangle a head-to-head would judge.
    const zoom = VIEW_W / race.rules.view.w;
    const cx = state.camera.x;
    const cy = state.camera.y;
    const toX = (x = 0) => VIEW_W / 2 + (x - cx) * zoom;
    const toY = (y = 0) => VIEW_H / 2 + (y - cy) * zoom;

    // A table: the world's edge is a drop, so draw the table itself.
    const bounds = route.bounds;
    draw.fillStyle = surfaceColour(route.offroad);
    if (bounds.beyond === "drop") draw.fillRect(toX(bounds.x0), toY(bounds.y0), (bounds.x1 - bounds.x0) * zoom, (bounds.y1 - bounds.y0) * zoom);
    else draw.fillRect(0, 0, VIEW_W, VIEW_H);

    // The road, as one path per colour: filled quad by quad, every seam is
    // antialiased separately and the road comes out pinstriped.
    const strip = (a = route.edges.roadLeft, b = route.edges.roadRight, colourOf = (index = 0) => surfaceColour(route.surface[index])) => {
      const paths = new Map();
      for (let i = 0; i < route.count; i += 1) {
        const j = (i + 1) % route.count;
        const colour = colourOf(i);
        const path = paths.get(colour) ?? new Path2D();
        paths.set(colour, path);
        path.moveTo(toX(a[i * 2]), toY(a[i * 2 + 1]));
        path.lineTo(toX(a[j * 2]), toY(a[j * 2 + 1]));
        path.lineTo(toX(b[j * 2]), toY(b[j * 2 + 1]));
        path.lineTo(toX(b[i * 2]), toY(b[i * 2 + 1]));
        path.closePath();
      }
      for (const [colour, path] of paths) {
        draw.fillStyle = colour;
        draw.fill(path);
      }
    };
    strip(route.edges.outerLeft, route.edges.outerRight, () => surfaceColour(route.offroad));
    strip();

    // Walls: a rail at the inner face of each wall band.
    draw.strokeStyle = "${rail}";
    draw.lineWidth = 4 * zoom;
    for (const side of [-1, 1]) {
      const edge = side < 0 ? route.edges.outerLeft : route.edges.outerRight;
      const codes = side < 0 ? route.edgeLeft : route.edgeRight;
      draw.beginPath();
      for (let i = 0; i < route.count; i += 1) {
        const j = (i + 1) % route.count;
        if (codes[i] !== RACING_EDGE_WALL) continue;
        draw.moveTo(toX(edge[i * 2]), toY(edge[i * 2 + 1]));
        draw.lineTo(toX(edge[j * 2]), toY(edge[j * 2 + 1]));
      }
      draw.stroke();
    }
    draw.strokeStyle = "${kerb}";
    draw.lineWidth = 1;
    for (const edge of [route.edges.roadLeft, route.edges.roadRight]) {
      draw.beginPath();
      for (let i = 0; i <= route.count; i += 1) {
        const at = i % route.count;
        if (i === 0) draw.moveTo(toX(edge[at * 2]), toY(edge[at * 2 + 1]));
        else draw.lineTo(toX(edge[at * 2]), toY(edge[at * 2 + 1]));
      }
      draw.stroke();
    }

    // Puddles, oil, zippers, ramps and holes: patches over the route.
    for (const patch of route.patches) {
      draw.fillStyle = surfaceColour(patch.surface);
      draw.beginPath();
      if (patch.circle) {
        draw.arc(toX(patch.x), toY(patch.y), patch.radius * zoom, 0, Math.PI * 2);
      } else {
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u = 0, v = 0]) => [
          patch.x + patch.dirX * u * patch.halfLength - patch.dirY * v * patch.halfWidth,
          patch.y + patch.dirY * u * patch.halfLength + patch.dirX * v * patch.halfWidth,
        ]);
        corners.forEach(([x = 0, y = 0], at) => (at === 0 ? draw.moveTo(toX(x), toY(y)) : draw.lineTo(toX(x), toY(y))));
        draw.closePath();
      }
      draw.fill();
    }

    // Pickups, props, bombs and missiles.
    state.pickups.forEach((pickup, index) => {
      const spot = route.pickups[index];
      if (!pickup.active || !spot) return;
      draw.fillStyle = "#ffd23f";
      draw.fillRect(toX(spot.x) - 5 * zoom, toY(spot.y) - 5 * zoom, 10 * zoom, 10 * zoom);
    });
    state.props.forEach((prop, index) => {
      const def = race.track.props[index];
      if (!prop.alive || !def) return;
      draw.fillStyle = def.mass > 0 ? "#e8b75a" : "#f3efe6";
      draw.beginPath();
      draw.arc(toX(prop.x), toY(prop.y), def.radius * zoom, 0, Math.PI * 2);
      draw.fill();
    });
    draw.fillStyle = "#ff3b30";
    for (const mine of state.mines) draw.fillRect(toX(mine.x) - 3 * zoom, toY(mine.y) - 3 * zoom, 6 * zoom, 6 * zoom);
    draw.fillStyle = "#fff3b0";
    for (const shot of state.shots) draw.fillRect(toX(shot.x) - 2 * zoom, toY(shot.y) - 2 * zoom, 4 * zoom, 4 * zoom);

    // The cars: the player red, the field in its own colours. A car in the
    // air is drawn a little larger over its shadow, which is all a jump
    // looks like from above.
    const COLOURS = ["#ff5a4f", "#ffd23f", "#b388ff", "#7ee081", "#4fa3ff", "#ff9f43", "#f78fb3", "#9ad1d4"];
    for (const car of state.cars) {
      if (car.falling > 0 && state.tick % 6 < 3) continue;
      const lift = 1 + car.z / 60;
      const corners = race.corners(car);
      draw.fillStyle = "rgba(0,0,0,.35)";
      draw.beginPath();
      corners.forEach((corner, at) => (at === 0 ? draw.moveTo(toX(corner.x) + 2, toY(corner.y) + 2) : draw.lineTo(toX(corner.x) + 2, toY(corner.y) + 2)));
      draw.fill();
      draw.fillStyle = COLOURS[car.index % COLOURS.length] ?? "#fff";
      draw.beginPath();
      corners.forEach((corner, at) => {
        const x = toX(car.x + (corner.x - car.x) * lift);
        const y = toY(car.y + (corner.y - car.y) * lift) - car.z * zoom * 0.3;
        if (at === 0) draw.moveTo(x, y);
        else draw.lineTo(x, y);
      });
      draw.fill();
    }

    const car = firstSeat();
    const laps = race.rules.laps;
    draw.fillStyle = "#e9f0ff";
    draw.font = "14px ui-monospace, monospace";
    draw.fillText(
      "LAP " + Math.min(laps, car.lap + 1) + "/" + laps + "   POS " + car.position + "/" + state.cars.length +
${hud}
      "   " + Math.round(race.speedOf(car)) + " px/s",
      12, 22);
    if (state.phase === "countdown" && state.countdown > 0) {
      draw.font = "bold 48px ui-monospace, monospace";
      draw.fillText(String(Math.ceil(state.countdown)), VIEW_W / 2 - 14, VIEW_H / 2 + 16);
      draw.font = "14px ui-monospace, monospace";
    }
    if (document.activeElement !== playfield) {
      draw.fillStyle = "#07111fcc";
      draw.fillRect(60, 150, 520, 44);
      draw.fillStyle = "#e9f0ff";
      draw.fillText("click to play -- up accelerates, down brakes, left and right steer", 84, 177);
    }
    outputLine.textContent = race.track.name + " · " + note +
      (state.outcome === "playing" ? "" : " · " + state.outcome.toUpperCase());
  },
}).start();
`,
  };
}

const moduleFor = (featureId) => {
  if (featureId.startsWith("studio.")) return "@ccllc/studio";
  if (featureId === "coop.determinism") return "@ccllc/coop/determinism";
  if (featureId === "coop.replay") return "@ccllc/coop/replay";
  if (featureId === "coop.spectate") return "@ccllc/coop/spectate";
  if (featureId.startsWith("coop.")) return "@ccllc/coop";
  if (featureId === "genre.shmup") return "@ccllc/arcade/shmup";
  if (featureId === "genre.runnjump") return "@ccllc/arcade/runnjump";
  if (featureId === "genre.cannon") return "@ccllc/arcade/cannon";
  if (featureId === "genre.maze") return "@ccllc/arcade/maze";
  if (featureId === "genre.topdown") return "@ccllc/arcade/topdown";
  if (featureId === "genre.patrol" || featureId === "genre.trials") return "@ccllc/arcade/wheels";
  if (featureId === "genre.circuit" || featureId === "genre.tabletop") return "@ccllc/arcade/racing";
  const suffix = featureId.split(".")[1];
  if (["foundation", "settings", "documents", "scores", "input", "music"].includes(suffix)) {
    return ["input", "music"].includes(suffix) ? "@ccllc/arcade/platform" : "@ccllc/arcade/core";
  }
  return `@ccllc/arcade/${suffix}`;
};

function genericSource(feature, moduleName) {
  return `// ${feature.label}
//
// This page imports the public package entry point. Keep that boundary in your
// game: importing internal files makes upgrades depend on implementation detail.
import * as capability from "${moduleName}";

const output = document.querySelector("#output");
if (!(output instanceof HTMLElement)) throw new Error("Demo output is missing");

// The export list is a live installation check and a useful map while you work
// through the focused recipe links below. The package is loaded by Vite exactly
// as it will be from your own source files.
const names = Object.keys(capability).sort();
output.textContent = names.length > 0
  ? \`${feature.label} loaded. Public exports:\n\n\${names.join("\\n")}\`
  : "The package loaded, but this entry point exports no runtime values.";
`;
}

const STAGES = {
  canvas: '<canvas id="game" width="720" height="360"></canvas><p id="output" class="status">Starting…</p>',
  controls: `<p class="play-hint">Click the play field first. WASD moves, arrows aim, and Space fires; the buttons work with a mouse or touch.</p>
<canvas id="game" width="720" height="360" tabindex="0" aria-label="Input demo play field. WASD moves, arrows aim, and Space fires."></canvas>
<div class="control-deck" aria-label="On-screen game controls">
  <div class="control-cluster"><strong>Move</strong><div class="control-grid"><button data-hold="moveUp" aria-label="Move up">↑</button><button data-hold="moveLeft" aria-label="Move left">←</button><button data-hold="moveDown" aria-label="Move down">↓</button><button data-hold="moveRight" aria-label="Move right">→</button></div></div>
  <button class="fire-control" data-hold="fire">Fire</button>
  <div class="control-cluster"><strong>Aim</strong><div class="control-grid"><button data-hold="aimUp" aria-label="Aim up">↑</button><button data-hold="aimLeft" aria-label="Aim left">←</button><button data-hold="aimDown" aria-label="Aim down">↓</button><button data-hold="aimRight" aria-label="Aim right">→</button></div></div>
</div>
<p id="output" class="status">Focus the play field or use an on-screen control.</p>`,
  form: '<div class="demo-controls"><label>Speed <input id="speed" type="range" min="20" max="240" /></label><label>Accent <input id="accent" type="color" /></label><button id="reset">Reset</button></div><pre id="output"></pre>',
  buttons: '<div class="demo-controls"><button id="primary">Run example</button><button id="secondary">Second action</button></div><pre id="output">Ready.</pre>',
};

const SPECIAL_RECIPES = {
  "arcade.foundation": () => ({ stage: STAGES.canvas, source: `// A fixed-timestep simulation rendered onto a responsive canvas.
import { createLoop, createPerformanceMonitor } from "@ccllc/arcade/core";
import { createDisplay } from "@ccllc/arcade/platform";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");

const display = createDisplay(canvas, { designWidth: 720, designHeight: 360 });
const performanceMonitor = createPerformanceMonitor();
let x = 60;
let velocity = 150;

const loop = createLoop({
  fixedStep: 1 / 60,
  update(step) {
    x += velocity * step;
    if (x > 680 || x < 40) velocity *= -1;
  },
  render(_dt, alpha, context) {
    performanceMonitor.frame(context.timestamp);
    display.clear("#07111f");
    const draw = display.context;
    draw.fillStyle = "#65d6c3";
    draw.beginPath();
    draw.arc(x + velocity * alpha / 60, 180, 22, 0, Math.PI * 2);
    draw.fill();
    output.textContent = "fixed tick " + context.frame + " · " + Math.round(performanceMonitor.stats.current || 0) + " fps";
  },
});

// The loop owns scheduling; the simulation only sees the fixed step above.
loop.start();
` }),
  "arcade.input": () => ({ stage: STAGES.controls, source: `// Keyboard, gamepad, and touch feed the same actions. Two pairs of the stable
// axis API provide independent movement and aim on every supported 2.x package.
import { createLoop } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");

const display = createDisplay(canvas, { designWidth: 720, designHeight: 360 });
const input = createInput({ target: canvas, actions: {
  moveLeft: { keys: ["KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  moveRight: { keys: ["KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  moveUp: { keys: ["KeyW"], pad: { axis: { index: 1, dir: -1 } } },
  moveDown: { keys: ["KeyS"], pad: { axis: { index: 1, dir: 1 } } },
  aimLeft: { keys: ["ArrowLeft"], pad: { axis: { index: 2, dir: -1 } } },
  aimRight: { keys: ["ArrowRight"], pad: { axis: { index: 2, dir: 1 } } },
  aimUp: { keys: ["ArrowUp"], pad: { axis: { index: 3, dir: -1 } } },
  aimDown: { keys: ["ArrowDown"], pad: { axis: { index: 3, dir: 1 } } },
  fire: { keys: ["Space"], pad: { buttons: [0] } },
} });
let position = { x: 360, y: 180 };
let lastAim = { x: 1, y: 0 };
let move = { x: 0, y: 0 };
let aim = { x: 0, y: 0 };
let firing = false;
const pendingPresses = new Set();
for (const action of input.actions) input.onPress(action, () => pendingPresses.add(action));

canvas.addEventListener("pointerdown", () => canvas.focus());
for (const button of document.querySelectorAll("[data-hold]")) {
  if (!(button instanceof HTMLButtonElement)) continue;
  const action = button.dataset.hold;
  if (!action) continue;
  const minimumHoldMs = 90;
  let heldSince = 0;
  let releaseTimer = 0;
  const hold = (held = false) => { input.hold(action, held); button.classList.toggle("is-held", held); };
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    window.clearTimeout(releaseTimer);
    heldSince = performance.now();
    button.setPointerCapture(event.pointerId);
    canvas.focus({ preventScroll: true });
    hold(true);
  });
  const release = () => {
    window.clearTimeout(releaseTimer);
    const delay = Math.max(0, minimumHoldMs - (performance.now() - heldSince));
    releaseTimer = window.setTimeout(() => hold(false), delay);
  };
  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(eventName, release);
  }
}

createLoop({ fixedStep: 1 / 60,
  update(step) {
    input.poll();
    const moveX = input.axis("moveLeft", "moveRight") || (pendingPresses.has("moveRight") ? 1 : 0) - (pendingPresses.has("moveLeft") ? 1 : 0);
    const moveY = input.axis("moveUp", "moveDown") || (pendingPresses.has("moveDown") ? 1 : 0) - (pendingPresses.has("moveUp") ? 1 : 0);
    const moveMagnitude = Math.hypot(moveX, moveY);
    move = moveMagnitude > 1 ? { x: moveX / moveMagnitude, y: moveY / moveMagnitude } : { x: moveX, y: moveY };
    const aimX = input.axis("aimLeft", "aimRight") || (pendingPresses.has("aimRight") ? 1 : 0) - (pendingPresses.has("aimLeft") ? 1 : 0);
    const aimY = input.axis("aimUp", "aimDown") || (pendingPresses.has("aimDown") ? 1 : 0) - (pendingPresses.has("aimUp") ? 1 : 0);
    const aimMagnitude = Math.hypot(aimX, aimY);
    aim = aimMagnitude > 1 ? { x: aimX / aimMagnitude, y: aimY / aimMagnitude } : { x: aimX, y: aimY };
    firing = input.isDown("fire") || pendingPresses.has("fire");
    if (aim.x !== 0 || aim.y !== 0) lastAim = aim;
    position.x = Math.max(25, Math.min(695, position.x + move.x * 220 * step));
    position.y = Math.max(25, Math.min(335, position.y + move.y * 220 * step));
    output.textContent = (document.activeElement === canvas ? "Keyboard ready" : "Click play field for keyboard")
      + " · move " + move.x.toFixed(2) + ", " + move.y.toFixed(2)
      + " · aim " + aim.x.toFixed(2) + ", " + aim.y.toFixed(2)
      + " · position " + Math.round(position.x) + ", " + Math.round(position.y)
      + (firing ? " · FIRE" : "");
    pendingPresses.clear();
  },
  render() {
    display.clear("#07111f");
    const draw = display.context;
    draw.strokeStyle = "#ffb35c"; draw.lineWidth = firing ? 8 : 3;
    draw.beginPath(); draw.moveTo(position.x, position.y); draw.lineTo(position.x + lastAim.x * 72, position.y + lastAim.y * 72); draw.stroke();
    draw.fillStyle = firing ? "#ffb35c" : "#65d6c3";
    draw.fillRect(position.x - 18, position.y - 18, 36, 36);
    draw.fillStyle = "#e9f0ff"; draw.beginPath(); draw.arc(position.x + lastAim.x * 82, position.y + lastAim.y * 82, 5, 0, Math.PI * 2); draw.fill();
  },
}).start();
` }),
  "arcade.settings": () => ({ stage: STAGES.form, source: `// One schema validates, persists, resets, and broadcasts every setting.
import { defineSettings } from "@ccllc/arcade/core";

const speed = document.querySelector("#speed");
const accent = document.querySelector("#accent");
const reset = document.querySelector("#reset");
const output = document.querySelector("#output");
if (!(speed instanceof HTMLInputElement) || !(accent instanceof HTMLInputElement) || !(reset instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");

const settings = defineSettings({ namespace: "builder-settings-demo", version: 1, fields: {
  speed: { type: "number", default: 120, min: 20, max: 240, step: 10 },
  accent: { type: "color", default: "#65d6c3" },
} });
const speedControl = speed;
const accentControl = accent;
const outputElement = output;

function render() {
  speedControl.value = String(settings.get("speed"));
  accentControl.value = String(settings.get("accent"));
  outputElement.textContent = JSON.stringify(settings.all(), null, 2) + "\\n\\npersistent storage: " + settings.available;
}
speedControl.addEventListener("input", () => settings.set("speed", speedControl.value));
accentControl.addEventListener("input", () => settings.set("accent", accentControl.value));
reset.addEventListener("click", () => settings.reset());
settings.subscribe(render);
render();
` }),
  "arcade.documents": () => ({ stage: STAGES.buttons, source: `// A document format owns validation and serialization; a library owns named saves.
import { defineFormat, defineLibrary } from "@ccllc/arcade/core";

const save = document.querySelector("#primary");
const read = document.querySelector("#secondary");
const output = document.querySelector("#output");
if (!(save instanceof HTMLButtonElement) || !(read instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
save.textContent = "Save a component";
read.textContent = "Read it back";

const format = defineFormat({ format: "my-game-component", version: 1, sanitize(raw) {
  return { name: String(raw.name || "Untitled").slice(0, 40), power: Math.max(0, Math.min(100, Number(raw.power) || 0)) };
} });
const library = defineLibrary({ format, key: "builder-demo-library" });
let entryId = "";

save.addEventListener("click", () => {
  const document = format.create({ name: "Pulse cannon", power: 72 });
  const entry = library.save(document, { name: "Pulse cannon" });
  entryId = entry?.id || "";
  output.textContent = "Saved metadata:\\n" + JSON.stringify(entry, null, 2);
});
read.addEventListener("click", () => {
  const document = entryId ? library.read(entryId) : null;
  output.textContent = document ? "Validated document:\\n" + format.serialize(document, { pretty: true }) : "Save the component first.";
});
` }),
  "arcade.skins": () => ({ stage: '<div class="demo-controls"><label>Hue <input id="hue" type="range" min="0" max="359" value="175" /></label></div><canvas id="game" width="720" height="300"></canvas><pre id="output"></pre>', source: `// One validated skin feeds both DOM custom properties and canvas colours.
import { deriveSkinFromHue, useSkin } from "@ccllc/arcade/skin";

const hue = document.querySelector("#hue");
const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
if (!(hue instanceof HTMLInputElement) || !(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const context = canvas.getContext("2d");
if (!context) throw new Error("Canvas is unavailable");
const hueControl = hue;
const surface = canvas;
const draw = context;
const outputElement = output;

function render() {
  const skin = deriveSkinFromHue(Number(hueControl.value), { name: "Live hue" });
  const colors = useSkin(skin, { target: document.documentElement });
  draw.fillStyle = colors.ground; draw.fillRect(0, 0, surface.width, surface.height);
  draw.fillStyle = colors.accent; draw.fillRect(60, 60, 260, 180);
  draw.fillStyle = colors.alt; draw.fillRect(400, 95, 230, 110);
  outputElement.textContent = "canvas accent: " + colors.accent + " · DOM panel: " + skin.tokens["surface.panel"];
}
hueControl.addEventListener("input", render);
render();
` }),
  "arcade.sfx": () => ({ stage: '<div class="demo-controls"><button id="primary">Play Coin</button><button id="secondary">Play Laser</button></div><pre id="output">Audio starts only after your click.</pre>', source: `// Synthesized definitions are tiny data; the player caches their rendered audio.
import { createSfxPlayer, createSfxPreset, sfxDuration } from "@ccllc/arcade/sfx";

const coinButton = document.querySelector("#primary");
const laserButton = document.querySelector("#secondary");
const output = document.querySelector("#output");
if (!(coinButton instanceof HTMLButtonElement) || !(laserButton instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const player = createSfxPlayer();
const sounds = { Coin: createSfxPreset("Coin"), Laser: createSfxPreset("Laser") };
const outputElement = output;

coinButton.addEventListener("click", async () => {
  // resume belongs inside the click: browsers deliberately gate audio on a gesture.
  await player.resume(); player.play(sounds.Coin);
  outputElement.textContent = "Coin · " + sounds.Coin.wave + " · " + sfxDuration(sounds.Coin).toFixed(2) + " seconds";
});
laserButton.addEventListener("click", async () => {
  await player.resume(); player.play(sounds.Laser);
  outputElement.textContent = "Laser · " + sounds.Laser.wave + " · " + sfxDuration(sounds.Laser).toFixed(2) + " seconds";
});
` }),
  "arcade.song": () => ({ stage: '<div class="demo-controls"><button id="primary">Play the song</button><button id="secondary">Stop</button></div><pre id="output">Audio starts only after your click.</pre>', source: `// A song is a document — tones, tracks, patterns, clips — and the player
// renders it note by note against the audio clock. Nothing here is a file.
import { createSongPlayer, sampleSong, songDuration, songEvents } from "@ccllc/arcade/song";

const playButton = document.querySelector("#primary");
const stopButton = document.querySelector("#secondary");
const output = document.querySelector("#output");
if (!(playButton instanceof HTMLButtonElement) || !(stopButton instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const outputElement = output;
// The sample that ships with the package. A game loads a .song.json the
// music designer exported and passes that instead.
const song = sampleSong();
const player = createSongPlayer();

playButton.addEventListener("click", async () => {
  // resume belongs inside the click: browsers deliberately gate audio on a gesture.
  await player.resume();
  player.play(song, { loop: true });
  outputElement.textContent = song.name + " · " + song.bpm + " bpm · " + song.tracks.length + " tracks · " + songEvents(song).length + " notes · " + songDuration(song).toFixed(1) + " seconds, looping";
});
stopButton.addEventListener("click", () => {
  player.stop();
  outputElement.textContent = "Stopped. For a level's fixed theme, renderSong(song, { loop: true }) hands createMusic a seamless buffer instead.";
});
` }),
  "arcade.midi": () => ({ stage: '<div class="demo-controls"><button id="primary">Play the MIDI file</button><button id="secondary">Pause</button></div><pre id="output">Audio starts only after your click.</pre>', source: `// A MIDI file, played by the built-in synth: no audio asset, no designer, no React.
import { createMidiPlayer, sampleSong, songToMidi } from "@ccllc/arcade/song";

const playButton = document.querySelector("#primary");
const pauseButton = document.querySelector("#secondary");
const output = document.querySelector("#output");
if (!(playButton instanceof HTMLButtonElement) || !(pauseButton instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const outputElement = output;
const midi = createMidiPlayer({ onEnd: () => { outputElement.textContent = "Finished."; } });
const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");

playButton.addEventListener("click", async () => {
  // resume belongs inside the click: browsers deliberately gate audio on a gesture.
  await midi.resume();
  if (!midi.loaded) {
    // A real game loads its own file: await midi.load("music/title.mid").
    // No file ships with this project, so the demo writes one in memory —
    // the sample song, as the bytes of a Standard MIDI File.
    const result = await midi.load(songToMidi(sampleSong()));
    if (!result.ok) {
      outputElement.textContent = "The file could not be played: " + result.error;
      return;
    }
  }
  midi.play({ loop: true });
  const sequence = midi.sequence;
  if (sequence) outputElement.textContent = sequence.notes.length + " notes in " + sequence.parts.length + " parts · " + clock(sequence.duration) + " · looping from " + clock(midi.time);
});
pauseButton.addEventListener("click", () => {
  midi.pause();
  outputElement.textContent = "Paused at " + clock(midi.time) + ". Play carries on from there; midi.seek(seconds) moves it.";
});
` }),
  "arcade.music": () => ({ stage: `<p class="play-hint">Audio starts only after your click — browsers gate sound on a user gesture. Levels 1 and 2 share a track on purpose.</p>
<div class="demo-controls">
  <button data-level="1">Level 1</button>
  <button data-level="2">Level 2</button>
  <button data-level="3">Level 3</button>
  <button data-level="boss">Boss (silent)</button>
  <button id="stop">Stop</button>
  <label>Volume <input id="volume" type="range" min="0" max="100" value="50" /></label>
</div>
<pre id="output">No music yet. Pick a level.</pre>`, source: `// Background music: pieces assigned per level, switched with a crossfade.
//
// A real game hands createMusic the URLs of audio files — MP3, OGG, WAV,
// M4A/AAC, FLAC, whatever the browser decodes. This demo ships no audio
// assets, so it composes two short chiptune loops right here and passes them
// as WAV data URLs; to the music player they are ordinary files.
import { createMusic } from "@ccllc/arcade/platform";

// -- demo data: two composed loops. Your game replaces this whole block with
// real files and never needs it. The parameter defaults are how one source
// stays valid plain JavaScript and inferred, strict TypeScript at once. --
function composeLoop(tempo = 120, notes = [0]) {
  const rate = 22050;
  const noteFrames = Math.floor(rate * (60 / tempo) / 2); // eighth notes
  const samples = new Float32Array(noteFrames * notes.length);
  notes.forEach((frequency, index) => {
    if (frequency === 0) return; // a rest
    for (let frame = 0; frame < noteFrames; frame += 1) {
      const time = frame / rate;
      // A square lead over a triangle an octave down, each note dying away so
      // the loop seam is silent no matter where the last note lands.
      const fade = (1 - frame / noteFrames) ** 2;
      const lead = Math.sign(Math.sin(2 * Math.PI * frequency * time)) * 0.18;
      const bass = (2 / Math.PI) * Math.asin(Math.sin(Math.PI * frequency * time)) * 0.16;
      samples[index * noteFrames + frame] = (lead + bass) * fade;
    }
  });
  // A minimal 16-bit mono WAV container around the samples.
  const bytes = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (offset = 0, text = "") => { for (let i = 0; i < text.length; i += 1) bytes.setUint8(offset + i, text.charCodeAt(i)); };
  tag(0, "RIFF"); bytes.setUint32(4, 36 + samples.length * 2, true); tag(8, "WAVEfmt ");
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true);
  bytes.setUint32(24, rate, true); bytes.setUint32(28, rate * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true);
  tag(36, "data"); bytes.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => bytes.setInt16(44 + index * 2, Math.round(sample * 32767), true));
  let binary = "";
  new Uint8Array(bytes.buffer).forEach((byte) => { binary += String.fromCharCode(byte); });
  return "data:audio/wav;base64," + btoa(binary);
}

const output = document.querySelector("#output");
const stopButton = document.querySelector("#stop");
const volumeSlider = document.querySelector("#volume");
if (!(output instanceof HTMLElement) || !(stopButton instanceof HTMLButtonElement) || !(volumeSlider instanceof HTMLInputElement)) throw new Error("Demo host is incomplete");
const outputElement = output;

const music = createMusic({
  tracks: {
    // A track is a URL plus intent: volume under the master gain, loop (the
    // default), or next — the piece that starts when this one ends.
    overworld: { src: composeLoop(168, [523, 659, 784, 880, 784, 659, 523, 392, 523, 659, 784, 1047, 880, 784, 659, 587]) },
    caves: { src: composeLoop(84, [220, 262, 330, 262, 220, 175, 165, 196]), volume: 0.8 },
  },
  // The whole per-level story is this map plus playFor below. null marks a
  // level deliberately silent; an unmapped level leaves the music alone.
  levels: { 1: "overworld", 2: "overworld", 3: "caves", boss: null },
  crossfadeSeconds: 1.2,
  masterGain: 0.5,
});

for (const button of document.querySelectorAll("[data-level]")) {
  if (!(button instanceof HTMLButtonElement)) continue;
  const level = button.dataset.level ?? "";
  button.addEventListener("click", async () => {
    const before = music.current;
    // resume belongs inside the click: browsers deliberately gate audio on a gesture.
    await music.resume();
    // Call playFor at every level start — that is the entire integration. A
    // piece already sounding is a no-op, so a retried level or two adjacent
    // levels sharing a track never restart the music.
    await music.playFor(level);
    outputElement.textContent = music.current === null
      ? "Level " + level + ": deliberately silent — the previous piece faded out."
      : music.current === before
        ? "Level " + level + ": “" + music.current + "” was already playing, so nothing restarted."
        : before === null
          ? "Level " + level + ": “" + music.current + "” is playing."
          : "Level " + level + ": crossfading to “" + music.current + "”.";
  });
}
stopButton.addEventListener("click", () => {
  music.stop();
  outputElement.textContent = "Stopped. Pick a level to start again.";
});
volumeSlider.addEventListener("input", () => {
  music.setMasterGain(Number(volumeSlider.value) / 100);
});
` }),
  "arcade.scores": () => ({ stage: `<p class="play-hint">Mash the big button for five seconds, then sign the board if you made it. The table lives in this browser's storage — reload the page and it is still there.</p>
<div class="demo-controls">
  <button id="round">Start a five-second round</button>
  <button id="wipe">Wipe the board</button>
</div>
<p id="tally" class="status">No round yet.</p>
<form id="sign" hidden>
  <label>Initials: <input id="initials" maxlength="3" size="5" autocomplete="off" /></label>
  <button id="enter">Sign the board</button>
</form>
<ol id="board" aria-label="High scores"></ol>
<p id="output" class="status">Loading…</p>`, source: `// The high-score board over a five-second button masher. The module owns
// every rule worth getting right — ties file under the earlier entry, a
// full board must be beaten, the rank is known before the initials prompt,
// and a tampered stored blob comes back clamped rather than thrown — so
// this page owns only a score source and the rendering.
import { defineScoreboard } from "@ccllc/arcade/core";

const roundButton = document.querySelector("#round");
const wipeButton = document.querySelector("#wipe");
const tally = document.querySelector("#tally");
const signForm = document.querySelector("#sign");
const initials = document.querySelector("#initials");
const boardList = document.querySelector("#board");
const output = document.querySelector("#output");
if (!(roundButton instanceof HTMLButtonElement) || !(wipeButton instanceof HTMLButtonElement) ||
    !(tally instanceof HTMLElement) || !(signForm instanceof HTMLFormElement) ||
    !(initials instanceof HTMLInputElement) || !(boardList instanceof HTMLOListElement) ||
    !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const roundControl = roundButton;
const tallyLine = tally;
const signPanel = signForm;
const initialsField = initials;
const boardHost = boardList;
const outputLine = output;

const scores = defineScoreboard({ key: "gamebase-demo.high-scores.v1", nameLength: 3 });

// Rows are built with textContent, never markup: a name is player input.
function renderBoard() {
  boardHost.replaceChildren();
  for (const entry of scores.top()) {
    const row = document.createElement("li");
    row.textContent = entry.name + " — " + entry.score;
    boardHost.append(row);
  }
  outputLine.textContent = scores.available
    ? "The board persists in localStorage under a key this page owns."
    : "Storage is blocked in this browser, so the board lasts this tab only.";
}
renderBoard();

let mashing = false;
let clicks = 0;
let lastScore = 0;

roundControl.addEventListener("click", () => {
  if (mashing) {
    clicks += 1;
    roundControl.textContent = "MASH! " + clicks;
    return;
  }
  mashing = true;
  clicks = 0;
  lastScore = 0;
  signPanel.hidden = true;
  roundControl.textContent = "MASH! 0";
  tallyLine.textContent = "Go!";
  setTimeout(() => {
    mashing = false;
    lastScore = clicks;
    roundControl.textContent = "Start a five-second round";
    // The classic moment: the rank is known BEFORE the initials prompt.
    const rank = scores.rankFor(lastScore);
    if (rank === null) {
      tallyLine.textContent = lastScore + " clicks — the board stands unbeaten.";
      return;
    }
    tallyLine.textContent = lastScore + " clicks — that is place #" + rank + "!";
    signPanel.hidden = false;
    initialsField.value = "";
    initialsField.focus();
  }, 5000);
});

signPanel.addEventListener("submit", (event) => {
  event.preventDefault();
  const placed = scores.submit(initialsField.value, lastScore);
  signPanel.hidden = true;
  if (placed) tallyLine.textContent = "Signed in at #" + placed.rank + ". Reload the page — it keeps.";
  renderBoard();
});

wipeButton.addEventListener("click", () => {
  scores.clear();
  tallyLine.textContent = "A clean slate.";
  renderBoard();
});
` }),
  "arcade.physics": () => ({ stage: `<p class="play-hint">Aim the cannon with your pointer and click to fire — as often as you like. R (or the button) restarts the level. Switch to a placing mode and clicks add crates or TNT instead; what you place becomes part of the layout a restart rebuilds. Hit TNT hard and it detonates.</p>
<div class="demo-controls">
  <button id="mode-fire" disabled>Fire cannon</button>
  <button id="mode-crate">Place crates</button>
  <button id="mode-tnt">Place TNT</button>
  <button id="restart">Restart (R)</button>
</div>
<canvas id="game" width="720" height="360" tabindex="0" aria-label="Cannon and crates physics demo. Aim with the pointer, click to fire, R restarts."></canvas>
<p id="output" class="status">Loading…</p>`, source: `// A playable cannon-versus-crates game over the rigid-body world: aim with
// the pointer, fire as often as you like, R rebuilds the level. The physics
// module owns stacking, toppling, impacts, sleeping, and explosions; this
// page owns only input, rendering, and the two game rules — what a shot is,
// and when TNT goes off.
import { createLoop } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import { createPhysicsWorld } from "@ccllc/arcade/physics";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const fireButton = document.querySelector("#mode-fire");
const crateButton = document.querySelector("#mode-crate");
const tntButton = document.querySelector("#mode-tnt");
const restartButton = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(fireButton instanceof HTMLButtonElement) || !(crateButton instanceof HTMLButtonElement) ||
    !(tntButton instanceof HTMLButtonElement) || !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputElement = output;
const fireControl = fireButton;
const crateControl = crateButton;
const tntControl = tntButton;

const display = createDisplay(canvas, { designWidth: 720, designHeight: 360 });
const input = createInput({ target: canvas, actions: { restart: { keys: ["KeyR"] } }, mapPointer: display.toWorld });

const GROUND_TOP = 320;
const CANNON = { x: 64, y: GROUND_TOP - 12 };
const TNT = { threshold: 320, radius: 130, impulse: 900 };

// The layout is the level: what a restart rebuilds. Placing modes append to
// it, which is the entire level editor.
const layout = [
  { kind: "crate", x: 522, y: 302 }, { kind: "crate", x: 558, y: 302 }, { kind: "crate", x: 594, y: 302 },
  { kind: "crate", x: 540, y: 266 }, { kind: "crate", x: 576, y: 266 },
  { kind: "crate", x: 558, y: 230 },
  { kind: "tnt", x: 558, y: 195 },
  { kind: "tnt", x: 656, y: 303 },
];

function buildWorld() {
  // Bounds cull the cannonballs that sail off, so endless firing stays cheap.
  const world = createPhysicsWorld({ bounds: { minX: 0, minY: 0, maxX: 720, maxY: 360 } });
  world.addBox({ x: 360, y: GROUND_TOP + 20, width: 2000, height: 40, static: true, friction: 0.8 });
  return world;
}

const makeFlash = (x = 0, y = 0) => ({ x, y, age: 0 });
let world = buildWorld();
let tntIds = new Set();
let flashes = [makeFlash()].slice(0, 0);
let aim = -0.45;
let mode = "fire";
let shots = 0;
let status = "Click the field to fire. R restarts.";

function place(kind = "crate", x = 0, y = 0) {
  if (kind === "tnt") {
    const body = world.addBox({ x, y, width: 34, height: 34, friction: 0.5, data: { kind: "tnt" } });
    tntIds.add(body.id);
    return;
  }
  world.addBox({ x, y, width: 36, height: 36, friction: 0.45, data: { kind: "crate" } });
}

function restart() {
  world = buildWorld();
  tntIds = new Set();
  flashes = [];
  shots = 0;
  for (const piece of layout) place(piece.kind, piece.x, piece.y);
  status = "Fresh level. Click the field to fire.";
}
restart();

function fire() {
  const tipX = CANNON.x + Math.cos(aim) * 40;
  const tipY = CANNON.y + Math.sin(aim) * 40;
  world.addCircle({
    x: tipX, y: tipY, radius: 9, density: 5, friction: 0.3, restitution: 0.25,
    velocity: { x: Math.cos(aim) * 780, y: Math.sin(aim) * 780 },
  });
  shots += 1;
  status = shots + (shots === 1 ? " shot fired." : " shots fired.");
}

function setMode(next = "fire") {
  mode = next;
  fireControl.disabled = mode === "fire";
  crateControl.disabled = mode === "crate";
  tntControl.disabled = mode === "tnt";
  status = mode === "fire" ? "Click the field to fire." : "Click the field to place " + (mode === "tnt" ? "TNT" : "crates") + ". R rebuilds this layout.";
}
fireControl.addEventListener("click", () => setMode("fire"));
crateControl.addEventListener("click", () => setMode("crate"));
tntControl.addEventListener("click", () => setMode("tnt"));
restartButton.addEventListener("click", restart);
input.onPress("restart", restart);

canvas.addEventListener("pointerdown", (event) => {
  canvas.focus({ preventScroll: true });
  if (mode === "fire") { fire(); return; }
  const point = display.toWorld(event.clientX, event.clientY);
  const piece = { kind: mode, x: Math.round(point.x), y: Math.round(point.y) };
  layout.push(piece);
  place(piece.kind, piece.x, piece.y);
  status = (mode === "tnt" ? "TNT" : "Crate") + " placed — it is part of the layout now.";
});

createLoop({
  fixedStep: 1 / 120,
  update(step) {
    input.poll();
    const pointer = input.pointer;
    if (pointer.active) {
      // The cannon follows the pointer, kept to firing angles.
      aim = Math.max(-1.35, Math.min(0.35, Math.atan2(pointer.y - CANNON.y, pointer.x - CANNON.x)));
    }
    world.step(step);
    // The one explosive rule: TNT hit harder than the threshold detonates.
    // The blast can slam other TNT hard enough to chain on later steps.
    const exploded = [];
    for (const event of world.drainEvents()) {
      if (event.type !== "contact" || event.impulse < TNT.threshold) continue;
      if (tntIds.has(event.a)) exploded.push(event.a);
      if (tntIds.has(event.b)) exploded.push(event.b);
    }
    for (const id of exploded) {
      const bomb = world.body(id);
      if (!bomb || !tntIds.delete(id)) continue;
      world.remove(id);
      world.explode({ x: bomb.x, y: bomb.y, radius: TNT.radius, impulse: TNT.impulse });
      flashes.push(makeFlash(bomb.x, bomb.y));
      status = "Boom.";
    }
    for (const flash of flashes) flash.age += step;
    flashes = flashes.filter((flash) => flash.age < 0.45);
  },
  render() {
    display.clear("#07111f");
    const draw = display.context;
    draw.fillStyle = "#294664";
    draw.fillRect(0, GROUND_TOP, 720, 40);
    for (const body of world.bodies) {
      if (body.static) continue;
      draw.save();
      draw.translate(body.x, body.y);
      draw.rotate(body.angle);
      if (body.shape === "circle") {
        draw.fillStyle = "#65d6c3";
        draw.beginPath();
        draw.arc(0, 0, body.radius ?? 9, 0, Math.PI * 2);
        draw.fill();
      } else {
        const w = body.width ?? 36;
        const h = body.height ?? 36;
        const isTnt = tntIds.has(body.id);
        draw.fillStyle = isTnt ? "#d95d45" : "#3f6288";
        draw.fillRect(-w / 2, -h / 2, w, h);
        draw.strokeStyle = isTnt ? "#ffb4a4" : "#7ea1c9";
        draw.lineWidth = 2;
        draw.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
        if (isTnt) { draw.fillStyle = "#ffe28a"; draw.fillRect(-2, -h / 2 - 4, 4, 4); }
      }
      draw.restore();
    }
    // The cannon: a wedge base and a barrel following the aim.
    draw.save();
    draw.translate(CANNON.x, CANNON.y);
    draw.fillStyle = "#1d3a55";
    draw.beginPath();
    draw.arc(0, 0, 16, 0, Math.PI * 2);
    draw.fill();
    draw.rotate(aim);
    draw.fillStyle = "#b9c8dd";
    draw.fillRect(0, -5, 40, 10);
    draw.restore();
    for (const flash of flashes) {
      const spread = flash.age / 0.45;
      draw.strokeStyle = "rgba(255, 226, 138, " + (1 - spread).toFixed(3) + ")";
      draw.lineWidth = 4 - spread * 3;
      draw.beginPath();
      draw.arc(flash.x, flash.y, 16 + spread * TNT.radius, 0, Math.PI * 2);
      draw.stroke();
    }
    const resting = world.bodies.filter((body) => body.sleeping).length;
    outputElement.textContent = status + " · " + (world.count - 1) + " bodies, " + resting + " asleep";
  },
}).start();
` }),
  "arcade.hud": () => ({ stage: `<p class="play-hint">Pick a preset, then play: the buttons change the values a game sends from its render pass, and the HUD shows them. Edit the stylesheet and press Apply to restyle it live — every class and <code>--hud-*</code> token it uses is a published hook.</p>
<div class="demo-controls" id="hud-presets"></div>
<div class="demo-controls">
  <button id="hud-score">Score +250</button>
  <button id="hud-hit">Take a hit</button>
  <button id="hud-life">Lose a life</button>
  <button id="hud-wave">Next wave</button>
  <button id="hud-reset">Reset</button>
</div>
<div id="hud-stage" style="position:relative;width:100%;max-width:640px;aspect-ratio:16/9;background:#0b0d14;border-radius:6px;overflow:hidden">
  <canvas id="hud-canvas" width="640" height="360" style="position:absolute;inset:0;width:100%;height:100%"></canvas>
  <div id="hud-overlay" style="position:absolute;inset:0"></div>
</div>
<label style="display:block;margin-top:12px;color:#b9c8dd">Author CSS<textarea id="hud-css" rows="6" spellcheck="false" style="display:block;width:100%;max-width:640px;margin-top:6px;font-family:ui-monospace,monospace;font-size:.9em"></textarea></label>
<div class="demo-controls" style="margin-top:8px"><button id="hud-apply">Apply CSS</button><button id="hud-export">Export .hud.json</button></div>
<pre id="output">Loading…</pre>`, source: `// A HUD over the hud module: five presets, the values a game would send,
// and a stylesheet box that restyles the live HUD without touching a node.
//
// The module owns what a HUD IS -- the readouts, the slots, the tokens,
// the DOM and its hooks, and the rules for author CSS. This page owns a
// tiny fake game (a ship, a starfield, a score that drifts) and the buttons
// that move its numbers. Values reach the HUD from the render pass, after
// the fixed step and never inside it: a HUD is presentation.
//
// This file is written as demo.js for plain browser modules and as demo.ts
// for TypeScript, so it carries no type annotations: every value below gets
// its type from a guard, a default or the module's own declarations, which
// is what lets the same text pass a project's strict tsc.
import { createLoop } from "@ccllc/arcade/core";
import { HUD_HOOKS, createHudPreset, defineHudFormat, hudPresetNames, mountHud, normalizeHud, sanitizeHudCss } from "@ccllc/arcade/hud";

const presetBar = document.querySelector("#hud-presets");
const canvas = document.querySelector("#hud-canvas");
const overlay = document.querySelector("#hud-overlay");
const cssBox = document.querySelector("#hud-css");
const output = document.querySelector("#output");
if (!(canvas instanceof HTMLCanvasElement) || !(overlay instanceof HTMLElement) ||
    !(cssBox instanceof HTMLTextAreaElement) || !(output instanceof HTMLElement)) {
  throw new Error("The HUD demo page is missing its elements.");
}
const draw = canvas.getContext("2d");
if (!draw) throw new Error("This browser has no 2D canvas.");
const format = defineHudFormat({ report: (name, data) => console.debug(name, data) });

// -- the fake game: what a real one exposes after each step --------------
const game = { score: 0, hiscore: 0, wave: 1, lives: 3, health: 100, ammo: 8, time: 0, bonus: 0, flash: 0, message: "READY", messageFor: 2 };
const reset = () => Object.assign(game, { score: 0, wave: 1, lives: 3, health: 100, ammo: 8, time: 0, bonus: 0, flash: 0, message: "READY", messageFor: 2 });
const hit = () => { game.health = Math.max(0, game.health - 20); game.flash = 0.25; if (game.health === 0) loseLife(); };
const loseLife = () => { game.lives = Math.max(0, game.lives - 1); game.health = 100; game.message = game.lives ? "OUCH" : "GAME OVER"; game.messageFor = 1.5; };
const nextWave = () => { game.wave += 1; game.bonus += 500; game.ammo = 8; game.message = "WAVE " + game.wave; game.messageFor = 2; };
document.querySelector("#hud-score")?.addEventListener("click", () => { game.score += 250; });
document.querySelector("#hud-hit")?.addEventListener("click", hit);
document.querySelector("#hud-life")?.addEventListener("click", loseLife);
document.querySelector("#hud-wave")?.addEventListener("click", nextWave);
document.querySelector("#hud-reset")?.addEventListener("click", reset);

// Every id any preset uses, so switching presets always finds its values.
// A bar is a value and its maximum; the object form says so by name.
const values = () => ({
  score: Math.round(game.score), hiscore: Math.round(game.hiscore), wave: game.wave, lives: game.lives,
  health: { value: game.health, max: 100 }, ammo: game.ammo, time: game.time, bonus: game.bonus,
  ball: game.lives, multiplier: game.wave, coins: Math.floor(game.score / 100) % 100,
  hearts: game.lives, world: "WORLD " + game.wave + "-1", objective: "Reach the gate",
  message: game.messageFor > 0 ? game.message : "",
});

// -- the HUD --------------------------------------------------------------
let hud = createHudPreset("Arcade");
const view = mountHud(overlay, hud, { report: (name, data) => console.debug(name, data) });

// A real game sends only the ids its own HUD document has; this page keeps
// every preset's, so it sends the current preset's share of them.
const sent = () => {
  const ids = new Set(hud.fields.map((field) => field.id));
  return Object.fromEntries(Object.entries(values()).filter(([id]) => ids.has(id)));
};

// An arrow function rather than a declaration: a declaration is hoisted
// above the guard on the page's elements, so TypeScript would no longer
// know cssBox is the textarea. The default gives the name its type.
const choose = (name = "Arcade") => {
  hud = createHudPreset(name);
  cssBox.value = hud.css;
  view.apply(hud);
  for (const button of presetBar?.querySelectorAll("button") ?? []) button.disabled = button.textContent === name;
};
for (const name of hudPresetNames()) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name;
  button.addEventListener("click", () => choose(name));
  presetBar?.append(button);
}
choose();

document.querySelector("#hud-apply")?.addEventListener("click", () => {
  const verdict = sanitizeHudCss(cssBox.value);
  if (verdict.rejected.length) {
    output.textContent = "CSS refused: " + verdict.rejected.join(", ");
    return;
  }
  hud = normalizeHud({ ...hud, css: verdict.css });
  view.apply(hud);
  output.textContent = "CSS applied. Hooks: " + HUD_HOOKS.slice(0, 10).map((hook) => hook.hook).join("  ");
});
document.querySelector("#hud-export")?.addEventListener("click", () => {
  // A saved file is the HUD inside the format's envelope, which create adds.
  output.textContent = "Saved " + format.download(format.create(hud), hud.name);
});

// -- the loop: fixed steps for the game, the HUD fed from render -----------
const stars = Array.from({ length: 70 }, (_, index) => ({ x: (index * 97) % 640, y: (index * 61) % 360, z: 1 + (index % 3) }));
createLoop({
  update(dt) {
    game.time += dt;
    game.score += dt * 40; // a float: a 1/120 s step times 40 rounds to nothing
    game.hiscore = Math.max(game.hiscore, game.score);
    game.messageFor = Math.max(0, game.messageFor - dt);
    game.flash = Math.max(0, game.flash - dt);
    for (const star of stars) { star.x -= dt * 40 * star.z; if (star.x < 0) star.x += 640; }
  },
  render() {
    draw.fillStyle = game.flash > 0 ? "#3a1020" : "#0b0d14";
    draw.fillRect(0, 0, 640, 360);
    draw.fillStyle = "#9ab";
    for (const star of stars) draw.fillRect(star.x, star.y, star.z, star.z);
    const y = 180 + Math.sin(game.time * 1.7) * 60;
    draw.fillStyle = "#ffd166";
    draw.beginPath(); draw.moveTo(70, y - 12); draw.lineTo(110, y); draw.lineTo(70, y + 12); draw.closePath(); draw.fill();
    view.update(sent());
    if (!output.textContent?.startsWith("CSS")) output.textContent = "HUD " + hud.name + " · " + hud.fields.length + " readouts · score " + Math.round(game.score);
  },
}).start();
` }),
  "arcade.burst": () => ({ stage: `<p class="play-hint">Pick a preset, drag the sliders, and click the field to set one off. The same document is drawn smooth on the left and as pixel art on the right — one recipe, two looks. Export the current frame as SVG, or bake the whole thing into a sprite sheet.</p>
<div class="demo-controls" id="burst-presets"></div>
<div class="demo-controls">
  <label>Particles <input id="burst-count" type="range" min="1" max="120" step="1" /></label>
  <label>Speed <input id="burst-speed" type="range" min="10" max="500" step="10" /></label>
  <label>Gravity <input id="burst-gravity" type="range" min="-300" max="900" step="20" /></label>
  <label>Life <input id="burst-life" type="range" min="10" max="200" step="5" /></label>
  <label>Pixel grid <input id="burst-grid" type="range" min="1" max="8" step="1" /></label>
</div>
<div class="demo-controls">
  <button id="burst-fire">Fire (or click a field)</button>
  <button id="burst-svg">Export this frame as SVG</button>
  <button id="burst-bake">Bake a sprite sheet</button>
</div>
<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start">
  <figure style="margin:0;flex:1 1 300px"><figcaption style="opacity:.7;font-size:.9em;margin-bottom:4px">Vector</figcaption><canvas id="burst-smooth" width="320" height="260" style="width:100%;max-width:320px;display:block"></canvas></figure>
  <figure style="margin:0;flex:1 1 300px"><figcaption style="opacity:.7;font-size:.9em;margin-bottom:4px">Pixel art</figcaption><canvas id="burst-pixel" width="320" height="260" style="width:100%;max-width:320px;display:block;image-rendering:pixelated"></canvas></figure>
</div>
<canvas id="burst-sheet" width="640" height="64" aria-label="Baked sprite sheet" style="max-width:100%;margin-top:12px;image-rendering:pixelated"></canvas>
<pre id="output">Loading…</pre>`, source: `// An explosion designer over the burst module: presets, live sliders, and
// the SAME document drawn two ways at once — smooth vector shapes on the
// left, pixel-snapped and palette-quantized on the right. That is the
// module's central claim made visible: bake, not branch. One recipe, one
// frame, several emitters.
//
// The module owns everything that decides what an explosion IS. This page
// owns the sliders, the two canvases, and the export buttons.
import { createLoop } from "@ccllc/arcade/core";
import {
  advanceBurst,
  bakeBurstSheet,
  burstDuration,
  burstFrame,
  burstPresetNames,
  burstToSvg,
  createBurstPreset,
  createBurstRuntime,
  drawBurst,
  normalizeBurst,
} from "@ccllc/arcade/burst";

const presetBar = document.querySelector("#burst-presets");
const smoothCanvas = document.querySelector("#burst-smooth");
const pixelCanvas = document.querySelector("#burst-pixel");
const sheetCanvas = document.querySelector("#burst-sheet");
const output = document.querySelector("#output");
const fireButton = document.querySelector("#burst-fire");
const svgButton = document.querySelector("#burst-svg");
const bakeButton = document.querySelector("#burst-bake");
const sliders = {
  count: document.querySelector("#burst-count"),
  speed: document.querySelector("#burst-speed"),
  gravity: document.querySelector("#burst-gravity"),
  life: document.querySelector("#burst-life"),
  grid: document.querySelector("#burst-grid"),
};
if (!(smoothCanvas instanceof HTMLCanvasElement) || !(pixelCanvas instanceof HTMLCanvasElement) ||
    !(sheetCanvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(presetBar instanceof HTMLElement) || !(fireButton instanceof HTMLButtonElement) ||
    !(svgButton instanceof HTMLButtonElement) || !(bakeButton instanceof HTMLButtonElement)) {
  throw new Error("Demo host is incomplete");
}
// Fresh consts carry the narrowed element types into the closures below.
const outputLine = output;
const smooth = smoothCanvas;
const pixel = pixelCanvas;
const sheet = sheetCanvas;
const smoothCtx = smooth.getContext("2d");
const pixelCtx = pixel.getContext("2d");
const sheetCtx = sheet.getContext("2d");
if (!smoothCtx || !pixelCtx || !sheetCtx) throw new Error("This browser has no 2D canvas");

let burst = createBurstPreset("Blast");
let grid = 3;
let note = "Blast · click a field to set one off";
const live = [createBurstRuntime(burst)].slice(0, 0);

// -- presets, from the module's own list rather than a copy of it --
const presetButtons = burstPresetNames().map((name) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name;
  button.addEventListener("click", () => choose(name));
  presetBar.append(button);
  return { name, button };
});

function readSliders() {
  return {
    count: Number(sliders.count instanceof HTMLInputElement ? sliders.count.value : 24),
    speed: Number(sliders.speed instanceof HTMLInputElement ? sliders.speed.value : 120),
    gravity: Number(sliders.gravity instanceof HTMLInputElement ? sliders.gravity.value : 240),
    life: Number(sliders.life instanceof HTMLInputElement ? sliders.life.value : 55) / 100,
  };
}

function showSliders() {
  // The sliders describe the FIRST moving layer, which is the one an
  // author is nearly always tuning; a full editor gets a layer list.
  const layer = burst.layers.find((entry) => entry.kind === "spark" || entry.kind === "smoke" || entry.kind === "shard")
    ?? burst.layers[0];
  if (!layer) return;
  if (sliders.count instanceof HTMLInputElement) sliders.count.value = String(layer.count);
  if (sliders.speed instanceof HTMLInputElement) sliders.speed.value = String(Math.round(layer.speed));
  if (sliders.gravity instanceof HTMLInputElement) sliders.gravity.value = String(Math.round(layer.gravity));
  if (sliders.life instanceof HTMLInputElement) sliders.life.value = String(Math.round(layer.life * 100));
  if (sliders.grid instanceof HTMLInputElement) sliders.grid.value = String(grid);
}

function applySliders() {
  const values = readSliders();
  if (sliders.grid instanceof HTMLInputElement) grid = Number(sliders.grid.value) || 1;
  const target = burst.layers.find((entry) => entry.kind === "spark" || entry.kind === "smoke" || entry.kind === "shard")
    ?? burst.layers[0];
  if (!target) return;
  // Edited through normalize, so the sliders cannot put the document into
  // a state a saved file could not also be in.
  burst = normalizeBurst({
    ...burst,
    layers: burst.layers.map((layer) => (layer === target
      ? { ...layer, count: values.count, speed: values.speed, gravity: values.gravity, life: values.life }
      : layer)),
  });
  note = burst.name + " · " + values.count + " particles, " + burstDuration(burst).toFixed(2) + "s";
}

for (const slider of Object.values(sliders)) {
  if (slider instanceof HTMLInputElement) slider.addEventListener("input", () => { applySliders(); fire(); });
}

// Defaults rather than type annotations throughout: this source is emitted
// as both .js and .ts, so annotations are unavailable and a default is what
// the strict build infers from.
function choose(name = "Blast") {
  burst = createBurstPreset(name);
  for (const entry of presetButtons) entry.button.disabled = entry.name === name;
  showSliders();
  note = burst.name + " · " + burstDuration(burst).toFixed(2) + "s";
  fire();
}

function fire(x = 160, y = 140) {
  live.push(createBurstRuntime(burst, x, y));
  if (live.length > 6) live.shift();
}

fireButton.addEventListener("click", () => fire());
for (const canvas of [smooth, pixel]) {
  canvas.addEventListener("pointerdown", (event) => {
    const rect = canvas.getBoundingClientRect();
    fire((event.clientX - rect.left) * (320 / rect.width), (event.clientY - rect.top) * (260 / rect.height));
  });
}

svgButton.addEventListener("click", () => {
  // The frame on screen, as a standalone vector file.
  const svg = burstToSvg(burst, 0.12, { size: 128 });
  outputLine.textContent = svg.length + " bytes of SVG for the frame at 0.12s:\\n\\n" + svg.slice(0, 600) +
    (svg.length > 600 ? "\\n…" : "");
});

bakeButton.addEventListener("click", () => {
  const baked = bakeBurstSheet(burst, {
    createCanvas: (width, height) => {
      const made = document.createElement("canvas");
      made.width = width;
      made.height = height;
      return made;
    },
    fps: 20,
    size: 64,
    pixelGrid: grid,
    palette: burst.palette,
  });
  sheet.width = Math.min(1280, baked.canvas.width);
  sheet.height = baked.size;
  sheetCtx.clearRect(0, 0, sheet.width, sheet.height);
  sheetCtx.drawImage(baked.canvas, 0, 0);
  outputLine.textContent = "Baked " + baked.frames + " frames at " + baked.size + "px, " +
    baked.fps + "fps — " + baked.duration.toFixed(2) + "s of explosion as one texture. " +
    "A game blits a cell per frame instead of drawing " + burst.layers.length + " layers of particles.";
});

// One painter, called twice. The two canvases differ ONLY in the options
// handed to drawBurst, which is the module's whole claim in four lines:
// same document, same frame, two looks.
const paint = (ctx = smoothCtx, isPixel = false) => {
  ctx.fillStyle = "#07111f";
  ctx.fillRect(0, 0, 320, 260);
  for (const runtime of live) {
    drawBurst(ctx, burstFrame(runtime), isPixel ? { pixelGrid: grid, palette: burst.palette } : {});
  }
};

choose("Blast");

createLoop({
  fixedStep: 1 / 60,
  update(step) {
    for (let index = live.length - 1; index >= 0; index -= 1) {
      const runtime = live[index];
      if (!runtime) continue;
      if (!advanceBurst(runtime, step)) live.splice(index, 1);
    }
  },
  render() {
    paint(smoothCtx, false);
    paint(pixelCtx, true);
    outputLine.textContent = note + " · " + live.length + " playing";
  },
}).start();
` }),
  "arcade.render": () => ({ stage: `<p class="play-hint">The game still draws its original 240×120 framebuffer. These buttons change only the final presentation pass.</p>
<div class="demo-controls" aria-label="Pixel presentation filter">
  <button data-filter="none">Raw pixels</button>
  <button data-filter="source-scanlines">Source scanlines</button>
  <button data-filter="display-scanlines">Display scanlines</button>
  <button data-filter="lcd-grid">LCD grid</button>
  <button data-filter="crt">CRT tube</button>
</div>
<canvas id="game" width="720" height="360" aria-label="Pixel presentation demo"></canvas>
<p id="output" class="status">Starting…</p>`, source: `// Draw the original engine to a fixed-size source, then present that image.
import { createLoop } from "@ccllc/arcade/core";
import { createPixelPresenter, createSpriteCache } from "@ccllc/arcade/render";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const source = document.createElement("canvas");
source.width = 240; source.height = 120;
const draw = source.getContext("2d");
if (!draw) throw new Error("This browser did not provide a 2d source canvas");
const overlay = document.createElement("canvas");
overlay.width = 720; overlay.height = 360;
const modern = overlay.getContext("2d");
if (!modern) throw new Error("This browser did not provide a 2d overlay canvas");
const presenter = createPixelPresenter(canvas, { width: 240, height: 120, filter: "source-scanlines", scaleMode: "integer" });
const cache = createSpriteCache({ pageSize: 256 });
const ship = cache.sprite("mint-ship-v2", 18, 14, (sprite) => {
  sprite.fillStyle = "#65d6c3"; sprite.fillRect(8, 0, 2, 2); sprite.fillRect(6, 2, 6, 4); sprite.fillRect(3, 6, 12, 3); sprite.fillRect(0, 9, 18, 3); sprite.fillStyle = "#d9fff8"; sprite.fillRect(8, 4, 2, 3); sprite.fillStyle = "#f2b84b"; sprite.fillRect(5, 12, 3, 2); sprite.fillRect(10, 12, 3, 2);
});
for (const button of document.querySelectorAll("[data-filter]")) {
  if (!(button instanceof HTMLButtonElement)) continue;
  button.addEventListener("click", () => {
    const selected = button.dataset.filter;
    if (selected === "none" || selected === "source-scanlines" || selected === "display-scanlines" || selected === "lcd-grid" || selected === "crt") presenter.configure({ filter: selected });
  });
}
let time = 0;
createLoop({ update(dt) { time += dt; }, render() {
  draw.fillStyle = "#07111f"; draw.fillRect(0, 0, 240, 120);
  draw.fillStyle = "#183351";
  for (let x = 0; x < 240; x += 16) draw.fillRect(x, 88 + (x % 32 ? 4 : 0), 12, 32);
  for (let index = 0; index < 24; index += 1) {
    const x = (index * 37 + Math.round(time * (9 + index % 3))) % 260 - 18;
    const y = 7 + index % 6 * 13 + Math.round(Math.sin(time * 2 + index) * 2);
    cache.draw(draw, ship, x, y);
  }
  modern.clearRect(0, 0, 720, 360);
  modern.fillStyle = "rgba(7, 17, 31, 0.72)"; modern.fillRect(18, 16, 270, 34);
  modern.strokeStyle = "rgba(101, 214, 195, 0.9)"; modern.lineWidth = 2; modern.strokeRect(18, 16, 270, 34);
  modern.fillStyle = "#d9fff8"; modern.font = "bold 15px system-ui"; modern.fillText("ORIGINAL CORE  /  MODERN HUD", 32, 38);
  const targetX = 570 + Math.cos(time) * 54; const targetY = 180 + Math.sin(time * 1.4) * 70;
  modern.strokeStyle = "#f2b84b"; modern.beginPath(); modern.arc(targetX, targetY, 18, 0, Math.PI * 2); modern.moveTo(targetX - 27, targetY); modern.lineTo(targetX + 27, targetY); modern.moveTo(targetX, targetY - 27); modern.lineTo(targetX, targetY + 27); modern.stroke();
  presenter.present(source, { overlay });
  output.textContent = presenter.backend + " · " + presenter.settings.filter + " · 24 draws · " + cache.bakes + " cached bake";
} }).start();
` }),
  "arcade.patterns": () => ({ stage: STAGES.canvas, source: `// The authored pattern document and the game use this same deterministic engine.
import { createLoop } from "@ccllc/arcade/core";
import { createDisplay } from "@ccllc/arcade/platform";
import { advanceBulletPattern, advancePatternProjectiles, createBulletPatternRuntime, createPatternPreset } from "@ccllc/arcade/patterns";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const display = createDisplay(canvas, { designWidth: 720, designHeight: 360 });
const pattern = createPatternPreset("Spiral");
const runtime = createBulletPatternRuntime(pattern);
let projectiles = advanceBulletPattern(runtime, pattern, 0, { origin: { x: 360, y: 180 }, currentProjectiles: 0 });
createLoop({ fixedStep: 1 / 60, update(step) {
  projectiles.push(...advanceBulletPattern(runtime, pattern, step, { origin: { x: 360, y: 180 }, currentProjectiles: projectiles.length }));
  projectiles = advancePatternProjectiles(projectiles, step, { width: 720, height: 360, margin: 30 });
}, render() {
  display.clear("#07111f");
  for (const shot of projectiles) { display.context.fillStyle = shot.color; display.context.beginPath(); display.context.arc(shot.x, shot.y, shot.radius, 0, Math.PI * 2); display.context.fill(); }
  output.textContent = pattern.name + " · " + projectiles.length + " live projectiles";
} }).start();
` }),
  "arcade.telemetry": () => ({ stage: STAGES.buttons, source: `// Telemetry is opt-in. This demo intercepts the payload instead of sending it.
import { createTelemetry } from "@ccllc/arcade/telemetry";

const eventButton = document.querySelector("#primary");
const flushButton = document.querySelector("#secondary");
const output = document.querySelector("#output");
if (!(eventButton instanceof HTMLButtonElement) || !(flushButton instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
eventButton.textContent = "Record event"; flushButton.textContent = "Inspect flush";
const telemetry = createTelemetry({ app: "builder-demo", enabled: true, endpoint: "local-preview", send(_endpoint, payload) { output.textContent = JSON.stringify(payload, null, 2); return true; } });
eventButton.addEventListener("click", () => { telemetry.event("demo.clicked", { source: "button" }); output.textContent = telemetry.pending + " buffered event(s). Nothing has left this page."; });
flushButton.addEventListener("click", async () => { await telemetry.flush(); });
` }),
  "genre.shmup": () => ({ stage: STAGES.canvas, source: `// The genre package owns deterministic world rules; this page owns only input and drawing.
import { createLoop } from "@ccllc/arcade/core";
import { createDisplay } from "@ccllc/arcade/platform";
import { createWorld, emptyLevel, idleInput, makeItem } from "@ccllc/arcade/shmup";

const canvas = document.querySelector("#game"); const output = document.querySelector("#output");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const display = createDisplay(canvas, { designWidth: 720, designHeight: 360 });
const level = emptyLevel("Builder sector"); level.length = 1600;
level.items.push(makeItem("scout", 640, 110), makeItem("brute", 880, 250), makeItem("asteroid", 1120, 170));
const world = createWorld(level);
createLoop({ fixedStep: 1 / 60, update(step) { world.step(step, idleInput()); }, render() {
  display.clear("#07111f"); const draw = display.context;
  draw.fillStyle = "#65d6c3"; draw.fillRect(world.state.player.x * .55, world.state.player.y * .55, 24, 18);
  draw.fillStyle = "#ff7a61"; for (const enemy of world.state.enemies) if (enemy.alive) draw.fillRect((enemy.x - world.state.camera) * .55, enemy.y * .55, 22, 22);
  output.textContent = "progress " + world.state.progress.toFixed(1) + "% · " + world.state.enemies.filter((enemy) => enemy.alive).length + " enemies";
} }).start();
` }),
  "genre.runnjump": () => ({ stage: '<div class="demo-controls"><button id="restart">Restart level</button><span>Click the play field, then use arrows to move and Z or Space to jump.</span></div><canvas id="game" width="720" height="360" tabindex="0" aria-label="Playable 2DRunNJump demo. Arrows move; Z or Space jumps."></canvas><p id="output" class="status">Click the play field to start.</p>', source: `// The package owns the deterministic platformer rules. This page supplies a
// compact authored level, translates controls into one pad, and draws state.
import { createLoop } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import { createStage, neutralInput, normalizeGame } from "@ccllc/arcade/runnjump";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restart = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) || !(restart instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
const display = createDisplay(canvas, { designWidth: 640, designHeight: 320 });

// This is authored data, not special demo logic: twenty columns, ten rows,
// with a ladder, platforms, hazards, pickups, enemies, a spring, and a goal.
const rows = [
  "....................",
  "....................",
  "....................",
  "...........#####....",
  ".....H..............",
  "#####H#####.........",
  ".....H..............",
  ".....H........^^....",
  "....................",
  "####################",
];
const cells = rows.flatMap((row) => [...row].map((mark) =>
  mark === "#" ? 1 : mark === "H" ? 3 : mark === "^" ? 4 : 0
));
const game = normalizeGame({ name: "Builder platformer", levels: [{
  name: "Try the stage", cols: 20, rows: 10, tiles: cells, walls: "solid",
  camera: { mode: "fixed", viewCols: 20, viewRows: 10 },
  spawns: [{ x: 20, y: 120 }],
  actors: [
    { id: "coin-1", defId: "coin", x: 105, y: 75, dir: 1 },
    { id: "walker-1", defId: "walker", x: 180, y: 118, dir: -1 },
    { id: "spring-1", defId: "spring", x: 245, y: 134, dir: 1 },
    { id: "goal-1", defId: "goal", x: 280, y: 42, dir: 1 },
  ],
}] });
let stage = createStage(game);
const input = createInput({ target: canvas, actions: {
  left: { keys: ["ArrowLeft", "KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  up: { keys: ["ArrowUp", "KeyW"] }, down: { keys: ["ArrowDown", "KeyS"] },
  jump: { keys: ["KeyZ", "Space"], pad: { buttons: [0] } },
  run: { keys: ["KeyX", "ShiftLeft"], pad: { buttons: [2] } },
} });
canvas.addEventListener("pointerdown", () => canvas.focus());
restart.addEventListener("click", () => { stage = createStage(game); canvas.focus(); });

function currentPad() {
  return { ...neutralInput(),
    left: input.isDown("left"), right: input.isDown("right"),
    up: input.isDown("up"), down: input.isDown("down"),
    jump: input.isDown("jump"), run: input.isDown("run"),
  };
}

createLoop({ fixedStep: 1 / 60, update(step) {
  input.poll();
  if (!stage.state.outcome) stage.step(step, [currentPad()]);
}, render() {
  display.clear("#07111f");
  const draw = display.context;
  const scale = 2;
  const tile = stage.field.tileSize;
  for (let row = 0; row < stage.field.rows; row += 1) for (let col = 0; col < stage.field.cols; col += 1) {
    const value = stage.field.tiles[row * stage.field.cols + col];
    if (!value) continue;
    const x = col * tile * scale; const y = row * tile * scale;
    if (value === 3) {
      draw.strokeStyle = "#65d6c3"; draw.lineWidth = 3;
      draw.strokeRect(x + 10, y, 12, tile * scale);
      draw.beginPath(); draw.moveTo(x + 10, y + 10); draw.lineTo(x + 22, y + 10); draw.moveTo(x + 10, y + 22); draw.lineTo(x + 22, y + 22); draw.stroke();
    } else if (value === 4) {
      draw.fillStyle = "#ff7a61"; draw.beginPath(); draw.moveTo(x, y + 32); draw.lineTo(x + 8, y + 8); draw.lineTo(x + 16, y + 32); draw.lineTo(x + 24, y + 8); draw.lineTo(x + 32, y + 32); draw.fill();
    } else {
      draw.fillStyle = "#294664"; draw.fillRect(x, y, tile * scale, tile * scale); draw.fillStyle = "#3c607f"; draw.fillRect(x, y, tile * scale, 4);
    }
  }
  for (const actor of stage.state.actors) {
    if (!actor.alive || !actor.started || actor.hidden) continue;
    draw.fillStyle = actor.defId === "goal" ? "#7bd88f" : actor.kind === "pickup" ? "#ffcf5c" : "#ff7a61";
    draw.fillRect(actor.x * scale, actor.y * scale, actor.w * scale, actor.h * scale);
  }
  const player = stage.state.players[0];
  if (player?.alive) { draw.fillStyle = "#65d6c3"; draw.fillRect(player.x * scale, player.y * scale, player.w * scale, player.h * scale); }
  if (document.activeElement !== canvas) {
    draw.fillStyle = "#07111fcc"; draw.fillRect(110, 135, 420, 50); draw.fillStyle = "#e9f0ff"; draw.font = "20px system-ui"; draw.fillText("Click to play · arrows move · Z jumps", 145, 167);
  }
  output.textContent = (document.activeElement === canvas ? "Playing" : "Waiting for focus")
    + " · tick " + stage.state.tick + " · coins " + stage.state.coins + " · lives " + stage.state.lives
    + (stage.state.outcome ? " · " + stage.state.outcome.result : "");
} }).start();
` }),
  "genre.cannon": () => ({ stage: `<p class="play-hint">Aim with your pointer — distance from the cannon is the charge — and click to fire. One ball flies at a time; the turn resolves when it settles. Break both marked targets before the shots run out. R (or the button) restarts.</p>
<div class="demo-controls"><button id="restart">Restart (R)</button></div>
<canvas id="game" width="720" height="360" tabindex="0" aria-label="Cannon siege demo. Aim with the pointer, click to fire, R restarts."></canvas>
<p id="output" class="status">Loading…</p>`, source: `// A complete siege round over the cannon genre package. The module owns the
// game — materials, damage, TNT, targets, ammunition, turns, score, outcome —
// and this page owns only three things: turning the pointer into a quantized
// aim stick, drawing the bodies, and answering the drained events.
import { createLoop, stickFromPointer } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import { createSiege, emptyCannonLevel, makeCannonBlock, neutralCannonInput } from "@ccllc/arcade/cannon";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restartButton = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputElement = output;

const display = createDisplay(canvas, { designWidth: 720, designHeight: 360 });
const input = createInput({ target: canvas, actions: { restart: { keys: ["KeyR"] } }, mapPointer: display.toWorld });

// The level is data — the same document a construction set would save. Two
// glass blocks are the targets; the cellar charge is the fun.
function buildLevel() {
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
}

let siege = createSiege(buildLevel());
const makeFlash = (x = 0, y = 0, radius = 0) => ({ x, y, radius, age: 0 });
let flashes = [makeFlash()].slice(0, 0);
let note = "Click the field to fire.";
let wantFire = false;

// The seat and its cannon, guarded once so every reader below stays simple.
function firstSeat() {
  const seat = siege.state.players[0];
  if (!seat) throw new Error("The siege lost its seat");
  return seat;
}
function emplacement() {
  const cannon = siege.level.cannons[0];
  if (!cannon) throw new Error("The siege lost its cannon");
  return cannon;
}

function restart() {
  siege = createSiege(buildLevel());
  flashes = [];
  note = "Fresh keep. Click the field to fire.";
}
restartButton.addEventListener("click", restart);
input.onPress("restart", restart);
canvas.addEventListener("pointerdown", () => {
  canvas.focus({ preventScroll: true });
  wantFire = true;
});

const STYLES = new Map([
  ["wood", { fill: "#8a5a33", line: "#c98d55" }],
  ["stone", { fill: "#5d6b7c", line: "#93a4b8" }],
  ["glass", { fill: "#3f8fa8", line: "#9fe0f2" }],
  ["metal", { fill: "#39414e", line: "#6b7686" }],
  ["tnt", { fill: "#d95d45", line: "#ffb4a4" }],
]);
const FALLBACK_STYLE = { fill: "#3f6288", line: "#7ea1c9" };

createLoop({
  fixedStep: 1 / 120,
  update(step) {
    input.poll();
    const pointer = input.pointer;
    const gun = emplacement();
    const pad = neutralCannonInput();
    if (pointer.active) {
      // The one input rule of the genre: quantize at the edge. The stick's
      // angle points the barrel and its magnitude — pointer distance over
      // range — is the charge, so aiming and charging are one gesture.
      pad.aim = stickFromPointer(gun.x, gun.y, pointer.x, pointer.y, { range: 240 });
    }
    pad.fire = wantFire;
    wantFire = false;
    siege.step(step, [pad]);
    for (const event of siege.drainEvents()) {
      if (event.type === "detonated") { flashes.push(makeFlash(event.x, event.y, event.radius)); note = "Boom."; }
      else if (event.type === "broke") note = event.target ? (event.fell ? "A target left the field!" : "A target down!") : "Crunch.";
      else if (event.type === "won") note = "The keep has fallen.";
      else if (event.type === "lost") note = "Out of shells. R restarts.";
    }
    for (const flash of flashes) flash.age += step;
    flashes = flashes.filter((flash) => flash.age < 0.45);
  },
  render() {
    display.clear("#07111f");
    const draw = display.context;
    draw.fillStyle = "#294664";
    draw.fillRect(0, 320, 720, 40);
    for (const body of siege.physics.bodies) {
      if (body.static) continue;
      const info = siege.blockInfo(body.id);
      draw.save();
      draw.translate(body.x, body.y);
      draw.rotate(body.angle);
      if (!info && body.shape === "circle") {
        // Not a block: a cannonball in flight or at rest.
        draw.fillStyle = "#65d6c3";
        draw.beginPath();
        draw.arc(0, 0, body.radius ?? 9, 0, Math.PI * 2);
        draw.fill();
        draw.restore();
        continue;
      }
      const style = (info && STYLES.get(info.material)) ?? FALLBACK_STYLE;
      // Accumulated damage reads as a darkening bruise.
      const bruise = 1 - siege.blockHealth(body.id);
      if (body.shape === "circle") {
        const radius = body.radius ?? 16;
        draw.fillStyle = style.fill;
        draw.beginPath(); draw.arc(0, 0, radius, 0, Math.PI * 2); draw.fill();
        if (bruise > 0) { draw.fillStyle = "rgba(0,0,0," + (bruise * 0.45).toFixed(3) + ")"; draw.beginPath(); draw.arc(0, 0, radius, 0, Math.PI * 2); draw.fill(); }
        draw.strokeStyle = info && info.target ? "#ffcf5c" : style.line;
        draw.lineWidth = info && info.target ? 3 : 2;
        draw.beginPath(); draw.arc(0, 0, radius - 1, 0, Math.PI * 2); draw.stroke();
      } else {
        const w = body.width ?? 36;
        const h = body.height ?? 36;
        draw.fillStyle = style.fill;
        draw.fillRect(-w / 2, -h / 2, w, h);
        if (bruise > 0) { draw.fillStyle = "rgba(0,0,0," + (bruise * 0.45).toFixed(3) + ")"; draw.fillRect(-w / 2, -h / 2, w, h); }
        draw.strokeStyle = info && info.target ? "#ffcf5c" : style.line;
        draw.lineWidth = info && info.target ? 3 : 2;
        draw.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
        if (info && info.material === "tnt") { draw.fillStyle = "#ffe28a"; draw.fillRect(-2, -h / 2 - 4, 4, 4); }
      }
      draw.restore();
    }
    // The cannon: a mount, a barrel on the seat's angle, a charge meter.
    const gun = emplacement();
    const seat = firstSeat();
    draw.save();
    draw.translate(gun.x, gun.y);
    draw.fillStyle = "#1d3a55";
    draw.beginPath(); draw.arc(0, 0, 16, 0, Math.PI * 2); draw.fill();
    draw.rotate(seat.angle);
    draw.fillStyle = "#b9c8dd";
    draw.fillRect(0, -5, gun.barrel, 10);
    draw.restore();
    draw.fillStyle = "#12253c";
    draw.fillRect(gun.x - 20, gun.y + 18, 40, 5);
    draw.fillStyle = "#65d6c3";
    draw.fillRect(gun.x - 20, gun.y + 18, 40 * seat.power, 5);
    for (const flash of flashes) {
      const spread = flash.age / 0.45;
      draw.strokeStyle = "rgba(255, 226, 138, " + (1 - spread).toFixed(3) + ")";
      draw.lineWidth = 4 - spread * 3;
      draw.beginPath();
      draw.arc(flash.x, flash.y, 16 + spread * flash.radius, 0, Math.PI * 2);
      draw.stroke();
    }
    const finished = siege.state.outcome !== "";
    outputElement.textContent = note
      + " · shots " + seat.shotsLeft + " · score " + seat.score
      + " · targets " + siege.state.targetsLeft
      + (finished ? " · " + siege.state.outcome.toUpperCase() : "");
  },
}).start();
` }),
  "genre.maze": () => ({ stage: `<p class="play-hint">Click the arena, then move with the arrows or WASD and drop a bomb with Space or Z. Blasts stop at masonry, break bricks, and chain through other bombs; some rubble hides a pickup. Clear all three enemies to win — their touch, and your own flames, are fatal. R restarts.</p>
<div class="demo-controls"><button id="restart">Restart (R)</button></div>
<canvas id="game" width="480" height="416" tabindex="0" aria-label="Maze bomber demo. Arrows or WASD move, Space or Z drops a bomb, R restarts."></canvas>
<p id="output" class="status">Loading…</p>`, source: `// A complete maze round over the grid genre package. The module owns the
// game — lane movement, bombs, chains, flames, drops, the rule-driven
// enemies, and the endings — and this page owns only three things: snapping
// the keys through the four-way gate at the edge, drawing cells and
// entities, and answering the drained events.
import { createLoop, stickFromKeys } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import { MAZE_BRICK, MAZE_WALL, createMaze, emptyMazeLevel, neutralMazeInput } from "@ccllc/arcade/maze";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restartButton = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputElement = output;

const display = createDisplay(canvas, { designWidth: 480, designHeight: 416 });
const input = createInput({ target: canvas, actions: {
  left: { keys: ["ArrowLeft", "KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  up: { keys: ["ArrowUp", "KeyW"], pad: { axis: { index: 1, dir: -1 } } },
  down: { keys: ["ArrowDown", "KeyS"], pad: { axis: { index: 1, dir: 1 } } },
  bomb: { keys: ["Space", "KeyZ"], pad: { buttons: [0] } },
  restart: { keys: ["KeyR"] },
} });

// The level is data — the same document a construction set would save.
// Drops grow their own bricks; the plain bricks are authored directly.
function buildLevel() {
  const level = emptyMazeLevel("Arena One");
  const bricks = [
    [3, 1], [5, 1], [9, 1], [1, 5], [3, 5], [5, 5], [7, 5], [11, 3],
    [5, 7], [7, 7], [9, 7], [13, 5], [3, 11], [7, 11], [11, 11], [13, 7],
    [1, 7], [9, 3], [11, 9], [5, 3],
  ];
  for (const cell of bricks) {
    const col = cell[0] ?? 0;
    const row = cell[1] ?? 0;
    level.tiles[row * level.cols + col] = MAZE_BRICK;
  }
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
}

let round = createMaze(buildLevel());
let note = "Clear the arena.";
// The four-way gate's edge history: what it last returned, and which axes
// were engaged last tick. That is what makes a key pressed over a held one
// turn immediately — the maze-game rule — instead of waiting it out.
let lastMove = { x: 0, y: 0 };
let lastRaw = { x: 0, y: 0 };

function restart() {
  round = createMaze(buildLevel());
  note = "Fresh arena.";
  lastMove = { x: 0, y: 0 };
  lastRaw = { x: 0, y: 0 };
}
restartButton.addEventListener("click", restart);
input.onPress("restart", restart);
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

function firstSeat() {
  const seat = round.state.players[0];
  if (!seat) throw new Error("The round lost its seat");
  return seat;
}

const ENEMY_STYLES = new Map([
  ["walker", "#ff7a61"],
  ["lefty", "#ffcf5c"],
  ["chaser", "#d95dd2"],
]);

createLoop({
  fixedStep: 1 / 60,
  update(step) {
    input.poll();
    const left = input.isDown("left");
    const right = input.isDown("right");
    const up = input.isDown("up");
    const down = input.isDown("down");
    const pad = neutralMazeInput();
    pad.move = stickFromKeys(left, right, up, down, {
      resolution: "four",
      previous: lastMove,
      previousRaw: lastRaw,
    });
    lastMove = { x: pad.move.x, y: pad.move.y };
    lastRaw = { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) };
    pad.bomb = input.isDown("bomb");
    round.step(step, [pad]);
    for (const event of round.drainEvents()) {
      if (event.type === "exploded") note = "Boom.";
      else if (event.type === "pickedUp") note = "Picked up " + event.kind + ".";
      else if (event.type === "died" && event.who === "enemy") note = "One down.";
      else if (event.type === "died" && event.who === "player") note = "Caught.";
      else if (event.type === "won") note = "Arena cleared!";
      else if (event.type === "lost") note = "The arena wins. R restarts.";
    }
  },
  render() {
    display.clear("#07111f");
    const draw = display.context;
    const level = round.level;
    const tile = level.rules.tile;
    const scale = 2;
    const size = tile * scale;
    for (let row = 0; row < level.rows; row += 1) {
      for (let col = 0; col < level.cols; col += 1) {
        const kind = round.tileAt(col, row);
        const x = col * size;
        const y = row * size;
        if (kind === MAZE_WALL) {
          draw.fillStyle = "#294664";
          draw.fillRect(x, y, size, size);
          draw.fillStyle = "#3c607f";
          draw.fillRect(x, y, size, 6);
        } else if (kind === MAZE_BRICK) {
          draw.fillStyle = "#8a5a33";
          draw.fillRect(x + 1, y + 1, size - 2, size - 2);
          draw.strokeStyle = "#c98d55";
          draw.lineWidth = 2;
          draw.strokeRect(x + 3, y + 3, size - 6, size - 6);
        }
      }
    }
    for (const pickup of round.state.pickups) {
      const x = pickup.col * size + size / 2;
      const y = pickup.row * size + size / 2;
      draw.fillStyle = pickup.kind === "range" ? "#ff7a61" : pickup.kind === "bombs" ? "#65d6c3" : "#ffcf5c";
      draw.beginPath();
      draw.moveTo(x, y - 9); draw.lineTo(x + 9, y); draw.lineTo(x, y + 9); draw.lineTo(x - 9, y);
      draw.closePath();
      draw.fill();
    }
    for (const bomb of round.state.bombs) {
      const x = bomb.col * size + size / 2;
      const y = bomb.row * size + size / 2;
      draw.fillStyle = "#111a26";
      draw.beginPath(); draw.arc(x, y, 11, 0, Math.PI * 2); draw.fill();
      draw.strokeStyle = "#65d6c3";
      draw.lineWidth = 2;
      draw.beginPath(); draw.arc(x, y, 11, 0, Math.PI * 2); draw.stroke();
      // The spark blinks faster as the fuse runs down.
      if (Math.floor(bomb.ticksLeft / (bomb.ticksLeft > 60 ? 15 : 6)) % 2 === 0) {
        draw.fillStyle = "#ffe28a";
        draw.fillRect(x - 2, y - 15, 4, 6);
      }
    }
    for (const blast of round.state.blasts) {
      const heat = blast.ticksLeft / level.rules.flameTicks;
      draw.fillStyle = "rgba(255, 138, 76, " + (0.35 + heat * 0.5).toFixed(3) + ")";
      for (const cell of blast.cells) {
        const col = cell % level.cols;
        const row = (cell - col) / level.cols;
        draw.fillRect(col * size + 2, row * size + 2, size - 4, size - 4);
      }
    }
    for (const enemy of round.state.enemies) {
      if (!enemy.alive) continue;
      draw.fillStyle = ENEMY_STYLES.get(enemy.kind) ?? "#ff7a61";
      draw.fillRect(enemy.x * scale - 11, enemy.y * scale - 11, 22, 22);
      draw.fillStyle = "#07111f";
      draw.fillRect(enemy.x * scale - 5 + enemy.dir.x * 4, enemy.y * scale - 4 + enemy.dir.y * 4, 4, 4);
      draw.fillRect(enemy.x * scale + 1 + enemy.dir.x * 4, enemy.y * scale - 4 + enemy.dir.y * 4, 4, 4);
    }
    const seat = firstSeat();
    if (seat.alive) {
      draw.fillStyle = "#65d6c3";
      draw.fillRect(seat.x * scale - 10, seat.y * scale - 10, 20, 20);
      draw.fillStyle = "#07111f";
      draw.fillRect(seat.x * scale - 3 + seat.facing.x * 6, seat.y * scale - 3 + seat.facing.y * 6, 6, 6);
    }
    if (document.activeElement !== canvas) {
      draw.fillStyle = "#07111fcc";
      draw.fillRect(60, 180, 360, 48);
      draw.fillStyle = "#e9f0ff";
      draw.font = "18px system-ui";
      draw.fillText("Click to play · arrows move · Space bombs", 88, 209);
    }
    const enemiesLeft = round.state.enemies.filter((enemy) => enemy.alive).length;
    const finished = round.state.outcome !== "";
    outputElement.textContent = note
      + " · enemies " + enemiesLeft + " · score " + seat.score
      + " · bombs " + (seat.stock - seat.active) + " · range " + seat.range
      + (finished ? " · " + round.state.outcome.toUpperCase() : "");
  },
}).start();
` }),
  "genre.topdown": () => ({ stage: `<p class="play-hint">Pick a game, click the field, then arrows or <kbd>WASD</kbd> to move, <kbd>Space</kbd> or <kbd>Z</kbd> to swing, <kbd>F</kbd> to cast, <kbd>E</kbd> at a door or stairway. <kbd>R</kbd> restarts. All three run on one engine — they differ only in their documents.</p>
<div class="demo-controls">
  <button id="game-keep" disabled>Keep of Keys</button>
  <button id="game-deep">The Deep</button>
  <button id="game-stand">Last Stand</button>
  <button id="restart">Restart (R)</button>
</div>
<canvas id="game" width="640" height="480" tabindex="0" aria-label="Top-down action demo. Arrows or WASD move, Space swings, F casts, E uses doors."></canvas>
<p id="output" class="status">Loading…</p>`, source: `// Three playable games over the top-down genre package — a dungeon, a
// procedurally generated crawl, and a horde arena — and the point of the
// page is that they are ONE engine. Nothing below switches on which game
// is running: the samples are documents, createRun normalizes whichever
// it is handed, and the same loop draws all three. That is the
// architecture claim the module was built on, shown rather than said.
//
// The module owns the game: movement, the strike arc, damage and the
// mercy window, rooms and locked doors, seeded dice, waves, and both
// camera models. This page owns input, drawing, and answering events.
import { createLoop, stickFromKeys } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import {
  TOPDOWN_HAZARD,
  TOPDOWN_PIT,
  TOPDOWN_WALL,
  TOPDOWN_WATER,
  createRun,
  neutralTopdownInput,
  topdownSamples,
} from "@ccllc/arcade/topdown";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restartButton = document.querySelector("#restart");
// Parallel to samples below, and an ARRAY rather than a keyed object:
// indexing an object literal by a string is an implicit-any under the
// generated project's strict TypeScript.
const buttons = [
  document.querySelector("#game-keep"),
  document.querySelector("#game-deep"),
  document.querySelector("#game-stand"),
];
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputLine = output;
const playfield = canvas;

const SCALE = 2;
const display = createDisplay(canvas, { designWidth: 640, designHeight: 480 });
const input = createInput({ target: canvas, actions: {
  left: { keys: ["ArrowLeft", "KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  up: { keys: ["ArrowUp", "KeyW"], pad: { axis: { index: 1, dir: -1 } } },
  down: { keys: ["ArrowDown", "KeyS"], pad: { axis: { index: 1, dir: 1 } } },
  attack: { keys: ["Space", "KeyZ"], pad: { buttons: [0] } },
  cast: { keys: ["KeyF"], pad: { buttons: [1] } },
  use: { keys: ["KeyE"], pad: { buttons: [2] } },
  restart: { keys: ["KeyR"] },
} });

// The three proof games ship WITH the package, as documents.
const samples = topdownSamples();
const opening = samples[0];
if (!opening) throw new Error("The package shipped no samples");
let chosenIndex = 0;
let chosenLabel = opening.label;
let run = createRun(opening.build());
let note = opening.label + " — go.";
// The gate's edge history, so a key pressed over a held one turns at once.
let lastMove = { x: 0, y: 0 };
let lastRaw = { x: 0, y: 0 };

// The parameter carries a DEFAULT rather than a type annotation: this
// source is emitted as both .js and .ts, so annotations are out, and a
// default is what gives the strict build something to infer from.
function start(index = 0) {
  const sample = samples[index];
  if (!sample) return;
  chosenIndex = index;
  chosenLabel = sample.label;
  run = createRun(sample.build());
  note = sample.label + " — go.";
  lastMove = { x: 0, y: 0 };
  lastRaw = { x: 0, y: 0 };
  buttons.forEach((button, at) => {
    if (button instanceof HTMLButtonElement) button.disabled = at === index;
  });
  // playfield, not canvas: the narrowing above does not survive into
  // a function body, which is the oldest lesson in these recipes.
  playfield.focus({ preventScroll: true });
}
buttons.forEach((button, at) => {
  if (button instanceof HTMLButtonElement) button.addEventListener("click", () => start(at));
});
restartButton.addEventListener("click", () => start(chosenIndex));
input.onPress("restart", () => start(chosenIndex));
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

function firstHero() {
  const hero = run.state.heroes[0];
  if (!hero) throw new Error("The run lost its hero");
  return hero;
}

createLoop({
  fixedStep: 1 / 60,
  update(step) {
    input.poll();
    const left = input.isDown("left");
    const right = input.isDown("right");
    const up = input.isDown("up");
    const down = input.isDown("down");
    const frame = neutralTopdownInput();
    frame.move = stickFromKeys(left, right, up, down, { previous: lastMove, previousRaw: lastRaw });
    lastMove = { x: frame.move.x, y: frame.move.y };
    lastRaw = { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) };
    frame.attack = input.isDown("attack");
    frame.cast = input.isDown("cast");
    frame.use = input.isDown("use");
    run.step(step, [frame]);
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
      else if (event.type === "lost") note = "Down you go. R restarts.";
    }
  },
  render() {
    display.clear("#07111f");
    const draw = display.context;
    const state = run.state;
    const map = run.map;
    const size = map.tile * SCALE;
    const originX = state.camera.x * SCALE;
    const originY = state.camera.y * SCALE;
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
          draw.fillStyle = "#294664";
          draw.fillRect(x, y, size, size);
          draw.fillStyle = "#3c607f";
          draw.fillRect(x, y, size, 5);
        } else if (code === TOPDOWN_HAZARD) {
          draw.fillStyle = "#3a1d2a";
          draw.fillRect(x, y, size, size);
          draw.fillStyle = "#ff7a61";
          for (let spike = 0; spike < 3; spike += 1) {
            draw.beginPath();
            draw.moveTo(x + 4 + spike * 9, y + size - 4);
            draw.lineTo(x + 8 + spike * 9, y + 6);
            draw.lineTo(x + 12 + spike * 9, y + size - 4);
            draw.fill();
          }
        } else {
          // Inline rather than a lookup table: a Map built from two tile
          // constants infers its key type as those two literals, and then
          // refuses a plain number.
          draw.fillStyle = code === TOPDOWN_WATER ? "#1b3a5c"
            : code === TOPDOWN_PIT ? "#05080d"
              : (col + row) % 2 === 0 ? "#101d2e" : "#0d1826";
          draw.fillRect(x, y, size, size);
        }
      }
    }
    for (const door of state.doors) {
      draw.fillStyle = door.open ? "#7bd88f" : "#c9a227";
      draw.fillRect(door.col * size - originX + 4, door.row * size - originY + 2, size - 8, size - 4);
    }
    for (const item of state.items) {
      const x = item.x * SCALE - originX;
      const y = item.y * SCALE - originY;
      draw.fillStyle = item.pickup === "key" ? "#ffcf5c"
        : item.pickup === "heart" ? "#ff7a61"
          : item.pickup === "coin" ? "#e9d27a" : "#65d6c3";
      draw.beginPath();
      draw.moveTo(x + 8, y); draw.lineTo(x + 16, y + 8); draw.lineTo(x + 8, y + 16); draw.lineTo(x, y + 8);
      draw.closePath();
      draw.fill();
    }
    for (const shot of state.shots) {
      draw.fillStyle = shot.hostile ? "#ff9d6b" : "#9fe0f2";
      draw.beginPath();
      draw.arc(shot.x * SCALE - originX, shot.y * SCALE - originY, Math.max(2, shot.radius * SCALE * 0.7), 0, Math.PI * 2);
      draw.fill();
    }
    for (const actor of state.actors) {
      if (!actor.alive) continue;
      const x = actor.x * SCALE - originX;
      const y = actor.y * SCALE - originY;
      draw.fillStyle = actor.defId === "statue" ? "#5d6b7c"
        : actor.defId === "guard" ? "#d95dd2"
          : actor.defId === "brute" ? "#b3452f"
            : actor.defId === "sentry" ? "#c9a227"
              : actor.defId === "wisp" ? "#9fe0f2" : "#ff7a61";
      draw.fillRect(x, y, actor.w * SCALE, actor.h * SCALE);
    }
    const hero = firstHero();
    if (hero.alive && (hero.invuln === 0 || state.tick % 6 < 3)) {
      const x = hero.x * SCALE - originX;
      const y = hero.y * SCALE - originY;
      draw.fillStyle = "#65d6c3";
      draw.fillRect(x, y, hero.w * SCALE, hero.h * SCALE);
      // The blade is drawn from the LIVE strike, so what the page shows
      // and what the simulation hit are the same thing.
      for (const strike of state.strikes) {
        draw.strokeStyle = "#e9f0ff";
        draw.lineWidth = 3;
        draw.beginPath();
        draw.arc(x + hero.w, y + hero.h, strike.radius * SCALE * 0.8,
          strike.angle - strike.halfAngle, strike.angle + strike.halfAngle);
        draw.stroke();
      }
    }
    draw.fillStyle = "#e9f0ff";
    draw.font = "14px ui-monospace, monospace";
    const hearts = "#".repeat(Math.max(0, hero.health)) + ".".repeat(Math.max(0, hero.maxHealth - hero.health));
    const wave = run.world.rules.victory === "waves" ? "   WAVE " + state.wave.index : "";
    draw.fillText("HEARTS " + hearts + "   KEYS " + hero.keys + "   SCORE " + hero.score + wave, 12, 22);
    if (document.activeElement !== playfield) {
      draw.fillStyle = "#07111fcc";
      draw.fillRect(60, 220, 520, 44);
      draw.fillStyle = "#e9f0ff";
      draw.fillText("click to play — arrows move, Space swings, F casts, E uses", 84, 247);
    }
    const foes = state.actors.filter((actor) => actor.alive && actor.kind === "enemy").length;
    outputLine.textContent = chosenLabel + " · " + note + " · foes " + foes +
      (state.outcome ? " · " + state.outcome.toUpperCase() : "");
  },
}).start();
` }),
  "genre.patrol": () => wheelsDemo({
    sample: "sampleLunarPatrol",
    flavour: "patrol",
    title: "Lunar Patrol",
    hint: "Click the course, then <kbd>right</kbd> to drive and <kbd>left</kbd> to brake, <kbd>up</kbd>/<kbd>down</kbd> to lean, <kbd>Space</kbd> to hop a crater, <kbd>Z</kbd> and <kbd>X</kbd> for the two guns. <kbd>R</kbd> restarts. The wheels are on springs, so the body rides while they follow the ground.",
    sky: "#0a0a14",
    ground: "#5c5568",
    groundEdge: "#a89ec0",
    body: "#e9f0ff",
    wheel: "#c9a227",
    accent: "#65d6c3",
  }),
  "genre.trials": () => wheelsDemo({
    sample: "sampleRidgeRun",
    flavour: "trials",
    title: "Ridge Run",
    hint: "Click the course, then <kbd>right</kbd> to drive and <kbd>left</kbd> to brake, <kbd>up</kbd>/<kbd>down</kbd> to lean. In the air the throttle rotates you backwards and the brake forwards &mdash; that is Newton, not a special case. Land far from upright and it is a wreck. <kbd>R</kbd> restarts.",
    sky: "#0e1524",
    ground: "#2f4a3a",
    groundEdge: "#7bd88f",
    body: "#ff7a61",
    wheel: "#e9f0ff",
    accent: "#ffcf5c",
  }),
  "genre.circuit": () => racingDemo({
    sample: "sampleStadiumCircuit",
    title: "Stadium Circuit",
    hint: "Click the track, then <kbd>up</kbd> to accelerate, <kbd>down</kbd> to brake and reverse, <kbd>left</kbd>/<kbd>right</kbd> to steer and <kbd>Space</kbd> for the handbrake. <kbd>Z</kbd> fires a missile and <kbd>X</kbd> drops a bomb once you have picked them up. Finish in the top three; the computer's trucks are part of the simulation. <kbd>R</kbd> restarts.",
    weapons: true,
    beyond: "#233520",
    colours: ["#4b4f5c", "#3d6e37", "#8a6440", "#cfefff", "#111116", "#3a70c4", "#c9a76a", "#58d27a", "#e9b949", "#060608"],
    kerb: "#e9e9e9",
    rail: "#c8423a",
  }),
  "genre.tabletop": () => racingDemo({
    sample: "sampleBreakfastTable",
    title: "Breakfast Table",
    hint: "Click the table, then <kbd>up</kbd> to accelerate, <kbd>down</kbd> to brake, <kbd>left</kbd>/<kbd>right</kbd> to steer. The route is open, but the edge of the table is a drop, and the gap between its leaves has to be jumped off a ruler twice a lap. Finish in the top two. <kbd>R</kbd> restarts.",
    weapons: false,
    beyond: "#07070a",
    colours: ["#e2d2ad", "#3d6e37", "#a8764a", "#f5fbff", "#111116", "#3a70c4", "#8e2230", "#58d27a", "#c9c3b5", "#07070a"],
    kerb: "#fff6de",
    rail: "#6b4a2e",
  }),
  "coop.determinism": () => ({ stage: STAGES.buttons, source: `// Random state lives inside game state so a rollback rewinds it too.
import { fingerprintOf, nextInt, packBits, quantize, seedRandom } from "@ccllc/coop/determinism";

const run = document.querySelector("#primary"); const repeat = document.querySelector("#secondary"); const output = document.querySelector("#output");
if (!(run instanceof HTMLButtonElement) || !(repeat instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
run.textContent = "Run seed 42"; repeat.textContent = "Run seed 42 again";
const outputElement = output;
function simulate() {
  const state = { ...seedRandom(42), x: 0, score: 0 };
  const rows = [];
  for (let tick = 0; tick < 8; tick += 1) { state.x += nextInt(state, 9) - 4; state.score += nextInt(state, 20); rows.push({ tick, x: state.x, score: state.score }); }
  const input = packBits([true, false, true]);
  outputElement.textContent = JSON.stringify(rows, null, 2) + "\\n\\nfingerprint: " + fingerprintOf([state.x, state.score, state.rngState]) + "\\npacked buttons: " + input + "\\nquantized aim: " + quantize(.37, -1, 1, 8);
}
run.addEventListener("click", simulate); repeat.addEventListener("click", simulate);
` }),
  "coop.replay": () => ({ stage: STAGES.buttons, source: `// A recording is just a seed, payload, and two seat-ordered input streams.
import { MATCH_RECORDING_FORMAT, RECORDING_VERSION, replayMatch } from "@ccllc/coop/replay";
import type { MatchRecording } from "@ccllc/coop/replay";

const run = document.querySelector("#primary"); const output = document.querySelector("#output"); const secondary = document.querySelector("#secondary");
if (!(run instanceof HTMLButtonElement) || !(secondary instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
run.textContent = "Replay recording"; secondary.hidden = true;
run.addEventListener("click", () => {
  let total = 0;
  const recording: MatchRecording = { format: MATCH_RECORDING_FORMAT, version: RECORDING_VERSION, token: "demo-v1", seed: 7, payload: null, tps: 60, seat: 0, generation: 0, ticks: 3, local: [[0, 1], [1, 2], [2, 3]], peer: [[0, 4], [1, 5], [2, 6]] };
  const result = replayMatch(recording, { start() { total = 0; }, step(inputs) { total += Number(inputs[0]) + Number(inputs[1]); }, fingerprint() { return total; } });
  output.textContent = "replayed " + result.ticks + " ticks · final total " + total + "\\n\\nfingerprints: " + JSON.stringify([...result.fingerprints]);
});
` }),
  "coop.session": () => ({ stage: '<div class="demo-controls"><button id="host">Host</button><button id="list">Find games</button></div><div id="lobbies"></div><canvas id="game" width="720" height="260"></canvas><p id="output" class="status">Connecting to the generated relay…</p>', source: `// The session owns lobby, wire timing, and tick pacing. The game owns simulation.
import { createCoop } from "@ccllc/coop";
import { coopUrl, fingerprintOf } from "@ccllc/coop/determinism";

const hostButton = document.querySelector("#host"); const listButton = document.querySelector("#list");
const lobbies = document.querySelector("#lobbies"); const canvas = document.querySelector("#game"); const output = document.querySelector("#output");
if (!(hostButton instanceof HTMLButtonElement) || !(listButton instanceof HTMLButtonElement) || !(lobbies instanceof HTMLElement) || !(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const context = canvas.getContext("2d"); if (!context) throw new Error("Canvas is unavailable");
const surface = canvas; const draw = context;
const keys = new Set(); addEventListener("keydown", (event) => keys.add(event.code)); addEventListener("keyup", (event) => keys.delete(event.code));
let positions = { host: 180, guest: 540 };

const session = createCoop<number>({ url: coopUrl(), token: "builder-coop-v1", hooks: {
  localInput() { return (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) - (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0); },
  start() { positions = { host: 180, guest: 540 }; },
  step(inputs) { positions.host += Number(inputs[0]) * 3; positions.guest += Number(inputs[1]) * 3; },
  isFinished() { return false; },
  snapshot() { return { ...positions }; }, restore(snapshot) { positions = { ...(snapshot as typeof positions) }; },
  fingerprint() { return fingerprintOf([positions.host, positions.guest]); },
}, on: {
  status(text) { output.textContent = text; },
  lobbies(list) { lobbies.replaceChildren(...list.filter((item) => item.joinable).map((item) => { const button = document.createElement("button"); button.textContent = "Join " + item.name; button.addEventListener("click", () => session.join(item.id)); return button; })); },
} });
hostButton.addEventListener("click", () => session.host({ name: "Builder demo", levelName: "Movement lab", payload: null, seed: 42 }));
listButton.addEventListener("click", () => session.list());
function frame(now: number) { session.pump(now); draw.clearRect(0, 0, surface.width, surface.height); draw.fillStyle = "#65d6c3"; draw.fillRect(positions.host, 90, 32, 32); draw.fillStyle = "#ff7a61"; draw.fillRect(positions.guest, 140, 32, 32); requestAnimationFrame(frame); }
requestAnimationFrame(frame);
` }),
  "coop.rollback": () => ({ stage: '<div class="demo-controls"><button id="host">Host rollback match</button><label>Diagnostic lag <input id="lag" type="range" min="0" max="300" value="150" /></label></div><canvas id="game" width="720" height="260"></canvas><p id="output" class="status">Run the generated relay, then open this page twice.</p>', source: `// Snapshot + restore buy immediate local input. Every prediction is checked later.
import { createCoop } from "@ccllc/coop";
import { coopUrl, fingerprintOf } from "@ccllc/coop/determinism";

const hostButton = document.querySelector("#host"); const lag = document.querySelector("#lag"); const canvas = document.querySelector("#game"); const output = document.querySelector("#output");
if (!(hostButton instanceof HTMLButtonElement) || !(lag instanceof HTMLInputElement) || !(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
const context = canvas.getContext("2d"); if (!context) throw new Error("Canvas is unavailable");
const surface = canvas; const draw = context; const outputElement = output;
let state = { tick: 0, positions: { host: 180, guest: 540 } }; let direction = 1;
addEventListener("keydown", (event) => { if (event.code === "ArrowLeft") direction = -1; if (event.code === "ArrowRight") direction = 1; });
const session = createCoop<number>({ url: coopUrl(), token: "builder-rollback-v1", hooks: {
  localInput() { return direction; }, start() { state = { tick: 0, positions: { host: 180, guest: 540 } }; },
  step(inputs) { state.tick += 1; state.positions.host += Number(inputs[0]) * 2; state.positions.guest += Number(inputs[1]) * 2; }, isFinished() { return false; },
  snapshot() { return structuredClone(state); }, restore(snapshot) { state = structuredClone(snapshot as typeof state); }, fingerprint() { return fingerprintOf([state.tick, state.positions.host, state.positions.guest]); },
}, on: { status(text) { output.textContent = text; } } });
session.lagMs = Number(lag.value); lag.addEventListener("input", () => { session.lagMs = Number(lag.value); });
hostButton.addEventListener("click", () => session.host({ name: "Rollback lab", levelName: "Snapshot proof", payload: null, seed: 42 }));
function frame(now: number) { session.pump(now); draw.clearRect(0, 0, surface.width, surface.height); draw.fillStyle = "#65d6c3"; draw.fillRect(state.positions.host, 90, 32, 32); draw.fillStyle = "#ff7a61"; draw.fillRect(state.positions.guest, 140, 32, 32); outputElement.textContent = (session.running ? "running" : outputElement.textContent) + " · rollbacks " + session.stats.rollbacks + " · re-simulated " + session.stats.resimulated; requestAnimationFrame(frame); }
requestAnimationFrame(frame);
` }),
  "coop.spectate": () => ({ stage: '<div class="demo-controls"><label>Match id <input id="match" value="paste-match-id" /></label><button id="watch">Watch</button><button id="leave">Leave</button></div><pre id="output">A spectator joins early and sends no inputs.</pre>', source: `// A spectator runs the same simulation but waits for both real input streams.
import { coopUrl } from "@ccllc/coop/determinism";
import { createSpectator } from "@ccllc/coop/spectate";

const match = document.querySelector("#match"); const watchButton = document.querySelector("#watch"); const leaveButton = document.querySelector("#leave"); const output = document.querySelector("#output");
if (!(match instanceof HTMLInputElement) || !(watchButton instanceof HTMLButtonElement) || !(leaveButton instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
let spectator: ReturnType<typeof createSpectator<number>> | null = null; let total = 0; const outputElement = output;
watchButton.addEventListener("click", () => {
  spectator?.dispose();
  spectator = createSpectator<number>({ url: coopUrl(), token: "builder-coop-v1", matchId: match.value, hooks: { start() { total = 0; }, step(inputs) { total += Number(inputs[0]) + Number(inputs[1]); } }, on: { status(text) { output.textContent = text; }, ended(reason) { output.textContent = "watch ended: " + reason; } } });
});
leaveButton.addEventListener("click", () => spectator?.leave());
function frame(now: number) { spectator?.pump(now); if (spectator?.running) outputElement.textContent = "watching · " + spectator.behind + " ticks behind · state " + total; requestAnimationFrame(frame); }
requestAnimationFrame(frame);
` }),
  "studio.sprites": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// The host owns the documents. Studio edits a copy and returns the saved
// result, and it dispatches on \`kind\` -- so the same component below opens
// the pixel grid for one of these assets and the full-resolution editor for
// the other. Both take png/jpg/gif/webp through their IMPORT PICTURE button;
// into the grid a picture is downsampled and quantized, into the image it
// stays full size.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SpriteStudio, makeId } from "@ccllc/studio";
import "@ccllc/studio/styles.css";
import type { ImageSpriteAsset, RasterSpriteAsset, SpriteAsset } from "@ccllc/arcade/sprite";

function seedRaster(): RasterSpriteAsset {
  const pixels = Array(16 * 16).fill("");
  for (let y = 3; y < 13; y += 1) { pixels[y * 16 + 7] = "#65d6c3"; pixels[y * 16 + 8] = "#65d6c3"; }
  for (let x = 4; x < 12; x += 1) pixels[10 * 16 + x] = "#ff7a61";
  return { id: makeId(), name: "Demo ship", kind: "raster", width: 16, height: 16, pixels };
}

// Drawn and then encoded, rather than a base64 blob pasted in: an image
// asset IS a data URL, and seeing one made is the clearest way to say so.
function seedImage(): ImageSpriteAsset {
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser did not give up a 2D context");
  const sky = context.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, "#0b1b2b"); sky.addColorStop(1, "#ff7a61");
  context.fillStyle = sky; context.fillRect(0, 0, size, size);
  context.fillStyle = "#ffcf5c";
  context.beginPath(); context.arc(size * 0.7, size * 0.3, 22, 0, Math.PI * 2); context.fill();
  return { id: makeId(), name: "Demo image", kind: "image", width: size, height: size, data: canvas.toDataURL("image/png") };
}

/** The document, with an image's megabyte of base64 elided so it can be read. */
function readable(asset: SpriteAsset) {
  return asset.kind === "image"
    ? { ...asset, data: asset.data.slice(0, 40) + "… (" + Math.round(asset.data.length / 1024) + " KB)" }
    : asset;
}

function Demo() {
  const [raster, setRaster] = useState<RasterSpriteAsset>(seedRaster);
  const [image, setImage] = useState<ImageSpriteAsset>(seedImage);
  const [editing, setEditing] = useState<SpriteAsset | null>(null);
  const save = (next: SpriteAsset) => {
    if (next.kind === "raster") setRaster(next);
    else if (next.kind === "image") setImage(next);
    setEditing(null);
  };
  return <div>
    <button onClick={() => setEditing(structuredClone(raster))}>Open the pixel editor</button>
    <button onClick={() => setEditing(structuredClone(image))}>Open the image editor</button>
    <pre>{JSON.stringify([readable(raster), readable(image)], null, 2)}</pre>
    {editing && <SpriteStudio asset={editing} onSave={save} onCancel={() => setEditing(null)} />}
  </div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete");
createRoot(root).render(<Demo />);
` }),
  "studio.animations": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// Compose a clip, bind it to a state, and watch a character play it.
//
// Three documents in one file, which is the whole animation pipeline:
// sprites (frames reference them by id), an AnimationSet (clips over those
// frames, plus which clip each STATE plays), and a game that owns nothing
// but a state name and how long it has been true.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnimationStudio, makeId } from "@ccllc/studio";
import { drawAnimationState } from "@ccllc/studio/render";
import { clipForState, emptyAnimationSet } from "@ccllc/arcade/sprite";
import "@ccllc/studio/styles.css";
import type { AnimationSet, RasterSpriteAsset, SpriteAsset } from "@ccllc/arcade/sprite";

// Two poses, so the clip below actually moves.
const pose = (name: string, lean: number): RasterSpriteAsset => ({
  id: makeId(), name, kind: "raster", width: 4, height: 4,
  pixels: ["", "#65d6c3", "#65d6c3", "",
           "", "#65d6c3", "#65d6c3", "",
           lean > 0 ? "#f2b8c6" : "", "#65d6c3", "#65d6c3", lean < 0 ? "#f2b8c6" : "",
           lean > 0 ? "#f2b8c6" : "", "", "", lean < 0 ? "#f2b8c6" : ""],
});
const poses = [pose("Step left", -1), pose("Step right", 1)];

const initial = emptyAnimationSet("Hero animations");
const walk = { id: makeId(), name: "Walk", mode: "loop" as const, frames: poses.map((frame) => ({ assetId: frame.id, duration: .16, flipX: false, flipY: false })) };
initial.clips.push(walk);
// The binding: the game says "walk", the document decides that means this
// clip. Without it a state still finds a clip of its own name -- bind when
// the clip is called something the simulation never says.
initial.states.walk = walk.id;
initial.fallback = walk.id;

/** The character: a state name, its age, and one draw call. */
function Stage({ set, assets }: { set: AnimationSet; assets: SpriteAsset[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef(set); current.current = set;
  const sprites = useRef(new Map<string, SpriteAsset>()); sprites.current = new Map(assets.map((asset) => [asset.id, asset]));
  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    let raf = 0;
    const started = performance.now();
    const draw = (now: number) => {
      const age = (now - started) / 1000;            // how long in this state
      const x = 40 + ((age * 60) % 200);
      context.clearRect(0, 0, 280, 96);
      context.save();
      context.translate(x, 60);
      context.imageSmoothingEnabled = false;
      // The one play-time call. Everything it needs is in the document.
      drawAnimationState(context, current.current, "walk", age, sprites.current, { extent: 48 });
      context.restore();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={canvasRef} width={280} height={96} style={{ imageRendering: "pixelated", width: "100%", maxWidth: 280 }} />;
}

function Demo() {
  const [set, setSet] = useState<AnimationSet>(initial);
  const [editing, setEditing] = useState(false);
  // The library the frames reference. Passing onImportAssets is what turns
  // on "import gif": an animated GIF decodes to ALL of its frames, each one
  // becoming an image asset, and the host is who has to hold them.
  const [library, setLibrary] = useState<SpriteAsset[]>(poses);
  return <div>
    <p>
      {set.clips.length} clip(s), {library.length} asset(s), {Object.keys(set.states).length} state(s) bound.
      A character in <b>walk</b> plays <b>{clipForState(set, "walk")?.name ?? "nothing"}</b>.
    </p>
    <Stage set={set} assets={library} />
    <p><button type="button" onClick={() => setEditing(true)}>Compose the animation</button></p>
    {editing && <AnimationStudio
      set={structuredClone(set)}
      assets={library}
      // The states THIS game can be in. The editor offers them when binding;
      // a game that knows its own vocabulary should say so.
      states={["idle", "walk", "jump", "fall", "hurt"]}
      onSave={(next) => { setSet(next); setEditing(false); }}
      onCancel={() => setEditing(false)}
      onImportAssets={(added) => setLibrary((current) => [...current, ...added])}
    />}
  </div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
` }),
  "studio.tilesets": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// Tile indices are persistent document references: append tiles, never reorder them.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TilesetStudio } from "@ccllc/studio";
import { defaultTileset } from "@ccllc/arcade/runnjump";
import "@ccllc/studio/styles.css";
import type { TilesetDef } from "@ccllc/arcade/runnjump";

function Demo() {
  const [tileset, setTileset] = useState<TilesetDef>(() => defaultTileset(32));
  return <div><p>{tileset.tiles.length} tile definitions.</p><TilesetStudio tileset={structuredClone(tileset)} tileSize={32} onSave={setTileset} onCancel={() => {}} /></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
` }),
  "studio.patterns": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// The designer previews the same deterministic pattern document the game advances.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BulletPatternStudio } from "@ccllc/studio";
import { createPatternPreset, estimateBulletPattern } from "@ccllc/arcade/patterns";
import "@ccllc/studio/styles.css";

function Demo() {
  const [pattern, setPattern] = useState(() => createPatternPreset("Pendulum Sweep"));
  const estimate = estimateBulletPattern(pattern);
  return <div><p>{estimate.bulletsPerSecond.toFixed(0)} bullets/sec · {estimate.maximumConcurrent} estimated concurrent</p><BulletPatternStudio pattern={structuredClone(pattern)} onApply={setPattern} onSaveComponent={setPattern} onCancel={() => {}} /></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
` }),
  "studio.sfx": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// The host keeps the sound; the designer returns an updated definition.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SfxStudio } from "@ccllc/studio";
import { createSfxPlayer, createSfxPreset } from "@ccllc/arcade/sfx";
import "@ccllc/studio/styles.css";

const player = createSfxPlayer();
function Demo() {
  const [sound, setSound] = useState(() => createSfxPreset("Coin"));
  return <div><button onClick={async () => { await player.resume(); player.play(sound); }}>Play saved sound</button><SfxStudio sound={structuredClone(sound)} onApply={setSound} onCancel={() => {}} /></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
` }),
  "studio.music": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// The host keeps the song; the designer returns an updated document.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MusicStudio } from "@ccllc/studio";
import { createSongPlayer, sampleSong } from "@ccllc/arcade/song";
import "@ccllc/studio/styles.css";

const player = createSongPlayer();
function Demo() {
  const [song, setSong] = useState(() => sampleSong());
  return <div><button onClick={async () => { await player.resume(); player.play(song, { loop: true }); }}>Play saved song</button><button onClick={() => player.stop()}>Stop</button><MusicStudio song={structuredClone(song)} onApply={setSong} onCancel={() => {}} /></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
` }),
  "studio.fields": () => ({ react: true, stage: '<div id="studio-root"></div>', source: `// One schema drives coercion and a complete React property panel.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { FieldsPanel } from "@ccllc/studio";
import { defineFields } from "@ccllc/arcade/core";
import "@ccllc/studio/styles.css";

const schema = defineFields([{ title: "Ship", fields: [
  { key: "speed", label: "Speed", type: "range", min: 20, max: 300, step: 10, unit: " px/s" },
  { key: "color", label: "Color", type: "color", fallback: "#65d6c3" },
  { key: "invulnerable", label: "Invulnerable", type: "boolean", fallback: false },
] }]);
function Demo() {
  const [document, setDocument] = useState({ speed: 120, color: "#65d6c3", invulnerable: false });
  return <div><FieldsPanel schema={schema} document={document} onChange={(key, value) => setDocument(schema.apply(structuredClone(document), key, value))} /><pre>{JSON.stringify(document, null, 2)}</pre></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
` }),
  "studio.shell": () => ({ react: true, stage: '<style>#studio-root { height: 620px; border: 1px solid #2c3446; border-radius: 8px; overflow: hidden; } #studio-root .shell { height: 100%; } .sky-stage { display: block; width: 100%; height: 100%; touch-action: none; } .sky-tools { display: flex; flex-direction: column; gap: 4px; } .sky-tools [aria-pressed="true"] { outline: 2px solid currentColor; }</style><div id="studio-root"></div>', source: `// The construction-set shell: the frame every GameBase construction set
// wears, around the smallest set that uses all of it -- stars you place on a
// sky, then watch it turn. Replace the sky with your own document and keep
// the rest; GameBase's docs/SHELL.md is the standard this follows.
//
// What each piece is for:
//   DocumentBar        name, Save, Open..., Import, Export, Share link and the
//                      shelf, over one document session (Ctrl+S, Ctrl+O).
//   Workspace          palette | stage | inspector; the rails resize, fold and
//                      stack, and their widths live in the preferences.
//   shellBindings      the keys every GameBase set shares. Add your own beside
//                      them and let keymapConflicts refuse a clash.
//   HelpSheet          rendered from that same table, so it cannot drift.
//   defineShellSettings + SettingsSheet
//                      the shared preferences, plus any of your own.
//   Test, Present      T and Shift+T; Esc back, P pause, . step, Enter again.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createDocumentSession, createHistory, createLoop, defineFields, defineFormat, defineLibrary } from "@ccllc/arcade/core";
import { SHELL_DOCUMENT_SHORTCUTS, createEditorCommands, createKeymap, createSelection, defineShellSettings, keymapConflicts, shellBindings } from "@ccllc/arcade/editor";
import { createDisplay, createPresentation, type Display } from "@ccllc/arcade/platform";
import { DocumentBar, FieldsPanel, HelpSheet, RailSection, SettingsSheet, Shell, Workspace, useDocumentSession, useNotice, useShellKeymap, useShellSettings } from "@ccllc/studio";
import "@ccllc/studio/styles.css";

// -- the document: what a person makes, saves and shares --------------------------

type Star = { id: string; x: number; y: number; size: number; color: string };
type Sky = { format: string; version: number; savedAt: string; name: string; spin: number; stars: Star[] };

const WIDTH = 640;
const HEIGHT = 400;
const COLORS = ["#f8f06b", "#42f5ec", "#ff45df", "#66f59a", "#ffffff"];
let made = 0;
const newId = () => "star-" + Date.now().toString(36) + "-" + (made += 1).toString(36);
const clamp = (value: unknown, low: number, high: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
};

// Whatever arrives -- a file, a link, an old save -- leaves here valid.
function cleanStar(raw: unknown, index: number): Star {
  const star = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    id: typeof star.id === "string" && star.id ? star.id : "star-" + index,
    x: clamp(star.x, 0, WIDTH, WIDTH / 2),
    y: clamp(star.y, 0, HEIGHT, HEIGHT / 2),
    size: clamp(star.size, 1, 12, 3),
    color: typeof star.color === "string" && /^#[0-9a-f]{6}$/i.test(star.color) ? star.color : COLORS[index % COLORS.length] ?? "#ffffff",
  };
}

// The format name is permanent once anything is saved under it.
const format = defineFormat<Sky>({
  format: "my-game.sky",
  version: 1,
  sanitize: (raw) => ({
    name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 60) : "Untitled sky",
    spin: clamp(raw?.spin, -90, 90, 12),
    stars: (Array.isArray(raw?.stars) ? raw.stars : []).slice(0, 200).map(cleanStar),
  }),
});
const library = defineLibrary({ format, key: "my-game.skies.v1", draftKey: "my-game.sky-draft.v1", limit: 20 });
const session = createDocumentSession({ format, library, blank: () => format.create({ name: "Untitled sky", spin: 12, stars: [] }) });

const ring = (count: number, radius: number) =>
  Array.from({ length: count }, (_, i) => cleanStar({ id: newId(), x: WIDTH / 2 + Math.cos((i / count) * Math.PI * 2) * radius, y: HEIGHT / 2 + Math.sin((i / count) * Math.PI * 2) * radius, size: 2 + (i % 3) }, i));
const RING = format.create({ name: "A ring", spin: 20, stars: ring(12, 140) });
const DIPPER = format.create({
  name: "The Dipper",
  spin: 6,
  stars: [[180, 140], [240, 150], [290, 175], [340, 200], [350, 260], [440, 270], [450, 205]].map(([x, y], i) => cleanStar({ id: newId(), x, y, size: 4, color: "#f8f06b" }, i)),
});
const SAMPLES = [
  { id: "ring", name: "A ring", summary: "Twelve stars in a circle", document: RING },
  { id: "dipper", name: "The Dipper", summary: "Seven stars, turning slowly", document: DIPPER },
];
const describe = (sky: Sky) => sky.stars.length + (sky.stars.length === 1 ? " star" : " stars") + " · spin " + sky.spin + "°/s";

const STAR_FIELDS = defineFields([{ title: "Star", fields: [
  { key: "x", label: "X", type: "range", min: 0, max: WIDTH, step: 1, unit: " px" },
  { key: "y", label: "Y", type: "range", min: 0, max: HEIGHT, step: 1, unit: " px" },
  { key: "size", label: "Size", type: "range", min: 1, max: 12, step: 1, unit: " px" },
  { key: "color", label: "Colour", type: "color", fallback: "#ffffff" },
] }]);
const SKY_FIELDS = defineFields([{ title: "Sky", fields: [
  { key: "spin", label: "Spin", type: "range", min: -90, max: 90, step: 1, unit: "°/s" },
] }]);

// -- preferences: the shared ones, and one of this set's own ---------------------

const settings = defineShellSettings<{ twinkle: boolean }>({
  namespace: "my-game.shell",
  fields: { twinkle: { type: "boolean", default: true } },
});

// -- drawing ------------------------------------------------------------------------

function drawSky(display: Display, stars: readonly Star[], options: { angle?: number; time?: number; selected?: ReadonlySet<string> } = {}) {
  const { context, viewport } = display;
  display.clear("#05060c");
  context.save();
  context.translate(viewport.offsetX, viewport.offsetY);
  context.scale(viewport.scale, viewport.scale);
  context.translate(WIDTH / 2, HEIGHT / 2);
  context.rotate(options.angle ?? 0);
  context.translate(-WIDTH / 2, -HEIGHT / 2);
  for (const star of stars) {
    context.globalAlpha = options.time === undefined ? 1 : 0.7 + 0.3 * Math.sin(options.time * 4 + star.x);
    context.fillStyle = star.color;
    context.beginPath();
    context.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    context.fill();
    if (options.selected?.has(star.id)) {
      context.globalAlpha = 1;
      context.strokeStyle = "#ffffff";
      context.setLineDash([4, 3]);
      context.beginPath();
      context.arc(star.x, star.y, star.size + 5, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
    }
  }
  context.restore();
}

const starAt = (stars: readonly Star[], x: number, y: number) =>
  [...stars].reverse().find((star) => Math.hypot(star.x - x, star.y - y) <= star.size + 6) ?? null;

// -- the editor's stage -----------------------------------------------------------

function EditStage(props: {
  stars: readonly Star[];
  selected: readonly string[];
  placing: boolean;
  onPlace: (x: number, y: number) => void;
  onPick: (id: string | null, extend: boolean) => void;
  onDrag: (dx: number, dy: number) => void;
  onDragEnd: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const display = useRef<Display | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const draw = useCallback(() => {
    if (display.current) drawSky(display.current, props.stars, { selected: new Set(props.selected) });
  }, [props.stars, props.selected]);
  useEffect(() => {
    if (!canvas.current) return;
    const d = createDisplay(canvas.current, { designWidth: WIDTH, designHeight: HEIGHT, mode: "letterbox" });
    display.current = d;
    return () => { d.destroy(); display.current = null; };
  }, []);
  useEffect(() => { draw(); return display.current?.subscribe(draw); }, [draw]);
  const world = (clientX: number, clientY: number) => display.current?.toWorld(clientX, clientY) ?? { x: 0, y: 0 };
  return (
    <canvas
      ref={canvas}
      className="sky-stage"
      aria-label="The sky"
      onPointerDown={(event) => {
        const point = world(event.clientX, event.clientY);
        if (props.placing) { props.onPlace(point.x, point.y); return; }
        const hit = starAt(props.stars, point.x, point.y);
        props.onPick(hit ? hit.id : null, event.shiftKey);
        if (hit) { drag.current = point; event.currentTarget.setPointerCapture(event.pointerId); }
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const point = world(event.clientX, event.clientY);
        props.onDrag(point.x - drag.current.x, point.y - drag.current.y);
        drag.current = point;
      }}
      onPointerUp={() => { if (drag.current) props.onDragEnd(); drag.current = null; }}
    />
  );
}

// -- playing: the sky, turning ------------------------------------------------------

type PlayHost = { setPaused: (paused: boolean) => void; stepOnce: () => void };

function PlayStage({ sky, twinkle, host }: { sky: Sky; twinkle: boolean; host: { current: PlayHost | null } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const d = createDisplay(canvas.current, { designWidth: WIDTH, designHeight: HEIGHT, mode: "letterbox" });
    let angle = 0;
    let time = 0;
    const step = (seconds: number) => { angle += ((sky.spin * Math.PI) / 180) * seconds; time += seconds; };
    const render = () => drawSky(d, sky.stars, { angle, time: twinkle ? time : undefined });
    const loop = createLoop({ fixedStep: 1 / 60, update: step, render });
    host.current = { setPaused: (paused) => loop.setPaused(paused), stepOnce: () => { step(1 / 60); render(); } };
    loop.start();
    return () => { loop.stop(); d.destroy(); host.current = null; };
  }, [sky, twinkle, host]);
  return <canvas ref={canvas} className="sky-stage" aria-label="The sky, turning" />;
}

// -- the set --------------------------------------------------------------------------

function SkyConstructionSet() {
  const doc = useDocumentSession(session);
  const preferences = useShellSettings(settings);
  const [status, say] = useNotice();
  const [mode, setMode] = useState<"edit" | "play">("edit");
  const [presenting, setPresenting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [run, setRun] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [sheet, setSheet] = useState<"help" | "settings" | null>(null);
  const [, redraw] = useState(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const playHost = useRef<PlayHost | null>(null);
  const presentation = useMemo(() => createPresentation(), []);
  useEffect(() => () => presentation.destroy(), [presentation]);

  const selection = useMemo(() => createSelection({ onChange: () => redraw((n) => n + 1) }), []);

  // Undo over the whole document, one step per gesture. Every edit, undo and
  // redo goes through show(), which remembers the document it handed the
  // session; any other document -- opened, new, imported, a sample -- starts
  // the undo stack afresh. (The history keeps serialized snapshots, so it
  // cannot answer "is this mine?" by identity; this ref can.)
  const history = useMemo(() => {
    const h = createHistory<Sky>({ limit: 100, coalesceMs: 400 });
    h.reset(session.state.doc);
    h.subscribe(() => redraw((n) => n + 1));
    return h;
  }, []);
  const shown = useRef(session.state.doc);
  const show = useCallback((next: Sky) => { shown.current = next; session.update(next); }, []);
  const write = useCallback((next: Sky, coalesceKey = "") => { history.commit(next, coalesceKey); show(next); }, [history, show]);
  useEffect(() => {
    if (doc.doc !== shown.current) { shown.current = doc.doc; history.reset(doc.doc); selection.clear(); }
    selection.retain((id) => doc.doc.stars.some((star) => star.id === id));
  }, [doc.doc, history, selection]);
  const undo = useCallback(() => { const previous = history.undo(); if (previous) show(previous); }, [history, show]);
  const redo = useCallback(() => { const next = history.redo(); if (next) show(next); }, [history, show]);

  const commands = useMemo(() => createEditorCommands<Star>({
    items: () => session.state.doc.stars,
    replace: (stars, { coalesceKey }) => write({ ...session.state.doc, stars }, coalesceKey),
    selection,
    identify: (star) => star.id,
    clone: (star) => ({ ...star, id: newId(), x: Math.min(WIDTH, star.x + 16), y: Math.max(0, star.y - 16) }),
  }), [selection, write]);
  const moveBy = useCallback((dx: number, dy: number, coalesceKey: string) => commands.update(
    (star) => ({ ...star, x: clamp(star.x + dx, 0, WIDTH, star.x), y: clamp(star.y + dy, 0, HEIGHT, star.y) }),
    { coalesceKey, reason: "move" },
  ), [commands]);

  const test = useCallback((present: boolean) => { setPresenting(present); setPaused(false); setRun((n) => n + 1); setMode("play"); }, []);
  const leave = useCallback(() => { setMode("edit"); setPresenting(false); }, []);
  useEffect(() => { playHost.current?.setPaused(paused); }, [paused, run]);

  // The shared table, then this set's own key. A clash is a bug, so it throws.
  const keymap = useMemo(() => {
    const bindings = [
      ...shellBindings({
        mode: () => modeRef.current,
        undo,
        redo,
        deleteSelected: () => { const n = commands.remove(); if (n) say("Removed " + n + (n === 1 ? " star" : " stars")); },
        duplicateSelected: () => { commands.duplicate(); },
        nudge: (dx, dy) => { moveBy(dx, dy, "nudge"); },
        selectTool: () => setPlacing(false),
        deselect: () => { setPlacing(false); selection.clear(); },
        fullscreen: () => { void presentation.toggle(); },
        test: () => test(false),
        present: () => test(true),
        leave,
        togglePause: () => setPaused((value) => !value),
        stepOnce: () => playHost.current?.stepOnce(),
        restart: () => { setPaused(false); setRun((n) => n + 1); },
        toggleHelp: () => setSheet((open) => (open === "help" ? null : "help")),
      }),
      { code: "KeyA", label: "A", description: "Add stars: click the sky to place one", group: "Tools", when: () => modeRef.current === "edit", run: () => setPlacing(true) },
    ];
    const clashes = keymapConflicts(bindings);
    if (clashes.length > 0) throw new Error("A key of this set shadows a shared one: " + clashes.map((clash) => clash.chord).join(", "));
    return createKeymap(bindings);
  }, [undo, redo, commands, moveBy, selection, presentation, test, leave, say]);
  // Holds the keys while a sheet is open, except F1, which closes the help.
  useShellKeymap(keymap);

  const primary = commands.primaryItem();
  const palette = (
    <RailSection title="Tools">
      <div className="sky-tools">
        <button type="button" aria-pressed={!placing} onClick={() => setPlacing(false)}>Select <kbd>V</kbd></button>
        <button type="button" aria-pressed={placing} onClick={() => setPlacing(true)}>Add stars <kbd>A</kbd></button>
      </div>
      <p className="shell-setting-note">{placing ? "Click the sky to place a star." : "Click a star to select it and drag to move it; Shift adds to the selection."}</p>
    </RailSection>
  );
  const inspector = (
    <>
      <RailSection title={selection.size > 1 ? selection.size + " selected" : "Star"}>
        {primary ? (
          <FieldsPanel
            schema={STAR_FIELDS}
            document={primary}
            onChange={(key, value) => commands.update((star) => (star.id === primary.id ? STAR_FIELDS.apply({ ...star }, key, value) : star), { coalesceKey: key + ":" + primary.id })}
          />
        ) : <p className="shell-setting-note">Select a star to edit it.</p>}
      </RailSection>
      <RailSection title="Sky">
        <FieldsPanel schema={SKY_FIELDS} document={doc.doc} onChange={(key, value) => write(SKY_FIELDS.apply({ ...doc.doc }, key, value), key)} />
        <p className="shell-setting-note">{describe(doc.doc)}</p>
      </RailSection>
    </>
  );
  const modes = mode === "edit" ? (
    <>
      <button type="button" disabled={!history.canUndo} onClick={undo}>Undo</button>
      <button type="button" disabled={!history.canRedo} onClick={redo}>Redo</button>
      <button type="button" className="studio-save" onClick={() => test(false)}>Test</button>
      <button type="button" onClick={() => test(true)}>Present</button>
      <button type="button" onClick={() => setSheet("help")}>Help</button>
      <button type="button" onClick={() => setSheet("settings")}>Settings</button>
    </>
  ) : (
    <>
      <button type="button" onClick={() => setPaused((value) => !value)}>{paused ? "Carry on" : "Pause"}</button>
      <button type="button" onClick={leave}>Back to the editor</button>
    </>
  );

  return (
    <>
      <Shell
        title="Sky Construction Set"
        bar={<DocumentBar session={session} describe={describe} samples={SAMPLES} notify={say} />}
        modes={modes}
        presenting={presenting}
        playing={mode === "play"}
        status={mode === "play" ? (paused ? "Paused · " : "") + "Esc back · P pause · . step · Enter again" : status}
        textScale={preferences.textScale}
      >
        {mode === "edit" ? (
          <Workspace settings={settings} palette={palette} inspector={inspector} stageMin={320}>
            <EditStage
              stars={doc.doc.stars}
              selected={selection.ids}
              placing={placing}
              onPlace={(x, y) => { commands.add(cleanStar({ id: newId(), x, y, size: 3 }, doc.doc.stars.length), { select: true }); }}
              onPick={(id, extend) => { if (!id) { if (!extend) selection.clear(); } else if (extend) selection.toggle(id); else if (!selection.has(id)) selection.set([id]); }}
              onDrag={(dx, dy) => { moveBy(dx, dy, "drag:" + selection.ids.join()); }}
              onDragEnd={() => history.breakCoalescing()}
            />
          </Workspace>
        ) : (
          <PlayStage key={run} sky={doc.doc} twinkle={preferences.twinkle} host={playHost} />
        )}
      </Shell>
      {sheet === "help" ? <HelpSheet keymap={keymap} prepend={SHELL_DOCUMENT_SHORTCUTS} onClose={() => setSheet(null)} /> : null}
      {sheet === "settings" ? (
        <SettingsSheet settings={settings} onClose={() => setSheet(null)} display={false} sound={false} rates={false}>
          <section>
            <h3>This set</h3>
            <label className="shell-setting">
              <span>Twinkle while testing</span>
              <input type="checkbox" checked={preferences.twinkle} onChange={(event) => settings.set("twinkle", event.target.checked)} />
            </label>
          </section>
        </SettingsSheet>
      ) : null}
    </>
  );
}

// -- mount: a shared sky in the address first, then last time's draft, then a sample --

try {
  const shared = format.readShareFromLocation();
  if (shared.document) session.openDocument(shared.document, { force: true });
  else if (session.hasDraft()) session.restoreDraft();
  else session.openDocument(RING, { force: true, dirty: false });
} catch {
  session.openDocument(RING, { force: true, dirty: false });
}
const root = document.querySelector("#studio-root");
if (!root) throw new Error("Demo host is incomplete");
createRoot(root).render(<SkyConstructionSet />);
` }),
};

function demoPage(feature, source, caveats, { sourceName, importMap }) {
  const caveatList = caveats.length > 0
    ? caveats.map((item) => `          <li><strong>${item.level}:</strong> ${escapeHtml(item.text)}</li>`).join("\n")
    : "          <li>No additional caveats for this feature.</li>";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${feature.label} · GameBase demo</title>
    <link rel="stylesheet" href="../../src/styles.css" />${importMap ? `\n    <script type="importmap">${JSON.stringify({ imports: importMap }, null, 2)}</script>` : ""}
  </head>
  <body>
    <main class="guide">
      <div class="demo-top"><p class="eyebrow">Feature demo</p><a class="back" href="../../">All demos</a></div>
      <h1>${feature.label}</h1>
      <p class="lede">${feature.summary}</p>
      <section class="stage" aria-label="Runnable demo">${feature.stage}</section>
      <section class="guide-section"><h2>What it does</h2><p>This focused page loads the exact public module selected for ${feature.label} and makes its available runtime surface visible. It is intentionally isolated from every other optional demo.</p></section>
      <section class="guide-section"><h2>Run it</h2><p>From the project root, run <code>npm install</code> once and then <code>npm run dev</code>. Return to this page from the demo index.</p></section>
      <section class="guide-section"><h2>How it works</h2><p>The complete source is <a href="./${sourceName}">beside this page</a> and reproduced below. The import uses a supported package entry point rather than a repository path.</p><pre><code>${escapeHtml(source)}</code></pre></section>
      <section class="guide-section"><h2>Caveats</h2><ul>\n${caveatList}\n        </ul></section>
      <section class="guide-section"><h2>Use it in your game</h2><p>Copy <code>${sourceName}</code> into your own source area, keep the public import, then replace the output element with your game state or editor host. Add one behavior at a time while keeping this page as a known-good comparison.</p></section>
      <section class="guide-section"><h2>Read next</h2><p>Open the installed package's README for the complete contract. The generated <code>builder-selection.json</code> records why this package and any prerequisites were included.</p></section>
    </main>
    <script type="module" src="./${sourceName}"></script>
  </body>
</html>
`;
}

export function createDemoFiles({ selection, demos }) {
  const plain = selection.shell.id === "plain-esm";
  const importMap = plain ? arcadeImportMap("../../vendor/") : null;
  return demos.flatMap((demo) => {
    const feature = { id: demo.featureId, label: demo.label, summary: demo.summary };
    const recipe = SPECIAL_RECIPES[feature.id]?.() ?? { stage: `<pre id="output">Loading ${feature.label}…</pre>`, source: genericSource(feature, moduleFor(feature.id)) };
    feature.stage = recipe.stage;
    const source = recipe.source;
    const sourceName = plain ? "demo.js" : recipe.react ? "demo.tsx" : "demo.ts";
    const caveats = selection.caveats.filter((caveat) => caveat.selectedBy.includes(feature.id));
    return [
      { path: `demos/${demo.id}/index.html`, content: demoPage(feature, source, caveats, { sourceName, importMap }), owner: feature.id },
      { path: `demos/${demo.id}/${sourceName}`, content: source, owner: feature.id },
    ];
  });
}
