// The cannon genre pack: the contract's clamping by itself, then the promises
// the module exists for — a shot fells the fragile and not the stout, TNT
// chains, a target knocked off the field is dead, ammunition runs out, turns
// alternate, the same inputs produce the same bits, snapshots restore
// exactly, and a recorded round replays to the run it claims to be.

import test from "node:test";
import assert from "node:assert/strict";
import { dequantizeStickAxis, quantizeStickAxis } from "../core/index.js";
import {
  CANNON_MATERIALS,
  CANNON_VERSION,
  cannonMaterialTable,
  createCannonRecorder,
  createSiege,
  defineCannonFormat,
  emptyCannonLevel,
  makeCannonBlock,
  neutralCannonInput,
  newCannonLevelDocument,
  normalizeCannonLevel,
  replaySiege,
} from "../cannon/index.js";

const STEP = 1 / 120;

/** Aim flat-and-slightly-up at full charge: a max-power shot downrange. */
const FLAT_SHOT = { x: 0.98, y: -0.199 };

/**
 * Advance a siege by whole seconds, feeding `inputsAt(tick)` when given.
 * The script must be a pure function of the tick — that is what lets the
 * determinism and restore tests replay stretches of it.
 */
function run(siege, seconds, inputsAt) {
  const steps = Math.round(seconds / STEP);
  for (let index = 0; index < steps; index += 1) {
    siege.step(STEP, inputsAt ? inputsAt(siege.state.tick) : []);
  }
}

/** One seat holding `aim`, pressing fire during [from, from+held). */
function firingScript(aim, from, held = 5) {
  return (tick) => [{ aim, fire: tick >= from && tick < from + held }];
}

/** A glass column of three targets downrange of the default cannon. */
function glassColumnLevel() {
  const level = emptyCannonLevel("Glass Keep");
  level.materials = { glass: { strength: 60 } };
  level.blocks = [
    makeCannonBlock("glass", 380, 302, { target: true }),
    makeCannonBlock("glass", 380, 266, { target: true }),
    makeCannonBlock("glass", 380, 230, { target: true }),
  ];
  return level;
}

// --- the contract --------------------------------------------------------

test("emptyCannonLevel survives normalization unchanged", () => {
  const level = emptyCannonLevel("Keep");
  assert.deepEqual(normalizeCannonLevel(level), level);
  assert.deepEqual(normalizeCannonLevel(normalizeCannonLevel({})), normalizeCannonLevel({}));
});

test("a hostile document is clamped field by field, not trusted", () => {
  const level = normalizeCannonLevel({
    name: 77,
    width: "9999999",
    gravity: { x: "-1e9", y: "sideways" },
    cannons: [{ shots: -5, minPower: 4000, maxPower: 20, minAngle: 2, maxAngle: -2 }],
    blocks: [
      { material: "plutonium", x: "9999999", static: 1, target: 1 },
      { material: "glass", shape: "circle", radius: -40, target: "1" },
    ],
    materials: { unobtainium: { strength: 5 }, glass: { strength: "1e99" }, metal: { strength: 10 } },
    rules: { settleTicks: 1, bruise: -3, shotBonus: "oops" },
  });
  assert.equal(level.version, CANNON_VERSION);
  assert.equal(level.name, "Untitled Siege", "a non-string name falls back");
  assert.equal(level.width, 4096, "the field clamps rather than believes");
  assert.equal(level.gravity.x, -4000);
  assert.equal(level.gravity.y, 900, "non-numeric gravity falls back to the default");

  const [cannon] = level.cannons;
  assert.equal(cannon.shots, 1, "ammunition clamps to at least one shot");
  assert.ok(cannon.minPower <= cannon.maxPower, "a reversed power range is swapped, not obeyed");
  assert.ok(cannon.minAngle <= cannon.maxAngle, "a reversed arc likewise");

  const [terrain, ball] = level.blocks;
  assert.equal(terrain.material, "wood", "an unknown material becomes the default, never a behaviour");
  assert.equal(terrain.static, true);
  assert.equal(terrain.target, false, "a static target would be an unwinnable level; the flag is dropped");
  assert.equal(terrain.x, 8192);
  assert.equal(ball.target, true);
  assert.equal(ball.radius, 2, "a negative radius clamps to the floor of the range");

  assert.equal("unobtainium" in level.materials, false, "a document re-tunes materials, never adds one");
  const table = cannonMaterialTable(level.materials);
  assert.equal(table.glass.strength, 1e6, "an absurd strength clamps");
  assert.equal(table.metal.strength, null, "the unbreakable stay unbreakable");
  assert.equal(level.rules.settleTicks, 30);
  assert.equal(level.rules.bruise, 0);
  assert.equal(level.rules.shotBonus, 500, "a non-numeric bonus falls back");
});

