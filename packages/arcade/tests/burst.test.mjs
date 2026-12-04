// The explosion designer: the document's clamping, the arithmetic that
// makes a preview trustworthy, and the three ways one frame comes out.
//
// The drawing tests run against a recording stub, the way `render`'s do
// and for the same reason: everything the emitters decide is arithmetic
// and bookkeeping — what got snapped, which colour was chosen, how many
// shapes were drawn where — and a stub asserts all of it exactly. What it
// cannot check is that the pixels look right, which is what the demo page
// is for.

import test from "node:test";
import assert from "node:assert/strict";
import {
  BURST_PRESETS,
  BURST_VERSION,
  advanceBurst,
  bakeBurstSheet,
  burstDuration,
  burstFrame,
  burstFrameAt,
  burstFrameCount,
  burstParticles,
  burstPresetNames,
  burstToSvg,
  createBurstPreset,
  createBurstRuntime,
  defineBurstFormat,
  drawBurst,
  emptyBurst,
  mixBurstColor,
  newBurstDocument,
  normalizeBurst,
  snapBurstColor,
} from "../burst/index.js";

/** A context that remembers what was asked of it. */
function recordingContext() {
  const calls = [];
  return {
    calls,
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    save() { calls.push(["save"]); },
    restore() { calls.push(["restore"]); },
    translate(x, y) { calls.push(["translate", x, y]); },
    rotate(a) { calls.push(["rotate", a]); },
    beginPath() { calls.push(["beginPath"]); },
    arc(...a) { calls.push(["arc", ...a, this.fillStyle, this.globalAlpha]); },
    fill() { calls.push(["fill"]); },
    stroke() { calls.push(["stroke"]); },
    fillRect(...a) { calls.push(["fillRect", ...a, this.fillStyle, this.globalAlpha]); },
  };
}

const canvasFactory = (width, height) => ({
  width,
  height,
  context: recordingContext(),
  getContext() { return this.context; },
});

// --- the document --------------------------------------------------------

test("a blank burst survives normalization unchanged", () => {
  const burst = emptyBurst("Boom");
  assert.deepEqual(normalizeBurst(burst), burst);
  assert.equal(burst.version, BURST_VERSION);
});

test("a hostile document is clamped field by field", () => {
  const burst = normalizeBurst({
    name: 12,
    seed: "nope",
    reach: 1e9,
    shake: -40,
    palette: ["not a colour", "#abc"],
    layers: [
      { kind: "firework", count: 1e6, speed: -50, spread: 99, life: 0, colorFrom: "purple" },
      ...Array.from({ length: 40 }, () => ({ kind: "spark" })),
    ],
  });
  assert.equal(burst.name, "Untitled Burst");
  assert.equal(burst.seed, 1, "a non-numeric seed falls back rather than poisoning the preview");
  assert.equal(burst.reach, 1024);
  assert.equal(burst.shake, 0);
  assert.equal(burst.layers.length, 12, "the layer list is capped");
  const [first] = burst.layers;
  assert.equal(first.kind, "spark", "an unknown kind becomes the default");
  assert.equal(first.count, 400);
  assert.equal(first.speed, 0);
  assert.ok(first.spread <= 6.2832);
  assert.ok(first.life >= 0.02, "a zero life would divide by nothing later");
  assert.equal(first.colorFrom, "#ffe28a", "a non-hex colour falls back");
  assert.equal(burst.palette[0], "#ffffff", "so does a nonsense palette entry");
  assert.equal(burst.palette[1], "#abc", "a short hex is legal and kept");
});

test("every preset builds, normalizes idempotently, and lasts a sane time", () => {
  const names = burstPresetNames();
  assert.deepEqual(names, Object.keys(BURST_PRESETS));
  assert.ok(names.includes("Blast") && names.includes("Debris"));
  for (const name of names) {
    const burst = createBurstPreset(name);
    assert.equal(burst.name, name);
    assert.deepEqual(normalizeBurst(burst), burst, `${name} normalizes idempotently`);
    const duration = burstDuration(burst);
    assert.ok(duration > 0.05 && duration < 4, `${name} lasts a plausible time (${duration}s)`);
    assert.ok(burstParticles(burst).length > 0, `${name} makes particles`);
  }
  assert.equal(createBurstPreset("no such preset").name, "Blast", "an unknown name opens rather than throws");
});

// --- the arithmetic ------------------------------------------------------

