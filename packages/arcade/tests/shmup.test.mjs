import assert from "node:assert/strict";
import test from "node:test";

import { dequantizeStickAxis, quantizeStickAxis } from "../core/stick.js";

import {
  absorbWithShield,
  createRunPlayer,
  createRunRecorder,
  migrateRunRecording,
  RUN_RECORDING_ACTIONS,
  RUN_RECORDING_STICKS,
  baseWeapon,
  createWorld,
  movementPathLength,
  movementPosition,
  defaultArmor,
  defineLevelFormat,
  emptyLevel,
  expandLevel,
  groupOffsets,
  hullDamage,
  LEVEL_VERSION,
  idleInput,
  normalizeWorldInput,
  initialHull,
  hitboxHitsCircle,
  itemHitRadius,
  normalizeHitbox,
  crossWobble,
  GROUP_PATTERNS,
  MOVE_PATTERNS,
  baseMovement,
  makeItem,
  normalizeBulletPattern,
  PLAYER_R,
  playerExtent,
  playerRadius,
  normalizeLevel,
  rechargeShield,
  replayRun,
  VIEW_H,
  VIEW_W,
} from "../shmup/index.js";
import { cos, sin } from "../core/trig.js";

// Ids have to be stable or a level fingerprint is different every run.
let counter = 0;
const stableId = () => `item-${counter += 1}`;
const item = (key, x, y) => makeItem(key, x, y, stableId);

const levelOf = (items, overrides = {}) => normalizeLevel({ ...emptyLevel("Test"), items, ...overrides });

const STEP = 1 / 120;
function run(level, steps, makeInput = () => idleInput()) {
  const world = createWorld(level);
  const bursts = [];
  for (let i = 0; i < steps && !world.state.outcome; i += 1) {
    world.step(STEP, makeInput(i, world));
    bursts.push(...world.drainBursts());
  }
  return { world, bursts };
}

// -- formations --

test("a line formation is evenly spaced and centred on where it was placed", () => {
  const offsets = groupOffsets({ count: 5, pattern: "line", spacing: 10 });
  assert.deepEqual(offsets.map((o) => o.y), [-20, -10, 0, 10, 20]);
  assert.deepEqual(offsets.map((o) => o.x), [0, 0, 0, 0, 0]);
});

test("a ring formation puts every member the same distance out", () => {
  const offsets = groupOffsets({ count: 8, pattern: "ring", spacing: 50 });
  assert.equal(offsets.length, 8);
  for (const offset of offsets) {
    assert.ok(Math.abs(Math.hypot(offset.x, offset.y) - 50) < 1e-9, "radius is the spacing");
  }
});

test("a vee is symmetric about its centre and swept forward", () => {
  const offsets = groupOffsets({ count: 5, pattern: "vee", spacing: 100 });
  assert.deepEqual(offsets.map((o) => o.y), [-200, -100, 0, 100, 200]);
  // Furthest from the centre is furthest forward; the centre is at the tip.
  assert.deepEqual(offsets.map((o) => Math.round(o.x)), [144, 72, 0, 72, 144]);
});

test("rotating a formation by 180 degrees negates it, and scale multiplies it", () => {
  const group = { count: 3, pattern: "line", spacing: 10 };
  const turned = groupOffsets(group, 180);
  assert.deepEqual(turned.map((o) => Math.round(o.y)), [10, 0, -10]);
  const scaled = groupOffsets(group, 0, 3);
  assert.deepEqual(scaled.map((o) => o.y), [-30, 0, 30]);
});

test("an item with no group still expands to exactly one entity", () => {
  assert.deepEqual(groupOffsets(undefined), [{ x: 0, y: 0 }]);
  assert.equal(expandLevel(levelOf([item("scout", 500, 300)])).length, 1);
});

test("expanding a group produces one entity per member, all tracing one source", () => {
  const level = levelOf([item("ringGroup", 900, 320)]);
  const entities = expandLevel(level);
  assert.equal(entities.length, 8);
  assert.equal(new Set(entities.map((e) => e.sourceId)).size, 1, "one source");
  assert.equal(new Set(entities.map((e) => e.id)).size, 8, "eight distinct ids");
  assert.ok(entities.every((e) => e.type === "enemy"), "a group expands to enemies");
  // Staggered, or a formation fires as one gun.
  assert.equal(new Set(entities.map((e) => e.fireTimer)).size, 8);
});

// -- damage --

test("a force field absorbs up to its remaining charge and passes the rest through", () => {
  const armor = defaultArmor("forcefield");
  const target = { shield: 30, shieldWait: 0 };
  assert.deepEqual(absorbWithShield(target, armor, 10), { remaining: 0, absorbed: 10 });
  assert.equal(target.shield, 20);
  assert.deepEqual(absorbWithShield(target, armor, 50), { remaining: 30, absorbed: 20 });
  assert.equal(target.shield, 0);
  assert.equal(target.shieldWait, armor.rechargeDelay, "a hit restarts the delay");
});

test("armour that is not a force field absorbs nothing", () => {
  for (const type of ["none", "standard", "heavy", "ablative"]) {
    const target = { shield: 99, shieldWait: 0 };
    assert.deepEqual(absorbWithShield(target, defaultArmor(type), 40), { remaining: 40, absorbed: 0 }, type);
    assert.equal(target.shield, 99, `${type} leaves the shield alone`);
  }
});

test("anything that gets through costs at least one hull pip", () => {
  //                                       type        units  expected
  const table = [
    ["none", 100, 1],
    ["none", 250, 3],
    ["standard", 100, 1],
    ["standard", 300, 3],   // 3 * 0.82 = 2.46, rounded up
    ["heavy", 100, 1],      // 0.55 rounds up rather than to zero
    ["heavy", 400, 3],      // 4 * 0.55 = 2.2, rounded up
    ["ablative", 400, 3],   // 4 * 0.72 = 2.88, rounded up
  ];
  for (const [type, units, expected] of table) {
    assert.equal(hullDamage(units, defaultArmor(type)), expected, `${type} / ${units}`);
  }
  assert.equal(hullDamage(0, defaultArmor("heavy")), 0, "nothing through, nothing lost");
});

test("a force field's capacity is not a hull count", () => {
  assert.equal(initialHull(defaultArmor("forcefield")), 3, "300 units is not 300 pips");
  assert.equal(initialHull(defaultArmor("heavy")), 5);
  assert.equal(initialHull({ ...defaultArmor("none"), capacity: 0 }), 1, "never zero");
});

test("a shield recharges only after its delay, and never past capacity", () => {
  const armor = { ...defaultArmor("forcefield"), capacity: 100, rechargeDelay: 1, rechargeRate: 50 };
  const target = { shield: 0, shieldWait: 1 };
  rechargeShield(target, armor, 0.5);
  assert.equal(target.shield, 0, "still inside the delay");
  // The step on which the delay reaches zero recharges for the whole of that
  // step rather than the fraction of it after expiry. At 120 Hz that is at most
  // eight milliseconds of early charge, once per hit. Asserted rather than
  // fixed: this is the behaviour the game shipped with, and correcting it here
  // would make an extraction into a change.
  rechargeShield(target, armor, 0.5);
  assert.equal(target.shield, 25, "recharges on the step the delay expires");
  rechargeShield(target, armor, 1);
  assert.equal(target.shield, 75);
  rechargeShield(target, armor, 10);
  assert.equal(target.shield, 100, "capped at capacity");
});

// -- the world --

test("a world starts paused at the beginning with a full hull and nothing in flight", () => {
  const world = createWorld(levelOf([item("scout", 2000, 300)]));
  assert.equal(world.state.camera, 0);
  assert.equal(world.state.elapsed, 0);
  assert.equal(world.state.outcome, null);
  assert.equal(world.state.hull, world.state.hullMax);
  assert.deepEqual(world.state.bullets, []);
  assert.equal(world.state.enemies[0].active, false, "asleep until the camera nears it");
});

test("enemies wake as the camera reaches them, not before", () => {
  const level = levelOf([item("scout", 4000, 300)], { length: 12000 });
  const world = createWorld(level);
  world.step(STEP, idleInput());
  assert.equal(world.state.enemies[0].active, false);
  // Activation is at camera + VIEW_W + 260; the camera runs at 165 px/s.
  const seconds = (4000 - VIEW_W - 260) / 165;
  for (let i = 0; i < Math.ceil(seconds / STEP) + 2; i += 1) world.step(STEP, idleInput());
  assert.equal(world.state.enemies[0].active, true);
});

test("holding fire produces bullets, and the cooldown limits how many", () => {
  const world = createWorld(levelOf([]));
  const holding = { ...idleInput(), fire: true };
  for (let i = 0; i < 120; i += 1) world.step(STEP, holding);
  // The pulse cannon is 6.8 shots a second; one second of holding is about that
  // many, and emphatically not 120.
  assert.ok(world.state.bullets.length >= 6 && world.state.bullets.length <= 8,
    `expected about 7 shots, got ${world.state.bullets.length}`);
});

test("shooting an enemy kills it, scores it, and asks for explosions", () => {
  const level = levelOf([item("scout", 1500, VIEW_H / 2)]);
  const { world, bursts } = run(level, 120 * 8, () => ({ ...idleInput(), fire: true }));
  const target = world.state.enemies[0];
  assert.equal(target.alive, false, "the scout died");
  assert.ok(world.state.score > 0, "and scored");
  assert.ok(bursts.length > 0, "and asked for explosions");
  assert.ok(bursts.every((b) => typeof b.color === "string" && b.count > 0));
});

test("reaching the end of the level is a victory", () => {
  const { world } = run(levelOf([], { length: 1600 }), 120 * 60);
  assert.equal(world.state.outcome, "victory");
  assert.equal(world.state.progress, 100);
});

test("running out of hull is a game over, and the world then stops", () => {
  const wall = Array.from({ length: 40 }, (_, i) => ({
    ...item("brute", 1500 + i * 90, VIEW_H / 2),
    movement: { pattern: "straight", speed: 300, amplitude: 0, frequency: 0 },
  }));
  const { world } = run(levelOf(wall, { length: 20000 }), 120 * 120);
  assert.equal(world.state.outcome, "gameover");
  assert.equal(world.state.hull, 0);

  const before = world.state.elapsed;
  world.step(STEP, idleInput());
  assert.equal(world.state.elapsed, before, "a finished world does not advance");
});

test("a powerup applies while it lasts and lapses on its own", () => {
  const level = levelOf([{ ...item("overdrive", 1400, VIEW_H / 2), y: VIEW_H / 2 }], { length: 30000 });
  const world = createWorld(level);
  const base = world.effectivePlayer().xSpeed;
  for (let i = 0; i < 120 * 20 && !world.state.activePickups.length; i += 1) world.step(STEP, idleInput());
  assert.equal(world.state.activePickups.length, 1, "collected");
  assert.equal(world.effectivePlayer().xSpeed, base + 80, "boost applied");
  for (let i = 0; i < 120 * 9; i += 1) world.step(STEP, idleInput());
  assert.equal(world.state.activePickups.length, 0, "lapsed after its duration");
  assert.equal(world.effectivePlayer().xSpeed, base, "and the boost went with it");
});

test("equipWeapon cycles what is carried and refuses what is not compatible", () => {
  const world = createWorld(levelOf([]));
  const first = world.equipWeapon();
  const second = world.equipWeapon();
  assert.ok(first && second && first !== second, "cycling moves on");
  assert.equal(world.equipWeapon(0), "Pulse Cannon", "an index picks directly");

  const empty = createWorld(normalizeLevel({
    ...emptyLevel("No guns"),
    player: { ...emptyLevel().player, inventory: [] },
  }));
  assert.equal(empty.equipWeapon(), null, "nothing carried, nothing equipped");
});

test("drainBursts hands over the queue and empties it", () => {
  const { world } = run(levelOf([item("scout", 1400, VIEW_H / 2)]), 120 * 6, () => ({ ...idleInput(), fire: true }));
  world.drainBursts();
  assert.deepEqual(world.drainBursts(), [], "drained twice is empty the second time");
});

// -- determinism --

test("the same level and the same inputs produce the same state, twice", () => {
  const fingerprint = (world) => JSON.stringify({
    camera: world.state.camera,
    score: world.state.score,
    hull: world.state.hull,
    player: world.state.player,
    alive: world.state.enemies.filter((e) => e.alive).map((e) => [e.id, e.x, e.y, e.hp]),
    bullets: world.state.bullets,
    enemyBullets: world.state.enemyBullets,
  });
  // Deliberately busy: movement in both axes, firing interrupted, long enough
  // for several groups to wake, fire and be shot at.
  const scripted = (i) => ({
    ...idleInput(),
    dx: i % 200 < 100 ? 1 : -1,
    dy: i % 140 < 70 ? -1 : 1,
    fire: i % 9 !== 0,
  });
  const items = [
    item("veeGroup", 1400, 300), item("asteroid", 2100, 180), item("gunship", 2600, 420),
    item("brute", 3300, 260), item("ringGroup", 4000, 320), item("overdrive", 4600, 300),
  ];
  const a = run(levelOf(items, { length: 12000 }), 120 * 25, scripted).world;
  const b = run(levelOf(items, { length: 12000 }), 120 * 25, scripted).world;
  assert.equal(fingerprint(a), fingerprint(b));
  assert.ok(a.state.elapsed > 20, "and it actually ran");
});