test("the material table merges level overrides over the built-ins", () => {
  const table = cannonMaterialTable({ wood: { strength: 999, points: 7 }, tnt: { threshold: 100 } });
  assert.equal(table.wood.strength, 999);
  assert.equal(table.wood.points, 7);
  assert.equal(table.wood.density, CANNON_MATERIALS.wood.density, "unmentioned fields keep the built-in value");
  assert.equal(table.tnt.threshold, 100);
  assert.equal(table.tnt.radius, CANNON_MATERIALS.tnt.radius);
  assert.equal(table.stone.strength, CANNON_MATERIALS.stone.strength);
});

// --- aiming --------------------------------------------------------------

test("aim clamps to the arc, spans the power range, and a centred stick holds", () => {
  const siege = createSiege(emptyCannonLevel());
  // Straight up is outside the default arc; it clamps to the arc's edge.
  siege.step(STEP, [{ aim: { x: 0, y: -1 }, fire: false }]);
  const seat = siege.state.players[0];
  assert.ok(Math.abs(seat.angle - -1.35) < 1e-9, `clamped to minAngle (got ${seat.angle})`);
  assert.equal(seat.power, 1);
  // Half deflection is half charge.
  siege.step(STEP, [{ aim: { x: 0.49, y: -0.0995 }, fire: false }]);
  assert.ok(Math.abs(seat.power - 0.5) < 1e-3, `magnitude is the charge (got ${seat.power})`);
  const held = seat.angle;
  // Centred means "no new instruction", not "point at nothing".
  siege.step(STEP, [{ aim: { x: 0, y: 0 }, fire: false }]);
  assert.equal(seat.angle, held);
  assert.ok(Math.abs(seat.power - 0.5) < 1e-3);
});

test("an arc crossing pi clamps through its centre, so the seam is safe", () => {
  const level = emptyCannonLevel();
  level.cannons[0] = { ...level.cannons[0], x: 656, minAngle: 2.6, maxAngle: 4.0 };
  const siege = createSiege(level);
  const seat = siege.state.players[0];
  // A hair above straight left and a hair below land on the same barrel,
  // approached from either side of atan2's discontinuity.
  siege.step(STEP, [{ aim: { x: -1, y: 0.001 }, fire: false }]);
  const above = seat.angle;
  siege.step(STEP, [{ aim: { x: -1, y: -0.001 }, fire: false }]);
  const below = seat.angle;
  assert.ok(Math.abs(above - Math.PI) < 0.01, `just above the seam aims left (got ${above})`);
  assert.ok(Math.abs(below - Math.PI) < 0.01, `just below the seam aims left (got ${below})`);
});

// --- the round -----------------------------------------------------------

test("a max-power shot fells a fragile column and wins with the shot bonus", () => {
  const siege = createSiege(glassColumnLevel());
  run(siege, 4, firingScript(FLAT_SHOT, 10));
  assert.equal(siege.state.outcome, "won");
  assert.equal(siege.state.targetsLeft, 0);
  const seat = siege.state.players[0];
  assert.equal(seat.shotsLeft, 9);
  // Three glass targets at 50 apiece, plus nine unspent shots at 500.
  assert.equal(seat.score, 3 * 50 + 9 * 500);
  const types = siege.drainEvents().map((event) => event.type);
  assert.ok(types.includes("fired"));
  assert.ok(types.includes("broke"));
  assert.ok(types.includes("won"));
  // The round is over; further fire is ignored.
  run(siege, 0.5, firingScript(FLAT_SHOT, siege.state.tick + 2));
  assert.equal(seat.shotsLeft, 9);
});

test("the same shot cannot dent stone: damage accumulates only past the bruise floor", () => {
  const level = glassColumnLevel();
  level.materials = {};
  for (const block of level.blocks) block.material = "stone";
  const siege = createSiege(level);
  run(siege, 4, firingScript(FLAT_SHOT, 10));
  assert.equal(siege.state.outcome, "", "one ball does not finish a stone keep");
  assert.equal(siege.state.targetsLeft, 3);
  const standing = siege.physics.bodies.filter((body) => siege.blockInfo(body.id));
  assert.equal(standing.length, 3, "every stone block is still on the field");
  assert.equal(siege.blockInfo(standing[0].id).material, "stone");
  assert.ok(siege.blockHealth(standing[0].id) <= 1);
  const ball = siege.physics.bodies.find((body) => body.shape === "circle");
  assert.equal(ball && siege.blockInfo(ball.id), null, "a cannonball is not a block");
});

