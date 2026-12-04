/* The skin lab on skins.html.
 *
 * Nothing here invents a colour. The roster is `builtInSkins`, the hue slider
 * is `deriveSkinFromHue`, the cabinet is painted by `applySkin`, the play field
 * draws with `skinCanvasColors`, the stylesheet under it is `skinToCss`, and
 * the import box is `parseSkinFile` with the guards it decides by. The one
 * thing this file owns is the scene on the canvas, which is decoration and
 * says so.
 *
 * `applySkin(skin, cabinet)` rather than `useSkin(skin)`, deliberately. useSkin
 * is the one-call form for a game that owns the whole page: it writes the root
 * element and the browser tab colour, which here would fight the picker in the
 * top bar. Scoping the demo to one element is also the plainest statement of
 * what a skin is -- custom properties on a subtree -- and it lets the cabinet
 * sit inside a page wearing a different skin, which is the thing a whole-page
 * swap can never show.
 *
 * Served from the repository root these imports reach packages/arcade directly;
 * deployed, scripts/build-site.mjs repoints them at the staged copy beside the
 * site, exactly as it does for the skin picker and the playground.
 */
import { isSafeCssValue } from "../../packages/arcade/core/validate.js";
import {
  SKIN_CONTRACT_VERSION,
  applySkin,
  builtInSkins,
  canvasTokenKey,
  canvasTokenNames,
  deriveSkinFromHue,
  domTokenNames,
  findSkin,
  isValidTokenValue,
  parseSkinFile,
  skinCanvasColors,
  skinToCss,
  skinTokenNames,
  tokenDefinitions,
  tokenToCssVariable,
} from "../../packages/arcade/skin/index.js";

const el = (id) => document.getElementById(id);
const cabinet = el("stage");
const canvas = el("stage-canvas");
const context = canvas?.getContext("2d");
if (!cabinet || !context) throw new Error("skins.html changed shape; skin-demo.js expects its cabinet and its canvas.");

// The counts in the prose are read from the contract rather than typed. A
// number typed into a page is a number that goes stale the day the contract
// gains a token, and nothing about the page would look wrong.
el("count-all").textContent = String(skinTokenNames.length);
el("count-dom").textContent = String(domTokenNames.length);
el("count-canvas").textContent = String(canvasTokenNames.length);
el("count-skins").textContent = String(builtInSkins.length);
el("contract-version").textContent = String(SKIN_CONTRACT_VERSION);

// Not `defaultSkin`. That is `workshop`, which is what the site itself starts
// on, and a cabinet wearing the page's own palette demonstrates nothing.
let current = findSkin("sector");
let colors = skinCanvasColors(current);

// --------------------------------------------------------------- applying --

const apply = (skin) => {
  current = skin;

  // The canvas half: a plain object of colours, keyed without the prefix. The
  // scene below reads it every frame, which is all a game does with it.
  colors = skinCanvasColors(skin);

  // The DOM half. Transitions are suppressed for one frame for the reason
  // site.css records: Chrome strands a transitioned property on its old value
  // when what changed underneath it was a custom property, so the button in
  // the cabinet would keep the previous skin's fill.
  cabinet.classList.add("skin-swapping");
  applySkin(skin, cabinet);
  requestAnimationFrame(() => cabinet.classList.remove("skin-swapping"));

  el("stage-name").textContent = skin.name;
  el("stage-note").textContent = skin.description;
  el("skin-css").textContent = skinToCss(skin, "#stage");
  for (const chip of chips.values()) chip.setAttribute("aria-pressed", "false");
  chips.get(skin.id)?.setAttribute("aria-pressed", "true");
  for (const update of tokenRows) update();

  // Paint the field now rather than waiting for the next animation frame. The
  // loop below is the only other thing that draws, and a browser throttles it
  // to nothing when the tab is hidden -- so a skin chosen and then looked at
  // later would show the chrome in the new palette and the field in the old.
  draw();
};

// ----------------------------------------------------------------- roster --

const chips = new Map();
const roster = el("skin-roster");

for (const skin of builtInSkins) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip";
  chip.title = skin.description;
  chip.setAttribute("aria-pressed", "false");

  // Each chip wears its own palette, because a chip can: applySkin writes the
  // custom properties onto whatever element it is handed. So the roster is
  // seven live skins rather than seven labels beside seven swatches.
  applySkin(skin, chip);

  const name = document.createElement("span");
  name.className = "chip-name";
  name.textContent = skin.name;

  const dots = document.createElement("span");
  dots.className = "chip-dots";
  for (const token of ["canvas.accent", "canvas.accentBright", "canvas.danger", "canvas.alt"]) {
    const dot = document.createElement("i");
    dot.style.background = skin.tokens[token];
    dots.append(dot);
  }

  chip.append(name, dots);
  chip.addEventListener("click", () => apply(skin));
  chips.set(skin.id, chip);
  roster.append(chip);
}

