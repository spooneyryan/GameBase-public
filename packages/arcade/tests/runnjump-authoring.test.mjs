import test from "node:test";
import assert from "node:assert/strict";
import { RUNNJUMP_VERSION, normalizeAppearance, normalizeComponent, normalizeGame, defaultActors } from "../runnjump/contract.js";
import { defineGameFormat } from "../runnjump/document.js";
import { createStage } from "../runnjump/world.js";

test("version 1 documents migrate and version 2 preserves appearance and templates", () => {
  const format = defineGameFormat();
  const old = format.parse({ version: 1, name: "Old" });
  assert.equal(old.version, RUNNJUMP_VERSION); assert.equal(old.components, undefined);
  const game = normalizeGame({ ...old, components: [{ id: "pair", name: "Pair", kind: "actors", definitions: defaultActors().slice(0, 1), placements: [{ defId: defaultActors()[0].id, x: 12, y: 24, appearance: { rotation: 30, scaleX: 2 } }] }] });
  game.levels[0].actors = [{ id: "placed", defId: "walker", x: 20, y: 30, dir: 1, componentId: "pair", appearance: normalizeAppearance({ rotation: 45, opacity: 0.5 }) }];
  assert.deepEqual(normalizeGame(format.parse(format.serialize(game))), game);
  const stage = createStage(game); const snap = stage.snapshot(); stage.restore(snap);
  assert.equal(stage.level.actors[0].appearance.rotation, 45);
  assert.equal(stage.state.actors[0].w, stage.defOf("walker").hitbox.w);
});

test("appearance rejects non-finite values and component templates reject broken members", () => {
  const a = normalizeAppearance({ scaleX: Infinity, scaleY: -8, glow: 900, opacity: -1, rotation: NaN });
  assert.equal(a.scaleX, 1); assert.equal(a.scaleY, 0.1); assert.equal(a.glow, 32); assert.equal(a.opacity, 0); assert.equal(a.rotation, 0);
  assert.equal(normalizeAppearance().glow, 0);
  assert.equal(normalizeComponent({ placements: [{ defId: "missing" }] }).placements.length, 0);
  const equipment = normalizeComponent({ kind: "satellite", hero: { satellite: { enabled: true, damage: 8 } } });
  assert.equal(equipment.hero.satellite.damage, 8);
  assert.deepEqual(normalizeComponent(equipment), equipment);
});


test("malformed and duplicate templates normalize without broken or ambiguous references", () => {
  assert.deepEqual(normalizeAppearance(null), normalizeAppearance());
  assert.deepEqual(normalizeComponent(null), normalizeComponent());
  const walker = defaultActors().find((def) => def.id === "walker");
  const template = normalizeComponent({ id: "same", definitions: [null, walker, { ...walker, name: "Latest" }], placements: [{ defId: "walker" }] });
  assert.equal(template.definitions.length, 1); assert.equal(template.definitions[0].name, "Latest");
  assert.equal(normalizeGame({ components: [template, template] }).components.length, 1);
});