test("a preview is reproducible: same document, same frame", () => {
  const burst = createBurstPreset("Blast");
  const first = burstFrameAt(burst, 0.2);
  const second = burstFrameAt(burst, 0.2);
  assert.deepEqual(first, second);
  assert.ok(first.shapes.length > 0, "and there is something to see");

  const other = normalizeBurst({ ...burst, seed: burst.seed + 1 });
  assert.notDeepEqual(burstFrameAt(other, 0.2).shapes, first.shapes, "a different seed is a different burst");
});

test("raising a layer's count leaves the existing particles exactly where they were", () => {
  // The property that makes this a designer rather than a slot machine: a
  // generator walked in order would reshuffle every particle when one is
  // added, so an author nudging a count would watch their burst change
  // shape under them.
  const small = normalizeBurst({ seed: 5, layers: [{ kind: "spark", count: 8 }] });
  const large = normalizeBurst({ seed: 5, layers: [{ kind: "spark", count: 40 }] });
  const before = burstParticles(small);
  const after = burstParticles(large);
  assert.equal(after.length, 40);
  for (let index = 0; index < before.length; index += 1) {
    assert.equal(after[index].life, before[index].life, `particle ${index} kept its life`);
    assert.equal(after[index].vx, before[index].vx, `particle ${index} kept its heading`);
  }
});

test("the live runtime and the computed frame agree", () => {
  // Two paths, one step function; if they ever drift, a baked sheet stops
  // matching the burst a game plays live.
  const burst = createBurstPreset("Sparkle");
  const runtime = createBurstRuntime(burst, 100, 50);
  for (let step = 0; step < 18; step += 1) advanceBurst(runtime, 1 / 60);
  const live = burstFrame(runtime);
  const computed = burstFrameAt(burst, runtime.time, 100, 50);
  assert.equal(live.shapes.length, computed.shapes.length);
  assert.deepEqual(live.shapes[0], computed.shapes[0]);
});

test("a burst starts, moves, fades and finishes", () => {
  const burst = createBurstPreset("Blast");
  const runtime = createBurstRuntime(burst, 0, 0);
  assert.equal(burstFrame(runtime).shapes.length, 0, "nothing before the first step");

  advanceBurst(runtime, 0.05);
  const early = burstFrame(runtime);
  assert.ok(early.shapes.length > 0, "then it is showing");
  assert.ok(early.shapes.every((shape) => Math.abs(shape.x) <= burst.reach * 2), "and stays near its origin");

  let alive = true;
  let guard = 0;
  while (alive && guard < 600) { alive = advanceBurst(runtime, 1 / 60); guard += 1; }
  assert.equal(alive, false, "it reports itself finished");
  assert.equal(burstFrame(runtime).done, true);
  assert.equal(burstFrame(runtime).shapes.length, 0, "and leaves nothing behind");
});

