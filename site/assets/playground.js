// The wave lab on playground.html: a settings panel driving the real
// generator. Everything that decides what happens is the package's --
// authoring (makeItem/normalizeLevel), expansion (formation), and the step
// (createWorld) -- and everything visual is this file's, which is the
// division shmup/index.js declares: drawing is not there and will not be.
//
// Served from the repository root this imports packages/arcade directly;
// deployed, scripts/build-site.mjs repoints both imports at the staged copy
// beside the site, exactly as it does for the skin picker.
import { createLoop } from "../../packages/arcade/core/index.js";
import {
  VIEW_H,
  VIEW_W,
  createWorld,
  emptyLevel,
  idleInput,
  makeItem,
  normalizeLevel,
  palette,
} from "../../packages/arcade/shmup/index.js";

const canvas = document.getElementById("playground-canvas");
const context = canvas.getContext("2d");
const form = document.getElementById("playground-controls");
if (!canvas || !context || !form) throw new Error("playground.html changed shape; playground.js expects its canvas and form.");

// ------------------------------------------------------------- the controls
// One source of truth: the form. Reading it fresh on every rebuild means
// there is no state to desynchronise -- change anything, get a new world.
const field = (id) => /** @type {HTMLInputElement | HTMLSelectElement} */ (document.getElementById(id));
const numberOf = (id) => Number(field(id).value);

// The enemy roster comes from the package's own palette, so a kind added to
// the library shows up here without this file changing.
const kindSelect = field("pg-kind");
for (const entry of palette.filter((item) => item.category === "ENEMIES")) {
  const option = document.createElement("option");
  option.value = entry.key;
  option.textContent = `${entry.label} — ${entry.meta}`;
  kindSelect.append(option);
}
kindSelect.value = "gunship";

const buildLevel = () => {
  const level = emptyLevel("Playground");
  const waves = numberOf("pg-waves");
  // Alternating heights, deterministically -- randomness would make the same
  // settings show a different result every rebuild, which is the opposite of
  // what a lab is for.
  const lanes = [0.32, 0.64, 0.45, 0.72, 0.28];
  for (let wave = 0; wave < waves; wave += 1) {
    const item = makeItem(kindSelect.value, VIEW_W + 240 + wave * 640, Math.round(VIEW_H * lanes[wave % lanes.length]));
    item.movement = {
      pattern: field("pg-pattern").value,
      speed: numberOf("pg-speed"),
      amplitude: numberOf("pg-amplitude"),
      frequency: numberOf("pg-frequency"),
    };
    item.weapon = {
      ...item.weapon,
      enabled: field("pg-fire").checked,
      shotsPerSecond: numberOf("pg-rate"),
      projectileSpeed: numberOf("pg-shot-speed"),
      projectileMovement: field("pg-shot-path").value,
    };
    const pattern = field("pg-group").value;
    if (pattern === "none") delete item.group;
    else item.group = { pattern, count: numberOf("pg-count"), spacing: numberOf("pg-spacing") };
    level.items.push(item);
  }
  level.length = VIEW_W + 700 + waves * 640;
  // The same sanitizer every saved level passes through; the lab gets no
  // gentler an authoring pipeline than a game does.
  return normalizeLevel(level);
};

// --------------------------------------------------------------- the world
// Numeric readouts beside every slider, kept honest by reading the control
// itself rather than shadowing its value anywhere.
const readouts = () => {
  for (const range of form.querySelectorAll('input[type="range"]')) {
    const value = range.closest("label")?.querySelector(".val");
    if (value) value.textContent = range.value;
  }
};
readouts();
form.addEventListener("input", readouts);

let world = createWorld(buildLevel());
let resetCountdown = null;
let particles = [];

const rebuild = () => { world = createWorld(buildLevel()); resetCountdown = null; particles = []; };
form.addEventListener("input", rebuild);
document.getElementById("pg-restart").addEventListener("click", (event) => { event.preventDefault(); rebuild(); });

// The pilot is presentation, not simulation: a gentle weave that keeps the
// ship alive long enough to watch the wave, and firing so the damage model
// has something to say. Turn it off and the ship sits there and takes it.
const pilotInput = () => {
  if (!field("pg-pilot").checked) return idleInput();
  const input = idleInput();
  input.dy = Math.sin(world.state.elapsed * 1.15) * 0.85;
  input.fire = true;
  return input;
};

// ------------------------------------------------------------------ colours
// Read from the live skin tokens every frame, so the picker in the top bar
// restyles the lab the same way it restyles the pages.
const tokens = () => {
  const style = getComputedStyle(document.documentElement);
  const token = (name, fallback) => (style.getPropertyValue(name) || fallback).trim();
  return {
    ground: token("--game-canvas-ground", "#07070a"),
    grid: token("--game-canvas-grid", "rgba(122,139,165,.055)"),
    accent: token("--game-canvas-accent", "#42f5ec"),
    danger: token("--game-canvas-danger", "#ff45df"),
    alt: token("--game-canvas-alt", "#8c6cff"),
    dim: token("--game-canvas-dim", "#575b6d"),
    ink: token("--game-canvas-ink", "#f5f7ff"),
  };
};