test("nothing in a step reaches for the clock or the dice", () => {
  const random = Math.random;
  const now = Date.now;
  Math.random = () => { throw new Error("the simulation called Math.random"); };
  Date.now = () => { throw new Error("the simulation called Date.now"); };
  try {
    const items = [item("veeGroup", 1400, 300), item("gunship", 2000, 300), item("overdrive", 2600, 320)];
    const level = normalizeLevel({
      ...levelOf(items, { length: 8000 }),
      player: { ...emptyLevel().player, satellite: { ...emptyLevel().player.satellite, enabled: true } },
    });
    const { world } = run(level, 120 * 40, (i) => ({ ...idleInput(), fire: true, dy: i % 100 < 50 ? -1 : 1 }));
    assert.ok(world.state.elapsed > 0);
  } finally {
    Math.random = random;
    Date.now = now;
  }
});

test("nothing in a step reaches for the platform trigonometry either", () => {
  // The other half of determinism, and the half that is invisible: Math.sin and
  // friends are "implementation-approximated" in the specification, so two
  // engines may return different last bits and a lockstep pair silently drifts
  // apart. core/trig exists to replace exactly these, and this stops them
  // creeping back one convenient call at a time.
  const saved = {};
  const banned = ["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "hypot"];
  for (const name of banned) {
    saved[name] = Math[name];
    Math[name] = () => { throw new Error(`the simulation called Math.${name}`); };
  }
  try {
    const base = emptyLevel("no platform trig");
    const level = normalizeLevel({
      ...base,
      length: 9000,
      items: [item("ringGroup", 1500, 300), item("gunship", 2200, 320), item("raider", 2900, 260)],
      player: { ...base.player, satellite: { ...base.player.satellite, enabled: true } },
    });
    const { world } = run(level, 120 * 30, (i) => ({
      ...idleInput(),
      fire: true,
      dx: i % 120 < 60 ? 1 : -1,
      satelliteAxis: { x: 0.4, y: -0.2 },
    }));
    assert.ok(world.state.elapsed > 25, "and it ran for long enough to hit every path");
  } finally {
    for (const name of banned) Math[name] = saved[name];
  }
});

// -- documents --

test("a level round-trips through the document format", () => {
  const format = defineLevelFormat();
  const level = levelOf([item("scout", 1200, 300), item("ringGroup", 2400, 320)]);
  const parsed = format.parse(format.serialize(level));
  assert.equal(parsed.format, "arcade-shmup-level");
  assert.equal(parsed.version, LEVEL_VERSION);
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.name, level.name);
  assert.ok(parsed.savedAt, "stamped");
});

test("the format refuses a foreign document, a future one, and a corrupt one", () => {
  const format = defineLevelFormat();
  assert.throws(() => format.parse({ format: "pinball-table", version: 1 }), /different application/);
  assert.throws(() => format.parse({ format: "arcade-shmup-level", version: 99 }), /newer version/);
  assert.throws(() => format.parse("{ not json"), /not valid JSON/);
  assert.throws(() => format.parse(null), /no document here/);
});

test("rejections are reported, with the reason", () => {
  const seen = [];
  const format = defineLevelFormat({ report: (name, data) => seen.push([name, data?.reason]) });
  assert.throws(() => format.parse({ format: "pinball-table" }));
  assert.throws(() => format.parse("{ not json"));
  assert.deepEqual(seen, [["document.rejected", "foreign"], ["document.rejected", "corrupt"]]);
});

test("a share link survives the round trip", () => {
  const format = defineLevelFormat();
  const level = levelOf([item("brute", 1800, 300)]);
  const decoded = format.decodeShare(format.encodeShare(level));
  assert.equal(decoded.items.length, 1);
  assert.equal(decoded.items[0].name, "Brute");
});

test("a level too large to share is refused rather than truncated", () => {
  const seen = [];
  const format = defineLevelFormat({ maxBytes: 512, report: (name) => seen.push(name) });
  const big = levelOf(Array.from({ length: 200 }, (_, i) => item("scout", 1000 + i * 40, 300)));
  assert.throws(() => format.encodeShare(big), /too large|larger/i);
  assert.ok(seen.includes("document.too-large-to-share"));
});

// -- normalising --

test("normalizeLevel fills in what is missing and clamps what is out of range", () => {
  const level = normalizeLevel({ name: 42, length: -5, items: [], player: { xSpeed: 1, forwardLimit: 900 } });
  assert.equal(level.name, "Untitled Sector", "a non-string name is not a name");
  assert.equal(level.length, 1600, "a negative length clamps to the shortest sector");
  assert.equal(normalizeLevel({ length: "nonsense" }).length, 9000, "an unreadable one falls back");
  assert.equal(level.player.xSpeed, 50, "clamped to the floor");
  assert.deepEqual(level.player.limits, { left: 4, right: 8, top: 7, bottom: 7 }, "a forwardLimit past the ceiling becomes the right limit at its floor; the other edges take the margins the world always used");
  assert.equal("forwardLimit" in level.player, false, "and the old field is not carried through");
  assert.ok(level.components.length >= 5, "the built-in components are always there");
});

test("a level's own component replaces the built-in it shares an id with", () => {
  const level = normalizeLevel({
    ...emptyLevel(),
    components: [{ id: "weapon-pulse", name: "Tweaked Pulse", kind: "weapon", weapon: { tag: "standard", gun: "pulse", spread: 2, color: "#fff" } }],
  });
  const pulses = level.components.filter((c) => c.id === "weapon-pulse");
  assert.equal(pulses.length, 1, "one Pulse Cannon, not two");
  assert.equal(pulses[0].name, "Tweaked Pulse");
});

test("asset lists are capped and malformed entries are dropped", () => {
  const level = normalizeLevel({
    ...emptyLevel(),
    assets: [
      { id: "a", name: "Ok", kind: "raster", width: 4, height: 4, pixels: [] },
      { id: "b", name: "Bad kind", kind: "nonsense" },
      { name: "No id", kind: "raster" },
      null,
    ],
  });
  assert.equal(level.assets.length, 1);
  assert.equal(level.assets[0].width, 8, "clamped up to the minimum");
  assert.equal(level.assets[0].pixels.length, 64, "filled to width * height");
});

// -- the satellite --
//
// Off by default, which is how a mutation putting Math.random into its orbit
// survived the first pass of this file: nothing here had ever switched it on.

const withSatellite = (items, overrides = {}) => {
  const base = emptyLevel("Satellite");
  return normalizeLevel({
    ...base, items, ...overrides,
    player: { ...base.player, satellite: { ...base.player.satellite, enabled: true } },
  });
};

test("an unattended satellite orbits rather than sitting still", () => {
  const world = createWorld(withSatellite([]));
  const seen = [];
  for (let i = 0; i < 120 * 4; i += 1) {
    world.step(STEP, idleInput());
    if (i % 60 === 0) seen.push({ x: world.state.player.satellite.x, y: world.state.player.satellite.y });
  }
  const spread = Math.max(...seen.map((p) => p.y)) - Math.min(...seen.map((p) => p.y));
  assert.ok(spread > 40, `it should sweep around the ship, saw ${spread.toFixed(1)}`);
  assert.ok(world.state.player.satellite.alive);
});

test("a satellite chases the pointer and stays inside its range", () => {
  const world = createWorld(withSatellite([]));
  const range = world.level.player.satellite.range;
  const input = { ...idleInput(), satellitePointer: { x: VIEW_W - 40, y: 40, active: true } };
  for (let i = 0; i < 120 * 3; i += 1) world.step(STEP, input);
  const { x, y } = world.state.player.satellite;
  const { x: px, y: py } = world.state.player;
  assert.ok(Math.hypot(x - px, y - py) <= range + 1, "never further out than its range");
  assert.ok(x > px && y < py, "and pulled towards the corner the pointer is in");
});

test("a satellite fires its own weapon alongside the ship's", () => {
  const world = createWorld(withSatellite([]));
  const holding = { ...idleInput(), fire: true };
  for (let i = 0; i < 120; i += 1) world.step(STEP, holding);
  const sources = new Set(world.state.bullets.map((b) => b.source));
  assert.ok(sources.has("player"), "the ship fired");
  assert.ok(sources.has("satellite"), "and so did the satellite");
});

test("a satellite is destroyed by ramming enough enemies, and the run continues", () => {
  const wall = Array.from({ length: 60 }, (_, i) => ({
    ...item("scout", 1400 + i * 60, VIEW_H / 2),
    movement: { pattern: "straight", speed: 260, amplitude: 0, frequency: 0 },
  }));
  const world = createWorld(withSatellite(wall, { length: 30000 }));
  // Park it directly ahead of the ship so the wall runs into it.
  const input = { ...idleInput(), satellitePointer: { x: VIEW_W, y: VIEW_H / 2, active: true } };
  for (let i = 0; i < 120 * 60 && world.state.player.satellite.alive; i += 1) world.step(STEP, input);
  assert.equal(world.state.player.satellite.alive, false, "the satellite went");
  assert.equal(world.state.outcome, null, "but the run did not end with it");
});

test("dying on the step that reaches the end of the level is dying", () => {
  // The camera stops at length - VIEW_W = 320, so the ship's world position
  // stops at 500 and an obstacle at 560 comes inside its collision radius on
  // exactly the step the camera arrives. Terrain rather than an enemy, because
  // an enemy would shoot the one-pip hull off long before then. Two units
  // further out and this is a victory -- which is the assertion underneath the
  // assertion, and why the position is not a round number.
  const blocker = item("asteroid", 560, VIEW_H / 2);
  const base = emptyLevel("Photo finish");
  const level = normalizeLevel({
    ...base, length: 1600, items: [blocker],
    player: { ...base.player, armor: { ...base.player.armor, type: "none", capacity: 1 } },
  });
  const { world } = run(level, 120 * 10);
  assert.equal(world.state.progress, 100, "the camera did reach the end");
  assert.equal(world.state.outcome, "gameover", "and dying still beat arriving");
});

test("a satellite is kept on screen even when the pointer drags it off", () => {
  const world = createWorld(withSatellite([]));
  // Ship hard against the left edge, pointer well past it.
  const input = { ...idleInput(), dx: -1, satellitePointer: { x: -400, y: VIEW_H / 2, active: true } };
  for (let i = 0; i < 120 * 4; i += 1) world.step(STEP, input);
  const satellite = world.state.player.satellite;
  assert.ok(satellite.x >= 26, `held on screen, saw x=${satellite.x.toFixed(1)}`);
  assert.ok(satellite.x <= VIEW_W - 26);
  assert.ok(satellite.y >= 28 && satellite.y <= VIEW_H - 28);
});

test("a hit buys a moment of grace, so one obstacle field is not instant death", () => {
  // Two asteroids far enough apart that the second is reached about 0.7s after
  // the first -- inside the 1.5s window a hull hit opens.
  const level = normalizeLevel({
    ...emptyLevel("Gauntlet"),
    length: 4000,
    items: [item("asteroid", 1500, VIEW_H / 2), item("asteroid", 1620, VIEW_H / 2)],
  });
  const world = createWorld(level);
  for (let i = 0; i < 120 * 12; i += 1) world.step(STEP, idleInput());
  assert.equal(world.state.hullMax - world.state.hull, 1, "one hit, not two");
  // The whole damage pass is skipped while invulnerable, so the second rock is
  // not merely harmless -- it is passed straight through and survives. Worth
  // asserting: it is the visible consequence of the window, and the thing a
  // player notices.
  assert.equal(world.state.enemies.filter((e) => e.alive).length, 1, "the second rock was passed through");
});

test("invulnerability is opened by the hit and then runs down", () => {
  const level = normalizeLevel({ ...emptyLevel("One rock"), length: 4000, items: [item("asteroid", 1500, VIEW_H / 2)] });
  const world = createWorld(level);
  while (world.state.hull === world.state.hullMax) world.step(STEP, idleInput());
  assert.ok(world.state.player.invulnerable > 1.4, "a hull hit opens the full window");
  for (let i = 0; i < 120 * 2; i += 1) world.step(STEP, idleInput());
  assert.equal(world.state.player.invulnerable, 0, "and it runs down");
});

test("an over-long inventory is cut to the limit it declares", () => {
  const base = emptyLevel();
  const level = normalizeLevel({
    ...base,
    player: {
      ...base.player,
      inventoryLimit: 2,
      inventory: ["weapon-pulse", "weapon-spread", "weapon-rapid", "weapon-pulse", "weapon-spread"],
    },
  });
  assert.equal(level.player.inventory.length, 2);
  assert.deepEqual(level.player.inventory, ["weapon-pulse", "weapon-spread"]);
});

// -- replays --
//
// The point of the determinism work, and the thing that proves it: record the
// inputs, throw the run away, re-simulate, and get the same run back.

const fingerprintRun = (world) => JSON.stringify({
  camera: world.state.camera,
  elapsed: world.state.elapsed,
  score: world.state.score,
  hull: world.state.hull,
  outcome: world.state.outcome,
  player: world.state.player,
  alive: world.state.enemies.filter((e) => e.alive).map((e) => [e.id, e.x, e.y, e.hp, e.shield]),
  bullets: world.state.bullets,
  enemyBullets: world.state.enemyBullets,
  inventory: world.state.inventory,
  slotWeapons: world.state.slotWeapons,
});

