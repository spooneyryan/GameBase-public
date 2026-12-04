// The bullet-pattern engine: emission arithmetic, projectile motion, the
// cap, the sanitizer, and determinism. No fakes needed -- the module's whole
// design is that it touches nothing but its arguments.
import test from "node:test";
import assert from "node:assert/strict";
import {
  PATTERN_PRESETS,
  advanceBulletPattern,
  advancePatternProjectiles,
  createBulletPatternRuntime,
  createDefaultBulletPattern,
  createPatternPreset,
  estimateBulletPattern,
  normalizeBulletPattern,
  waveformValue,
} from "../shmup/patterns.js";

const countingId = () => { let n = 0; return () => `id-${(n += 1)}`; };

/** One-emitter pattern with everything predictable and oscillators off. */
const plainPattern = (overrides = {}) => {
  const pattern = createDefaultBulletPattern("Test", countingId());
  const spawn = pattern.spawns[0];
  spawn.oscillators = [];
  spawn.fireRate = 1;
  spawn.bulletsPerArray = 3;
  spawn.totalArrays = 2;
  spawn.totalArraySpread = 90;
  spawn.bulletSpeed = 100;
  Object.assign(spawn, overrides);
  return pattern;
};

const context = () => ({ origin: { x: 0, y: 0 } });

test("waveformValue produces the four shapes at their landmark phases", () => {
  assert.equal(waveformValue("square", 0.1), 1);
  assert.equal(waveformValue("square", Math.PI + 0.1), -1);
  assert.ok(Math.abs(waveformValue("saw", Math.PI) - 0) < 1e-12);
  assert.ok(Math.abs(waveformValue("triangle", 0) - (-1)) < 1e-12); // troughs at cycle 0
  assert.ok(Math.abs(waveformValue("triangle", Math.PI) - 1) < 1e-12); // peaks at cycle .5
  assert.ok(Math.abs(waveformValue("sine", Math.PI / 2) - 1) < 1e-9);
});

test("the fire-rate accumulator emits at the configured rate", () => {
  // fireRate 10 x dt 0.1 crosses the accumulator threshold on every call
  // (0.1 * 10 lands a hair ABOVE 1 in binary, which is the point: the test
  // must not depend on 0.1 summing to exactly 1, because it does not).
  const pattern = plainPattern({ fireRate: 10 });
  const runtime = createBulletPatternRuntime(pattern);
  let emitted = [];
  for (let i = 0; i < 30; i += 1) emitted = emitted.concat(advanceBulletPattern(runtime, pattern, 0.1, context()));
  assert.equal(emitted.length, 30 * 3 * 2); // calls x bulletsPerArray x totalArrays
});

test("emission count is bulletsPerArray times totalArrays", () => {
  const pattern = plainPattern({ fireRate: 10, bulletsPerArray: 5, totalArrays: 4 });
  const runtime = createBulletPatternRuntime(pattern);
  const burst = advanceBulletPattern(runtime, pattern, 0.1, context());
  assert.equal(burst.length, 5 * 4);
  // And a dt too small to reach the threshold emits nothing.
  const idle = advanceBulletPattern(runtime, pattern, 0.001, context());
  assert.equal(idle.length, 0);
});

test("a disabled emitter emits nothing", () => {
  const pattern = plainPattern({ enabled: false, fireRate: 30 });
  const runtime = createBulletPatternRuntime(pattern);
  for (let i = 0; i < 20; i += 1) assert.equal(advanceBulletPattern(runtime, pattern, 0.1, context()).length, 0);
});

test("secondary in replace mode silences the primary arrays", () => {
  const pattern = plainPattern({ fireRate: 10 });
  pattern.spawns[0].secondary = { ...pattern.spawns[0].secondary, enabled: true, mode: "replace", shape: "circle", density: 16, fireRate: 10 };
  const runtime = createBulletPatternRuntime(pattern);
  let emitted = [];
  for (let i = 0; i < 10; i += 1) emitted = emitted.concat(advanceBulletPattern(runtime, pattern, 0.1, context()));
  assert.ok(emitted.length > 0);
  // Circle bursts of 16, and nothing from the 3x2 primary arrays.
  assert.equal(emitted.length % 16, 0);
});

test("the projectile cap drops overflow and counts what it dropped", () => {
  const pattern = plainPattern({ fireRate: 10, bulletsPerArray: 20, totalArrays: 10, totalArraySpread: 360 });
  pattern.projectileCap = 25;
  const runtime = createBulletPatternRuntime(pattern);
  let live = [];
  for (let i = 0; i < 10; i += 1) live = live.concat(advanceBulletPattern(runtime, pattern, 0.1, { origin: { x: 0, y: 0 }, currentProjectiles: live.length }));
  assert.ok(live.length <= 25);
  assert.ok(runtime.dropped > 0);
});

