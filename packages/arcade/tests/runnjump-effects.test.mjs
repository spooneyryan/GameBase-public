import test from "node:test";
import assert from "node:assert/strict";
import { RUNNJUMP_VERSION, normalizeGame, normalizeRunNJumpExplosion, defineGameFormat, createStage, neutralInput } from "../runnjump/index.js";
import { triggerReaction } from "../runnjump/reactions.js";
import { createDefaultSfx } from "../sfx/index.js";
import { createBurstPreset } from "../burst/index.js";

test("v3 effects migrate older documents and survive independent template round trips", () => {
  const format = defineGameFormat();
  for (const version of [1, 2]) { const old = format.parse({ version }); assert.equal(old.version, RUNNJUMP_VERSION); assert.equal(old.sounds, undefined); }
  const game = normalizeGame({ sounds: [{ id: "laser", sound: createDefaultSfx("Laser") }], explosions: [{ id: "blast", burst: createBurstPreset(), tint: 0.6, pixelGrid: 3 }], effectDefaults: { deathExplosionId: "blast" }, player: { effects: { fireSoundId: "laser", deathExplosionId: "" } }, actors: [{ id: "custom", effects: { deathSoundId: "laser", deathExplosionId: "blast" } }] });
  assert.deepEqual(normalizeGame(format.parse(format.serialize(game))), game);
  assert.equal(game.player.effects.deathExplosionId, "");
  assert.equal(normalizeRunNJumpExplosion({ pixelGrid: 999, tint: NaN }).pixelGrid, 8);
  assert.equal(normalizeRunNJumpExplosion(null).tint, 0);
});

test("two simultaneous enemy volleys keep independent sources and one event per volley", () => {
  const game = normalizeGame({ actors: [{ id: "turret-a", gravity: false, behaviors: [], weapon: { patternId: "pattern-pendulum" } }, { id: "turret-b", gravity: false, behaviors: [], weapon: { patternId: "pattern-pendulum" } }] });
  game.levels[0].actors = [{ id: "one", defId: "turret-a", x: 40, y: 40, dir: 1 }, { id: "two", defId: "turret-b", x: 80, y: 40, dir: 1 }];
  const stage = createStage(game); let volleys = [];
  for (let i = 0; i < 30 && !volleys.length; i++) { stage.step(1 / 60, [neutralInput()]); volleys = stage.drainEvents().filter((event) => event.type === "pattern-fire"); }
  assert.equal(volleys.length, 2); assert.deepEqual(volleys.map((event) => event.source.defId), ["turret-a", "turret-b"]);
  assert.ok(volleys.every((event) => event.count > 0 && event.tick > 0));
  const [a, b] = stage.state.actors;
  for (const actor of [a, b]) triggerReaction(stage, actor, "crushed");
  a.defId = "walker"; stage.state.actors = [];
  assert.deepEqual(stage.drainEvents().map((event) => event.source.defId), ["turret-a", "turret-b"]);
});
