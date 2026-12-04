// The pure half of the full-resolution editor: the brush, the fill, the
// crop, the fit, and the byte-bounded undo stack. Imports dist/ on purpose
// -- see the //pretest note in package.json.
//
// Everything here is deliberately DOM-free, which is the reason the module
// is split the way it is: the only part of the picture pipeline that needs a
// browser is turning a PNG into RGBA, and it is one function. Everything
// either side of it can be checked here.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createPixelHistory,
  cropRgba,
  fillRegion,
  fitWithin,
  hasTransparency,
  paintDisc,
  pictureToAnimation,
  pictureToPixels,
  mirrorRgba,
  rotateRgba,
  strokeDisc,
} from "../dist/image.js";
import { resampleRgba } from "@ccllc/arcade/sprite";

/** A solid opaque buffer, so a test can say what it changed. */
function solid(width, height, [r, g, b] = [0, 0, 0]) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let at = 0; at < rgba.length; at += 4) {
    rgba[at] = r; rgba[at + 1] = g; rgba[at + 2] = b; rgba[at + 3] = 255;
  }
  return rgba;
}

const pixel = (rgba, width, x, y) => Array.from(rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

test("transparency is what decides png against jpeg", () => {
  assert.equal(hasTransparency(solid(2, 2)), false);
  const holed = solid(2, 2);
  holed[7] = 254;
  assert.equal(hasTransparency(holed), true, "one pixel short of opaque is enough");
});

test("fitWithin only ever shrinks, and keeps the shape", () => {
  assert.deepEqual(fitWithin(100, 50, 2048), { width: 100, height: 50 }, "a small picture is left alone");
  assert.deepEqual(fitWithin(4000, 2000, 2000), { width: 2000, height: 1000 });
  assert.deepEqual(fitWithin(2000, 4000, 2000), { width: 1000, height: 2000 });
  const tall = fitWithin(10000, 3, 2048);
  assert.equal(tall.width, 2048);
  assert.ok(tall.height >= 1, "a sliver never rounds away to nothing");
});

test("the brush paints a disc and stops at the edges", () => {
  const rgba = solid(9, 9);
  paintDisc(rgba, 9, 9, 4, 4, 2, [255, 0, 0]);
  assert.deepEqual(pixel(rgba, 9, 4, 4), [255, 0, 0, 255], "the centre");
  assert.deepEqual(pixel(rgba, 9, 4, 2), [255, 0, 0, 255], "and the top of the disc");
  assert.deepEqual(pixel(rgba, 9, 0, 0), [0, 0, 0, 255], "but not the corner");
  // Painting off the edge must clip rather than wrap onto the next row.
  paintDisc(rgba, 9, 9, 0, 0, 3, [0, 255, 0]);
  assert.deepEqual(pixel(rgba, 9, 8, 0), [0, 0, 0, 255], "no wrap to the right edge");
});

test("the eraser writes transparency, not black", () => {
  const rgba = solid(5, 5, [10, 20, 30]);
  paintDisc(rgba, 5, 5, 2, 2, 1, null);
  assert.deepEqual(pixel(rgba, 5, 2, 2), [0, 0, 0, 0]);
  assert.deepEqual(pixel(rgba, 5, 0, 0), [10, 20, 30, 255]);
});

test("a stroke joins its ends, which a pointer moving fast does not", () => {
  // The failure this prevents: a brush that painted only where events landed
  // draws a dotted line the moment somebody moves quickly.
  const rgba = solid(20, 3);
  strokeDisc(rgba, 20, 3, 1, 1, 18, 1, 0, [255, 255, 255]);
  for (let x = 1; x <= 18; x += 1) {
    assert.deepEqual(pixel(rgba, 20, x, 1), [255, 255, 255, 255], `x=${x} is on the line`);
  }
});

test("fill crosses noise up to its tolerance and no further", () => {
  // A photograph has no flat regions, which is why this fill has a
  // tolerance where the pixel editor's has none.
  const rgba = solid(4, 1, [100, 100, 100]);
  rgba[4] = 104; rgba[5] = 100; rgba[6] = 100;   // a near-match
  rgba[8] = 200; rgba[9] = 200; rgba[10] = 200;  // a wall
  fillRegion(rgba, 4, 1, 0, 0, [255, 0, 0], 8);
  assert.deepEqual(pixel(rgba, 4, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixel(rgba, 4, 1, 0), [255, 0, 0, 255], "the near-match went too");
  assert.deepEqual(pixel(rgba, 4, 2, 0), [200, 200, 200, 255], "the wall held");

  const exact = solid(4, 1, [100, 100, 100]);
  exact[4] = 104;
  fillRegion(exact, 4, 1, 0, 0, [255, 0, 0], 0);
  assert.deepEqual(pixel(exact, 4, 1, 0), [104, 100, 100, 255], "tolerance 0 is an exact match");
});

test("filling a region with its own colour does nothing and does not hang", () => {
  const rgba = solid(3, 3, [7, 7, 7]);
  fillRegion(rgba, 3, 3, 1, 1, [7, 7, 7]);
  assert.deepEqual(pixel(rgba, 3, 1, 1), [7, 7, 7, 255]);
});

test("crop cuts the rectangle and clamps to the picture", () => {
  const rgba = new Uint8ClampedArray(4 * 4 * 4);
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      const at = (y * 4 + x) * 4;
      rgba[at] = x * 10; rgba[at + 1] = y * 10; rgba[at + 3] = 255;
    }
  }
  const cut = cropRgba(rgba, 4, 4, 1, 1, 2, 2);
  assert.equal(cut.width, 2);
  assert.equal(cut.height, 2);
  assert.deepEqual(pixel(cut.rgba, 2, 0, 0), [10, 10, 0, 255]);
  assert.deepEqual(pixel(cut.rgba, 2, 1, 1), [20, 20, 0, 255]);

  const over = cropRgba(rgba, 4, 4, 3, 3, 99, 99);
  assert.deepEqual([over.width, over.height], [1, 1], "a rectangle off the edge is clamped, not an error");
  const under = cropRgba(rgba, 4, 4, -50, -50, 2, 2);
  assert.deepEqual([under.width, under.height], [2, 2]);
});