test("aimed mode fires toward the context target", () => {
  const pattern = plainPattern({ aimMode: "aimed", bulletsPerArray: 1, totalArrays: 1, fireRate: 10 });
  const runtime = createBulletPatternRuntime(pattern);
  let emitted = [];
  for (let i = 0; i < 2; i += 1) emitted = emitted.concat(advanceBulletPattern(runtime, pattern, 0.1, { origin: { x: 0, y: 0 }, target: { x: -500, y: 0 } }));
  assert.ok(emitted.length > 0);
  for (const projectile of emitted) assert.ok(projectile.vx < 0, `vx ${projectile.vx} should point at the target`);
});

test("projectiles advance by velocity, age, and die by lifetime", () => {
  const projectiles = [{ x: 0, y: 0, vx: 100, vy: 0, acceleration: 0, radius: 2, power: 1, color: "#fff", sprite: "bolt", age: 0, lifetime: 0.25, angularVelocity: 0, emitterId: "s" }];
  const after = advancePatternProjectiles(projectiles, 0.1);
  assert.equal(after.length, 1);
  assert.ok(Math.abs(after[0].x - 10) < 1e-9);
  advancePatternProjectiles(after, 0.1);
  const dead = advancePatternProjectiles(after, 0.1);
  assert.equal(dead.length, 0); // age 0.3 > lifetime 0.25
});

test("bounds cull projectiles beyond the margin", () => {
  const projectiles = [{ x: 500, y: 0, vx: 0, vy: 0, acceleration: 0, radius: 2, power: 1, color: "#fff", sprite: "bolt", age: 0, lifetime: 99, angularVelocity: 0, emitterId: "s" }];
  assert.equal(advancePatternProjectiles(projectiles.map((p) => ({ ...p })), 0.01, { width: 100, height: 100, margin: 10 }).length, 0);
  assert.equal(advancePatternProjectiles(projectiles.map((p) => ({ ...p })), 0.01, { width: 1000, height: 100, margin: 10 }).length, 1);
});

test("twirl rotates velocity without changing speed", () => {
  const projectiles = [{ x: 0, y: 0, vx: 100, vy: 0, acceleration: 0, radius: 2, power: 1, color: "#fff", sprite: "bolt", age: 0, lifetime: 99, angularVelocity: 90, emitterId: "s" }];
  const [after] = advancePatternProjectiles(projectiles, 0.1);
  assert.ok(after.vy > 0, "rotated toward +y");
  assert.ok(Math.abs(Math.hypot(after.vx, after.vy) - 100) < 1e-9);
});

test("acceleration acts along the velocity", () => {
  const projectiles = [{ x: 0, y: 0, vx: 100, vy: 0, acceleration: 50, radius: 2, power: 1, color: "#fff", sprite: "bolt", age: 0, lifetime: 99, angularVelocity: 0, emitterId: "s" }];
  const [after] = advancePatternProjectiles(projectiles, 0.1);
  assert.ok(Math.abs(after.vx - 105) < 1e-9);
  assert.equal(after.vy, 0);
});

test("estimate multiplies rate by arrays and warns on density", () => {
  const pattern = plainPattern({ fireRate: 2, bulletsPerArray: 3, totalArrays: 2, bulletLifetime: 8 });
  const estimate = estimateBulletPattern(pattern);
  assert.equal(estimate.bulletsPerSecond, 12);
  assert.equal(estimate.warning, null);
  const dense = plainPattern({ fireRate: 30, bulletsPerArray: 20, totalArrays: 10 });
  assert.ok(estimateBulletPattern(dense).warning);
});

test("normalize returns the default for garbage and clamps a hostile document", () => {
  assert.equal(normalizeBulletPattern(undefined).spawns.length, 1);
  assert.equal(normalizeBulletPattern({ version: 99 }).version, 1);
  const hostile = normalizeBulletPattern({
    version: 1,
    projectileCap: 999999,
    playfield: { width: 99999, height: 1 },
    spawns: Array.from({ length: 20 }, () => ({ oscillators: Array.from({ length: 40 }, () => ({})) })),
  });
  assert.equal(hostile.projectileCap, 10000);
  assert.equal(hostile.playfield.width, 1920);
  assert.equal(hostile.playfield.height, 240);
  assert.equal(hostile.spawns.length, 6);
  assert.equal(hostile.spawns[0].oscillators.length, 12);
});

test("every preset survives its own sanitizer unchanged in shape", () => {
  for (const name of PATTERN_PRESETS) {
    const preset = createPatternPreset(name, countingId());
    const normalized = normalizeBulletPattern(structuredClone(preset));
    assert.equal(normalized.spawns.length, preset.spawns.length, name);
    assert.equal(normalized.name, preset.name, name);
  }
});

test("the same pattern advanced the same way emits identically", () => {
  const pattern = createPatternPreset("Layered Flower", countingId());
  const run = () => {
    const runtime = createBulletPatternRuntime(pattern);
    let all = [];
    for (let i = 0; i < 40; i += 1) all = all.concat(advanceBulletPattern(runtime, pattern, 1 / 60, { origin: { x: 100, y: 50 }, rotation: 180 }));
    return all;
  };
  assert.deepEqual(run(), run());
});