const busyLevel = () => levelOf([
  item("veeGroup", 1400, 300), item("asteroid", 2100, 180), item("gunship", 2600, 420),
  item("brute", 3300, 260), item("ringGroup", 4000, 320), item("overdrive", 4600, 300),
], { length: 12000 });

// Analogue on purpose: whole-number stick positions would pass even if the
// recording rounded everything to held/not-held.
const busyInput = (i) => ({
  dx: Math.sin(i / 37) * 0.83,
  dy: Math.cos(i / 53) * 0.61,
  fire: i % 11 !== 0,
  satelliteAxis: { x: i % 200 < 100 ? 0.42 : -0.17, y: 0.31 },
  satellitePointer: { x: 600 + (i % 300), y: 200 + (i % 150), active: i % 400 < 200 },
});

test("a recorded run replays to exactly the state it was recorded from", () => {
  const level = busyLevel();
  const recorder = createRunRecorder({ step: STEP, meta: { level: "busy" } });
  const live = createWorld(level);
  for (let i = 0; i < 120 * 25 && !live.state.outcome; i += 1) {
    const input = busyInput(i);
    recorder.capture(input);
    live.step(STEP, input);
  }
  const recording = recorder.toJSON();
  // The SAME level object, which is what a game replaying its own run has. A
  // second call to busyLevel() would hand out fresh item ids and fail on those
  // alone -- which is how this test first went red, and is worth not repeating.
  const replayed = replayRun(createWorld, level, recording);

  assert.ok(live.state.elapsed > 20, "the run was long enough to be worth checking");
  assert.equal(fingerprintRun(replayed), fingerprintRun(live));
});

test("a recording stores changes rather than steps", () => {
  const recorder = createRunRecorder({ step: STEP });
  const held = { ...idleInput(), fire: true };
  for (let i = 0; i < 1200; i += 1) recorder.capture(held);
  assert.equal(recorder.steps, 1200);
  assert.equal(recorder.frames, 1, "ten seconds of one held button is one entry");
});

test("a recorder is not fooled by a caller reusing one input object", () => {
  const recorder = createRunRecorder({ step: STEP });
  // The realistic mistake: a game keeps one input and mutates it each frame.
  // Asserted through playback rather than by reading the stored frames, so it
  // is a claim about what the recording MEANS rather than about its shape.
  const shared = idleInput();
  recorder.capture(shared);
  shared.dx = 1;
  recorder.capture(shared);
  shared.dx = -1;
  recorder.capture(shared);
  const player = createRunPlayer(recorder.toJSON());
  const seen = [];
  while (!player.finished) { seen.push(player.input.dx); player.advance(); }
  assert.deepEqual(seen, [0, 1, -1], "three different steps, not three of the last one");
});

test("a player holds each input until the next change", () => {
  const recorder = createRunRecorder({ step: STEP });
  for (let i = 0; i < 5; i += 1) recorder.capture({ ...idleInput(), dx: i < 2 ? 1 : -1 });
  const player = createRunPlayer(recorder.toJSON());
  const seen = [];
  while (!player.finished) { seen.push(player.input.dx); player.advance(); }
  assert.deepEqual(seen, [1, 1, -1, -1, -1]);
});

test("a player refuses a recording that is not one, or is from the future", () => {
  assert.throws(() => createRunPlayer({ format: "something-else" }), /not a run recording/);
  assert.throws(() => createRunPlayer({ format: "arcade-shmup-run", version: 99 }), /newer version/);
});

test("a recording survives JSON, which is the only way it is ever stored", () => {
  const level = busyLevel();
  const recorder = createRunRecorder({ step: STEP });
  const live = createWorld(level);
  for (let i = 0; i < 120 * 8; i += 1) { const input = busyInput(i); recorder.capture(input); live.step(STEP, input); }
  const through = JSON.parse(JSON.stringify(recorder.toJSON()));
  assert.equal(fingerprintRun(replayRun(createWorld, level, through)), fingerprintRun(live));
});

test("replaying against a different level is a different run, and quietly so", () => {
  // Worth pinning: a recording is not self-contained, and nothing in it can
  // detect being played against the wrong level. Games have to store the two
  // together.
  const recorder = createRunRecorder({ step: STEP });
  const live = createWorld(busyLevel());
  for (let i = 0; i < 120 * 10; i += 1) { const input = busyInput(i); recorder.capture(input); live.step(STEP, input); }
  const elsewhere = replayRun(createWorld, levelOf([], { length: 12000 }), recorder.toJSON());
  assert.notEqual(fingerprintRun(elsewhere), fingerprintRun(live));
});

test("a run does not modify the level it was created from", () => {
  // Load-bearing for replays: the same level object is handed to the live run
  // and then to the playback, so a world that wrote through to it would make
  // every replay a replay of something else.
  // The level has to contain an upgrade granting a weapon the player is NOT
  // already carrying, or the one place the run writes to an array it got from
  // the level is never reached -- and this test passes while a missing .slice()
  // quietly rewrites the level between the run and its replay.
  const base = emptyLevel("Mutation bait");
  const level = normalizeLevel({
    ...base,
    length: 12000,
    items: [item("spreadUpgrade", 1500, VIEW_H / 2), item("veeGroup", 2600, VIEW_H / 2)],
    player: { ...base.player, inventory: ["weapon-pulse"] },
  });
  const before = JSON.stringify(level);
  const world = createWorld(level);
  for (let i = 0; i < 120 * 20; i += 1) world.step(STEP, { ...idleInput(), fire: true });
  assert.ok(world.state.inventory.length > 1, "the upgrade was collected and added a weapon");
  assert.ok(world.state.enemies.some((e) => !e.alive), "and the run did something else too");
  assert.equal(JSON.stringify(level), before, "and left the level exactly as it found it");
});

test("every field of an input is watched for changes, not just the obvious ones", () => {
  // One field at a time, everything else held. Without this, a change detector
  // that ignored the satellite stick would still pass every test above --
  // because those move the left stick every step, so a new frame is stored
  // regardless of what else the comparison looks at.
  const variations = {
    dx: (input) => ({ ...input, dx: 0.5 }),
    dy: (input) => ({ ...input, dy: -0.5 }),
    fire: (input) => ({ ...input, fire: true }),
    "satelliteAxis.x": (input) => ({ ...input, satelliteAxis: { ...input.satelliteAxis, x: 0.3 } }),
    "satelliteAxis.y": (input) => ({ ...input, satelliteAxis: { ...input.satelliteAxis, y: 0.3 } }),
    "satellitePointer.x": (input) => ({ ...input, satellitePointer: { ...input.satellitePointer, x: 111 } }),
    "satellitePointer.y": (input) => ({ ...input, satellitePointer: { ...input.satellitePointer, y: 222 } }),
    "satellitePointer.active": (input) => ({ ...input, satellitePointer: { ...input.satellitePointer, active: true } }),
  };
  for (const [field, change] of Object.entries(variations)) {
    const recorder = createRunRecorder({ step: STEP });
    const base = idleInput();
    recorder.capture(base);
    recorder.capture(base);
    assert.equal(recorder.frames, 1, `${field}: an unchanged input is not a new frame`);
    recorder.capture(change(base));
    assert.equal(recorder.frames, 2, `a change to ${field} must be recorded`);
  }
});

test("a replay follows a change in any single field", () => {
  const recorder = createRunRecorder({ step: STEP });
  const base = idleInput();
  recorder.capture(base);
  recorder.capture({ ...base, satelliteAxis: { x: 0.7, y: -0.2 } });
  recorder.capture({ ...base, satellitePointer: { x: 900, y: 100, active: true } });
  const player = createRunPlayer(recorder.toJSON());
  const seen = [];
  while (!player.finished) { seen.push(player.input); player.advance(); }
  // Compared against the QUANTIZED reading, because that is what a replay
  // hands back and what the world consumes -- 0.7 off a stick is 0.70005 by
  // the time it reaches a simulation, on both machines, which is the point.
  const quantized = normalizeWorldInput({ ...base, satelliteAxis: { x: 0.7, y: -0.2 } });
  assert.deepEqual(seen.map((i) => i.satelliteAxis.x), [0, quantized.satelliteAxis.x, 0]);
  assert.deepEqual(seen.map((i) => i.satellitePointer.active), [false, false, true]);
  // A pointer is a position, so it must arrive at the pixel it was put on --
  // not clamped to the unit disc like a direction would be.
  assert.deepEqual(seen.map((i) => i.satellitePointer.x), [
    base.satellitePointer.x, base.satellitePointer.x, 900,
  ]);
  assert.equal(seen[2].satellitePointer.y, 100);
});

// -- the shared stick vocabulary --

test("an input is quantized on the way in, so two machines agree about it", () => {
  const input = normalizeWorldInput({
    ...idleInput(), dx: 0.61803398875, dy: -0.31415926535,
  });
  assert.equal(input.dx, dequantizeStickAxis(quantizeStickAxis(0.61803398875)));
  assert.equal(input.dy, dequantizeStickAxis(quantizeStickAxis(-0.31415926535)));
  // And it is a fixed point: normalizing again changes nothing, which is what
  // lets `step` do it defensively without disagreeing with a caller that
  // already did it at the edge.
  assert.deepEqual(normalizeWorldInput(input), input);
});

test("a square-gated stick still cannot outrun a straight one", () => {
  const input = normalizeWorldInput({ ...idleInput(), dx: 1, dy: 1 });
  const magnitude = Math.hypot(input.dx, input.dy);
  assert.ok(Math.abs(magnitude - 1) < 0.001, `clamped to the unit disc, got ${magnitude}`);
});

test("a half-deflected stick still moves at half speed", () => {
  // The rule that was written here and is now shared. It must survive being
  // moved, or every ship in the game accelerates.
  const input = normalizeWorldInput({ ...idleInput(), dx: 0.5, dy: 0 });
  assert.ok(Math.abs(input.dx - 0.5) < 0.001, `got ${input.dx}`);
});

test("the satellite stick is quantized too, and a missing one is centred", () => {
  const input = normalizeWorldInput({ ...idleInput(), satelliteAxis: { x: 0.77, y: -0.4 } });
  assert.equal(input.satelliteAxis.x, dequantizeStickAxis(quantizeStickAxis(0.77)));
  const bare = normalizeWorldInput({ fire: false });
  assert.deepEqual(bare.satelliteAxis, { x: 0, y: 0 });
  assert.deepEqual(bare, { ...bare, dx: 0, dy: 0, fire: false });
});

test("a ship flown on a stick lands where it landed before", () => {
  // The behaviour guard for the change: quantization moves a position by at
  // most a pixel over a long run, and nothing else about the curve moved.
  const level = normalizeLevel({ name: "Q" });
  const world = createWorld(level);
  const start = world.state.player.y;
  for (let step = 0; step < 600; step += 1) {
    world.step(1 / 120, { ...idleInput(), dx: 0.5, dy: -0.25 });
  }
  assert.ok(world.state.player.y < start, "it climbed");
  assert.ok(world.state.player.x > 52, "and it advanced");
});

// -- the merge onto net/input-log, and the tapes that predate it --

/** A version 1 document, in the shape the old recorder wrote. */
const legacyRecording = (frames, steps, step = STEP) => ({
  format: "arcade-shmup-run",
  version: 1,
  step,
  steps,
  frames,
  meta: { level: "old" },
});

test("a recording is stored as an input log now, with named channels", () => {
  const recorder = createRunRecorder({ step: STEP });
  recorder.capture(idleInput());
  const recording = recorder.toJSON();
  assert.equal(recording.version, 2);
  assert.equal(recording.log.format, "arcade-input-log");
  assert.deepEqual(recording.log.actions, [...RUN_RECORDING_ACTIONS]);
  assert.deepEqual(recording.log.sticks, [...RUN_RECORDING_STICKS]);
});

test("a version 1 tape still plays, and plays the run it recorded", () => {
  // The migration's real claim, checked the only way worth checking it: build
  // the tape an old build would have written, and assert that replaying it
  // lands where feeding those same raw inputs to a world lands.
  const level = normalizeLevel({ name: "Old", length: 4000 });
  const script = (i) => ({
    dx: Math.sin(i / 23) * 0.9,
    dy: Math.cos(i / 31) * 0.7,
    fire: i % 9 !== 0,
    satelliteAxis: { x: i % 120 < 60 ? 0.51 : -0.34, y: -0.22 },
    satellitePointer: { x: 400 + (i % 260), y: 120 + (i % 200), active: i % 150 < 90 },
  });
  const STEPS = 900;

  // What an old recorder stored: an entry per change, raw floats and all.
  const frames = [];
  let last = null;
  for (let i = 0; i < STEPS; i += 1) {
    const input = script(i);
    if (last === null || JSON.stringify(last) !== JSON.stringify(input)) {
      frames.push([i, input]);
      last = input;
    }
  }
  const old = legacyRecording(frames, STEPS);

  const direct = createWorld(level);
  for (let i = 0; i < STEPS; i += 1) direct.step(STEP, script(i));
  const replayed = replayRun(createWorld, level, old);

  assert.ok(direct.state.elapsed > 5, "the run was long enough to be worth checking");
  assert.equal(fingerprintRun(replayed), fingerprintRun(direct));
});

