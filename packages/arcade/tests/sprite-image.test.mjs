// The three things the sprite module grew on 2026-08-31: a full-resolution
// `image` asset kind, a GIF decoder, and the quantizer that turns a picture
// into a pixel grid.
//
// The GIF tests build their fixtures byte by byte rather than embedding a
// blob, because a blob proves the decoder agrees with whatever produced it
// and a hand-built file proves it agrees with the SPECIFICATION. The
// encoder below is deliberately the dumbest legal one — it emits a clear
// code and then one literal per pixel — which is a stream real encoders
// never produce and every decoder must handle.

import test from "node:test";
import assert from "node:assert/strict";
import {
  GIF_DISPOSAL,
  GifError,
  IMAGE_MAX_DATA,
  decodeGif,
  defineSpriteFormat,
  imageDataType,
  isImageData,
  nearestColor,
  normalizeAssets,
  pixelsPalette,
  quantizeRgba,
  resampleRgba,
  rgbaToPixels,
} from "../sprite/index.js";

// -- fixtures -----------------------------------------------------------

/**
 * Literal-only LZW. It mirrors the decoder's dictionary growth so it knows
 * when the code width widens and when it must clear again — which is the
 * part of the format a wrong decoder gets wrong.
 */
function encodeLzw(indices, minCodeSize) {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const out = [];
  let hold = 0;
  let bits = 0;
  let width = minCodeSize + 1;
  let next = clear + 2;
  const push = (code) => {
    hold |= code << bits;
    bits += width;
    while (bits >= 8) { out.push(hold & 0xff); hold >>= 8; bits -= 8; }
  };
  push(clear);
  let previous = -1;
  for (const index of indices) {
    if (next >= 4095) { push(clear); width = minCodeSize + 1; next = clear + 2; previous = -1; }
    push(index);
    if (previous >= 0) { next += 1; if ((next & (next - 1)) === 0 && width < 12) width += 1; }
    previous = index;
  }
  push(end);
  if (bits > 0) out.push(hold & 0xff);
  return out;
}

const short = (value) => [value & 0xff, (value >> 8) & 0xff];

function subBlocks(bytes) {
  const out = [];
  for (let at = 0; at < bytes.length; at += 255) {
    const chunk = bytes.slice(at, at + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0);
  return out;
}

/** A GIF89a, assembled field by field. */
function buildGif({ width, height, palette, frames, loops = 0, interlace = false }) {
  const bytes = [...[..."GIF89a"].map((character) => character.charCodeAt(0))];
  const bits = Math.max(1, Math.ceil(Math.log2(palette.length)));
  bytes.push(...short(width), ...short(height), 0x80 | (bits - 1), 0, 0);
  for (let index = 0; index < (1 << bits); index += 1) {
    const color = palette[index] ?? [0, 0, 0];
    bytes.push(color[0], color[1], color[2]);
  }
  if (frames.length > 1) {
    bytes.push(0x21, 0xff, 11, ...[..."NETSCAPE2.0"].map((character) => character.charCodeAt(0)), 3, 1, ...short(loops), 0);
  }
  for (const frame of frames) {
    const flags = ((frame.disposal ?? 0) << 2) | (frame.transparent === undefined ? 0 : 1);
    bytes.push(0x21, 0xf9, 4, flags, ...short(Math.round((frame.delay ?? 0) * 100)), frame.transparent ?? 0, 0);
    bytes.push(
      0x2c,
      ...short(frame.left ?? 0), ...short(frame.top ?? 0),
      ...short(frame.width ?? width), ...short(frame.height ?? height),
      interlace ? 0x40 : 0x00,
    );
    const minCodeSize = Math.max(2, bits);
    bytes.push(minCodeSize, ...subBlocks(encodeLzw(frame.indices, minCodeSize)));
  }
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}

const pixelAt = (rgba, width, x, y) => Array.from(rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

// -- the gif decoder ----------------------------------------------------

test("a still gif decodes to its colours", () => {
  const gif = buildGif({
    width: 2, height: 2,
    palette: [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]],
    frames: [{ indices: [0, 1, 2, 3] }],
  });
  const decoded = decodeGif(gif);
  assert.equal(decoded.width, 2);
  assert.equal(decoded.height, 2);
  assert.equal(decoded.frames.length, 1);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, 2, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, 2, 1, 0), [0, 255, 0, 255]);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, 2, 0, 1), [0, 0, 255, 255]);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, 2, 1, 1), [255, 255, 0, 255]);
});