const drawEnemy = (enemy, colour) => {
  const size = enemy.size * enemy.scale;
  context.strokeStyle = colour;
  context.fillStyle = colour;
  context.lineWidth = 2;
  context.beginPath();
  if (enemy.sprite === "turret") {
    context.arc(0, 0, size * 0.72, 0, Math.PI * 2);
    context.stroke();
    context.fillRect(-size, -size * 0.14, size * 0.6, size * 0.28);
  } else if (enemy.sprite === "asteroid") {
    for (let i = 0; i < 7; i += 1) {
      const angle = (i / 7) * Math.PI * 2;
      const radius = size * (i % 2 ? 0.78 : 1);
      context[i ? "lineTo" : "moveTo"](Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    context.closePath();
    context.stroke();
  } else {
    // Every ship-like kind: a left-facing chevron, since everything here
    // flies leftward. The lab draws marks, not artwork -- artwork is what
    // the sprite studio next door is for.
    context.moveTo(-size, 0);
    context.lineTo(size * 0.7, -size * 0.62);
    context.lineTo(size * 0.25, 0);
    context.lineTo(size * 0.7, size * 0.62);
    context.closePath();
    context.stroke();
  }
};

const draw = () => {
  const colour = tokens();
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(rect.width * dpr)) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }
  const scale = (rect.width * dpr) / VIEW_W;
  context.setTransform(scale, 0, 0, scale, 0, 0);

  const state = world.state;
  context.fillStyle = colour.ground;
  context.fillRect(0, 0, VIEW_W, VIEW_H);

  // Distance markers moving with the camera, so speed reads as speed.
  context.strokeStyle = colour.grid;
  context.lineWidth = 1;
  for (let x = Math.floor(state.camera / 250) * 250; x < state.camera + VIEW_W + 250; x += 250) {
    context.beginPath();
    context.moveTo(x - state.camera, 0);
    context.lineTo(x - state.camera, VIEW_H);
    context.stroke();
  }

  for (const enemy of state.enemies) {
    if (!enemy.alive || !enemy.active) continue;
    const x = enemy.x - state.camera;
    if (x < -200 || x > VIEW_W + 200) continue;
    context.save();
    context.translate(x, enemy.y);
    context.rotate((enemy.rotation * Math.PI) / 180);
    drawEnemy(enemy, colour.alt);
    context.restore();
  }

  context.fillStyle = colour.accent;
  for (const bullet of state.bullets) context.fillRect(bullet.x - state.camera - 12, bullet.y - 2, 16, 4);

  context.fillStyle = colour.danger;
  for (const bullet of state.enemyBullets) {
    context.beginPath();
    context.arc(bullet.x - state.camera, bullet.y, bullet.radius, 0, Math.PI * 2);
    context.fill();
  }

  for (const particle of particles) {
    context.globalAlpha = Math.max(0, Math.min(1, particle.life * 2));
    context.fillStyle = colour.danger;
    context.fillRect(particle.x - state.camera - 2, particle.y - 2, 4, 4);
  }
  context.globalAlpha = 1;

  const player = state.player;
  context.strokeStyle = colour.accent;
  context.fillStyle = colour.accent;
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(player.x + 20, player.y);
  context.lineTo(player.x - 14, player.y - 13);
  context.lineTo(player.x - 6, player.y);
  context.lineTo(player.x - 14, player.y + 13);
  context.closePath();
  context.stroke();

  context.fillStyle = colour.ink;
  context.font = "600 15px ui-monospace, Consolas, monospace";
  context.fillText(`SCORE ${state.score}`, 16, 26);
  context.fillText(`HULL ${state.hull}/${state.hullMax}`, 16, 48);
  context.fillText(`${Math.round(state.progress)}%`, VIEW_W - 62, 26);
  if (state.outcome) {
    context.fillStyle = colour.dim;
    context.font = "600 22px ui-monospace, Consolas, monospace";
    context.fillText(state.outcome === "victory" ? "SECTOR CLEAR — again in a moment" : "SHIP LOST — again in a moment", VIEW_W / 2 - 210, VIEW_H / 2);
  }
};

// -------------------------------------------------------------------- loop
// The package's own loop, fixed-step, same as the games that consume it.
const STEP = 1 / 120;
const loop = createLoop({
  fixedStep: STEP,
  update: (step) => {
    world.step(step, pilotInput());
    for (const burst of world.drainBursts()) {
      for (let i = 0; i < Math.min(burst.count, 14); i += 1) {
        const angle = (i / 14) * Math.PI * 2;
        particles.push({ x: burst.x + Math.cos(angle) * 6, y: burst.y + Math.sin(angle) * 6, life: 0.5 });
      }
    }
    for (const particle of particles) particle.life -= step;
    particles = particles.filter((particle) => particle.life > 0);
    if (world.state.outcome && resetCountdown === null) resetCountdown = 1.6;
    if (resetCountdown !== null && (resetCountdown -= step) <= 0) rebuild();
  },
  render: draw,
});
loop.start();