// ------------------------------------------------------------ one number in --

const derived = () => deriveSkinFromHue(Number(el("hue").value), {
  id: "derived",
  name: "Derived",
  dark: !el("light-ground").checked,
  dangerOffset: Number(el("danger-offset").value),
  altOffset: Number(el("alt-offset").value),
});

const readouts = () => {
  for (const range of el("derive").querySelectorAll('input[type="range"]')) {
    const slot = range.closest("label")?.querySelector(".val");
    if (slot) slot.textContent = range.value;
  }
};

el("derive").addEventListener("input", () => {
  readouts();
  apply(derived());
});
readouts();

// ------------------------------------------------------------- both halves --

const tokenRows = [];

const buildRows = (names, tbody) => {
  for (const name of names) {
    const definition = tokenDefinitions[name];
    const row = document.createElement("tr");

    const key = document.createElement("th");
    const keyCode = document.createElement("code");
    keyCode.textContent = name;
    key.append(keyCode);

    // What the game actually types. For the DOM half that is the custom
    // property; for the canvas half it is the key on the colours object --
    // which is why both helpers are exported rather than being internal.
    const reads = document.createElement("td");
    const readsCode = document.createElement("code");
    readsCode.textContent = definition.group === "dom"
      ? tokenToCssVariable(name)
      : `colors.${canvasTokenKey(name)}`;
    reads.append(readsCode);

    const shown = document.createElement("td");
    shown.className = "tok-value";
    const sample = document.createElement("span");
    sample.className = "sample";
    const value = document.createElement("code");
    shown.append(sample, value);

    row.append(key, reads, shown);
    tbody.append(row);

    tokenRows.push(() => {
      const token = current.tokens[name];
      value.textContent = token;
      // The sample shows what the token's TYPE means: a colour is a fill, a
      // radius is a corner, a shadow is a shadow, a family is letters in it.
      sample.removeAttribute("style");
      sample.textContent = "";
      if (definition.type === "color") {
        sample.style.background = token;
      } else if (definition.type === "shadow") {
        sample.style.background = current.tokens["surface.raised"];
        sample.style.boxShadow = token;
      } else if (definition.type === "dimension") {
        sample.style.background = current.tokens["surface.raised"];
        sample.style.border = `1px solid ${current.tokens["action.primary"]}`;
        sample.style.borderRadius = token;
      } else if (definition.type === "fontFamily") {
        sample.style.fontFamily = token;
        sample.style.color = current.tokens["text.primary"];
        sample.textContent = "Aa";
      } else {
        sample.style.visibility = "hidden";
      }
    });
  }
};

buildRows(domTokenNames, el("dom-tokens"));
buildRows(canvasTokenNames, el("canvas-tokens"));

// -------------------------------------------------------------- importing --

const importBox = el("skin-file");
const verdict = el("skin-verdict");

/* Why a value was refused, in the order isValidTokenValue decides it. The
 * guard itself is imported and never restated: a second copy of the rule in a
 * demo page is a second rule, and on the day they disagree this page is the
 * one people will believe. */
const because = (name, value) => {
  const definition = tokenDefinitions[name];
  if (!definition) return "not in the contract";
  if (typeof value !== "string") return "not a string";
  if (!isSafeCssValue(value)) return "could escape the declaration, or is too long";
  if (definition.type === "color") return "not a colour this browser accepts";
  if (definition.type === "shadow") return "not a shadow this browser accepts";
  if (definition.type === "dimension") return "not a pixel length of 64px or less";
  if (definition.type === "duration") return "not a duration of 2000ms or less";
  return "not a plain font-family list";
};

const clear = () => { verdict.textContent = ""; };

const line = (className, text) => {
  const paragraph = document.createElement("p");
  paragraph.className = className;
  paragraph.textContent = text;
  verdict.append(paragraph);
};

// Everything below arrives from the textarea, so it goes in as text and never
// as markup -- on a page about a validator, of all places.
const refused = (headline, detail) => {
  clear();
  line("verdict-head bad", headline);
  line("verdict-detail", detail);
};

const rejected = (name, value) => !(name in tokenDefinitions) ||
  typeof value !== "string" ||
  !isValidTokenValue(name, value);