test("frames come out composited, not as the patches they are stored as", () => {
  // The second frame covers one pixel. A decoder that handed back the raw
  // block would return a 1x1 image; what a consumer wants is the picture
  // that was on screen, which is the first frame with one pixel changed.
  const gif = buildGif({
    width: 2, height: 2,
    palette: [[255, 0, 0], [0, 255, 0]],
    frames: [
      { indices: [0, 0, 0, 0], delay: 0.1 },
      { indices: [1], delay: 0.2, left: 1, top: 1, width: 1, height: 1 },
    ],
  });
  const decoded = decodeGif(gif);
  assert.equal(decoded.frames.length, 2);
  assert.deepEqual(decoded.frames.map((frame) => frame.delay), [0.1, 0.2]);
  assert.deepEqual(pixelAt(decoded.frames[1].rgba, 2, 1, 1), [0, 255, 0, 255], "the patch landed");
  assert.deepEqual(pixelAt(decoded.frames[1].rgba, 2, 0, 0), [255, 0, 0, 255], "and the rest survived");
});

test("a transparent index leaves the canvas alone", () => {
  const gif = buildGif({
    width: 2, height: 1,
    palette: [[255, 0, 0], [0, 0, 0]],
    frames: [{ indices: [0, 1], transparent: 1 }],
  });
  const decoded = decodeGif(gif);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, 2, 0, 0), [255, 0, 0, 255]);
  assert.deepEqual(pixelAt(decoded.frames[0].rgba, 2, 1, 0), [0, 0, 0, 0], "transparent, not black");
});

test("interlaced rows land where they belong", () => {
  // Eight rows stored in GIF's four-pass order; each row's palette index is
  // its final row number, so the decoded image must read 0..7 downwards.
  const gif = buildGif({
    width: 1, height: 8,
    palette: Array.from({ length: 8 }, (_, index) => [index * 30, 0, 0]),
    interlace: true,
    frames: [{ indices: [0, 4, 2, 6, 1, 3, 5, 7] }],
  });
  const decoded = decodeGif(gif);
  const column = Array.from({ length: 8 }, (_, y) => pixelAt(decoded.frames[0].rgba, 1, 0, y)[0]);
  assert.deepEqual(column, [0, 30, 60, 90, 120, 150, 180, 210]);
});

test("background disposal clears the rectangle its frame drew", () => {
  const gif = buildGif({
    width: 2, height: 1,
    palette: [[255, 0, 0], [0, 255, 0]],
    frames: [
      { indices: [0], left: 0, top: 0, width: 1, height: 1, disposal: GIF_DISPOSAL.background },
      { indices: [1], left: 1, top: 0, width: 1, height: 1 },
    ],
  });
  const decoded = decodeGif(gif);
  assert.deepEqual(pixelAt(decoded.frames[1].rgba, 2, 0, 0), [0, 0, 0, 0], "the first frame was disposed");
  assert.deepEqual(pixelAt(decoded.frames[1].rgba, 2, 1, 0), [0, 255, 0, 255]);
});

test("the dictionary widens correctly on a frame big enough to need it", () => {
  // 1,600 codes takes the stream past its first two widenings, which is
  // where an off-by-one in the code width shows up as diagonal garbage.
  const size = 40;
  const indices = Array.from({ length: size * size }, (_, index) => index % 4);
  const gif = buildGif({
    width: size, height: size,
    palette: [[10, 0, 0], [20, 0, 0], [30, 0, 0], [40, 0, 0]],
    frames: [{ indices }],
  });
  const decoded = decodeGif(gif);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      assert.equal(
        pixelAt(decoded.frames[0].rgba, size, x, y)[0],
        ((y * size + x) % 4) * 10 + 10,
        `pixel ${x},${y}`,
      );
    }
  }
});

