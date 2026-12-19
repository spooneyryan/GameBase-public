// @ccllc/arcade/view3d/rig — where a camera riding with a car goes, as plain numbers.
//
// Two cameras ride with a car in a 3D view: one behind and above it (the
// chase view), one where its driver sits (the cockpit view). Both are worked
// out here from the car's pose alone, with no drawing library, so the sums
// can be tested in node. Coordinates are the game's own: x and y on the
// ground, and a height `h` above it. A drawing library's y-up world is
// (x, h, y).
//
// From Carnage (2026-12-19), where the chase camera first had to stop looking
// at the inside of a rock.

/**
 * The shorter way round from one angle to another, a share `t` of the way.
 * @param {number} from
 * @param {number} to
 * @param {number} t
 */
export function turnToward(from, to, t) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * t;
}

/** The chase camera's defaults: Carnage's numbers. */
export const CHASE_DEFAULTS = Object.freeze({
  lift: 0.42,
  nearest: 36,
  base: 14,
  ahead: 60,
  aim: 18,
  step: 8,
  clear: 8,
});

/**
 * The chase view: behind the car along `yaw` (the camera's own heading, which
 * trails the car's), `distance` back and a share of that up, looking at a
 * point ahead of the bonnet. Where `heightAt` says something stands between
 * the car and the camera, the camera pulls in and lifts, so the driver never
 * looks at the inside of a wall.
 *
 * @param {{ x: number, y: number, heading: number }} pose
 * @param {number} yaw
 * @param {number} distance
 * @param {{ heightAt?: (x: number, y: number) => number, pitch?: number, lift?: number, nearest?: number, base?: number, ahead?: number, aim?: number, step?: number, clear?: number }} [options]
 */
export function chaseShot(pose, yaw, distance, options = {}) {
  const o = { ...CHASE_DEFAULTS, ...options };
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const lift = o.lift + (options.pitch ?? 0);
  const heightFor = (d) => o.base + d * lift;
  let reach = distance;
  if (options.heightAt) {
    for (let d = o.step; d <= distance; d += o.step) {
      const top = options.heightAt(pose.x - c * d, pose.y - s * d);
      if (top > 0 && heightFor(d) < top + o.clear) {
        reach = Math.max(o.nearest, d - o.step * 1.5);
        break;
      }
    }
  }
  // Pulled in, it rises to keep the car in sight over its own roof.
  const pulled = distance - reach;
  const h = heightFor(reach) + pulled * 0.3;
  return {
    x: pose.x - c * reach,
    y: pose.y - s * reach,
    h,
    tx: pose.x + Math.cos(pose.heading) * o.ahead,
    ty: pose.y + Math.sin(pose.heading) * o.ahead,
    th: o.aim,
  };
}

/**
 * The cockpit view: from the driver's eye (`forward` of the car's middle,
 * `h` up), looking along the car's heading turned by `turn`, a little down:
 * at a point `reach` ahead and `drop` below the eye (200 and 12, for a car
 * Carnage's size).
 * @param {{ x: number, y: number, heading: number }} pose
 * @param {number} forward
 * @param {number} h
 * @param {number} [turn]
 * @param {number} [pitch]
 * @param {{ reach?: number, drop?: number }} [options]
 */
export function cockpitShot(pose, forward, h, turn = 0, pitch = 0, options = {}) {
  const reach = options.reach ?? 200;
  const drop = options.drop ?? 12;
  const c = Math.cos(pose.heading);
  const s = Math.sin(pose.heading);
  const x = pose.x + c * forward;
  const y = pose.y + s * forward;
  const look = pose.heading + turn;
  return {
    x,
    y,
    h,
    tx: x + Math.cos(look) * reach,
    ty: y + Math.sin(look) * reach,
    th: h - drop + pitch * reach,
  };
}