test("TNT chains in the step it starts, and the blast itself is damage", () => {
  const level = emptyCannonLevel("Powder Keg");
  level.blocks = [
    makeCannonBlock("tnt", 380, 302),
    makeCannonBlock("tnt", 380, 266),
    makeCannonBlock("wood", 430, 302, { target: true }),
  ];
  level.materials = { wood: { strength: 200 } };
  const siege = createSiege(level, { players: 1 });
  run(siege, 5, firingScript(FLAT_SHOT, 10));
  const events = siege.drainEvents();
  const detonations = events.filter((event) => event.type === "detonated");
  assert.equal(detonations.length, 2, "the struck charge sets off the one stacked on it");
  const sameTick = events.filter((event) => event.type === "broke" || event.type === "detonated");
  assert.equal(sameTick.length, 3, "both charges and the crate all die in the barrage");
  assert.equal(siege.state.targetsLeft, 0, "the crate inside the radius took the blast as damage");
  assert.equal(siege.state.outcome, "won");
});

test("a target that leaves the field counts as destroyed", () => {
  const level = emptyCannonLevel("Cliffside");
  level.floor = false;
  level.blocks = [
    makeCannonBlock("metal", 400, 320, { static: true, width: 200, height: 40 }),
    // Nothing under this one: it falls out of the field on its own.
    makeCannonBlock("wood", 620, 100, { target: true }),
  ];
  const siege = createSiege(level);
  run(siege, 2);
  assert.equal(siege.state.targetsLeft, 0);
  assert.equal(siege.state.outcome, "won");
  const fell = siege.drainEvents().find((event) => event.type === "broke" && event.fell === true);
  assert.ok(fell, "the fall is reported as the kill it is");
  assert.equal(fell.target, true);
});

test("spent ammunition with targets standing loses, once the last shot resolves", () => {
  const level = emptyCannonLevel("Last Shell");
  level.cannons[0].shots = 1;
  level.rules.settleTicks = 120;
  level.blocks = [makeCannonBlock("stone", 600, 302, { target: true })];
  const siege = createSiege(level);
  // Fire steeply up: a clean miss.
  run(siege, 3, firingScript({ x: 0.22, y: -0.975 }, 10));
  assert.equal(siege.state.players[0].shotsLeft, 0);
  assert.equal(siege.state.outcome, "lost");
  assert.ok(siege.drainEvents().some((event) => event.type === "lost"));
});

test("a level with no targets is a sandbox: it neither wins nor loses", () => {
  const level = emptyCannonLevel("Range");
  level.cannons[0].shots = 1;
  level.rules.settleTicks = 60;
  level.blocks = [makeCannonBlock("wood", 500, 302)];
  const siege = createSiege(level);
  run(siege, 3, firingScript(FLAT_SHOT, 10));
  assert.equal(siege.state.players[0].shotsLeft, 0);
  assert.equal(siege.state.outcome, "", "nothing to besiege, nothing to conclude");
});

test("turns alternate on shot resolution, and the other seat's fire is ignored", () => {
  const level = glassColumnLevel();
  level.rules.settleTicks = 30;
  level.cannons[0].shots = 2;
  const siege = createSiege(level, { players: 2 });
  const script = (tick) => [
    { aim: { x: 0.22, y: -0.975 }, fire: (tick >= 10 && tick < 15) || (tick >= 60 && tick < 65) },
    { aim: { x: 0.22, y: -0.975 }, fire: (tick >= 0 && tick < 5) || (tick >= 70 && tick < 75) },
  ];
  run(siege, 2, script);
  const [seatZero, seatOne] = siege.state.players;
  // Seat one pressed first, out of turn: nothing happened. Seat zero's shot
  // fired, resolved by the settle window, and handed the turn over; seat
  // zero's second press was then the out-of-turn one.
  assert.equal(seatZero.shotsLeft, 1);
  assert.equal(seatOne.shotsLeft, 1);
  const fired = siege.drainEvents().filter((event) => event.type === "fired");
  assert.deepEqual(fired.map((event) => event.seat), [0, 1]);
  assert.equal(siege.state.turn, 0, "the second resolution handed the turn back");
});

// --- the promises --------------------------------------------------------

const fingerprint = (siege) => JSON.stringify(siege.snapshot());