const accepted = (tokens) => {
  clear();
  const entries = Object.entries(tokens ?? {});
  const dropped = entries.filter(([name, value]) => rejected(name, value));
  const kept = entries.length - dropped.length;

  line("verdict-head good", `${kept} of ${entries.length} tokens survived, and the cabinet is wearing them.`);
  line(
    "verdict-detail",
    dropped.length
      ? "The rest were dropped. What came back is still a complete skin: parseSkinFile layers what it accepts over one it already trusts, so a refused token keeps the value it had rather than leaving a hole."
      : "Nothing was dropped. A partial file still comes back complete — every token it does not mention keeps the value it had.",
  );

  if (!dropped.length) return;

  const table = document.createElement("table");
  table.className = "tight";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const heading of ["Token", "Value in the file", "Why it was dropped"]) {
    const cell = document.createElement("th");
    cell.textContent = heading;
    headRow.append(cell);
  }
  head.append(headRow);

  const body = document.createElement("tbody");
  for (const [name, value] of dropped) {
    const row = document.createElement("tr");

    const first = document.createElement("th");
    const firstCode = document.createElement("code");
    firstCode.textContent = name;
    first.append(firstCode);

    const second = document.createElement("td");
    const secondCode = document.createElement("code");
    const text = typeof value === "string" ? value : JSON.stringify(value);
    secondCode.textContent = text.length > 64 ? `${text.slice(0, 64)}…` : text;
    second.append(secondCode);

    const third = document.createElement("td");
    third.textContent = because(name, value);

    row.append(first, second, third);
    body.append(row);
  }
  table.append(head, body);

  const wrap = document.createElement("div");
  wrap.className = "tablewrap";
  wrap.append(table);
  verdict.append(wrap);
};

const load = () => {
  let file;
  try {
    file = JSON.parse(importBox.value);
  } catch (error) {
    return refused("That is not JSON, so parseSkinFile never saw it.", error.message);
  }
  let skin;
  try {
    // The fallback is the skin already on the cabinet, so a dropped token
    // visibly keeps the value it had rather than falling back to a stranger.
    skin = parseSkinFile(file, current);
  } catch (error) {
    return refused("parseSkinFile refused the file outright.", error.message);
  }
  apply(skin);
  accepted(file.tokens);
};

/* Three files worth pasting. The hostile one is the point of the section:
 * every value in it is something a skin file could plausibly contain and a
 * stylesheet must not, and none of them reaches the page. */
const PRESETS = {
  partial: {
    id: "tangerine",
    name: "Tangerine",
    contractVersion: SKIN_CONTRACT_VERSION,
    tokens: {
      "action.primary": "#ff8a3d",
      "action.primaryHover": "#ffa869",
      "action.onPrimary": "#1a0d04",
      "canvas.accent": "#ff8a3d",
      "canvas.accentBright": "#ffd9a8",
      "canvas.alt": "#3ddbff",
    },
  },
  hostile: {
    id: "not-to-be-trusted",
    name: "Not to be trusted",
    contractVersion: SKIN_CONTRACT_VERSION,
    tokens: {
      "surface.canvas": "#160c22",
      "surface.panel": "#1e1130",
      "text.primary": "#f4ecff",
      "canvas.ground": "#140a20",
      "canvas.accent": "#c9a2ff",
      "canvas.danger": "red; background-image: url(https://tracker.example/pixel.gif)",
      "border.default": "var(--game-action-primary)",
      "shadow.panel": "url(javascript:alert(1))",
      "action.primary": "#f0f/*",
      "radius.panel": "999px",
      "motion.fast": "90000ms",
      "font.body": "Georgia</style><script>alert(1)</script>",
      "surface.plaid": "#ff00ff",
    },
  },
  version: {
    id: "from-an-older-game",
    name: "From an older game",
    contractVersion: SKIN_CONTRACT_VERSION - 1,
    tokens: { "action.primary": "#42f5ec" },
  },
};

const fill = (value, andLoad) => {
  importBox.value = JSON.stringify(value, null, 2);
  if (andLoad) load();
};

el("skin-load").addEventListener("click", () => load());
el("preset-partial").addEventListener("click", () => fill(PRESETS.partial, true));
el("preset-hostile").addEventListener("click", () => fill(PRESETS.hostile, true));
el("preset-version").addEventListener("click", () => fill(PRESETS.version, true));
el("preset-current").addEventListener("click", () => {
  fill(current, false);
  clear();
  line("verdict-detail", "The skin on the cabinet, as a file. Change a value and load it back.");
});

fill(PRESETS.partial, false);

// -------------------------------------------------------------- the field --
/* The only thing on this page the package does not decide, and the reason the
 * canvas half of the contract exists at all: a skin that stops at the DOM
 * leaves the actual game unskinned. Every mark below is one of the canvas
 * tokens, and the checkbox names them where they are drawn.
 *
 * Presentation, by the rule in AGENTS.md: it runs off the wall clock, holds no
 * state anybody could disagree about, and there is no simulation in it. */