test("a netscape loop count is read", () => {
  const gif = buildGif({
    width: 1, height: 1,
    palette: [[1, 2, 3], [4, 5, 6]],
    loops: 3,
    frames: [{ indices: [0] }, { indices: [1] }],
  });
  assert.equal(decodeGif(gif).loops, 3);
});

test("a gif that is not one says so, by reason", () => {
  const refusals = [
    [new Uint8Array(4), "corrupt"],
    [new Uint8Array(20), "foreign"],
  ];
  for (const [bytes, reason] of refusals) {
    assert.throws(() => decodeGif(bytes), (error) => {
      assert.ok(error instanceof GifError);
      assert.equal(error.reason, reason);
      return true;
    });
  }
  // Truncated mid-block: the header parses and then the bytes run out.
  const whole = buildGif({ width: 4, height: 4, palette: [[1, 1, 1], [2, 2, 2]], frames: [{ indices: Array(16).fill(0) }] });
  assert.throws(() => decodeGif(whole.subarray(0, 16)), GifError);
});

// -- the quantizer ------------------------------------------------------

/** Four solid quadrants: red, green, blue, white. */
function quadrants() {
  const rgba = new Uint8ClampedArray(4 * 4 * 4);
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      const color = colors[(y < 2 ? 0 : 2) + (x < 2 ? 0 : 1)];
      const at = (y * 4 + x) * 4;
      rgba[at] = color[0];
      rgba[at + 1] = color[1];
      rgba[at + 2] = color[2];
      rgba[at + 3] = 255;
    }
  }
  return rgba;
}

test("downsampling averages the area each cell covers", () => {
  const small = resampleRgba(quadrants(), 4, 4, 2, 2);
  assert.deepEqual(Array.from(small.subarray(0, 4)), [255, 0, 0, 255]);
  assert.deepEqual(Array.from(small.subarray(4, 8)), [0, 255, 0, 255]);
  assert.deepEqual(Array.from(small.subarray(8, 12)), [0, 0, 255, 255]);
  assert.deepEqual(Array.from(small.subarray(12, 16)), [255, 255, 255, 255]);
});

test("a transparent edge does not bleed into its neighbour", () => {
  // Two pixels: one opaque white, one fully transparent black. Averaged
  // straight, the result is mid-grey at half alpha — the dark halo every
  // naively downsampled sprite grows. Premultiplied, the colour is white.
  const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 0]);
  const one = resampleRgba(rgba, 2, 1, 1, 1);
  assert.deepEqual(Array.from(one.subarray(0, 3)), [255, 255, 255], "colour survives");
  assert.equal(one[3], 128, "and only the alpha halves");
});

test("median cut spends its palette where the colours are", () => {
  const four = quantizeRgba(quadrants(), 4).map((color) => color.join(","));
  assert.equal(four.length, 4);
  for (const expected of ["255,0,0", "0,255,0", "0,0,255", "255,255,255"]) {
    assert.ok(four.includes(expected), `kept ${expected}`);
  }
  assert.equal(quantizeRgba(quadrants(), 2).length, 2, "and merges when asked for fewer");
});

test("transparent pixels do not vote on the palette", () => {
  const rgba = quadrants();
  // Blank out the top half — colour AND alpha, as a real cut-out would be.
  for (let at = 0; at < 8 * 4; at += 4) {
    rgba[at] = 0; rgba[at + 1] = 0; rgba[at + 2] = 0; rgba[at + 3] = 0;
  }
  const palette = quantizeRgba(rgba, 4);
  assert.ok(!palette.some((color) => color.every((channel) => channel === 0)), "no phantom black");
});