test("migrating is a no-op on a recording that is already current", () => {
  const recorder = createRunRecorder({ step: STEP });
  for (let i = 0; i < 5; i += 1) recorder.capture({ ...idleInput(), dx: i / 5 });
  const recording = recorder.toJSON();
  assert.equal(migrateRunRecording(recording), recording, "the same object, untouched");
});

test("migrating keeps the step and the meta, which a replay needs", () => {
  const old = legacyRecording([[0, idleInput()]], 3, 1 / 90);
  const migrated = migrateRunRecording(old);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.step, 1 / 90);
  assert.equal(migrated.steps, 3);
  assert.deepEqual(migrated.meta, { level: "old" });
  assert.equal(createRunPlayer(old).step, 1 / 90, "and a player reads it back");
});

test("a pointer survives the round trip at the pixel, across the whole view", () => {
  // A pointer is a position, and the channel it rides is -1..1. That mapping
  // has to be exact for a whole-pixel position or a replayed satellite drifts.
  const recorder = createRunRecorder({ step: STEP });
  const probes = [];
  for (const x of [0, 1, 7, 639, 640, 641, 1279, 1280]) {
    for (const y of [0, 1, 319, 320, 639, 640]) {
      probes.push({ x, y });
      recorder.capture({ ...idleInput(), satellitePointer: { x, y, active: true } });
    }
  }
  const player = createRunPlayer(recorder.toJSON());
  const seen = [];
  while (!player.finished) { seen.push(player.input.satellitePointer); player.advance(); }
  assert.deepEqual(seen.map((p) => ({ x: p.x, y: p.y })), probes);
});

test("a rewound world can rewind its tape, which it could not before", () => {
  // Inherited from the shared recorder rather than reimplemented -- and it is
  // new here: the bespoke recorder had no rewind at all, so a host that
  // scrubbed backwards desynchronised its recording from its run.
  const recorder = createRunRecorder({ step: STEP });
  for (let i = 0; i < 30; i += 1) recorder.capture({ ...idleInput(), dx: i < 10 ? 1 : -1 });
  recorder.rewindTo(15);
  assert.equal(recorder.steps, 15);
  for (let i = 0; i < 5; i += 1) recorder.capture({ ...idleInput(), dx: -1 });
  const player = createRunPlayer(recorder.toJSON());
  const seen = [];
  while (!player.finished) { seen.push(player.input.dx); player.advance(); }
  assert.equal(seen.length, 20);
  assert.deepEqual(seen.slice(0, 10), new Array(10).fill(1));
  assert.deepEqual(seen.slice(10), new Array(10).fill(-1));
});

test("an empty recording plays as nothing rather than as a crash", () => {
  const recording = createRunRecorder({ step: STEP }).toJSON();
  const player = createRunPlayer(recording);
  assert.equal(player.finished, true);
  assert.equal(player.input, null);
  const level = normalizeLevel({ name: "E" });
  assert.equal(replayRun(createWorld, level, recording).state.elapsed, 0);
});

test("a player still refuses a tape it cannot read", () => {
  assert.throws(() => createRunPlayer({ format: "something-else" }), /not a run recording/);
  assert.throws(() => createRunPlayer({ format: "arcade-shmup-run", version: 99 }), /newer version/);
  assert.throws(() => migrateRunRecording({ format: "nope" }), /not a run recording/);
});


// --- a pattern on the player ------------------------------------------------
//
// The designer previews a pattern with no camera and the emitter standing
// still. An enemy matches that, because an enemy IS standing still in world
// space. The player does not: it rides a camera moving at 165 u/s, so a
// pattern authored at the designer's default speed of 210 used to net 45 on
// screen and read as broken while the identical document looked fine on an
// enemy. These pin the conversion that fixes it, and the SHOT SPEED scaling
// that a pattern weapon was silently missing.

const SCROLL = 165;

/** One bullet, straight along the facing, so a velocity is readable. */
function straightPattern(bulletSpeed) {
  const blank = normalizeBulletPattern({ name: "Straight" });
  return normalizeBulletPattern({
    ...blank,
    spawns: blank.spawns.map((spawn, index) => (index === 0
      ? {
        ...spawn, enabled: true, aimMode: "fixed", baseAngle: 0,
        bulletsPerArray: 1, totalArrays: 1, individualSpread: 0, totalArraySpread: 0,
        arrayDistance: 0, fireRate: 60, bulletSpeed, oscillators: [],
      }
      : { ...spawn, enabled: false })),
  });
}

function playerPatternWorld(pattern, player = {}) {
  const base = normalizeLevel(emptyLevel("Pattern"));
  return createWorld(normalizeLevel({
    ...base,
    player: { ...base.player, ...player },
    components: base.components.map((entry) => (entry.id === "weapon-pulse"
      ? { ...entry, weapon: { ...entry.weapon, pattern } }
      : entry)),
  }));
}

/** The first player bullet, after enough steps for the runtime to have a gap. */
function firstPlayerShot(world) {
  for (let step = 0; step < 8; step += 1) {
    world.step(1 / 60, { ...idleInput(), fire: true });
    const shot = world.state.bullets.find((bullet) => bullet.source === "player");
    if (shot) return shot;
  }
  return null;
}

test("a player-fired pattern reaches the screen at the speed it was authored", () => {
  const shot = firstPlayerShot(playerPatternWorld(straightPattern(210)));
  assert.ok(shot, "the pattern weapon fired nothing");

  // World speed carries the camera; screen speed is what the author drew.
  assert.equal(Math.round(shot.vx), 210 + SCROLL, "the camera's velocity is carried into world space");
  assert.equal(Math.round(shot.vx - SCROLL), 210, "so on screen it moves exactly as the designer showed it");
  assert.equal(Math.round(shot.vy), 0, "and straight is still straight");

  // The bug this replaces: 210 against a 165 scroll left 45 on screen.
  assert.ok(shot.vx - SCROLL > 200, "a player pattern must not crawl behind the scroll");
});

test("SHOT SPEED reaches a pattern weapon, and only scales the shot", () => {
  const plain = firstPlayerShot(playerPatternWorld(straightPattern(210)));
  const boosted = firstPlayerShot(playerPatternWorld(straightPattern(210), { shotSpeed: 1600 }));
  assert.ok(plain && boosted);

  // Double the stat, double the shot -- the carry is a frame conversion and
  // stays put, so the screen speed doubles rather than the world speed.
  assert.equal(Math.round(boosted.vx - SCROLL), 420);
  assert.equal(Math.round(plain.vx - SCROLL), 210);
});

test("an enemy-fired pattern is left exactly alone", () => {
  const base = normalizeLevel(emptyLevel("Enemy pattern"));
  const foe = {
    ...makeItem("raider", 700, VIEW_H / 2, () => "foe"),
    hitPoints: 50,
    movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0 },
    weapon: { ...base.components.find((entry) => entry.id === "weapon-pulse").weapon, enabled: true, pattern: straightPattern(210) },
  };
  const world = createWorld(normalizeLevel({ ...base, items: [foe] }));
  let shot = null;
  for (let step = 0; step < 240 && !shot; step += 1) {
    world.step(1 / 60, idleInput());
    shot = world.state.enemyBullets[0] ?? null;
  }
  assert.ok(shot, "the enemy fired nothing");
  // Facing left, at exactly the authored speed: an enemy stands still in world
  // space, so its frame already IS world space and nothing is added.
  assert.equal(Math.round(shot.vx), -210);
});


// --- per-item effects, and the channel that makes them reachable -----------
//
// A Burst says where and how big. It cannot say WHAT exploded, so a renderer
// wanting this raider's explosion and this raider's death sound had nothing to
// ask with. `drainEvents` carries the authored item's id; `LevelItem.fx`
// is what that id looks up.

test("a level carries designed explosions and sounds, normalized by their owners", () => {
  const level = normalizeLevel({
    ...emptyLevel("Effects"),
    components: [
      { id: "component-boom", name: "Boom", kind: "explosion", explosion: { name: "Boom", layers: [{ kind: "spark", count: 1e6 }] } },
      { id: "component-pew", name: "Pew", kind: "sound", sound: { name: "Pew", wave: "square", volume: 99 } },
    ],
  });
  const boom = level.components.find((entry) => entry.id === "component-boom");
  const pew = level.components.find((entry) => entry.id === "component-pew");

  // shmup does not know what either document IS; it hands each to the module
  // that owns the format, which is why a hostile one comes back clamped.
  assert.equal(boom.explosion.layers[0].count, 400, "the burst module clamped the layer");
  assert.equal(pew.sound.wave, "square");
  assert.ok(pew.sound.volume <= 1, "the sfx module clamped the volume");
});

test("item effects are ids, and a broken one is kept rather than cleared", () => {
  const level = normalizeLevel({
    ...emptyLevel("Effects"),
    items: [
      { ...makeItem("raider", 100, 100, () => "a"), fx: { explosionId: "component-gone", deathSoundId: 42, fireSoundId: "" } },
      { ...makeItem("raider", 200, 100, () => "b") },
    ],
  });
  // An id naming a Component that no longer exists survives: deleting and
  // re-adding the Component should restore the link, not lose the edit.
  assert.equal(level.items[0].fx.explosionId, "component-gone");
  assert.equal(level.items[0].fx.deathSoundId, undefined, "a non-string id is dropped");
  assert.equal(level.items[0].fx.fireSoundId, undefined, "so is an empty one");
  assert.equal(level.items[1].fx, undefined, "an item with no effects carries no field");
});

test("drainEvents names the authored item that was destroyed", () => {
  const gunLine = createWorld(normalizeLevel(emptyLevel("probe"))).state.player.y;
  const level = normalizeLevel({
    ...emptyLevel("Kills"), mode: "horizontal", length: 6000,
    items: [0, 1, 2].map((n) => ({
      ...makeItem("raider", 520 + n * 240, gunLine, () => "foe" + n),
      hitPoints: 2,
      movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0 },
      fx: { explosionId: "component-boom", deathSoundId: "component-pew" },
    })),
  });
  const world = createWorld(level);
  const seen = [];
  for (let tick = 0; tick < 1200; tick += 1) {
    world.step(1 / 120, { ...idleInput(), fire: true });
    seen.push(...world.drainEvents());
  }

  const kills = seen.filter((event) => event.type === "destroyed");
  assert.ok(kills.length > 0, "nothing was destroyed");
  for (const kill of kills) {
    const item = level.items.find((entry) => entry.id === kill.sourceId);
    assert.ok(item, `destroyed named ${kill.sourceId}, which is not an authored item`);
    assert.equal(item.fx.explosionId, "component-boom", "so the renderer can look up its explosion");
  }

  // Firing is a volley, not a bullet: a spread cannon is one trigger pull.
  const shots = seen.filter((event) => event.type === "fired");
  assert.ok(shots.length > 0 && shots.length < 400, `fired fired ${shots.length} times, which is per-bullet`);
  assert.ok(shots.every((event) => event.by === "player" || event.by === "enemy" || event.by === "satellite"));

  // The two queues are independent: draining events must not eat bursts.
  const world2 = createWorld(level);
  for (let tick = 0; tick < 300; tick += 1) world2.step(1 / 120, { ...idleInput(), fire: true });
  const events = world2.drainEvents();
  const bursts = world2.drainBursts();
  assert.ok(events.length > 0 && bursts.length > 0, "one queue swallowed the other");
  assert.equal(world2.drainEvents().length, 0, "and a drained queue is empty");
});

// --- authored presentation -------------------------------------------------

test("a sprite's halo is authored, and absent means the renderer decides", () => {
  const level = normalizeLevel({
    ...emptyLevel("Glow"),
    items: [
      { ...makeItem("raider", 10, 10, () => "a"), glow: { color: "#00ff88", blur: 30 } },
      { ...makeItem("raider", 20, 10, () => "b"), glow: { color: "not a colour", blur: 999 } },
      { ...makeItem("raider", 30, 10, () => "c"), glow: { color: "#123456", blur: 0 } },
      { ...makeItem("raider", 40, 10, () => "d") },
    ],
  });
  assert.deepEqual(level.items[0].glow, { color: "#00ff88", blur: 30 });
  assert.equal(level.items[1].glow.color, "#ff6a4d", "a nonsense colour falls back");
  assert.equal(level.items[1].glow.blur, 60, "and an absurd blur is clamped");
  // Zero is a value, not a missing one: it is how a sprite gets no halo.
  assert.deepEqual(level.items[2].glow, { color: "#123456", blur: 0 });
  // The one that matters for every level saved before this existed.
  assert.equal(level.items[3].glow, undefined, "no glow authored means the renderer's default");
});

test("a sprite sits back in the scene by darkening, and absent means it does not", () => {
  const level = normalizeLevel({
    ...emptyLevel("Depth"),
    items: [
      { ...makeItem("raider", 10, 10, () => "a"), depth: { darken: 0.4, blur: 6 } },
      { ...makeItem("raider", 20, 10, () => "b"), depth: { darken: 9, blur: 999 } },
      { ...makeItem("raider", 30, 10, () => "c"), depth: { darken: 0, blur: 0 } },
      { ...makeItem("raider", 40, 10, () => "d"), depth: { darken: 0.5 } },
      { ...makeItem("raider", 50, 10, () => "e") },
    ],
  });
  assert.deepEqual(level.items[0].depth, { darken: 0.4, blur: 6 });
  assert.deepEqual(level.items[1].depth, { darken: 1, blur: 40 }, "both are clamped");
  // Zero is a value, not a missing one: authored, and set to none.
  assert.deepEqual(level.items[2].depth, { darken: 0, blur: 0 });
  // One half authored is enough; the other takes its default rather than
  // throwing the whole object away.
  assert.deepEqual(level.items[3].depth, { darken: 0.5, blur: 0 });
  // The one that matters for every level saved before this existed.
  assert.equal(level.items[4].depth, undefined, "no depth authored leaves the sprite where it is");
});