const FIELD_W = 1280;
const FIELD_H = 520;
const MONO = "ui-monospace, Consolas, monospace";

let clock = 0;
let last = null;
// Someone who has asked for less motion gets a still frame and a button to
// start it. Everything this scene demonstrates is visible in one frame.
let paused = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const pause = el("stage-pause");
const showPause = () => { pause.textContent = paused ? "Play" : "Pause"; };
pause.addEventListener("click", () => { paused = !paused; showPause(); });
showPause();

const named = (text, x, y) => {
  if (!el("stage-labels").checked) return;
  context.fillStyle = colors.ink;
  context.globalAlpha = 0.62;
  context.font = `500 13px ${MONO}`;
  context.fillText(text, x, y);
  context.globalAlpha = 1;
};

const chevron = (x, y, size, colour) => {
  context.strokeStyle = colour;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(x + size, y);
  context.lineTo(x - size * 0.7, y - size * 0.62);
  context.lineTo(x - size * 0.25, y);
  context.lineTo(x - size * 0.7, y + size * 0.62);
  context.closePath();
  context.stroke();
};

const draw = () => {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.max(1, globalThis.devicePixelRatio || 1);
  if (canvas.width !== Math.round(rect.width * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.width * dpr * (FIELD_H / FIELD_W));
  }
  const scale = (rect.width * dpr) / FIELD_W;
  context.setTransform(scale, 0, 0, scale, 0, 0);

  context.fillStyle = colors.ground;
  context.fillRect(0, 0, FIELD_W, FIELD_H);

  context.strokeStyle = colors.grid;
  context.lineWidth = 1;
  const drift = (clock * 34) % 64;
  for (let x = -drift; x < FIELD_W; x += 64) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, FIELD_H);
    context.stroke();
  }
  for (let y = 0; y < FIELD_H; y += 64) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(FIELD_W, y);
    context.stroke();
  }
  named("canvas.ground · canvas.grid", 22, FIELD_H - 22);

  // The wall: what is there, but not in play.
  context.fillStyle = colors.dim;
  for (let i = 0; i < 7; i += 1) context.fillRect(FIELD_W - 200, 96 + i * 46, 124, 28);
  named("canvas.dim", FIELD_W - 200, 80);

  // Pickups, on a circle, so they are always somewhere different.
  context.fillStyle = colors.alt;
  for (let i = 0; i < 3; i += 1) {
    const angle = clock * 0.6 + (i * Math.PI * 2) / 3;
    const x = 780 + Math.cos(angle) * 118;
    const y = 258 + Math.sin(angle) * 94;
    context.beginPath();
    context.arc(x, y, 11, 0, Math.PI * 2);
    context.fill();
    if (i === 0) named("canvas.alt", x + 20, y + 5);
  }

  // Hazards, breathing.
  for (let i = 0; i < 2; i += 1) {
    const x = 500;
    const y = 148 + i * 224;
    const pulse = 22 + Math.sin(clock * 2.4 + i) * 5;
    context.strokeStyle = colors.danger;
    context.lineWidth = 3;
    context.beginPath();
    context.arc(x, y, pulse, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = colors.danger;
    context.beginPath();
    context.arc(x, y, 6, 0, Math.PI * 2);
    context.fill();
    if (i === 0) named("canvas.danger", x + 36, y + 5);
  }

  // The player, and the shot it keeps firing.
  const shipX = 196 + Math.sin(clock * 0.9) * 38;
  const shipY = FIELD_H / 2 + Math.sin(clock * 1.35) * 118;
  chevron(shipX, shipY, 26, colors.accent);
  named("canvas.accent", shipX - 44, shipY - 44);

  const travel = (clock % 1.5) / 1.5;
  const shotX = shipX + 32 + travel * (FIELD_W - 430);
  context.fillStyle = colors.accentBright;
  context.fillRect(shotX, shipY - 3, 46, 6);
  context.beginPath();
  context.arc(shotX + 62, shipY, 4, 0, Math.PI * 2);
  context.fill();
  named("canvas.accentBright", shotX, shipY - 22);

  context.fillStyle = colors.ink;
  context.font = `600 20px ${MONO}`;
  context.fillText("SECTOR 4", 22, 42);
  context.font = `500 15px ${MONO}`;
  context.fillText(`SKIN  ${current.name.toUpperCase()}`, 22, 68);
  named("canvas.ink", 22, 94);
};

const frame = (now) => {
  if (last !== null && !paused) clock += Math.min(0.05, (now - last) / 1000);
  last = now;
  draw();
  requestAnimationFrame(frame);
};

apply(current);
requestAnimationFrame(frame);