test("a picture becomes a pixel grid", () => {
  const pixels = rgbaToPixels(quadrants(), 4, 4, 2, 2, { colors: 4 });
  assert.deepEqual(pixels, ["#ff0000", "#00ff00", "#0000ff", "#ffffff"]);
  assert.deepEqual(pixelsPalette(pixels), ["#ff0000", "#00ff00", "#0000ff", "#ffffff"]);
  // The grid's own idea of transparent is "", and a blank picture is blank.
  assert.deepEqual(rgbaToPixels(new Uint8ClampedArray(64), 4, 4, 2, 2), ["", "", "", ""]);
  assert.equal(nearestColor([[0, 0, 0], [255, 255, 255]], 200, 200, 200), 1);
});

test("a decoded gif frame goes straight into a grid", () => {
  // The whole import path, end to end, with no browser in it.
  const gif = buildGif({
    width: 4, height: 4,
    palette: [[255, 0, 0], [0, 0, 255]],
    frames: [{ indices: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1] }],
  });
  const decoded = decodeGif(gif);
  const pixels = rgbaToPixels(decoded.frames[0].rgba, decoded.width, decoded.height, 2, 2, { colors: 2 });
  assert.deepEqual(pixels, ["#ff0000", "#0000ff", "#ff0000", "#0000ff"]);
});

// -- the image asset ----------------------------------------------------

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

test("an image asset carries a data url and its size", () => {
  const [asset] = normalizeAssets([{ id: "a", name: "Shot", kind: "image", width: 900, height: 5000, data: PNG }]);
  assert.equal(asset.kind, "image");
  assert.equal(asset.width, 900);
  assert.equal(asset.height, 4096, "clamped, like every other dimension here");
  assert.equal(asset.data, PNG);
});

test("only three image types are stored, and svg is not one", () => {
  // The first thing this package stores that a browser INTERPRETS rather
  // than displays, and an asset list arrives from strangers.
  assert.ok(isImageData(PNG));
  assert.equal(imageDataType(PNG), "image/png");
  const refused = [
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    "data:text/html;base64,PGgxPmhpPC9oMT4=",
    "javascript:alert(1)",
    "data:image/png;base64,not*base64!",
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=",
    `data:image/png;base64,${"A".repeat(IMAGE_MAX_DATA)}`,
    PNG.replace("base64", "utf8"),
  ];
  for (const value of refused) {
    assert.equal(isImageData(value), false, value.slice(0, 40));
    assert.equal(imageDataType(value), null);
    assert.deepEqual(
      normalizeAssets([{ id: "x", name: "X", kind: "image", width: 4, height: 4, data: value }]),
      [],
      "and the asset is dropped rather than repaired",
    );
  }
});

test("the other two kinds are untouched by the third", () => {
  const assets = normalizeAssets([
    { id: "r", name: "Pixels", kind: "raster", width: 8, height: 8, pixels: [] },
    { id: "v", name: "Shapes", kind: "vector", width: 64, height: 64, shapes: [] },
    { id: "i", name: "Photo", kind: "image", width: 16, height: 16, data: PNG },
  ]);
  assert.deepEqual(assets.map((asset) => asset.kind), ["raster", "vector", "image"]);
  assert.equal(assets[0].pixels.length, 64, "the grid still fills itself");
});

test("an image survives the sprite document, and a bad one is refused", () => {
  const format = defineSpriteFormat();
  const document = format.parse({ id: "i", name: "Photo", kind: "image", width: 16, height: 16, data: PNG });
  assert.equal(document.kind, "image");
  assert.equal(document.data, PNG);
  assert.equal(format.parse(format.serialize(document)).data, PNG, "round trip");
  // One asset per document, so an unreadable one is a refusal rather than
  // an empty success — the opposite stance to `normalizeAssets`.
  assert.throws(() => format.parse({ id: "i", name: "X", kind: "image", width: 4, height: 4, data: "nope" }));
});