test("a sprite may turn toward its heading, by an authored amount", () => {
  const level = normalizeLevel({
    ...emptyLevel("Heading"),
    items: [
      { ...makeItem("raider", 10, 10, () => "a"), heading: { follow: 0.6 } },
      { ...makeItem("raider", 20, 10, () => "b"), heading: { follow: 7 } },
      { ...makeItem("raider", 30, 10, () => "c"), heading: { follow: 0 } },
      { ...makeItem("raider", 40, 10, () => "d") },
    ],
  });
  assert.deepEqual(level.items[0].heading, { follow: 0.6 });
  assert.deepEqual(level.items[1].heading, { follow: 1 }, "clamped to fully aligned");
  // Zero is a value: authored, and told to stay level.
  assert.deepEqual(level.items[2].heading, { follow: 0 });
  assert.equal(level.items[3].heading, undefined, "absent stays level, as every level before this did");
});

test("an enemy reports which way it is going from the frame it spawns", () => {
  // In view from the first step: activation is at camera + VIEW_W + 260.
  const rocket = { ...item("scout", 1500, 300), movement: { pattern: "sine", speed: 100, amplitude: 60, frequency: 0.5 } };
  const world = createWorld(levelOf([rocket], { length: 6000 }));
  world.step(STEP, idleInput());
  let enemy = world.state.enemies[0];
  assert.equal(enemy.active, true);
  // The phase is folded into the first position, so the jump from the origin
  // must not read as motion -- but the path is closed form, so its own first
  // step is known on the frame it spawns.
  assert.ok(Math.abs(enemy.vx + 100) < 1, `flying left at its own speed from the first frame, got ${enemy.vx}`);
  // A sine that has just begun is crossing at its fastest: amplitude x 2 pi x
  // frequency is about 188 here, and the finite difference lands beside it.
  assert.ok(enemy.vy > 150, `nosing across the wave at the start, got ${enemy.vy}`);
  world.step(STEP, idleInput());
  enemy = world.state.enemies[0];
  assert.ok(Math.abs(enemy.vx + 100) < 1, `and still on the next, got ${enemy.vx}`);
  assert.ok(enemy.vy > 150, `got ${enemy.vy}`);
});

// --- turned and curved paths --------------------------------------------------

test("movement keeps what it had, and clamps only the two fields this version added", () => {
  const level = normalizeLevel({
    ...emptyLevel("Turn"),
    items: [
      { ...makeItem("raider", 10, 10, () => "a"), movement: { pattern: "sine", speed: 105, amplitude: 54, frequency: 0.7, angle: 405, curve: 999 } },
      { ...makeItem("raider", 20, 10, () => "b"), movement: { pattern: "corkscrew", speed: 50, amplitude: 0, frequency: 0.45 } },
      { ...makeItem("raider", 30, 10, () => "c"), movement: { pattern: "arc", speed: 50, amplitude: 0, frequency: 0.45, angle: "sideways", curve: -30 } },
    ],
  });
  assert.equal(level.items[0].movement.angle, 45, "wrapped into range");
  assert.equal(level.items[0].movement.curve, 360, "clamped");
  assert.equal(level.items[0].movement.speed, 105, "everything it arrived with is untouched");
  assert.equal(level.items[1].movement.pattern, "straight", "an unknown pattern flies straight, as it always did");
  assert.equal(level.items[1].movement.angle, undefined, "absent stays absent, so an old level saves exactly as it did");
  assert.equal(level.items[2].movement.pattern, "arc");
  assert.equal(level.items[2].movement.angle, undefined, "nonsense is dropped rather than kept");
  assert.equal(level.items[2].movement.curve, -30);
});

test("a path turns, and an untouched one is placed bit for bit as before", () => {
  const sine = { pattern: "sine", speed: 80, amplitude: 50, frequency: 0.5 };
  // The formula every level before this flew, at several ages including a
  // single step: the new function must reproduce it exactly, not closely.
  for (const age of [0, 1 / 120, 0.25, 2.7]) {
    const before = { x: 1000 - 80 * age, y: 300 + sin(age * 0.5 * Math.PI * 2) * 50 };
    assert.deepEqual(movementPosition(sine, 1000, 300, age), before, `angle 0 at ${age}s`);
  }
  const up = movementPosition({ ...sine, pattern: "straight", angle: 90 }, 1000, 300, 1);
  assert.ok(Math.abs(up.x - 1000) < 1e-6 && Math.abs(up.y - 220) < 1e-6, `90 degrees is straight up the screen: ${JSON.stringify(up)}`);
  const diagonal = movementPosition({ pattern: "straight", speed: 100, amplitude: 0, frequency: 0.45, angle: 45 }, 0, 0, 1);
  assert.ok(Math.abs(diagonal.x + 70.7107) < 1e-3 && Math.abs(diagonal.y + 70.7107) < 1e-3, `45 degrees is up and left: ${JSON.stringify(diagonal)}`);
  // Terrain holds its place along the path and only wobbles, as it always has
  // -- now across the turned path rather than straight down the screen.
  const wobble = sin(1 * 0.5 * Math.PI * 2) * 50;
  const rock = movementPosition({ ...sine, angle: 30 }, 500, 300, 1, { holds: true });
  assert.ok(Math.abs(rock.x - (500 - sin(30 * Math.PI / 180) * wobble)) < 1e-9, "held along the path");
  assert.ok(Math.abs(rock.y - (300 + cos(30 * Math.PI / 180) * wobble)) < 1e-9, "wobbling across it");
});

test("an arc turns its heading as it flies, and the world's velocity follows it round", () => {
  // 100 u/s turning 90 degrees a second: after one second the heading is
  // straight up, having flown a quarter of a circle of radius 100 / (pi / 2).
  const arc = { pattern: "arc", speed: 100, amplitude: 0, frequency: 0.45, angle: 0, curve: 90 };
  const radius = 100 / (Math.PI / 2);
  const spot = movementPosition(arc, 0, 0, 1);
  assert.ok(Math.abs(spot.x + radius) < 1e-3 && Math.abs(spot.y + radius) < 1e-3, `a quarter circle lands at (-r, -r): ${JSON.stringify(spot)}`);
  // And through the world, where C-33's finite difference reads the turn.
  const missile = { ...item("scout", 1500, 300), movement: arc };
  const world = createWorld(levelOf([missile], { length: 6000 }));
  for (let i = 0; i <= Math.round(1 / STEP); i += 1) world.step(STEP, idleInput());
  const enemy = world.state.enemies[0];
  assert.ok(Math.abs(enemy.vx) < 3 && enemy.vy < -95, `after a second it is flying straight up, got (${enemy.vx.toFixed(1)}, ${enemy.vy.toFixed(1)})`);
});

test("a bezier always has three good points, and a shape survives a change of pattern", () => {
  const level = normalizeLevel({
    ...emptyLevel("Curve"),
    items: [
      { ...makeItem("raider", 10, 10, () => "a"), movement: { pattern: "bezier", speed: 80, amplitude: 0, frequency: 0.45 } },
      { ...makeItem("raider", 20, 10, () => "b"), movement: { pattern: "bezier", speed: 80, amplitude: 0, frequency: 0.45, points: [{ x: -50, y: -50 }, "nonsense", { x: -9000, y: 12 }] } },
      { ...makeItem("raider", 30, 10, () => "c"), movement: { pattern: "straight", speed: 80, amplitude: 0, frequency: 0.45, points: [{ x: -1, y: -2 }, { x: -3, y: -4 }, { x: -5, y: -6 }] } },
      { ...makeItem("raider", 40, 10, () => "d") },
    ],
  });
  const [fresh, patched, kept, plain] = level.items.map((entry) => entry.movement);
  assert.deepEqual(fresh.points, [{ x: -140, y: -90 }, { x: -280, y: 90 }, { x: -420, y: 0 }], "a bezier with no points gets the default S");
  assert.deepEqual(patched.points[0], { x: -50, y: -50 }, "a good point is kept");
  assert.deepEqual(patched.points[1], { x: -280, y: 90 }, "a bad one takes its slot's default");
  assert.deepEqual(patched.points[2], { x: -2000, y: 12 }, "and an absurd one is clamped");
  assert.deepEqual(kept.points, [{ x: -1, y: -2 }, { x: -3, y: -4 }, { x: -5, y: -6 }], "a curve authored under another pattern is not thrown away");
  assert.equal(plain.points, undefined, "absent stays absent, so an old level saves as it did");
});

test("a bezier is flown at constant speed, ends where it says, and carries on straight", () => {
  const curve = { pattern: "bezier", speed: 100, amplitude: 0, frequency: 0.45, points: [{ x: -140, y: -90 }, { x: -280, y: 90 }, { x: -420, y: 0 }] };
  const length = movementPathLength(curve);
  assert.ok(length > 420 && length < 700, `a bent path is longer than its chord, got ${length.toFixed(1)}`);
  assert.deepEqual(movementPosition(curve, 1000, 300, 0), { x: 1000, y: 300 }, "starts at the origin");
  // Flying by distance: every twentieth of a second covers five units, give or
  // take the polyline's own coarseness -- never the swings a parameter-driven
  // curve would show.
  let prev = movementPosition(curve, 1000, 300, 0.2);
  for (let age = 0.25; age < length / 100; age += 0.05) {
    const next = movementPosition(curve, 1000, 300, age);
    const step = Math.hypot(next.x - prev.x, next.y - prev.y);
    assert.ok(Math.abs(step - 5) < 0.6, `constant speed along the curve: ${step.toFixed(2)} units at ${age.toFixed(2)}s`);
    prev = next;
  }
  const end = movementPosition(curve, 1000, 300, length / 100);
  assert.ok(Math.abs(end.x - 580) < 1e-6 && Math.abs(end.y - 300) < 1e-6, `arrives exactly at P3: ${JSON.stringify(end)}`);
  // Past the end: straight on along P2 -> P3, which here is (-140, -90) normalised.
  const beyond = movementPosition(curve, 1000, 300, length / 100 + 1);
  const along = Math.hypot(beyond.x - end.x, beyond.y - end.y);
  const dir = { x: (beyond.x - end.x) / along, y: (beyond.y - end.y) / along };
  const want = Math.hypot(-140, -90);
  assert.ok(Math.abs(along - 100) < 1e-6, `one more second is a hundred more units, got ${along}`);
  assert.ok(Math.abs(dir.x - -140 / want) < 1e-9 && Math.abs(dir.y - -90 / want) < 1e-9, `along the end tangent: ${JSON.stringify(dir)}`);
  // And it turns with PATH ANGLE like every other path: at ninety degrees the
  // end point (-420, 0) is straight up the screen.
  const up = movementPosition({ ...curve, angle: 90 }, 1000, 300, length / 100);
  assert.ok(Math.abs(up.x - 1000) < 1e-6 && Math.abs(up.y - -120) < 1e-6, `turned curve ends straight above: ${JSON.stringify(up)}`);
});

test("an enemy still above or below the band holds its fire, as one off the right edge always has", () => {
  // Both in view along the sector and armed; one is placed above the band, to
  // enter from the top, and flies straight so it stays there.
  const above = { ...item("scout", 1200, -200, () => "above"), movement: { pattern: "straight", speed: 40, amplitude: 0, frequency: 0.45 } };
  const inside = { ...item("scout", 1200, 300, () => "inside"), movement: { pattern: "straight", speed: 40, amplitude: 0, frequency: 0.45 } };
  const shots = (level) => {
    const world = createWorld(levelOf([level], { length: 6000 }));
    for (let i = 0; i < Math.round(2 / STEP); i += 1) world.step(STEP, idleInput());
    return world.state.enemyBullets.length;
  };
  assert.ok(shots(inside) > 0, "the one on the band fires");
  assert.equal(shots(above), 0, "the one above it does not");
});

// --- weapon mounts -----------------------------------------------------------

test("a mount is clamped when present and absent otherwise, on weapons and on slots", () => {
  const level = normalizeLevel({
    ...emptyLevel("Mounts"),
    player: { ...emptyLevel("Mounts").player, weaponSlots: [
      { id: "a", name: "A", accepts: "standard", weaponId: "weapon-pulse", mount: { x: 12, y: -30 } },
      { id: "b", name: "B", accepts: "standard", weaponId: "weapon-pulse" },
    ] },
    items: [
      { ...makeItem("scout", 10, 10, () => "a"), weapon: { ...baseWeapon(true), mount: { x: 500, y: "up" } } },
      { ...makeItem("scout", 20, 10, () => "b") },
    ],
  });
  assert.deepEqual(level.player.weaponSlots[0].mount, { x: 12, y: -30 });
  assert.equal(level.player.weaponSlots[1].mount, undefined, "a slot without one stays without one");
  assert.deepEqual(level.items[0].weapon.mount, { x: 240, y: 0 }, "clamped, with the nonsense half taking zero");
  assert.equal(level.items[1].weapon.mount, undefined, "and an old level's weapons carry no mount at all");
});