// ---- world integration: patterns firing inside the real step ----

test("an enemy with a pattern weapon fills enemyBullets through the step", async () => {
  const { createWorld, normalizeLevel, makeItem, idleInput } = await import("../shmup/index.js");
  const level = normalizeLevel({ name: "PatternTest", length: 3000 });
  const enemy = makeItem("scout", 800, 320, countingId());
  enemy.movement = { ...enemy.movement, pattern: "stationary" };
  enemy.weapon = { ...enemy.weapon, enabled: true, pattern: plainPattern({ fireRate: 10, aimMode: "aimed" }) };
  level.items.push(enemy);
  const world = createWorld(normalizeLevel(level));
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, idleInput());
  assert.ok(world.state.enemyBullets.length > 0, "pattern enemy fired nothing");
  const bullet = world.state.enemyBullets[0];
  assert.equal(typeof bullet.vx, "number");
  assert.equal(typeof bullet.lifetime, "number");
});

test("a player slot weapon with a pattern fires while the trigger is held", async () => {
  const { createWorld, normalizeLevel, baseWeapon, idleInput } = await import("../shmup/index.js");
  const level = normalizeLevel({
    name: "PatternTest",
    components: [{
      id: "weapon-hell", name: "Hell Cannon", kind: "weapon",
      weapon: { ...baseWeapon(true), tag: "standard", gun: "pulse", spread: 1, color: "#fff", pattern: plainPattern({ fireRate: 10 }) },
    }],
    player: { inventory: ["weapon-hell"], weaponSlots: [{ id: "slot-primary", name: "PRIMARY", accepts: "standard", weaponId: "weapon-hell" }] },
  });
  const world = createWorld(level);
  const firing = { ...idleInput(), fire: true };
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, firing);
  assert.ok(world.state.bullets.length > 0, "pattern weapon fired nothing");
  assert.ok(world.state.bullets.every((bullet) => bullet.source === "player"));
  // Release the trigger: the pattern pauses rather than banking a burst.
  const before = world.state.slotPatterns["slot-primary"].runtime.time;
  for (let i = 0; i < 30; i += 1) world.step(1 / 60, idleInput());
  assert.equal(world.state.slotPatterns["slot-primary"].runtime.time, before);
});

test("normalizeLevel sanitizes patterns on items and components, and seeds the built-in", async () => {
  const { normalizeLevel, defaultComponents } = await import("../shmup/index.js");
  const level = normalizeLevel({
    components: [{ id: "custom-pattern", name: "X", kind: "pattern", pattern: { version: 1, projectileCap: 999999 } }],
  });
  const custom = level.components.find((component) => component.id === "custom-pattern");
  assert.equal(custom.pattern.projectileCap, 10000); // clamped by the sanitizer
  const seeded = level.components.find((component) => component.id === "pattern-pendulum");
  assert.equal(seeded.kind, "pattern");
  // The built-in must be identical every time it is minted, ids included.
  assert.deepEqual(defaultComponents(), defaultComponents());
});

test("presets are authored facing-relative, with no baked-in reversal", () => {
  // Angles in a document are relative to the emitter's `rotation`; a preset
  // carrying a base angle beyond ±90° fires behind whoever equips it. One
  // did: Streaming Waves kept an absolute 180 from the pre-rotation engine
  // and streamed off the back of the player's ship (Ryan, 2026-08-18).
  for (const name of PATTERN_PRESETS) {
    for (const spawn of createPatternPreset(name, countingId()).spawns) {
      assert.ok(Math.abs(spawn.baseAngle) <= 90, `${name}: baseAngle ${spawn.baseAngle} points behind the emitter`);
    }
  }
});

test("Streaming Waves streams forward for whoever fires it", () => {
  // Its widest deflection is the 38° oscillator plus half the 44° fan — 60°,
  // safely inside ±90 — so every bullet must share the emitter's x direction.
  const emitted = (rotation) => {
    const pattern = createPatternPreset("Streaming Waves", countingId());
    const runtime = createBulletPatternRuntime(pattern);
    const bullets = [];
    for (let i = 0; i < 240; i += 1) {
      bullets.push(...advanceBulletPattern(runtime, pattern, 1 / 120, { origin: { x: 0, y: 0 }, rotation }));
    }
    return bullets;
  };
  const fromPlayer = emitted(0); // the player faces +x
  assert.ok(fromPlayer.length > 50, "it fired at all");
  assert.ok(fromPlayer.every((bullet) => bullet.vx > 0), "rotation 0 streams forward");
  const fromEnemy = emitted(180); // an enemy faces -x, toward the player
  assert.ok(fromEnemy.every((bullet) => bullet.vx < 0), "rotation 180 streams at the player");
});