/**
 * One view's camera riding with a car: its heading trails the car's, a drag
 * turns and tilts it and, let go of, it swings back, and a knock shakes it.
 * Plain numbers; `shot` is where the camera goes this frame.
 *
 * @param {{ trail?: number, jump?: number, settle?: number, swing?: number, fade?: number }} [options]
 */
export function createFollowCamera(options = {}) {
  const trail = options.trail ?? 5.5;
  const jump = options.jump ?? 200;
  const settle = options.settle ?? 1.2;
  const swing = options.swing ?? 4;
  const fade = options.fade ?? 40;
  let yaw = 0;
  let placed = false;
  let turn = 0;
  let tilt = 0;
  let holding = false;
  let sinceHeld = 9;
  let shake = 0;
  let last = { x: 0, y: 0, heading: 0 };

  return {
    get yaw() { return yaw; },
    get turn() { return turn; },
    get tilt() { return tilt; },
    get shake() { return shake; },
    get last() { return last; },

    follow(pose, dt) {
      const jumped = Math.abs(pose.x - last.x) > jump || Math.abs(pose.y - last.y) > jump;
      if (!placed || jumped) {
        yaw = pose.heading;
        placed = true;
      }
      last = pose;
      yaw = turnToward(yaw, pose.heading, 1 - Math.exp(-trail * dt));
      // Let go of, a dragged view waits a moment and then swings back.
      if (!holding) {
        sinceHeld += dt;
        if (sinceHeld > settle) {
          const back = 1 - Math.exp(-swing * dt);
          turn -= turn * back;
          tilt -= tilt * back;
        }
      }
      shake = Math.max(0, shake - fade * dt);
    },

    shot(mode, shotOptions = {}) {
      const pose = last;
      let shot;
      let jitter;
      if (mode === 'cockpit') {
        const eye = shotOptions.eye ?? { x: 0, h: 22 };
        shot = cockpitShot(pose, eye.x, eye.h, turn, -tilt * 0.6, shotOptions.cockpit);
        jitter = 0.12;
      } else {
        shot = chaseShot(pose, yaw + turn, shotOptions.distance ?? 190, { ...shotOptions.chase, heightAt: shotOptions.heightAt, pitch: tilt });
        jitter = 0.3;
      }
      if (shake > 0) {
        const random = shotOptions.random ?? Math.random;
        const amount = shake * jitter;
        shot.x += (random() - 0.5) * amount;
        shot.h += (random() - 0.5) * amount;
        shot.y += (random() - 0.5) * amount;
      }
      return shot;
    },

    pan(dx, dy) {
      turn = Math.max(-Math.PI, Math.min(Math.PI, turn - dx * 0.006));
      tilt = Math.max(-0.25, Math.min(0.6, tilt + dy * 0.003));
    },

    hold(on) {
      holding = on;
      if (!on) sinceHeld = 0;
    },

    reset() {
      turn = 0;
      tilt = 0;
      placed = false;
    },

    kick(amount) {
      shake = Math.max(shake, amount);
    },
  };
}

/**
 * Where a point `h` above the ground at (x, y) lands in a view, through a
 * camera's projection times view matrix (sixteen numbers, column-major, as
 * three.js keeps `Matrix4.elements`), and whether it is in front of the camera.
 *
 * @param {ArrayLike<number>} m
 * @param {{ x: number, y: number, w: number, h: number }} view
 * @param {number} x
 * @param {number} y
 * @param {number} h
 */
export function projectToView(m, view, x, y, h) {
  // The world is (x, h, y) to a y-up library.
  const px = m[0] * x + m[4] * h + m[8] * y + m[12];
  const py = m[1] * x + m[5] * h + m[9] * y + m[13];
  const pw = m[3] * x + m[7] * h + m[11] * y + m[15];
  const w = Math.abs(pw) < 1e-6 ? 1e-6 : pw;
  return { x: view.x + ((px / w) * 0.5 + 0.5) * view.w, y: view.y + (0.5 - (py / w) * 0.5) * view.h, ahead: pw > 0 };
}