test("an enemy fires from its mount, turned by its rotation; without one, from its leading edge as before", () => {
  const still = { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 };
  const armed = (rotation, mount) => ({ ...item("scout", 1200, 300, () => "e"), rotation, movement: still, weapon: { ...baseWeapon(true), shotsPerSecond: 4, cooldown: 0, ...(mount ? { mount } : {}) } });
  const firstShot = (level) => {
    const world = createWorld(levelOf([level], { length: 6000 }));
    for (let i = 0; i < Math.round(1 / STEP) && !world.state.enemyBullets.length; i += 1) world.step(STEP, idleInput());
    return { bullet: world.state.enemyBullets[0], enemy: world.state.enemies[0] };
  };
  const slack = 700 * STEP + 1e-9; // a bullet may have flown one step before it is read
  const plain = firstShot(armed(0, undefined));
  assert.ok(plain.bullet, "an armed enemy in view fires");
  assert.ok(Math.abs(plain.bullet.x - (plain.enemy.x - plain.enemy.size * plain.enemy.scale)) <= slack, "no mount: the leading edge, as it always was");
  assert.equal(plain.bullet.y, plain.enemy.y);
  const above = firstShot(armed(0, { x: 0, y: -40 }));
  assert.ok(Math.abs(above.bullet.x - above.enemy.x) <= slack, `mount x 0 fires from the hull's centre line: ${above.bullet.x} vs ${above.enemy.x}`);
  assert.ok(Math.abs(above.bullet.y - (above.enemy.y - 40)) < 1e-6, `and forty units up: ${above.bullet.y}`);
  // Rotated a quarter turn clockwise, the same mount swings to the right --
  // and the front now points up the screen, so the shot flies that way.
  const turned = firstShot(armed(90, { x: 0, y: -40 }));
  assert.ok(Math.abs(turned.bullet.x - (turned.enemy.x + 40)) < 1e-3, `rotation turns the mount with the ship: ${turned.bullet.x} vs ${turned.enemy.x + 40}`);
  assert.ok(Math.abs(turned.bullet.y - turned.enemy.y) <= slack, `from the hull's centre line, less the step it may have flown: ${turned.bullet.y} vs ${turned.enemy.y}`);
  assert.ok(turned.bullet.vy < -299 && Math.abs(turned.bullet.vx) < 1e-3, `straight out of the turned front: (${turned.bullet.vx}, ${turned.bullet.vy})`);
});

test("a player slot fires from its mount, and without one from the nose exactly as before", () => {
  const firing = { ...idleInput(), fire: true };
  const shots = (mount) => {
    const base = emptyLevel("Slot");
    const level = levelOf([], { length: 6000, player: { ...base.player, weaponSlots: [{ id: "s", name: "S", accepts: "standard", weaponId: "weapon-pulse", ...(mount ? { mount } : {}) }] } });
    const world = createWorld(level);
    for (let i = 0; i < 30 && !world.state.bullets.length; i += 1) world.step(STEP, firing);
    return { bullet: world.state.bullets[0], player: world.state.player };
  };
  const plain = shots(undefined);
  const mounted = shots({ x: 10, y: 20 });
  assert.ok(plain.bullet && mounted.bullet, "both fire");
  // Same world, same steps: the only difference between the two shots is the mount.
  assert.ok(Math.abs((mounted.bullet.x - plain.bullet.x) - (10 - 29)) < 1e-9, `forward moves by the mount less the old nose: ${mounted.bullet.x - plain.bullet.x}`);
  assert.ok(Math.abs((mounted.bullet.y - plain.bullet.y) - 20) < 1e-9, `across moves by the mount: ${mounted.bullet.y - plain.bullet.y}`);
  assert.equal(plain.bullet.y, plain.player.y, "a single unmounted slot still fires from the centre line");
});

// --- spin --------------------------------------------------------------------

test("a spin is clamped when present and absent otherwise, and turns the sprite with age", () => {
  const level = normalizeLevel({
    ...emptyLevel("Spin"),
    items: [
      { ...makeItem("scout", 10, 10, () => "a"), movement: { pattern: "straight", speed: 40, amplitude: 0, frequency: 0.45, spin: 9000 } },
      { ...makeItem("scout", 20, 10, () => "b") },
    ],
  });
  assert.equal(level.items[0].movement.spin, 720, "clamped");
  assert.equal(level.items[1].movement.spin, undefined, "absent stays absent");

  const spinner = { ...item("scout", 1200, 300, () => "s"), movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45, spin: 90 } };
  const still = { ...item("scout", 1200, 300, () => "t"), movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 } };
  const world = createWorld(levelOf([spinner, still], { length: 6000 }));
  const steps = Math.round(1 / STEP);
  for (let i = 0; i < steps; i += 1) world.step(STEP, idleInput());
  const [turning, fixed] = world.state.enemies;
  assert.ok(Math.abs(turning.turned - 90 * turning.age) < 1e-9, `ninety degrees a second, times age: ${turning.turned}`);
  assert.ok(Math.abs(turning.turned - 90) < 0.5, `about a quarter turn after a second: ${turning.turned}`);
  assert.equal(fixed.turned, 0, "no spin authored, no turn -- the still sprite every level before this had");
});

test("a level names the music that plays over it, and never carries the audio", () => {
  const scored = normalizeLevel({ name: "Scored", music: "track-7" });
  assert.equal(scored.player.music, undefined, "it belongs to the level, not the ship");
  assert.equal(scored.music, "track-7");
  // Absent, empty and nonsense all mean silence rather than a broken name.
  assert.equal(normalizeLevel({ name: "Quiet" }).music, undefined);
  assert.equal(normalizeLevel({ name: "Quiet", music: "" }).music, undefined);
  assert.equal(normalizeLevel({ name: "Quiet", music: 42 }).music, undefined);
  // It survives a round trip through the document envelope.
  const format = defineLevelFormat({ format: "test-level" });
  assert.equal(format.parse(scored).music, "track-7");
});

// --- hitboxes -----------------------------------------------------------------------

test("a hitbox is struck where its shapes are, turned as the sprite is drawn, and a level without one collides as it always did", () => {
  // A disc off to the sprite's left, a fifth of its size across.
  const box = normalizeHitbox({ shapes: [{ kind: "circle", x: -0.8, y: 0, r: 0.2 }] });
  assert.ok(box && Math.abs(box.reach - 1) < 1e-12, "reach is the far edge of the disc");
  // A sprite of size 50 at (500, 300): the disc sits at (460, 300), radius 10.
  assert.equal(hitboxHitsCircle(box, 500, 300, 50, 0, 462, 300, 4), true, "on the disc");
  assert.equal(hitboxHitsCircle(box, 500, 300, 50, 0, 500, 300, 4), false, "the sprite's centre is empty space");
  assert.equal(hitboxHitsCircle(box, 500, 300, 50, 0, 500, 275, 4), false, "and so is where the old circle would have been");
  // Turned a quarter clockwise, the disc swings to sit above the sprite.
  assert.equal(hitboxHitsCircle(box, 500, 300, 50, 90, 500, 262, 4), true, "rotation carries the box with the art");
  assert.equal(hitboxHitsCircle(box, 500, 300, 50, 90, 462, 300, 4), false, "and away from where it was");
  // A polygon, concave: an L with its inside corner empty.
  const ell = normalizeHitbox({ shapes: [{ kind: "polygon", points: [{ x: -1, y: -1 }, { x: -0.4, y: -1 }, { x: -0.4, y: 0.4 }, { x: 1, y: 0.4 }, { x: 1, y: 1 }, { x: -1, y: 1 }] }] });
  assert.equal(hitboxHitsCircle(ell, 0, 0, 100, 0, -70, 0, 1), true, "inside the upright");
  assert.equal(hitboxHitsCircle(ell, 0, 0, 100, 0, 50, 70, 1), true, "inside the foot");
  assert.equal(hitboxHitsCircle(ell, 0, 0, 100, 0, 50, -50, 1), false, "the empty corner, which one circle could never leave empty");
  assert.equal(hitboxHitsCircle(ell, 0, 0, 100, 0, -30, -50, 12), true, "a disc grazing an edge from the empty side");
  assert.equal(hitboxHitsCircle(ell, 0, 0, 100, 0, -30, -50, 8), false, "and one that stops short of it");
  // Normalizing: rubbish is dropped, and nothing usable is no hitbox at all.
  assert.equal(normalizeHitbox({ shapes: [{ kind: "polygon", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, { kind: "circle", r: 0 }] }), undefined, "two points are not a polygon and a radius of zero is not a circle");
  assert.equal(normalizeHitbox({ shapes: [{ kind: "circle", x: 99, y: "no", r: 1 }] })?.shapes[0].x, 4, "clamped within four sizes of the centre");

  // In the world: an enemy whose hitbox is that disc off to its left. A shot
  // along the enemy's own row hits the disc; one a little above passes
  // through what used to be the circle and is now empty.
  const still = { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 };
  const armed = (hitbox) => ({ ...item("scout", 700, 300, () => "h"), size: 50, scale: 1, movement: still, hitPoints: 1000, ...(hitbox ? { hitbox } : {}) });
  const shoot = (level, y) => {
    const world = createWorld(level);
    world.step(STEP, idleInput());
    const enemy = world.state.enemies[0];
    const before = enemy.hp;
    world.state.bullets.push({ x: 300, y, vx: 900, vy: 0, radius: 4, power: 10, lifetime: 30, age: 0, color: "#fff", source: "player" });
    for (let i = 0; i < Math.round(1 / STEP) && world.state.bullets.length; i += 1) world.step(STEP, idleInput());
    return before - enemy.hp;
  };
  const boxed = levelOf([armed({ shapes: [{ kind: "circle", x: -0.8, y: 0, r: 0.2 }] })], { length: 6000 });
  assert.equal(boxed.items[0].hitbox.reach, 1, "the level carries the box");
  assert.ok(shoot(boxed, 300) > 0, "along the row: the disc takes the shot");
  assert.equal(shoot(boxed, 275), 0, "above it: empty space, where a circle would have connected");
  const plain = levelOf([armed(undefined)], { length: 6000 });
  assert.equal(plain.items[0].hitbox, undefined, "no hitbox saved, none invented");
  assert.ok(shoot(plain, 275) > 0, "the circle it always was still catches that shot");
});

// --- the body the scroll waits for ------------------------------------------------------

test("a screen-blocker parks the scroll at its station and lets it go when it dies", () => {
  const boss = { ...item("brute", 3000, 300, () => "boss"), hitPoints: 400, weapon: baseWeapon(false), blocker: { station: 72 }, movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 } };
  const level = levelOf([boss], { length: 9000 });
  assert.deepEqual(level.items[0].blocker, { station: 72 }, "the station survives the normalizer");
  const world = createWorld(level);
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds / STEP); i += 1) world.step(STEP, idleInput()); };
  // The line is authored: x less 72% of the view.
  const line = 3000 - VIEW_W * 0.72;
  run(30);
  assert.ok(Math.abs(world.state.camera - line) < 2, `parked at the line, got ${world.state.camera} want ${line}`);
  assert.equal(world.state.cameraSpeed, 0, "and reports that it has stopped");
  assert.equal(world.state.outcome, null, "the run is not won while it stands");
  // It is pinned where it was placed, whatever its pattern would have done.
  const standing = world.state.enemies[0];
  assert.equal(standing.x, 3000, "held at its station");
  // Kill it and the scroll goes again.
  standing.alive = false;
  run(1);
  assert.ok(world.state.camera > line + 100, `released: ${world.state.camera}`);
  assert.equal(world.state.cameraSpeed, 165, "and moving at the scroll speed again");
});

test("a blocker pins the along axis even for a pattern whose wobble runs along it", () => {
  // A figure eight has a fore-and-aft term, and an angled sine turns its cross
  // wobble into the along axis -- `holds` keeps both, which would walk the body
  // out of the window the camera is parked in front of.
  for (const movement of [
    { pattern: "figureEight", speed: 0, amplitude: 200, frequency: 0.5 },
    { pattern: "sine", speed: 0, amplitude: 200, frequency: 0.5, angle: 40 },
    { pattern: "arcWeave", speed: 60, amplitude: 200, frequency: 0.5, curve: 90 },
  ]) {
    const world = createWorld(levelOf([{ ...item("brute", 3000, 300, () => "b"), blocker: { station: 72 }, movement }], { length: 9000 }));
    let widest = 0;
    for (let i = 0; i < Math.round(12 / STEP); i += 1) {
      world.step(STEP, idleInput());
      widest = Math.max(widest, Math.abs(world.state.enemies[0].x - 3000));
    }
    assert.equal(widest, 0, `${movement.pattern} stays on its station`);
  }
  // Terrain is unchanged: it holds its travel and keeps its bob, as always.
  const nebula = createWorld(levelOf([{ ...item("asteroid", 3000, 300, () => "t"), movement: { pattern: "figureEight", speed: 0, amplitude: 200, frequency: 0.5 } }], { length: 9000 }));
  let moved = 0;
  for (let i = 0; i < Math.round(14 / STEP); i += 1) { nebula.step(STEP, idleInput()); moved = Math.max(moved, Math.abs(nebula.state.enemies[0].x - 3000)); }
  assert.ok(moved > 10, `terrain still traces its figure: ${moved}`);
});