test("colours walk their ramp, and snap to a palette when asked", () => {
  assert.equal(mixBurstColor("#000000", "#ffffff", 0), "#000000");
  assert.equal(mixBurstColor("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(mixBurstColor("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mixBurstColor("#000000", "#ffffff", 9), "#ffffff", "out of range clamps");

  const palette = ["#ffffff", "#ff0000", "#000000"];
  assert.equal(snapBurstColor("#fe0202", palette), "#ff0000", "nearest wins");
  assert.equal(snapBurstColor("#101010", palette), "#000000");
  assert.equal(snapBurstColor("#123456", []), "#123456", "no palette is no change");
});

// --- the three ways out --------------------------------------------------

test("the vector emitter draws arcs; the pixel emitter draws snapped squares", () => {
  const burst = createBurstPreset("Sparkle");
  const frame = burstFrameAt(burst, 0.15, 0, 0);

  const smooth = recordingContext();
  drawBurst(smooth, frame);
  const arcs = smooth.calls.filter((call) => call[0] === "arc");
  assert.ok(arcs.length > 0, "smooth sparks are arcs");
  assert.equal(smooth.calls.filter((call) => call[0] === "fillRect").length, 0);

  const pixel = recordingContext();
  drawBurst(pixel, frame, { pixelGrid: 4, palette: burst.palette });
  const rects = pixel.calls.filter((call) => call[0] === "fillRect");
  assert.ok(rects.length > 0, "pixel sparks are rectangles");
  assert.equal(pixel.calls.filter((call) => call[0] === "arc").length, 0, "and never arcs");
  for (const [, x, y] of rects) {
    // Snapped to the grid: positions are the shape's centre minus its
    // size, both multiples of four, so the sum is too.
    // `Math.abs`, because a negative multiple gives -0 and strict equality
    // distinguishes that from 0 — an assertion that fails on the left half
    // of the screen only.
    assert.equal(Math.abs(x % 4), 0, `x ${x} sits on the grid`);
    assert.equal(Math.abs(y % 4), 0, `y ${y} sits on the grid`);
  }
  const used = new Set(rects.map((call) => call[5]));
  for (const color of used) {
    assert.ok(burst.palette.includes(color), `${color} came from the palette`);
  }
  // EVERY kind, not just the ones Sparkle happens to use. This assertion was
  // written against a preset with no shards, so it missed the one kind that
  // broke the promise: a shard is a rotated rectangle, and rotating the
  // context puts its corners wherever the angle says. Starline found it.
  for (const kind of ["spark", "smoke", "shard", "ring", "flash"]) {
    const one = normalizeBurst({
      seed: 5, palette: burst.palette,
      layers: [{ kind, count: 6, size: 8, sizeEnd: 20, life: 0.5, speed: 100, spread: 6.2832, spin: 4 }],
    });
    const stage = recordingContext();
    drawBurst(stage, burstFrameAt(one, 0.12, 0, 0), { pixelGrid: 4, palette: one.palette });
    const drawn = stage.calls.filter((call) => call[0] === "fillRect");
    assert.ok(drawn.length > 0, `${kind} drew nothing in pixel mode`);
    for (const [, cx, cy, width, height] of drawn) {
      assert.equal(Math.abs(cx % 4), 0, `${kind}: x ${cx} sits off the grid`);
      assert.equal(Math.abs(cy % 4), 0, `${kind}: y ${cy} sits off the grid`);
      assert.equal(Math.abs(width % 4), 0, `${kind}: width ${width} is not a whole number of cells`);
      assert.equal(Math.abs(height % 4), 0, `${kind}: height ${height} is not a whole number of cells`);
    }
  }
  const alphas = new Set(rects.map((call) => call[6]));
  for (const alpha of alphas) {
    assert.equal(Math.round(alpha * 4) / 4, alpha, "and opacity is stepped, not continuous");
  }
});

test("baking makes one strip of frames and never assumes a canvas", () => {
  const burst = createBurstPreset("Blast");
  assert.throws(() => bakeBurstSheet(burst, {}), /createCanvas/);

  const sheet = bakeBurstSheet(burst, { createCanvas: canvasFactory, fps: 20, size: 64 });
  assert.equal(sheet.frames, burstFrameCount(burst, 20));
  assert.equal(sheet.size, 64);
  assert.equal(sheet.canvas.width, 64 * sheet.frames, "the strip is one cell per frame");
  assert.equal(sheet.canvas.height, 64);
  const translates = sheet.canvas.context.calls.filter((call) => call[0] === "translate");
  assert.equal(translates.length, sheet.frames, "each frame drew at its own cell");
  assert.deepEqual(translates[0], ["translate", 32, 32], "origin centred in the cell");
  assert.deepEqual(translates[1], ["translate", 96, 32], "and the next cell is one size along");
});

test("the SVG export carries the same frame, smooth or pixelled", () => {
  const burst = createBurstPreset("Shockwave");
  const svg = burstToSvg(burst, 0.12, { size: 120 });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 120 120"/);
  assert.match(svg, /<circle /, "a shockwave is rings, and rings are circles");
  assert.match(svg, /<\/svg>$/);

  const pixelled = burstToSvg(burst, 0.12, { size: 120, pixelGrid: 6, palette: burst.palette });
  assert.match(pixelled, /<rect /, "the pixel path emits rectangles instead");
  assert.doesNotMatch(pixelled, /<circle [^>]*fill="(?!none)/, "and no filled circles");

  const empty = burstToSvg(burst, 99);
  assert.match(empty, /><\/svg>$/, "after it is over there is nothing to draw");
});

test("documents round-trip through the format and hostile ones come out clamped", () => {
  const format = defineBurstFormat();
  const document = newBurstDocument(format, "Boom");
  assert.equal(document.name, "Boom");
  assert.equal(document.format, "arcade-burst");
  const reparsed = format.decodeShare(format.encodeShare(document));
  assert.deepEqual(reparsed.layers, document.layers);

  // The share-link promise: a burst is small enough to travel in a URL.
  assert.ok(format.encodeShare(format.parse(createBurstPreset("Debris"))).length < 2000);

  const hostile = format.parse({ name: "Sly", layers: [{ kind: "nuke", count: -3 }] });
  assert.equal(hostile.layers[0].kind, "spark");
  assert.equal(hostile.layers[0].count, 1);
});