test("the pixel history is bounded by bytes, not by entries", () => {
  // The reason it is not `useHistory`: a whole value here is megabytes, and
  // a fixed entry count would hold eighty of them for a big picture.
  const frame = (fill) => ({ rgba: new Uint8ClampedArray(400).fill(fill), width: 10, height: 10 });
  const history = createPixelHistory(1000); // room for two entries and a bit
  history.reset(frame(1));
  assert.equal(history.canUndo, false, "the baseline is not something to undo to");
  history.commit(frame(2));
  history.commit(frame(3));
  history.commit(frame(4));
  history.commit(frame(5));

  // Older entries were dropped, but undo still works and never empties.
  let depth = 0;
  while (history.undo()) depth += 1;
  assert.ok(depth >= 1, "something is still undoable");
  assert.ok(depth <= 3, `bounded, got ${depth} levels of a 1000-byte budget`);
  assert.equal(history.canUndo, false);
});

test("undo and redo hand back copies, so a later stroke cannot rewrite history", () => {
  const history = createPixelHistory();
  const first = { rgba: new Uint8ClampedArray([1, 1, 1, 255]), width: 1, height: 1 };
  history.reset(first);
  history.commit({ rgba: new Uint8ClampedArray([2, 2, 2, 255]), width: 1, height: 1 });

  const back = history.undo();
  assert.equal(back.rgba[0], 1);
  back.rgba[0] = 99; // as a tool would, painting on what it was handed
  const again = history.redo();
  assert.equal(again.rgba[0], 2);
  assert.equal(history.undo().rgba[0], 1, "the stack still holds the original");
});

test("a picture becomes a grid, and an empty one becomes an empty grid", () => {
  const picture = {
    width: 2, height: 2,
    frames: [{ rgba: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255]), delay: 0 }],
  };
  assert.deepEqual(pictureToPixels(picture, 2, 2, { colors: 2 }), ["#ff0000", "#0000ff", "#ff0000", "#0000ff"]);
  assert.deepEqual(pictureToPixels({ width: 1, height: 1, frames: [] }, 2, 2), ["", "", "", ""]);
});

test("an animated gif becomes assets and a clip that plays them", () => {
  // The payoff the decoder was written for: a walk cycle is already an
  // animation document, and only the decoder stood between the two.
  const frame = (r, b) => ({ rgba: new Uint8ClampedArray([r, 0, b, 255]), delay: 0 });
  const picture = { width: 1, height: 1, frames: [{ ...frame(255, 0), delay: 0.08 }, frame(0, 255)] };
  let counter = 0;
  // The encoder is injected, the way `rasterAssetCanvas` takes a canvas
  // factory: the shape of what comes out should not need a browser to check.
  const encode = (rgba, width, height) => `data:image/png;base64,${width}${height}${rgba[0]}`;
  const { assets, clip } = pictureToAnimation(picture, "walk", () => `id${counter++}`, encode);

  assert.equal(assets.length, 2);
  assert.ok(assets.every((asset) => asset.kind === "image"), "each frame is an image asset");
  assert.deepEqual(assets.map((asset) => asset.name), ["walk 1", "walk 2"]);
  assert.equal(clip.name, "walk");
  assert.equal(clip.mode, "loop");
  assert.deepEqual(clip.frames.map((entry) => entry.assetId), assets.map((asset) => asset.id));
  assert.equal(clip.frames[0].duration, 0.08, "the file's own delay is kept");
  // Zero means "as fast as you can", which every browser has clamped for
  // twenty years; honouring it would play a walk cycle in a single frame.
  assert.equal(clip.frames[1].duration, 0.1, "and a zero delay is clamped");
});