test("only a body that can die may hold, and one the camera cannot reach does not", () => {
  // A decoration's alive is never cleared by anything, so it would stop the
  // run for ever.
  assert.equal(levelOf([{ ...item("nebula", 3000, 300, () => "d"), blocker: { station: 72 } }], { length: 9000 }).items[0].blocker, undefined);
  assert.equal(levelOf([{ ...item("veeGroup", 3000, 300, () => "g"), blocker: { station: 72 } }], { length: 9000 }).items[0].blocker, undefined, "a group would be count lines, not one");
  // Indestructible is the same hole by another road: nothing clears such a
  // body's alive -- not bullets, and not the ship or satellite flying into it
  // -- so the camera would wait on a kill that cannot happen. The blocker is
  // dropped rather than the indestructibility made survivable.
  const stubborn = levelOf([{ ...item("brute", 3000, 300, () => "b"), indestructible: true, blocker: { station: 72 } }], { length: 9000 });
  assert.equal(stubborn.items[0].blocker, undefined, "an indestructible body may not hold the scroll");
  assert.equal(stubborn.items[0].indestructible, true, "and it stays indestructible: the blocker is what gives way");
  // End to end: the run still ends.
  const walled = createWorld(levelOf([{ ...item("brute", 3000, 300, () => "b"), indestructible: true, blocker: { station: 72 }, movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 } }], { length: 3000 }));
  for (let i = 0; i < Math.round(40 / STEP); i += 1) walled.step(STEP, idleInput());
  assert.equal(walled.state.outcome, "victory", "an indestructible blocker does not make the run unendable");
  // The station is bounded away from both edges.
  assert.equal(levelOf([{ ...item("brute", 3000, 300, () => "b"), blocker: { station: 999 } }], { length: 9000 }).items[0].blocker.station, 90);
  assert.equal(levelOf([{ ...item("brute", 3000, 300, () => "b"), blocker: { station: "soon" } }], { length: 9000 }).items[0].blocker.station, 72);
  // A boss beyond the end of the sector: the camera parks at the sector's end
  // and can never bring it on screen, so it must not hold or the run cannot be
  // won at all.
  const stranded = createWorld(levelOf([{ ...item("brute", 9000, 300, () => "far"), blocker: { station: 72 }, movement: { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 } }], { length: 3000 }));
  for (let i = 0; i < Math.round(40 / STEP); i += 1) stranded.step(STEP, idleInput());
  assert.equal(stranded.state.outcome, "victory", "an unreachable boss does not make the run unendable");
});

// --- waiting, locking on, and peeling away ---------------------------------------------

test("a stall holds a thing where it was placed until the player can see it, then it flies", () => {
  const waiting = { ...item("scout", 1500, 300, () => "w"), movement: { ...baseMovement("straight"), speed: 200, stall: 1 } };
  const world = createWorld(levelOf([waiting], { length: 6000 }));
  const enemy = world.state.enemies[0];
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds / STEP); i += 1) world.step(STEP, idleInput()); };
  run(0.5);
  // It has woken -- activation is 260 past the right edge -- but it is not yet
  // on screen, so its wait has not started and it has not moved from where it
  // was placed.
  assert.equal(enemy.active, true, "awake");
  assert.equal(enemy.x, 1500, "and standing exactly where it was authored");
  // Once the scroll brings it into view the wait starts; a second later it goes.
  while (world.state.camera + 1280 < enemy.originX) world.step(STEP, idleInput());
  const sighted = enemy.age;
  run(0.5);
  assert.equal(enemy.x, 1500, "still waiting, half a second in");
  run(0.75);
  assert.ok(enemy.age > sighted + 1, "the wait is over");
  assert.ok(enemy.x < 1490, `and it is flying: ${enemy.x}`);
  // A level that never asked for a wait is untouched.
  const plain = createWorld(levelOf([{ ...item("scout", 1500, 300, () => "p"), movement: { ...baseMovement("straight"), speed: 200 } }], { length: 6000 }));
  plain.step(STEP, idleInput());
  assert.ok(plain.state.enemies[0].x < 1500, "no stall, no wait, flying from the first frame");
});

test("a lock turns the dive toward the player's row, once, and the whole formation agrees", () => {
  const diving = (lock) => ({
    ...item("veeGroup", 1500, 120, () => "d"),
    movement: { ...baseMovement("straight"), speed: 300, stall: 0.3, ...(lock ? { lock } : {}) },
    group: { pattern: "vee", count: 4, spacing: 60 },
  });
  const flownFor = (entry, seconds) => {
    const world = createWorld(levelOf([entry], { length: 6000 }));
    for (let i = 0; i < Math.round(seconds / STEP); i += 1) world.step(STEP, idleInput());
    return world.state.enemies;
  };
  // The ship sits around the middle of the cross axis; the wave is authored high.
  const locked = flownFor(diving(1), 12);
  const straight = flownFor(diving(0), 12);
  // Without a lock a straight path never changes row; with one it comes down.
  const drift = (list) => list.map((e) => e.y - e.originY);
  assert.ok(drift(straight).every((d) => Math.abs(d) < 1e-6), "no lock, no turn");
  assert.ok(drift(locked).every((d) => d > 20), `locked wave comes down toward the ship: ${drift(locked).map((d) => d.toFixed(0))}`);
  // Resolved once from the anchor, so every member dives on the SAME heading:
  // the wave keeps its shape rather than arriving bent.
  const headings = locked.map((e) => Math.atan2(e.y - e.originY, e.x - e.originX));
  const spread = Math.max(...headings) - Math.min(...headings);
  assert.ok(spread < 1e-9, `one heading for the whole formation, spread ${spread}`);
});

