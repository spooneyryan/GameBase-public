/*
 * The explosion designer: one document, drawn two ways at once.
 *
 * Everything here is packages/arcade/burst — the import below is the same
 * module a game installs, which is the point of the page: the demo cannot
 * drift from the library because it IS the library. This file owns the
 * sliders, the two canvases and the export buttons; the module owns what an
 * explosion is and every number in it.
 *
 * The two canvases are the whole argument. They are not two effects tuned to
 * resemble each other — they are one `burstFrame` handed to `drawBurst`
 * twice, once plain and once with a pixel grid and a palette. If the pixel
 * look ever stopped matching the vector one, it would be because the frame
 * changed underneath both, which is exactly the property worth having.
 *
 * That import needs a real module resolution, so this works when the site is
 * SERVED (`npm run site`). Opened off the disk it fails quietly and the
 * fallback copy under the canvases stays visible, the same stance as skins.js.
 */

const ARCADE_BURST = "../../packages/arcade/burst/index.js";

const host = document.getElementById("burst-demo");
const picker = document.getElementById("burst-picker");
const dials = document.getElementById("burst-dials");
const status = document.getElementById("burst-status");
const out = document.getElementById("burst-output");

try {
  const {
    advanceBurst, bakeBurstSheet, burstDuration, burstFrame, burstPresetNames,
    burstToSvg, createBurstPreset, createBurstRuntime, drawBurst, normalizeBurst,
  } = await import(ARCADE_BURST);

  const WIDE = 320;
  const TALL = 260;
  const SCALE = 2;

  // -- the two stages ----------------------------------------------------
  const stage = (label, pixelated) => {
    const figure = document.createElement("figure");
    figure.className = "burst-stage";
    const caption = document.createElement("figcaption");
    caption.textContent = label;
    const canvas = document.createElement("canvas");
    canvas.width = WIDE * SCALE;
    canvas.height = TALL * SCALE;
    if (pixelated) canvas.style.imageRendering = "pixelated";
    canvas.setAttribute("aria-label", label + " explosion preview. Click to set one off.");
    figure.append(caption, canvas);
    host.append(figure);
    const brush = canvas.getContext("2d");
    brush.scale(SCALE, SCALE);
    canvas.addEventListener("pointerdown", (event) => {
      const box = canvas.getBoundingClientRect();
      fire((event.clientX - box.left) * (WIDE / box.width), (event.clientY - box.top) * (TALL / box.height));
    });
    return brush;
  };
  const smooth = stage("Vector", false);
  const pixel = stage("Pixel art", true);

  // -- state -------------------------------------------------------------
  let burst = createBurstPreset("Blast");
  let grid = 3;
  let note = "click either field to set one off";
  const live = [];

  const fire = (x = WIDE / 2, y = TALL / 2 + 10) => {
    live.push(createBurstRuntime(burst, x, y));
    if (live.length > 6) live.shift();
  };

  // -- presets, from the module's own list rather than a copy of it -------
  const buttons = burstPresetNames().map((name) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = name;
    button.addEventListener("click", () => choose(name));
    picker?.append(button);
    return { name, button };
  });

  // -- sliders -----------------------------------------------------------
  // They edit the first MOVING layer, which is the one an author is nearly
  // always tuning; a full editor gets a layer list, and that is the studio
  // panel's job rather than this page's.
  const MOVING = ["spark", "smoke", "shard"];
  const movingLayer = () => burst.layers.find((layer) => MOVING.includes(layer.kind)) ?? burst.layers[0];

  const DIALS = [
    { key: "count", label: "Particles", min: 1, max: 120, step: 1, read: (l) => l.count },
    { key: "speed", label: "Speed", min: 10, max: 500, step: 10, read: (l) => Math.round(l.speed) },
    { key: "gravity", label: "Gravity", min: -300, max: 900, step: 20, read: (l) => Math.round(l.gravity) },
    { key: "life", label: "Life", min: 10, max: 200, step: 5, read: (l) => Math.round(l.life * 100) },
    { key: "grid", label: "Pixel grid", min: 1, max: 8, step: 1, read: () => grid },
  ];
  const inputs = new Map();
  for (const dial of DIALS) {
    const wrap = document.createElement("label");
    wrap.className = "burst-dial";
    const name = document.createElement("span");
    name.textContent = dial.label;
    const input = document.createElement("input");
    input.type = "range";
    input.min = String(dial.min);
    input.max = String(dial.max);
    input.step = String(dial.step);
    input.addEventListener("input", apply);
    wrap.append(name, input);
    dials?.append(wrap);
    inputs.set(dial.key, input);
  }

  function showDials() {
    const layer = movingLayer();
    if (!layer) return;
    for (const dial of DIALS) inputs.get(dial.key).value = String(dial.read(layer));
  }

  function apply() {
    grid = Number(inputs.get("grid").value) || 1;
    const target = movingLayer();
    if (!target) return;
    // Edited THROUGH normalize, so a slider cannot put the document into a
    // state a saved file could not also be in.
    burst = normalizeBurst({
      ...burst,
      layers: burst.layers.map((layer) => (layer === target ? {
        ...layer,
        count: Number(inputs.get("count").value),
        speed: Number(inputs.get("speed").value),
        gravity: Number(inputs.get("gravity").value),
        life: Number(inputs.get("life").value) / 100,
      } : layer)),
    });
    note = inputs.get("count").value + " particles, " + burstDuration(burst).toFixed(2) + "s";
    fire();
  }

  function choose(name) {
    burst = createBurstPreset(name);
    for (const entry of buttons) {
      entry.button.disabled = entry.name === name;
      entry.button.setAttribute("aria-pressed", entry.name === name ? "true" : "false");
    }
    showDials();
    note = burstDuration(burst).toFixed(2) + "s";
    fire();
  }

  // -- the exports -------------------------------------------------------
  document.getElementById("burst-svg")?.addEventListener("click", () => {
    const svg = burstToSvg(burst, 0.12, { size: 128 });
    if (out) {
      out.hidden = false;
      out.textContent = burst.name + " at 0.12s — " + svg.length + " bytes of SVG:\n\n" +
        svg.slice(0, 700) + (svg.length > 700 ? "\n…" : "");
    }
  });

  document.getElementById("burst-bake")?.addEventListener("click", () => {
    const sheetCanvas = document.getElementById("burst-sheet");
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
    if (sheetCanvas) {
      sheetCanvas.hidden = false;
      sheetCanvas.width = baked.canvas.width;
      sheetCanvas.height = baked.size;
      sheetCanvas.getContext("2d").drawImage(baked.canvas, 0, 0);
    }
    if (out) {
      out.hidden = false;
      out.textContent = "Baked " + baked.frames + " frames at " + baked.size + "px, " + baked.fps +
        "fps — " + baked.duration.toFixed(2) + "s of explosion as one texture.\n\n" +
        "A game blits one cell per frame instead of simulating " + burst.layers.length +
        " layers of particles. That is the shipping path; the canvases above are the design path.";
    }
  });

  // -- one painter, called twice -----------------------------------------
  const css = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  const paint = (brush, pixelled) => {
    brush.fillStyle = css("--game-surface-sunken", "#07070a");
    brush.fillRect(0, 0, WIDE, TALL);
    for (const runtime of live) {
      drawBurst(brush, burstFrame(runtime), pixelled ? { pixelGrid: grid, palette: burst.palette } : {});
    }
  };

  choose("Blast");

  let last = performance.now();
  let carry = 0;
  const frame = (now) => {
    carry = Math.min(carry + (now - last) / 1000, 0.25);
    last = now;
    while (carry >= 1 / 60) {
      for (let index = live.length - 1; index >= 0; index -= 1) {
        if (!advanceBurst(live[index], 1 / 60)) live.splice(index, 1);
      }
      carry -= 1 / 60;
    }
    paint(smooth, false);
    paint(pixel, true);
    if (status) {
      status.textContent = burst.name + " · " + note + " · " + live.length +
        (live.length === 1 ? " playing" : " playing");
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (error) {
  console.warn("burst demo could not start:", error);
}
