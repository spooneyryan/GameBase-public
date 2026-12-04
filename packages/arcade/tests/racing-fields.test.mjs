// The racing pack's panels as data, held to the normalizer they front.
//
// Two promises, both the Platformer's parity plan's: every value a track
// keeps has a row, so no panel is missing a control; and every value a row
// can produce survives a save, so no panel shows a control the normalizer
// would quietly undo. The second is checked by writing each row's minimum,
// maximum and every option through `normalizeRacingTrack` and reading it
// back — the numbers the panels use and the numbers the contract clamps to
// are compared by behaviour, not by eye.

import test from "node:test";
import assert from "node:assert/strict";
import { readPath, writePath } from "../core/fields.js";
import {
  RACING_CAR_FIELDS,
  RACING_DECOR_FIELDS,
  RACING_DRIVER_FIELDS,
  RACING_FEEL_FIELDS,
  RACING_FEEL_INTEGERS,
  RACING_FEEL_RANGES,
  RACING_LOOK_FIELDS,
  RACING_NODE_FIELDS,
  RACING_PATCH_FIELDS,
  RACING_PICKUP_FIELDS,
  RACING_PROP_FIELDS,
  RACING_RULE_DECIMALS,
  RACING_RULE_FIELDS,
  RACING_RULE_RANGES,
  RACING_TRACK_FIELDS,
  normalizeRacingTrack,
  sampleBreakfastTable,
  sampleStadiumCircuit,
} from "../racing/index.js";

/** Every leaf of a plain object, as dotted paths. */
function leaves(value, prefix = "") {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, inner]) => leaves(inner, prefix ? `${prefix}.${key}` : key));
}

const clone = (value) => JSON.parse(JSON.stringify(value));

/**
 * Each table, the objects it edits (varied so every conditional row shows in
 * one of them), how one of those sits in a track and is read back out, and
 * what of it is not a panel's business.
 */
const stadium = normalizeRacingTrack(sampleStadiumCircuit());
const table = normalizeRacingTrack(sampleBreakfastTable());
const nodeId = stadium.route.nodes[3].id;
const placements = [
  { node: nodeId, along: 40, offset: -12 },
  { at: 0.4, offset: 20 },
  { x: 300, y: 200 },
];
const TABLES = [
  {
    name: "track",
    fields: RACING_TRACK_FIELDS,
    variants: [stadium, table],
    into: (track, item) => ({ ...track, ...item }),
    out: (track) => track,
    // The version is the format's; the rest are other tables, lists an
    // editor draws, or designers of their own. Whether there is a world edge
    // at all is a tool — its rectangle is drawn — so a null `bounds` is not
    // a row; its fields are, once it exists.
    ignore: /^(version|feel|car|rules|look|sounds|assets|route\.nodes|checkpoints|patches|pickups|props|field|decor)(\.|$)|^bounds$/,
  },
  {
    name: "node",
    fields: RACING_NODE_FIELDS,
    variants: [stadium.route.nodes[3]],
    into: (track, item) => ({ ...track, route: { ...track.route, nodes: track.route.nodes.map((node, index) => (index === 3 ? item : node)) } }),
    out: (track) => track.route.nodes[3],
    ignore: /^id$/,
  },
  {
    name: "patch",
    fields: RACING_PATCH_FIELDS,
    variants: placements.flatMap((at) => [
      { id: "p", ...at, shape: "circle", surface: 4, angle: 0, radius: 20 },
      { id: "p", ...at, shape: "rect", surface: 8, angle: 0, length: 30, width: 90 },
    ]),
    into: (track, item) => ({ ...track, patches: [item] }),
    out: (track) => track.patches[0],
    ignore: /^id$/,
  },
  {
    name: "pickup",
    fields: RACING_PICKUP_FIELDS,
    variants: placements.flatMap((at) => [
      { id: "k", kind: "upgrade", ...at, amount: 0.1, stat: "grip", respawn: 0, label: "G" },
      { id: "k", kind: "missile", ...at, amount: 2, stat: "power", respawn: 8, label: "" },
    ]),
    into: (track, item) => ({ ...track, pickups: [item] }),
    out: (track) => track.pickups[0],
    ignore: /^id$/,
  },
  {
    name: "prop",
    fields: RACING_PROP_FIELDS,
    variants: placements.map((at) => ({ id: "c", kind: "cone", ...at, radius: 8, mass: 0.2, tall: 12, bounce: 0.4, drag: 2.5, sprite: "" })),
    into: (track, item) => ({ ...track, props: [item] }),
    out: (track) => track.props[0],
    ignore: /^id$/,
  },
  {
    name: "decor",
    fields: RACING_DECOR_FIELDS,
    variants: placements.flatMap((at) => [
      { id: "d", kind: "tree", ...at, shape: "circle", angle: 0, layer: "over", color: "#2f6b2f", sprite: "", tall: 30, radius: 25 },
      { id: "d", kind: "stand", ...at, shape: "rect", angle: 0, layer: "under", color: "#999999", sprite: "", tall: 0, length: 200, width: 40 },
    ]),
    into: (track, item) => ({ ...track, decor: [item] }),
    out: (track) => track.decor[0],
    ignore: /^id$/,
  },
  {
    name: "feel",
    fields: RACING_FEEL_FIELDS,
    variants: [stadium.feel, table.feel],
    into: (track, item) => ({ ...track, feel: item }),
    out: (track) => track.feel,
    ignore: /^$/,
  },
  {
    name: "car",
    fields: RACING_CAR_FIELDS,
    variants: [stadium.car, table.car],
    into: (track, item) => ({ ...track, car: item }),
    out: (track) => track.car,
    ignore: /^$/,
  },
  {
    name: "driver",
    fields: RACING_DRIVER_FIELDS,
    variants: [stadium.field[0]],
    into: (track, item) => ({ ...track, field: [item, ...track.field.slice(1)] }),
    out: (track) => track.field[0],
    // A driver's car is a car, edited with the car's rows.
    ignore: /^car(\.|$)/,
  },
  {
    name: "rules",
    fields: RACING_RULE_FIELDS,
    variants: [stadium.rules, { ...table.rules, mode: "elimination" }],
    into: (track, item) => ({ ...track, rules: item }),
    out: (track) => track.rules,
    ignore: /^$/,
  },
  {
    name: "look",
    fields: RACING_LOOK_FIELDS,
    variants: [stadium.look, table.look],
    into: (track, item) => ({ ...track, look: item }),
    out: (track) => track.look,
    ignore: /^$/,
  },
];