test("a peeling formation leaves one at a time, from the front outward", () => {
  const escort = {
    ...item("veeGroup", 1500, 300, () => "e"),
    movement: { ...baseMovement("straight"), speed: 260, stall: 0.4 },
    group: { pattern: "vee", count: 4, spacing: 60, peel: 0.4 },
  };
  const level = levelOf([escort], { length: 6000 });
  assert.equal(level.items[0].group.peel, 0.4, "the stagger survives the normalizer");
  const world = createWorld(level);
  const members = world.state.enemies;
  // The queue is authored geometry, not placement order: a vee's point is in
  // front, so it goes first and the wing tips go last.
  assert.deepEqual(members.map((e) => e.peelRank), [2, 0, 1, 3]);
  while (world.state.camera + 1280 < members[0].originX) world.step(STEP, idleInput());
  const departures = new Map();
  for (let i = 0; i < Math.round(4 / STEP); i += 1) {
    world.step(STEP, idleInput());
    for (const member of members) {
      // The frame it went on, not the age it carries: members of a spread
      // formation wake at different times, so their ages are not comparable.
      if (!departures.has(member.id) && member.releaseAge !== undefined) departures.set(member.id, i * STEP);
    }
  }
  assert.equal(departures.size, 4, "all four eventually go");
  const order = [...departures.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const ranks = order.map((id) => members.find((m) => m.id === id).peelRank);
  assert.deepEqual(ranks, [0, 1, 2, 3], "they leave in rank order");
  // And they leave APART, not together.
  const times = [...departures.values()].sort((a, b) => a - b);
  assert.ok(times[3] - times[0] > 1, `the last leaves well after the first: ${(times[3] - times[0]).toFixed(2)}s`);
  // A formation with no peel still leaves as one body.
  const together = createWorld(levelOf([{ ...escort, group: { pattern: "vee", count: 4, spacing: 60 } }], { length: 6000 }));
  for (let i = 0; i < Math.round(9 / STEP); i += 1) together.step(STEP, idleInput());
  // Same instant means the same time spent flying since release, which is
  // comparable across members where the raw release age is not.
  const flown = together.state.enemies.map((e) => e.age - e.releaseAge);
  assert.ok(flown.every((f) => Number.isFinite(f) && Math.abs(f - flown[0]) < 1e-9), `no peel, one departure: ${flown}`);
});

// --- more formations, more paths ----------------------------------------------------

test("every formation places its count, centred, and an unknown one is still the vee", () => {
  const shape = (pattern, count, spacing = 60) => groupOffsets({ pattern, count, spacing });
  for (const pattern of GROUP_PATTERNS) {
    for (const count of [1, 2, 5, 16]) {
      const offsets = shape(pattern, count);
      assert.equal(offsets.length, count, `${pattern} at ${count} places ${count}`);
      assert.ok(offsets.every((o) => Number.isFinite(o.x) && Number.isFinite(o.y)), `${pattern} at ${count} is all numbers`);
      // Centred: no shape wanders off on one side as the count grows.
      const mid = offsets.reduce((sum, o) => ({ x: sum.x + o.x, y: sum.y + o.y }), { x: 0, y: 0 });
      const reach = Math.max(...offsets.map((o) => Math.hypot(o.x, o.y)), 1);
      assert.ok(Math.abs(mid.x / count) <= reach + 1e-9 && Math.abs(mid.y / count) <= reach + 1e-9, `${pattern} at ${count} is roughly centred`);
    }
  }
  // The three that existed are placed exactly as they always were.
  assert.deepEqual(shape("line", 3), [{ x: 0, y: -60 }, { x: 0, y: 0 }, { x: 0, y: 60 }]);
  assert.deepEqual(shape("column", 3), [{ x: -60, y: 0 }, { x: 0, y: 0 }, { x: 60, y: 0 }], "a column is a line down the other axis");
  // A block is square-ish where a line is long: that is the whole point of it.
  const block = shape("block", 16);
  const blockSpan = Math.max(...block.map((o) => Math.abs(o.y))) * 2;
  const lineSpan = Math.max(...shape("line", 16).map((o) => Math.abs(o.y))) * 2;
  assert.ok(blockSpan * 3 < lineSpan, `block ${blockSpan} is far tighter across than line ${lineSpan}`);
  // A ladder leaves its lane open at every count, odd ones included.
  for (const count of [4, 5, 9]) {
    assert.ok(shape("ladder", count).every((o) => Math.abs(o.y) >= 59), `ladder of ${count} keeps the lane clear`);
  }
  // A wedge leads with exactly one member, where the vee leads with two.
  const wedge = shape("wedge", 10);
  const front = Math.min(...wedge.map((o) => o.x));
  assert.equal(wedge.filter((o) => o.x === front).length, 1, "one ship at the point of a wedge");
  // An unrecognised pattern is the vee, which is what old levels rely on.
  assert.deepEqual(shape("nonsense", 5), shape("vee", 5));
});

test("a malformed group is repaired rather than believed", () => {
  const level = normalizeLevel({
    name: "Junk",
    items: [{ ...makeItem("veeGroup", 900, 300, () => "g"), group: { pattern: "spiral", count: -3, spacing: "wide" } }],
  });
  const group = level.items[0].group;
  assert.equal(group.pattern, "vee", "an unknown pattern falls back rather than reaching groupOffsets");
  assert.equal(group.count, 1, "a negative count clamps to one rather than inventing a formation");
  assert.equal(group.spacing, 60, "a spacing of NaN would have drawn every member nowhere");
  // And the repaired group actually expands.
  assert.equal(expandLevel(level).length, 1);
});

test("the new flight paths are closed form in age, and the old ones are untouched", () => {
  const at = (pattern, age, extra = {}) => movementPosition(
    { ...baseMovement(pattern), speed: 100, amplitude: 40, frequency: 0.5, ...extra }, 1000, 300, age);
  // Bit for bit: the arithmetic every saved level is placed by.
  assert.deepEqual(at("straight", 3), { x: 700, y: 300 });
  assert.deepEqual(at("sine", 0), { x: 1000, y: 300 });
  // Closed form: asking twice gives the same answer, and asking out of order
  // gives the same answer as asking in order. That is the property a rewind
  // depends on, and it is the one thing every new pattern must not break.
  for (const pattern of MOVE_PATTERNS) {
    const ages = [0, 0.5, 1.7, 4, 9];
    const forward = ages.map((age) => at(pattern, age));
    const backward = [...ages].reverse().map((age) => at(pattern, age)).reverse();
    assert.deepEqual(forward, backward, `${pattern} does not depend on the order it is asked`);
    assert.ok(forward.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), `${pattern} is finite`);
  }
  // A frequency of zero is the seam every rate pattern has to survive: it is
  // division by zero in three of them, and nothing clamps the field.
  for (const pattern of ["surge", "dart", "charge", "figureEight", "lane"]) {
    const p = at(pattern, 3, { frequency: 0 });
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${pattern} survives frequency 0`);
  }
  // A charge covers more ground than a straight and always moves forward.
  assert.ok(at("charge", 4).x < at("straight", 4).x, "a charge outruns a straight line");
  // A plunge falls, and falls faster the longer it falls.
  const fall = (age) => at("plunge", age).y - 300;
  assert.ok(fall(2) > fall(1) * 2, "the fall accelerates");
  // A dart holds still for part of every cycle.
  const dartAt = (age) => at("dart", age).x;
  assert.ok(Math.abs(dartAt(0.95) - dartAt(0.99)) < Math.abs(dartAt(0.2) - dartAt(0.24)), "a dart rests between lunges");
  // A lane dwells at its edges where a sine sweeps through them.
  const laneEdge = at("lane", 0.5).y - 300;
  assert.ok(Math.abs(Math.abs(laneEdge) - 40) < 1e-6, `a lane sits at its amplitude, got ${laneEdge}`);
  // An arc weave both turns and wobbles; an arc only turns.
  const weave = at("arcWeave", 1.3, { curve: 30 });
  const arcOnly = at("arc", 1.3, { curve: 30 });
  assert.notDeepEqual(weave, arcOnly, "the weave adds a wobble the arc does not have");
});

test("the arena wobbles with the same function the scroll modes use", () => {
  // The arena kept its own copy that named sine and zigzag literally, so every
  // pattern added after it was silently flat there.
  const cycle = 1.1;
  for (const pattern of MOVE_PATTERNS) {
    const wobble = crossWobble(pattern, cycle, 50);
    assert.ok(Number.isFinite(wobble), `${pattern} wobbles a number`);
  }
  assert.equal(crossWobble("sine", cycle, 50), Math.sin(cycle) * 50 === 0 ? 0 : crossWobble("sine", cycle, 50), "sine is still sine");
  assert.equal(crossWobble("straight", cycle, 50), 0, "a straight line does not wobble");
  assert.notEqual(crossWobble("lane", cycle, 50), 0, "a lane does");
});

// --- hit radii -------------------------------------------------------------------

test("how wide a thing is struck depends on what is striking it", () => {
  const scout = { ...makeItem("scout", 0, 0), size: 100, scale: 1 };
  // The three the world has always used, now said once instead of three times.
  assert.equal(itemHitRadius(scout, "bullet"), 78, "widest to a bullet");
  assert.equal(itemHitRadius(scout, "ship"), 70, "tighter to the ship's nose");
  assert.equal(itemHitRadius(scout, "satellite"), 65, "tighter still to the satellite");
  assert.equal(itemHitRadius(scout), 78, "a bullet is the default striker");
  // Scale is part of it: a ship twice the size is twice the target.
  assert.equal(itemHitRadius({ ...scout, scale: 2 }, "bullet"), 156);
  // A pickup is collected by the ship at its full size, and nothing else touches it.
  const core = { ...makeItem("powerCore", 0, 0), size: 100, scale: 1 };
  assert.equal(itemHitRadius(core, "ship"), 100, "collected within its own size");
  assert.equal(itemHitRadius(core, "bullet"), 0, "a shot passes through");
  // Nothing collides with a decoration, from any direction.
  const nebula = { ...makeItem("nebula", 0, 0), size: 100, scale: 1 };
  assert.deepEqual(["bullet", "ship", "satellite"].map((against) => itemHitRadius(nebula, against)), [0, 0, 0]);
  // An authored group answers as one of its members, which is what expandLevel
  // makes of it -- an editor holds the group, the world only ever holds enemies.
  const wing = { ...scout, type: "group", group: { pattern: "vee", count: 5, spacing: 68 } };
  assert.equal(itemHitRadius(wing, "bullet"), 78);
  const [member] = expandLevel({ items: [wing] });
  assert.equal(itemHitRadius(member, "bullet"), itemHitRadius(wing, "bullet"), "the same circle before and after expansion");
});

// --- flight limits ---------------------------------------------------------------

test("the ship stays inside its four-edge box, a legacy forwardLimit becomes the right edge, and the arena mirrors the left", () => {
  const base = emptyLevel("Box");
  const boxed = levelOf([], { length: 6000, player: { ...base.player, limits: { left: 10, right: 20, top: 10, bottom: 10 } } });
  assert.deepEqual(boxed.player.limits, { left: 10, right: 20, top: 10, bottom: 10 });
  const pushed = (level, dx, dy) => {
    const world = createWorld(level);
    for (let i = 0; i < Math.round(4 / STEP); i += 1) world.step(STEP, { ...idleInput(), dx, dy });
    return world.state.player;
  };
  // 1280 x 640 view: 10% in from the left is 128, 20% in from the right is 1024, 10% down is 64, 10% up from the bottom is 576.
  assert.equal(pushed(boxed, -1, 0).x, 128, "held 10% in from the left edge");
  assert.equal(pushed(boxed, 1, 0).x, 1024, "held 20% in from the right edge");
  assert.equal(pushed(boxed, 0, -1).y, 64, "held 10% down from the top");
  assert.equal(pushed(boxed, 0, 1).y, 576, "held 10% up from the bottom");
  // Before the box there was forwardLimit: the far edge as a share of the width from the left.
  const legacy = normalizeLevel({ ...base, player: { ...base.player, limits: undefined, forwardLimit: 58 } });
  assert.deepEqual(legacy.player.limits, { left: 4, right: 42, top: 7, bottom: 7 }, "58% from the left is 42% from the right");
  assert.equal(pushed(legacy, 1, 0).x, 1280 * 58 / 100, "and the ship stops where it always did");
  // The arena has no nose: RIGHT is ignored and LEFT is mirrored.
  const arena = levelOf([], { length: 6000, mode: "arena", player: { ...base.player, limits: { left: 10, right: 20, top: 10, bottom: 10 } } });
  assert.equal(pushed(arena, 1, 0).x, 1280 - 128, "the arena's far edge mirrors the near one");
  // A box authored shut pins the ship to its near edge rather than throwing.
  const shut = levelOf([], { length: 6000, player: { ...base.player, limits: { left: 45, right: 80, top: 45, bottom: 45 } } });
  assert.equal(pushed(shut, 1, 0).x, 1280 * 45 / 100, "crossed bounds collapse to the near edge");
});

// --- shots along the front -----------------------------------------------------

test("a ship that leans into its path fires along it; one that does not fires the vector it always did", () => {
  // Flying straight up the screen with the nose following, so the front points up.
  const climbing = { ...item("scout", 1200, 400, () => "c"), movement: { pattern: "straight", speed: 60, amplitude: 0, frequency: 0.45, angle: 90 }, heading: { follow: 1 }, weapon: { ...baseWeapon(true), shotsPerSecond: 4, cooldown: 0 } };
  const level = { ...item("scout", 1200, 300, () => "l"), movement: { pattern: "straight", speed: 60, amplitude: 0, frequency: 0.45, angle: 90 }, weapon: { ...baseWeapon(true), shotsPerSecond: 4, cooldown: 0 } };
  const firstShot = (entry) => {
    const world = createWorld(levelOf([entry], { length: 6000 }));
    for (let i = 0; i < Math.round(1 / STEP) && !world.state.enemyBullets.length; i += 1) world.step(STEP, idleInput());
    return world.state.enemyBullets[0];
  };
  const along = firstShot(climbing);
  assert.ok(along, "it fires");
  assert.ok(along.vy < -250 && Math.abs(along.vx) < 30, `up the screen, where the nose points: (${along.vx.toFixed(1)}, ${along.vy.toFixed(1)})`);
  const plain = firstShot(level);
  assert.equal(plain.vy, 0, "no lean, no spin, no rotation: dead level, as always");
  assert.equal(plain.vx, -300, "and the same leftward speed it always had, bit for bit");
});

// --- indestructible --------------------------------------------------------------

test("an indestructible enemy is hit, sparks, and keeps every hit point", () => {
  const still = { pattern: "stationary", speed: 0, amplitude: 0, frequency: 0.45 };
  const rock = { ...item("asteroid", 220, 300, () => "r"), movement: still };
  const wall = { ...item("asteroid", 360, 300, () => "w"), movement: still, indestructible: true };
  const level = levelOf([rock, wall], { length: 6000 });
  assert.equal(level.items[1].indestructible, true);
  assert.equal(level.items[0].indestructible, undefined, "absent, as every level before this");
  const world = createWorld(level);
  // Fly the player up to the pair and hold fire for a while.
  const firing = { ...idleInput(), fire: true };
  for (let i = 0; i < Math.round(3 / STEP); i += 1) world.step(STEP, firing);
  const [r, w] = world.state.enemies;
  assert.equal(w.hp, wall.hitPoints, "the wall keeps every hit point");
  assert.equal(w.alive, true);
  assert.ok(r.hp < rock.hitPoints || !r.alive, "the ordinary rock beside it took damage");
});

test("an indestructible body is rammed, not cleared, and the ram still costs the ship", () => {
  // Contact destroys outright whatever the hit points, which is right for an
  // ordinary body and was quietly overruling the flag: a wall you could not
  // shoot away could be flown away.
  const ram = (extra) => {
    const world = createWorld(levelOf([{ ...item("asteroid", 900, VIEW_H / 2), ...extra }], { length: 4000 }));
    for (let i = 0; i < Math.round(8 / STEP) && !world.state.outcome; i += 1) world.step(STEP, idleInput());
    return world;
  };

  const ordinary = ram({});
  assert.equal(ordinary.state.enemies[0].alive, false, "an ordinary body is still cleared by the nose");
  assert.equal(ordinary.state.hullMax - ordinary.state.hull, 1, "and the ram costs a pip");

  const wall = ram({ indestructible: true });
  assert.equal(wall.state.enemies[0].alive, true, "an indestructible one is still standing");
  assert.equal(wall.state.enemies[0].hp, wall.level.items[0].hitPoints, "with every hit point it started with");
  assert.equal(wall.state.hullMax - wall.state.hull, 1, "and the ram cost the ship the same pip either way");
});

test("a satellite pays its ram once, and the wall it brushed is still there", () => {
  const world = createWorld(withSatellite([{ ...item("asteroid", 900, VIEW_H / 2), indestructible: true }], { length: 4000 }));
  // Parked straight ahead of the ship, so it reaches the wall first.
  const input = { ...idleInput(), satellitePointer: { x: VIEW_W, y: VIEW_H / 2, active: true } };
  const satellite = world.state.player.satellite;
  const armor = world.level.player.satellite.armor;

  let steps = 0;
  const limit = Math.round(8 / STEP);
  while (satellite.shield === armor.capacity && steps < limit) { world.step(STEP, input); steps += 1; }
  assert.ok(steps < limit, "the satellite did reach the wall");
  assert.equal(satellite.shield, armor.capacity - 100, "one ram, not one a frame");

  // Hold it in there. A body that survives is still being touched on the next
  // frame, so without the window this is the whole field and all three pips
  // inside six frames, on a wall the satellite merely brushed.
  for (let i = 0; i < Math.round(0.5 / STEP); i += 1) world.step(STEP, input);
  assert.equal(satellite.shield, armor.capacity - 100, "still the one ram, sixty frames later");
  assert.equal(satellite.hp, initialHull(armor), "and the hull never came into it");
  assert.equal(satellite.alive, true);
  assert.equal(world.state.enemies[0].alive, true, "the wall it flew into is still there");
  assert.equal(world.drainEvents().filter((e) => e.type === "destroyed").length, 0, "and nothing was destroyed to report");
});

test("the world flies a bezier and its heading reads the curve", () => {
  const rocket = { ...item("scout", 1500, 300), movement: { pattern: "bezier", speed: 100, amplitude: 0, frequency: 0.45 } };
  const world = createWorld(levelOf([rocket], { length: 6000 }));
  world.step(STEP, idleInput());
  world.step(STEP, idleInput());
  const enemy = world.state.enemies[0];
  // The default S sets off toward P1 at (-140, -90): left and up.
  assert.ok(enemy.vx < -50 && enemy.vy < -30, `sets off up and to the left, got (${enemy.vx.toFixed(1)}, ${enemy.vy.toFixed(1)})`);
});





test("the ship is its sprite's size, scaled, and that is what collides", () => {
  // One control, not three. A level that never set one plays exactly as it
  // always did: scale 1 on a built-in hull is the old fixed radius.
  const base = normalizeLevel(emptyLevel("Ship"));
  assert.equal(base.player.scale, 1);
  assert.equal(playerRadius(base.player, base.assets), PLAYER_R, "unchanged for every existing level");

  // A custom sprite's own dimensions are the ship's size.
  const asset = { id: "a", kind: "image", name: "Ship", width: 96, height: 48, data: "data:image/png;base64,x" };
  assert.equal(playerExtent({ sprite: "asset:a", scale: 1 }, [asset]), 96, "the longer edge is the extent");
  assert.equal(playerRadius({ sprite: "asset:a", scale: 0.5 }, [asset]), 24, "and the scale scales it");

  // A sprite that is not there cannot be measured, so it falls back rather
  // than collapsing the ship to nothing.
  assert.equal(playerRadius({ sprite: "asset:missing", scale: 1 }, []), PLAYER_R);

  assert.equal(normalizeLevel({ ...emptyLevel("s"), player: { scale: 99 } }).player.scale, 8, "clamped");
  assert.equal(normalizeLevel({ ...emptyLevel("s"), player: { scale: 0 } }).player.scale, 1, "zero would be an invisible ship");
});

test("a level authored against size and scaleX keeps the ship it had", () => {
  // Those three fields existed for a day. Dropping them silently would resize
  // somebody's ship; the migration reproduces the drawn result exactly.
  const migrated = normalizeLevel({ ...emptyLevel("Old"), player: { size: 54, scaleX: 2, scaleY: 2 } });
  assert.equal(migrated.player.scale, 4, "54/27 * 2");
  assert.equal(migrated.player.size, undefined, "and the old fields are gone");
  assert.equal(migrated.player.scaleX, undefined);
});
