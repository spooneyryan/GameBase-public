// hitboxFromMask: a hitbox read off a picture, with no picture-drawing in
// sight. A mask is width, height and alpha values, which is why these can be
// typed out here and why the same function runs in a browser off a canvas.
//
// Every expectation below is about the shape that comes out, not the pixels
// that went in: a rectangle's outline is four corners, a cover of discs stays
// inside the art, and the same mask always yields the same hitbox.
import assert from "node:assert/strict";
import test from "node:test";
import { hitboxFromMask, hitboxHitsCircle, hitboxReach } from "../shmup/hitbox.js";

/** A mask painted by a predicate over pixel centres, in a square of side 2E with the centre at (E, E). */
const paint = (extent, solid) => {
  const side = extent * 2;
  const alpha = new Uint8Array(side * side);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) alpha[y * side + x] = solid(x + 0.5 - extent, y + 0.5 - extent) ? 255 : 0;
  }
  return { width: side, height: side, alpha };
};

const within = (value, target, slack) => Math.abs(value - target) <= slack;

test("the outline of a rectangle is its four corners, in sprite units", () => {
  // 40 wide, 20 tall, centred, in a 64-square: half-extents 0.625 and 0.3125.
  const mask = paint(32, (x, y) => Math.abs(x) < 20 && Math.abs(y) < 10);
  const box = hitboxFromMask(mask);
  assert.ok(box, "something solid was found");
  assert.equal(box.shapes.length, 1, "one patch, one polygon");
  const [shape] = box.shapes;
  assert.equal(shape.kind, "polygon");
  assert.equal(shape.points.length, 4, `a rectangle simplifies to its corners, got ${shape.points.length}`);
  // Pixel centres sit half a pixel inside the true edge: 19.5 / 32 and 9.5 / 32.
  for (const point of shape.points) {
    assert.ok(within(Math.abs(point.x), 19.5 / 32, 1e-9), `corner x at the edge, got ${point.x}`);
    assert.ok(within(Math.abs(point.y), 9.5 / 32, 1e-9), `corner y at the edge, got ${point.y}`);
  }
  assert.ok(within(box.reach, hitboxReach(box), 0), "reach is carried");
  // And it is the rectangle: inside hits, the empty corner of the square does not.
  assert.equal(hitboxHitsCircle(box, 0, 0, 32, 0, 15, 5, 1), true);
  assert.equal(hitboxHitsCircle(box, 0, 0, 32, 0, 25, 25, 1), false, "off the art, where the old circle of radius 32 x 0.78 would have hit");
});

test("an outline follows a concave shape and fills a hole", () => {
  // An L: a tall upright on the left and a foot along the bottom.
  const ell = paint(32, (x, y) => (x < -10 && y > -25 && y < 25) || (y > 10 && y < 25 && x > -25 && x < 25));
  const box = hitboxFromMask(ell);
  assert.equal(box.shapes.length, 1);
  assert.equal(box.shapes[0].points.length, 6, `an L has six corners, got ${box.shapes[0].points.length}`);
  assert.equal(hitboxHitsCircle(box, 0, 0, 32, 0, 15, -15, 1), false, "the inside corner is empty");
  assert.equal(hitboxHitsCircle(box, 0, 0, 32, 0, 15, 17, 1), true, "the foot is solid");
  // A ring: the hole is filled, because a hitbox that lets a shot through the
  // middle of a ship is not a hitbox.
  const ring = paint(32, (x, y) => { const d = Math.hypot(x, y); return d < 24 && d > 12; });
  const filled = hitboxFromMask(ring);
  assert.equal(filled.shapes.length, 1, "the hole is not a second shape");
  assert.equal(hitboxHitsCircle(filled, 0, 0, 32, 0, 0, 0, 1), true, "the centre of the ring counts as solid");
});

test("two patches become two polygons, and a speck becomes nothing", () => {
  // Two 16-squares and one stray pixel in the corner, a fifth of a percent of the picture.
  const pair = paint(32, (x, y) => (Math.abs(x + 14) < 8 && Math.abs(y) < 8) || (Math.abs(x - 14) < 8 && Math.abs(y) < 8) || (x > 31 && y > 31));
  const box = hitboxFromMask(pair);
  assert.equal(box.shapes.length, 2, "two squares; the corner speck is dropped");
  assert.equal(hitboxHitsCircle(box, 0, 0, 32, 0, 0, 0, 1), false, "the gap between them is empty");
});

