/*
 * The wheels demo: two games over the real genre package.
 *
 * Everything simulated here is packages/arcade/wheels — the import below
 * is the same module a game installs, which is the point of the page: the
 * demo cannot drift from the library because it IS the library. This file
 * owns input, drawing, and answering drained events; the module owns
 * everything else.
 *
 * The two games are the package's own shipped samples, and nothing here
 * switches on which one is running: they are documents, `createRide`
 * normalizes whichever it is handed, and one loop draws both. That is the
 * architecture claim — one module, two flavours — shown rather than said.
 *
 * The terrain this file strokes is the SAME polyline the solver puts
 * wheels on, read straight off `ride.terrain`. There is no second copy of
 * the level, so the ground you can see and the ground you can hit cannot
 * disagree — which is the whole argument for the ground being data the
 * simulation exposes rather than something a renderer reconstructs.
 *
 * That import needs a real module resolution, so this works when the site
 * is SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvas stays visible, the same stance as
 * skins.js.
 */

const ARCADE_WHEELS = "../../packages/arcade/wheels/index.js";
const ARCADE_CORE = "../../packages/arcade/core/index.js";

const host = document.getElementById("wheels-demo");
const picker = document.getElementById("wheels-picker");
const status = document.getElementById("wheels-status");

try {
  const {
    WHEELS_BOOST, WHEELS_FATAL, WHEELS_ICE, WHEELS_SAND,
    createRide, neutralWheelsInput, wheelsSamples, wheelsWheelPoint,
  } = await import(ARCADE_WHEELS);
  const { stickFromKeys } = await import(ARCADE_CORE);

  const WIDE = 720;
  const TALL = 400;

  const canvas = document.createElement("canvas");
  canvas.width = WIDE;
  canvas.height = TALL;
  canvas.style.width = "100%";
  canvas.setAttribute("tabindex", "0");
  canvas.setAttribute(
    "aria-label",
    "Vehicle demo. Right arrow drives, left brakes, up and down lean, Space hops, Z and X fire.",
  );
  host.append(canvas);
  const brush = canvas.getContext("2d");

  // -- the two shipped samples, as buttons --
  const samples = wheelsSamples();
  let index = 0;
  let ride = createRide(samples[0].build());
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
    ride = createRide(samples[at].build());
    note = samples[at].label + " — go.";
    down.clear();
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
    "KeyA", "KeyD", "KeyW", "KeyS", "Space", "KeyZ", "KeyX", "KeyR",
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

  // Through core/stick rather than straight off the keys. The replay
  // recorder quantizes analogue channels, so a game that fed raw values to
  // the simulation and quantized ones to the tape would replay to a
  // different ride — and the bug would look like physics.
  const pad = () => {
    const brake = down.has("ArrowLeft") || down.has("KeyA");
    const throttle = down.has("ArrowRight") || down.has("KeyD");
    const back = down.has("ArrowUp") || down.has("KeyW");
    const forward = down.has("ArrowDown") || down.has("KeyS");
    const frame = neutralWheelsInput();
    frame.drive = stickFromKeys(brake, throttle, false, false);
    frame.lean = stickFromKeys(back, forward, false, false);
    frame.jump = down.has("Space");
    frame.fireForward = down.has("KeyZ");
    frame.fireUp = down.has("KeyX");
    return frame;
  };

  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  // Surfaces are identity rather than theme — ice should not stop reading
  // as ice when somebody changes the skin — while the chrome around them
  // reads the palette like every other page here.
  const surfaceFill = (code, ground) => {
    if (code === WHEELS_ICE) return "#bfe6ff";
    if (code === WHEELS_SAND) return "#c9a76a";
    if (code === WHEELS_BOOST) return "#7bd88f";
    if (code === WHEELS_FATAL) return "#24101a";
    return ground;
  };

  const draw = () => {
    const palette = {
      sunken: css("--game-surface-sunken", "#07070a"),
      text: css("--game-text-primary", "#f5f7ff"),
      primary: css("--game-action-primary", "#42f5ec"),
      ground: css("--game-border-strong", "#3a4a5c"),
      edge: css("--game-border-default", "#6d8399"),
      warning: css("--game-status-warning", "#c9a227"),
    };
    const state = ride.state;
    const terrain = ride.terrain;
    const originX = state.camera.x - WIDE / 2;
    const originY = state.camera.y - TALL / 2;
    const leftEdge = originX - 40;
    const rightEdge = originX + WIDE + 40;

    brush.fillStyle = palette.sunken;
    brush.fillRect(0, 0, WIDE, TALL);

    // The ground, span by span, off the polyline the wheels use. Each span
    // is its own quad so a surface change shows exactly where it happens
    // rather than at the nearest whole segment.
    for (let at = 0; at + 1 < terrain.xs.length; at += 1) {
      const ax = terrain.xs[at];
      const bx = terrain.xs[at + 1];
      if (bx < leftEdge || ax > rightEdge) continue;
      const ay = terrain.ys[at];
      const by = terrain.ys[at + 1];
      brush.fillStyle = surfaceFill(terrain.surfaces[at], palette.ground);
      brush.beginPath();
      brush.moveTo(ax - originX, ay - originY);
      brush.lineTo(bx - originX, by - originY);
      brush.lineTo(bx - originX, TALL + 120);
      brush.lineTo(ax - originX, TALL + 120);
      brush.closePath();
      brush.fill();
      brush.strokeStyle = palette.edge;
      brush.lineWidth = 2;
      brush.beginPath();
      brush.moveTo(ax - originX, ay - originY);
      brush.lineTo(bx - originX, by - originY);
      brush.stroke();
    }

    // Checkpoints, then the finish in a colour of its own.
    brush.lineWidth = 2;
    for (const at of ride.course.checkpoints) {
      if (at < leftEdge || at > rightEdge) continue;
      brush.strokeStyle = palette.warning;
      brush.beginPath();
      brush.moveTo(at - originX, 0);
      brush.lineTo(at - originX, TALL);
      brush.stroke();
    }
    if (ride.finishX >= leftEdge && ride.finishX <= rightEdge) {
      brush.strokeStyle = palette.primary;
      brush.lineWidth = 4;
      brush.beginPath();
      brush.moveTo(ride.finishX - originX, 0);
      brush.lineTo(ride.finishX - originX, TALL);
      brush.stroke();
    }

    for (const live of state.props) {
      if (!live.alive || !live.awake) continue;
      const def = ride.propDef(live);
      brush.fillStyle = def.kind === "ufo" ? "#9fe0f2"
        : def.kind === "tank" ? "#d95dd2"
          : def.kind === "mine" ? "#ff7a61" : "#8a8497";
      brush.fillRect(
        live.x - originX - def.width / 2, live.y - originY - def.tall / 2,
        def.width, def.tall,
      );
    }

    for (const shot of state.shots) {
      brush.fillStyle = shot.hostile ? "#ff9d6b" : palette.text;
      brush.fillRect(shot.x - originX - 2, shot.y - originY - 2, 5, 5);
    }

    const rider = state.riders[0];
    if (rider.wreckTicks === 0 || state.tick % 6 < 3) {
      // Wheels first, so the body reads as sitting on them. Their
      // positions are DERIVED from the chassis and the suspension's
      // current length, so what is drawn is where the solver put them —
      // and a wheel visibly rising into its arch over a bump while the
      // body stays level is the whole point of the module.
      for (let at = 0; at < ride.vehicle.wheels.length; at += 1) {
        const point = wheelsWheelPoint(rider, ride.vehicle, at);
        const x = point.x - originX;
        const y = point.y - originY;
        brush.strokeStyle = point.grounded ? palette.text : palette.warning;
        brush.lineWidth = 3;
        brush.beginPath();
        brush.arc(x, y, point.radius, 0, Math.PI * 2);
        brush.stroke();
        // One spoke, so the tyre visibly spins — and visibly locks under
        // the brake, and visibly lights up on ice while the rider does not.
        brush.beginPath();
        brush.moveTo(x, y);
        brush.lineTo(
          x + Math.cos(point.spin * 0.08) * point.radius,
          y + Math.sin(point.spin * 0.08) * point.radius,
        );
        brush.stroke();
      }
      brush.fillStyle = ride.flavour === "patrol" ? "#e9f0ff" : "#ff7a61";
      brush.beginPath();
      ride.outline(rider).forEach((corner, at) => {
        if (at === 0) brush.moveTo(corner.x - originX, corner.y - originY);
        else brush.lineTo(corner.x - originX, corner.y - originY);
      });
      brush.closePath();
      brush.fill();
    }

    brush.fillStyle = palette.text;
    brush.font = "14px ui-monospace, monospace";
    const speed = Math.round(ride.speedOf(rider));
    const done = Math.max(0, Math.min(100, Math.round(
      ((rider.x - ride.startX) / (ride.finishX - ride.startX)) * 100,
    )));
    const tail = ride.flavour === "patrol"
      ? "   LIVES " + rider.lives + "   SCORE " + rider.score
      : "   FAULTS " + rider.faults;
    brush.fillText(
      "SPEED " + speed + "   " + done + "%" + tail + "   TIME " + state.time.toFixed(1),
      12, 22,
    );

    const prompt = state.outcome === "won" ? "HOME — press R to ride again"
      : state.outcome === "lost" ? "OUT — press R to try again"
        : document.activeElement !== canvas
          ? "click to play — right drives, left brakes, up and down lean"
          : "";
    if (prompt) {
      brush.fillStyle = "rgba(0,0,0,.55)";
      brush.fillRect(0, TALL / 2 - 18, WIDE, 36);
      brush.fillStyle = palette.text;
      brush.font = "15px ui-monospace, monospace";
      brush.fillText(prompt, WIDE / 2 - brush.measureText(prompt).width / 2, TALL / 2 + 5);
    }

    if (status) {
      status.textContent = samples[index].label + " · " + note + " · " + speed + " px/s" +
        (state.outcome === "playing" ? "" : " · " + state.outcome.toUpperCase());
    }
  };

  // A plain fixed-step accumulator; the simulation only runs while the
  // course is focused, so the page costs nothing until somebody plays.
  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= 1 / 60) {
      if (document.activeElement === canvas) {
        ride.step(1 / 60, [pad()]);
        for (const event of ride.drainEvents()) {
          if (event.type === "wreck") note = "Wreck — " + event.reason + ".";
          else if (event.type === "respawn") note = "Back at the checkpoint.";
          else if (event.type === "checkpoint") note = "Checkpoint " + event.index + ".";
          else if (event.type === "destroyed") note = "Got the " + event.kind + ".";
          else if (event.type === "land" && event.impact > 700) note = "Heavy landing.";
          else if (event.type === "jump") note = "Up!";
          else if (event.type === "won") note = "Home in " + event.time.toFixed(1) + "s.";
          else if (event.type === "lost") note = "Out of it.";
        }
      }
      carry -= 1 / 60;
    }
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("wheels demo could not start:", error);
}