/**
 * Where a value a panel can produce is changed by the normalizer on purpose:
 * a capsule's length is at least its width, and its wheelbase at most its
 * length. The rows say so in their help; the test holds the rule instead.
 */
const LINKED = {
  car: {
    length: (car) => Math.max(car.width, car.length),
    wheelbase: (car) => Math.min(car.length, car.wheelbase),
  },
};

/** The values worth writing through a save for one row. */
function trials(field, variant) {
  switch (field.type) {
    case "enum":
      return [...field.options];
    case "boolean":
      return [true, false];
    case "color":
      return ["#123456", "#abcdef"];
    case "text":
      return ["X".repeat(field.maxLength ?? 80), "Short"];
    case "reference":
      return field.refKind === "node" ? [stadium.route.nodes[5].id, variant.node] : ["S".repeat(field.maxLength ?? 80)];
    default:
      return [field.min, field.max, (field.min + field.max) / 2];
  }
}

test("every value a track keeps has a row in its table", () => {
  for (const { name, fields, variants, ignore } of TABLES) {
    const paths = new Set(fields.all.map((field) => field.path));
    for (const variant of variants) {
      for (const leaf of leaves(variant)) {
        if (ignore.test(leaf)) continue;
        assert.ok(paths.has(leaf), `${name}: "${leaf}" has no row`);
      }
      for (const group of fields.visible(variant)) {
        for (const field of group.fields) {
          assert.notEqual(readPath(variant, field.path), undefined, `${name}: the row "${field.key}" shows a value that is not there`);
        }
      }
    }
  }
});

test("every value a row can produce survives a save", () => {
  let checked = 0;
  for (const { name, fields, variants, into, out } of TABLES) {
    for (const variant of variants) {
      for (const group of fields.visible(variant)) {
        for (const field of group.fields) {
          for (const raw of trials(field, variant)) {
            const value = fields.coerce(field.key, raw);
            const edited = writePath(clone(variant), field.path, value);
            const saved = out(normalizeRacingTrack(clone(into(stadium, edited))));
            const linked = LINKED[name]?.[field.key];
            const expected = linked ? linked(edited) : value;
            assert.deepEqual(readPath(saved, field.path), expected,
              `${name}.${field.path}: the panel wrote ${JSON.stringify(value)} and a save kept ${JSON.stringify(readPath(saved, field.path))}`);
            checked += 1;
          }
        }
      }
    }
  }
  assert.ok(checked > 500, `${checked} values written through a save`);
});

test("the ranged tables read the contract's own numbers", () => {
  for (const [key, [min, max]] of Object.entries(RACING_FEEL_RANGES)) {
    const row = RACING_FEEL_FIELDS.field(key);
    assert.deepEqual([row.min, row.max], [min, max], `feel.${key}`);
    assert.equal(row.type === "integer", RACING_FEEL_INTEGERS.includes(key), `feel.${key} is a whole number exactly when the contract says`);
  }
  for (const [key, [min, max]] of Object.entries(RACING_RULE_RANGES)) {
    const row = RACING_RULE_FIELDS.field(key);
    assert.deepEqual([row.min, row.max], [min, max], `rules.${key}`);
    assert.equal(row.type === "integer", !RACING_RULE_DECIMALS.includes(key), `rules.${key}`);
  }
  assert.ok(Object.isFrozen(RACING_FEEL_RANGES) && Object.isFrozen(RACING_FEEL_RANGES.gravity), "and nobody can change them from outside");
});

test("rows only one kind of thing reads are shown only for it", () => {
  const upgrade = RACING_PICKUP_FIELDS.visible({ kind: "upgrade", at: 0.2, offset: 0 }).flatMap((group) => group.fields.map((field) => field.key));
  const missile = RACING_PICKUP_FIELDS.visible({ kind: "missile", at: 0.2, offset: 0 }).flatMap((group) => group.fields.map((field) => field.key));
  assert.ok(upgrade.includes("stat") && !missile.includes("stat"));
  assert.ok(upgrade.includes("at") && !upgrade.includes("node") && !upgrade.includes("x"), "placement by the way it was placed");
  const race = RACING_RULE_FIELDS.visible(stadium.rules).map((group) => group.title);
  assert.ok(!race.includes("Elimination"));
  assert.ok(RACING_RULE_FIELDS.visible({ ...stadium.rules, mode: "elimination" }).some((group) => group.title === "Elimination"));
});