test("rotating by quarter turns is exact and swaps the sides", () => {
  // Every output pixel is an input pixel, which is the whole argument for
  // quarter turns: a photograph survives any number of them untouched.
  // 3x2, each pixel tagged with its own column in the red channel.
  const rgba = new Uint8ClampedArray(3 * 2 * 4);
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 3; x += 1) {
      const at = (y * 3 + x) * 4;
      rgba[at] = x * 10; rgba[at + 1] = y * 10; rgba[at + 3] = 255;
    }
  }
  const red = (result, x, y) => result.rgba[(y * result.width + x) * 4];
  const green = (result, x, y) => result.rgba[(y * result.width + x) * 4 + 1];

  const right = rotateRgba(rgba, 3, 2, 1);
  assert.deepEqual([right.width, right.height], [2, 3], "the sides swap");
  // Clockwise: the source's bottom-left corner becomes the top-left.
  assert.equal(red(right, 0, 0), 0);
  assert.equal(green(right, 0, 0), 10);

  const left = rotateRgba(rgba, 3, 2, -1);
  assert.deepEqual([left.width, left.height], [2, 3]);
  // Anticlockwise: the source's top-right corner becomes the top-left.
  assert.equal(red(left, 0, 0), 20);
  assert.equal(green(left, 0, 0), 0);

  const half = rotateRgba(rgba, 3, 2, 2);
  assert.deepEqual([half.width, half.height], [3, 2], "a half turn keeps the shape");
  assert.equal(red(half, 0, 0), 20);
  assert.equal(green(half, 0, 0), 10);

  // Four turns is where it started, byte for byte, with no resampling loss.
  let round = { rgba, width: 3, height: 2 };
  for (let turn = 0; turn < 4; turn += 1) round = rotateRgba(round.rgba, round.width, round.height, 1);
  assert.deepEqual([round.width, round.height], [3, 2]);
  assert.deepEqual(Array.from(round.rgba), Array.from(rgba));

  // And the modulo: -1 and 3 are the same turn, 0 and 4 are no turn.
  assert.deepEqual(Array.from(rotateRgba(rgba, 3, 2, 3).rgba), Array.from(left.rgba));
  assert.deepEqual(Array.from(rotateRgba(rgba, 3, 2, 0).rgba), Array.from(rgba));
  assert.deepEqual(Array.from(rotateRgba(rgba, 3, 2, 4).rgba), Array.from(rgba));
});

test("an arbitrary size is a legal size", () => {
  // The question this answers: nothing downstream wants a power of two.
  // `normalizeAssets` clamps 1..4096 and takes every integer between, so a
  // 613x77 resample must come out 613x77.
  const rgba = new Uint8ClampedArray(40 * 30 * 4).fill(200);
  const odd = resampleRgba(rgba, 40, 30, 613, 77);
  assert.equal(odd.length, 613 * 77 * 4);
  const tiny = resampleRgba(rgba, 40, 30, 1, 1);
  assert.equal(tiny.length, 4);
});

test("mirroring flips one axis and leaves the dimensions alone", () => {
  // A 3x2 picture whose red channel numbers the pixels, so a flip is readable.
  const rgba = new Uint8ClampedArray(3 * 2 * 4);
  for (let i = 0; i < 6; i += 1) { rgba[i * 4] = i + 1; rgba[i * 4 + 3] = 255; }
  const reds = (out) => Array.from({ length: out.width * out.height }, (_, i) => out.rgba[i * 4]);

  const x = mirrorRgba(rgba, 3, 2, "x");
  assert.equal(x.width, 3, "a flip does not swap the dimensions the way a rotation does");
  assert.equal(x.height, 2);
  assert.deepEqual(reds(x), [3, 2, 1, 6, 5, 4], "each row reversed");

  const y = mirrorRgba(rgba, 3, 2, "y");
  assert.deepEqual(reds(y), [4, 5, 6, 1, 2, 3], "the rows swapped, each intact");

  // Twice is identity, which is the property that catches an off-by-one at
  // an edge that a single flip can hide.
  const back = mirrorRgba(x.rgba, x.width, x.height, "x");
  assert.deepEqual(reds(back), reds({ rgba, width: 3, height: 2 }));

  // An odd width has a middle column that must stay put rather than be
  // written twice or skipped -- the reason this is destination-driven.
  const odd = mirrorRgba(rgba, 3, 2, "x");
  assert.equal(odd.rgba[1 * 4], 2, "the middle column survives a flip");

  // The source is not touched.
  assert.equal(rgba[0], 1, "mirroring returns a new buffer");
});
