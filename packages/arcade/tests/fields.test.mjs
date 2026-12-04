// The schema behind a property panel.
//
// Held to the two real samples it was promoted from: SFX_FIELDS, which lives in
// this package, and the shape of Pinball's TUNING_FIELDS, which does not. The
// tests that matter are the coercion ones -- an inspector reading
// `event.target.value` is holding a string, and every hand-written control in
// both games converts it separately.

import test from "node:test";
import assert from "node:assert/strict";
import { defineFields, readPath, writePath } from "../core/fields.js";
import { SFX_FIELDS, SFX_RANGES, createDefaultSfx } from "../sfx/synth.js";

const schema = defineFields(
  [
    {
      title: "Basics",
      fields: [
        { key: "power", label: "Power", type: "range", min: 0, max: 10, step: 0.5, decimals: 1, unit: " kW" },
        { key: "count", label: "Count", type: "integer", min: 1, max: 8 },
        { key: "mode", label: "Mode", type: "enum", options: ["fast", "slow"] },
        { key: "on", label: "Enabled", type: "boolean" },
        { key: "tint", label: "Tint", type: "color", fallback: "#112233" },
        { key: "name", label: "Name", type: "text", maxLength: 6 },
      ],
    },
    {
      title: "Nested",
      fields: [
        { key: "damage", path: "weapon.damage", label: "Damage", type: "range", min: 0, max: 100, step: 1 },
      ],
    },
  ],
);

const doc = () => ({
  power: 5,
  count: 3,
  mode: "fast",
  on: true,
  tint: "#ff00ff",
  name: "abc",
  weapon: { damage: 40 },
});

test("a path reads and writes through nesting", () => {
  const d = doc();
  assert.equal(readPath(d, "weapon.damage"), 40);
  writePath(d, "weapon.damage", 55);
  assert.equal(d.weapon.damage, 55);
});

test("writing a path creates the objects it needs", () => {
  const d = {};
  writePath(d, "a.b.c", 1);
  assert.deepEqual(d, { a: { b: { c: 1 } } });
});

test("reading through a missing branch is undefined, not a throw", () => {
  assert.equal(readPath({}, "a.b.c"), undefined);
  assert.equal(readPath(null, "a"), undefined);
});

test("a range coerces a string, clamps, and snaps to the step", () => {
  // The whole reason to have a schema. An inspector reads event.target.value,
  // which is a string, and every hand-written control converts it separately.
  assert.equal(schema.coerce("power", "7.5"), 7.5);
  assert.equal(schema.coerce("power", 99), 10, "clamped to max");
  assert.equal(schema.coerce("power", -99), 0, "clamped to min");
  assert.equal(schema.coerce("power", 7.3), 7.5, "snapped to the 0.5 step");
});

test("snapping is not cosmetic", () => {
  // A value the slider cannot return to means the document silently changes on
  // a click that moved nothing: the control rounds, writes the rounded value,
  // and the edit is attributed to a gesture that did not make it.
  const stored = schema.coerce("power", 7.3);
  assert.equal(schema.coerce("power", stored), stored, "a stored value must be stable");
});

test("garbage falls back rather than poisoning the document", () => {
  assert.equal(schema.coerce("power", "banana"), 0);
  assert.equal(schema.coerce("count", "banana"), 1);
  assert.equal(schema.coerce("mode", "sideways"), "fast");
  assert.equal(schema.coerce("tint", "not a colour"), "#112233");
});

test("an integer field is an integer", () => {
  assert.equal(schema.coerce("count", 3.7), 4);
  assert.equal(schema.coerce("count", "5"), 5);
  assert.equal(Number.isInteger(schema.coerce("count", 2.2)), true);
});

test("text is capped at its length", () => {
  assert.equal(schema.coerce("name", "abcdefghij"), "abcdef");
});

test("apply coerces on the way in", () => {
  const d = doc();
  schema.apply(d, "power", "99");
  assert.equal(d.power, 10);
  schema.apply(d, "damage", "12.7");
  assert.equal(d.weapon.damage, 13, "and writes through the path");
});

test("format shows the decimals and the unit, verbatim", () => {
  // The unit is appended exactly as written: the leading space in " kW"
  // belongs to the unit, and three of twenty-five sfx fields disagreed about
  // exactly this before anybody compared the two copies.
  const d = doc();
  assert.equal(schema.format(d, "power"), "5.0 kW");
  assert.equal(schema.format(d, "on"), "on");
});