test("two sieges fed the same inputs agree bit for bit", () => {
  const script = (tick) => [
    { aim: { x: 0.98, y: -0.05 - (tick % 60) / 600 }, fire: tick >= 20 && tick < 24 },
    { aim: { x: 0.5, y: -0.5 }, fire: tick >= 300 && tick < 304 },
  ];
  const build = () => {
    const level = glassColumnLevel();
    level.blocks.push(makeCannonBlock("tnt", 440, 302));
    level.rules.settleTicks = 120;
    return createSiege(level, { players: 2 });
  };
  const first = build();
  const second = build();
  for (let index = 0; index < 720; index += 1) {
    first.step(STEP, script(first.state.tick));
    second.step(STEP, script(second.state.tick));
  }
  assert.equal(fingerprint(first), fingerprint(second));
});

test("a snapshot restores exactly: the continuation is the same bits", () => {
  const script = firingScript(FLAT_SHOT, 30, 6);
  const siege = createSiege(glassColumnLevel());
  run(siege, 0.5, script);
  const saved = JSON.parse(JSON.stringify(siege.snapshot()));
  run(siege, 1.5, script);
  const after = fingerprint(siege);
  siege.restore(saved);
  run(siege, 1.5, script);
  assert.equal(fingerprint(siege), after, "replaying from the snapshot lands on identical state");
});

test("a recorded round replays to the identical snapshot", () => {
  const level = glassColumnLevel();
  const recorder = createCannonRecorder({ players: 1, meta: { level: level.name } });
  const siege = createSiege(level, { players: 1 });
  // The contract's one rule about aim: quantize at the edge, because the
  // recorder stores the stick at 12 bits and a raw float would replay as a
  // slightly different barrel — which is exactly what happened when this
  // test first fed raw vectors.
  const quantized = (x, y) => ({
    x: dequantizeStickAxis(quantizeStickAxis(x)),
    y: dequantizeStickAxis(quantizeStickAxis(y)),
  });
  const script = (tick) => {
    const input = neutralCannonInput();
    input.aim = tick < 200 ? quantized(0.98, -0.199) : quantized(0.6, -0.8);
    input.fire = (tick >= 40 && tick < 45) || (tick >= 400 && tick < 405);
    return [input];
  };
  for (let index = 0; index < 600; index += 1) {
    const inputs = script(siege.state.tick);
    recorder.capture(inputs);
    siege.step(STEP, inputs);
  }
  const replayed = replaySiege(level, JSON.parse(JSON.stringify(recorder.toJSON())), { dt: STEP });
  assert.equal(replayed.state.tick, siege.state.tick);
  assert.equal(fingerprint(replayed), fingerprint(siege));
});

test("documents round-trip through the format and hostile ones come out clamped", () => {
  const format = defineCannonFormat();
  const doc = newCannonLevelDocument(format, "Keep");
  assert.equal(doc.name, "Keep");
  assert.equal(doc.format, "arcade-cannon-level");
  const reparsed = format.decodeShare(format.encodeShare(doc));
  assert.deepEqual(reparsed.blocks, doc.blocks);
  const hostile = format.parse({ name: "Sly", blocks: [{ material: "plutonium", static: 1, target: 1 }] });
  assert.equal(hostile.blocks[0].material, "wood");
  assert.equal(hostile.blocks[0].target, false);
});

test("no banned Math function and no clock is reachable from a full round", () => {
  const BANNED = [
    "random", "sin", "cos", "tan", "asin", "acos", "atan", "atan2",
    "hypot", "pow", "cbrt", "exp", "expm1", "log", "log2", "log10", "log1p",
    "sinh", "cosh", "tanh", "asinh", "acosh", "atanh",
  ];
  const originals = {};
  for (const name of BANNED) {
    originals[name] = Math[name];
    Math[name] = () => { throw new Error(`the simulation called Math.${name}`); };
  }
  const dateNow = Date.now;
  Date.now = () => { throw new Error("the simulation called Date.now"); };
  try {
    const level = glassColumnLevel();
    level.blocks.push(makeCannonBlock("tnt", 440, 302));
    const siege = createSiege(level, { players: 2 });
    // Aiming exercises the trig replacements; the shot exercises the engine,
    // the damage drain, a detonation, and the outcome check.
    run(siege, 3, firingScript(FLAT_SHOT, 10));
    siege.restore(siege.snapshot());
    run(siege, 0.5);
    assert.ok(siege.state.tick > 0);
  } finally {
    for (const name of BANNED) Math[name] = originals[name];
    Date.now = dateNow;
  }
});