test("a cover of discs stays inside the art and covers nearly all of it", () => {
  const mask = paint(32, (x, y) => Math.abs(x) < 20 && Math.abs(y) < 10);
  const box = hitboxFromMask(mask, { mode: "circles" });
  assert.ok(box.shapes.length >= 2 && box.shapes.length <= 12, `a rectangle takes a few discs, got ${box.shapes.length}`);
  for (const disc of box.shapes) {
    assert.equal(disc.kind, "circle");
    // Every disc lies within the rectangle: centre plus radius inside both half-extents.
    assert.ok(Math.abs(disc.x) * 32 + disc.r * 32 <= 20 + 1e-9, `inside along x: ${disc.x} r ${disc.r}`);
    assert.ok(Math.abs(disc.y) * 32 + disc.r * 32 <= 10 + 1e-9, `inside along y: ${disc.y} r ${disc.r}`);
  }
  // The first disc is the biggest that fits: the rectangle's half-height, half a pixel back.
  assert.ok(within(box.shapes[0].r * 32, 9.5, 1e-9), `the deepest point first, got ${box.shapes[0].r * 32}`);
  // Coverage: sample the rectangle and count what lies under a disc.
  let inside = 0;
  let covered = 0;
  for (let y = -9.5; y <= 9.5; y += 1) {
    for (let x = -19.5; x <= 19.5; x += 1) {
      inside += 1;
      if (hitboxHitsCircle(box, 0, 0, 32, 0, x, y, 0.5)) covered += 1;
    }
  }
  // Discs that stay inside a rectangle cannot reach its corners; what they
  // leave is the corners, and only the corners.
  assert.ok(covered / inside >= 0.85, `most of the art is under a disc, got ${(covered / inside).toFixed(3)}`);
  // A single filled disc is one disc.
  const round = hitboxFromMask(paint(32, (x, y) => Math.hypot(x, y) < 20), { mode: "circles" });
  assert.equal(round.shapes.length, 1, "one disc covers a disc");
  assert.ok(within(round.shapes[0].x, 0, 0.02) && within(round.shapes[0].y, 0, 0.02), "at the centre");
});

test("the same mask always yields the same hitbox, and an empty one yields none", () => {
  const mask = paint(24, (x, y) => Math.abs(x) + Math.abs(y) < 16);
  const a = hitboxFromMask(mask);
  const b = hitboxFromMask({ ...mask, alpha: Uint8Array.from(mask.alpha) });
  assert.deepEqual(a, b, "deterministic in the mask");
  const c = hitboxFromMask(mask, { mode: "circles" });
  const d = hitboxFromMask(mask, { mode: "circles" });
  assert.deepEqual(c, d);
  assert.equal(hitboxFromMask(paint(16, () => false)), undefined, "nothing solid, no hitbox");
  assert.equal(hitboxFromMask({ width: 0, height: 0, alpha: [] }), undefined);
});

test("the outline honours the mask's own centre and extent", () => {
  // A 100 x 60 picture whose sprite centre is at (50, 30) with 25 pixels to a unit.
  const width = 100;
  const height = 60;
  const alpha = new Uint8Array(width * height);
  for (let y = 10; y < 50; y += 1) for (let x = 25; x < 75; x += 1) alpha[y * width + x] = 200;
  const box = hitboxFromMask({ width, height, alpha, extent: 25, centerX: 50, centerY: 30, threshold: 100 });
  const xs = box.shapes[0].points.map((p) => p.x);
  const ys = box.shapes[0].points.map((p) => p.y);
  assert.ok(within(Math.min(...xs), -24.5 / 25, 1e-9) && within(Math.max(...xs), 24.5 / 25, 1e-9), "a unit either side of the centre");
  assert.ok(within(Math.min(...ys), -19.5 / 25, 1e-9) && within(Math.max(...ys), 19.5 / 25, 1e-9));
  assert.equal(hitboxFromMask({ width, height, alpha, threshold: 201 }), undefined, "below threshold is empty");
});