test("a conditional field is hidden without being removed", () => {
  const conditional = defineFields([
    {
      title: "Tone",
      fields: [
        { key: "wave", label: "Wave", type: "enum", options: ["square", "noise"] },
        { key: "duty", label: "Duty", type: "range", min: 0, max: 1, when: (d) => d.wave === "square" },
      ],
    },
  ]);
  assert.equal(conditional.applies("duty", { wave: "square" }), true);
  assert.equal(conditional.applies("duty", { wave: "noise" }), false);
  assert.equal(conditional.field("duty").label, "Duty", "hidden is not gone");

  const visible = conditional.visible({ wave: "noise" });
  assert.deepEqual(visible[0].fields.map((f) => f.key), ["wave"]);
});

test("a group can disappear entirely", () => {
  const conditional = defineFields([
    { title: "Always", fields: [{ key: "a", label: "A", min: 0, max: 1 }] },
    { title: "Sometimes", when: (d) => d.advanced, fields: [{ key: "b", label: "B", min: 0, max: 1 }] },
  ]);
  assert.deepEqual(conditional.visible({}).map((g) => g.title), ["Always"]);
  assert.deepEqual(conditional.visible({ advanced: true }).map((g) => g.title), ["Always", "Sometimes"]);
});

test("ranges can come from a table the document already clamps against", () => {
  // The reason this option exists rather than requiring min/max inline:
  // SFX_RANGES is the synth's own table, it is what normalizeSfx clamps
  // against, and copying those numbers into the presentation schema is exactly
  // how the two designers drifted in the first place.
  const sfx = defineFields(SFX_FIELDS, { ranges: SFX_RANGES });
  const frequency = sfx.field("frequency");
  assert.equal(frequency.min, SFX_RANGES.frequency[0]);
  assert.equal(frequency.max, SFX_RANGES.frequency[1]);
  assert.equal(frequency.unit, "Hz", "and the presentation still comes from the field");
});

test("the real sfx schema round-trips a real document", () => {
  const sfx = defineFields(SFX_FIELDS, { ranges: SFX_RANGES });
  const sound = createDefaultSfx("Coin");
  for (const field of sfx.all) {
    if (field.type !== "range" && field.type !== "integer") continue;
    const before = sfx.read(sound, field.key);
    assert.equal(typeof before, "number", `${field.key} should be a number`);
    // Coercing a value the document already holds must not move it. If this
    // fails, a panel would rewrite the document just by being opened.
    assert.equal(sfx.coerce(field.key, before), before, `${field.key} moved on a no-op coerce`);
  }
});

test("every sfx field has a range to clamp against", () => {
  // The coverage check, and the one that would catch a field added to the
  // presentation table and not to the synth's -- which would silently clamp to
  // 0..1 whatever the control claimed.
  const sfx = defineFields(SFX_FIELDS, { ranges: SFX_RANGES });
  for (const field of sfx.all) {
    if (field.type !== "range" && field.type !== "integer") continue;
    assert.equal(typeof field.min, "number", `${field.key} has no min`);
    assert.equal(typeof field.max, "number", `${field.key} has no max`);
  }
});

test("an unknown key is answered, not thrown at", () => {
  assert.equal(schema.field("nope"), undefined);
  assert.equal(schema.coerce("nope", 5), 5);
  assert.equal(schema.format(doc(), "nope"), "");
  assert.equal(schema.applies("nope", {}), false);
});

// -- F5: the two rows the actor inspector needed --

test("vector2 coerces both components into the shared range", () => {
  const schema = defineFields([{
    title: "Placement",
    fields: [{ key: "spawn", type: "vector2", min: 0, max: 320, fallback: { x: 16, y: 16 } }],
  }]);
  assert.deepEqual(schema.coerce("spawn", { x: 40, y: 900 }), { x: 40, y: 320 });
  assert.deepEqual(schema.coerce("spawn", "garbage"), { x: 16, y: 16 });
  // Number(null) is 0 -- a real number, so it clamps rather than falls back.
  assert.deepEqual(schema.coerce("spawn", { x: "35", y: null }), { x: 35, y: 0 });
  const document = { spawn: { x: 1, y: 2 } };
  assert.equal(schema.format(document, "spawn"), "1, 2");
});

test("reference clamps the id and carries its kind for the renderer", () => {
  const schema = defineFields([{
    title: "Actor",
    fields: [{ key: "defId", type: "reference", refKind: "actor", fallback: "walker" }],
  }]);
  assert.equal(schema.field("defId").refKind, "actor");
  assert.equal(schema.coerce("defId", "shell-walker"), "shell-walker");
  assert.equal(schema.coerce("defId", 42), "walker");
  // The schema keeps an id whether or not its target exists -- resolution is
  // the renderer's job, and a definition deleted mid-edit must not take every
  // row that referenced it down with it.
  assert.equal(schema.coerce("defId", "no-such-def"), "no-such-def");
});
