/**
 * The Project Builder catalog is executable product data, not documentation.
 *
 * These tests hold the boundaries that would otherwise fail in generated
 * projects: identity comes from real manifests, GameBase packages share one
 * version, test-only packages keep their role, evidence exists, and feature
 * prerequisites form a graph the resolver can actually walk.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  PROJECT_ROOT,
  loadCatalog,
  renderCatalogReport,
  validateCatalog,
} from "../scripts/project-builder/catalog.mjs";

const catalog = await loadCatalog();
const feature = (id) => catalog.features.find((item) => item.id === id);

test("loads package identity and version from the repository manifests", () => {
  assert.equal(catalog.packages.length, 5);
  assert.deepEqual(
    catalog.packages.map((pkg) => pkg.id),
    [
      "npm:@ccllc/arcade",
      "npm:@ccllc/coop",
      "npm:@ccllc/coop-testkit",
      "npm:@ccllc/studio",
      "nuget:CCLLC.Coop.Relay",
    ],
  );
  assert.equal(new Set(catalog.packages.map((pkg) => pkg.version)).size, 1);
  assert.equal(catalog.packages.find((pkg) => pkg.ecosystem === "nuget").targetFramework, "net10.0");
});

test("every selectable feature has one recipe and one demo owner", () => {
  assert.equal(catalog.features.length, 38);
  assert.equal(new Set(catalog.features.map((item) => item.recipe.id)).size, catalog.features.length);
  assert.equal(new Set(catalog.features.map((item) => item.demo.id)).size, catalog.features.length);
  assert.ok(catalog.features.every((item) => item.recipe.status === "available"));
  assert.ok(catalog.features.every((item) => item.demo.status === "generated"));
  assert.ok(catalog.features.every((item) => item.supportedShells.length > 0));
});

test("Studio choices disclose their real host requirements", () => {
  const selected = feature("studio.sfx");
  assert.ok(selected.requires.includes("shell:bundler"));
  assert.ok(selected.requires.includes("ui:react>=19"));
  assert.ok(selected.requires.includes("feature:arcade.sfx"));
  assert.ok(selected.incompatibleWith.includes("shell:plain-esm"));
  assert.deepEqual(selected.supportedShells, ["vite-ts"]);
  assert.ok(selected.caveats.includes("studio.styles"));
  assert.deepEqual(
    selected.packages.map((pkg) => pkg.id),
    ["npm:@ccllc/studio", "npm:@ccllc/arcade"],
  );
});

test("co-op selects the client, relay, and testkit in distinct roles", () => {
  assert.deepEqual(feature("coop.session").packages, [
    { id: "npm:@ccllc/coop", role: "runtime" },
    { id: "nuget:CCLLC.Coop.Relay", role: "server" },
    { id: "npm:@ccllc/coop-testkit", role: "development" },
  ]);
  assert.ok(feature("coop.session").requires.includes("feature:coop.determinism"));
  assert.ok(feature("coop.session").requires.includes("tool:dotnet>=10"));
  assert.deepEqual(feature("coop.session").supportedShells, ["vite-ts"]);

  const uses = catalog.features
    .flatMap((item) => item.packages)
    .filter((pkg) => pkg.id === "npm:@ccllc/coop-testkit");
  assert.ok(uses.length > 0);
  assert.ok(uses.every((pkg) => pkg.role === "development"));
});

test("the report is generated from the validated catalog", () => {
  const report = renderCatalogReport(catalog);
  assert.match(report, /5 packages · 38 selectable features/);
  // The version comes from the manifests, so the expectation does too — a
  // literal here broke the first time the post-release bump ran.
  const version = catalog.packages[0].version.replaceAll(".", "\\.");
  assert.match(report, new RegExp("@ccllc/studio " + version));
  assert.match(report, /peers: @ccllc\/arcade \*, react >=19/);
  assert.match(report, /studio\.sfx — Sound-effect designer/);
  assert.match(report, /requires React 19 or newer and a bundler/);
  assert.match(report, /nuget:CCLLC\.Coop\.Relay \[server\]/);
});

test("background music raises the arcade dependency floor to its first shipping version", () => {
  const selected = feature("arcade.music");
  assert.deepEqual(selected.packages, [{ id: "npm:@ccllc/arcade", role: "runtime", minVersion: "2.0.3" }]);
  assert.ok(selected.requires.includes("feature:arcade.foundation"));
  assert.deepEqual(selected.supportedShells, ["vite-ts", "plain-esm"]);
  for (const id of ["audio.user-gesture", "music.assets", "music.contract"]) {
    assert.ok(selected.caveats.includes(id), id + " must travel with the music feature");
  }
});

test("designed music raises the arcade floor, and its designer raises the studio floor with it", () => {
  const engine = feature("arcade.song");
  assert.deepEqual(engine.packages, [{ id: "npm:@ccllc/arcade", role: "runtime", minVersion: "2.0.58" }]);
  assert.ok(engine.supportedShells.includes("plain-esm"), "the engine is plain modules");
  assert.ok(engine.caveats.includes("song.contract"));
  const designer = feature("studio.music");
  assert.deepEqual(designer.packages, [
    { id: "npm:@ccllc/studio", role: "runtime", minVersion: "2.0.58" },
    { id: "npm:@ccllc/arcade", role: "runtime", minVersion: "2.0.58" },
  ]);
  assert.ok(designer.requires.includes("feature:arcade.song"));
  assert.deepEqual(designer.supportedShells, ["vite-ts"]);
  for (const id of ["song.contract", "midi.browser", "audio.user-gesture"]) {
    assert.ok(designer.caveats.includes(id), id);
    assert.ok(catalog.caveats.some((item) => item.id === id), id + " is defined");
  }
});

test("the MIDI file player is plain modules, needs no designer, and says what it cannot sound like", () => {
  const player = feature("arcade.midi");
  assert.deepEqual(player.packages, [{ id: "npm:@ccllc/arcade", role: "runtime", minVersion: "2.0.58" }]);
  assert.deepEqual(player.supportedShells, ["vite-ts", "plain-esm"]);
  assert.deepEqual(player.requires, ["feature:arcade.foundation"], "neither the song feature nor the designer");
  assert.ok(player.caveats.includes("midi.tones"));
  assert.ok(catalog.caveats.some((item) => item.id === "midi.tones"));
});

test("rigid-body physics raises the arcade dependency floor to its first shipping version", () => {
  const selected = feature("arcade.physics");
  assert.deepEqual(selected.packages, [{ id: "npm:@ccllc/arcade", role: "runtime", minVersion: "2.0.4" }]);
  assert.ok(selected.requires.includes("feature:arcade.foundation"));
  assert.deepEqual(selected.supportedShells, ["vite-ts", "plain-esm"]);
  for (const id of ["physics.headless", "physics.contract"]) {
    assert.ok(selected.caveats.includes(id), id + " must travel with the physics feature");
  }
});

test("pixel presentation raises the arcade dependency floor to the newest contract its demo uses", () => {
  const selected = feature("arcade.render");
  assert.deepEqual(selected.packages, [{ id: "npm:@ccllc/arcade", role: "runtime", minVersion: "2.0.18" }]);
  assert.equal(selected.demo.id, "pixel-presentation");
  assert.ok(selected.demo.sources.includes("packages/arcade/render/presenter.js"));
});

test("validation rejects a version floor the repository cannot honour", async () => {
  const broken = structuredClone(catalog);
  featureFrom(broken, "arcade.music").packages[0].minVersion = "99.0.0";
  const errors = await validateCatalog(broken, { checkEvidence: false });
  assert.ok(errors.some((error) => error.includes("newer than the repository's")));

  const malformed = structuredClone(catalog);
  featureFrom(malformed, "arcade.music").packages[0].minVersion = "two point oh";
  const malformedErrors = await validateCatalog(malformed, { checkEvidence: false });
  assert.ok(malformedErrors.some((error) => error.includes("malformed minVersion")));
});

test("validation rejects an unknown package reference", async () => {
  const broken = structuredClone(catalog);
  broken.features[0].packages[0].id = "npm:@ccllc/not-real";
  const errors = await validateCatalog(broken, { checkEvidence: false });
  assert.ok(errors.some((error) => error.includes("unknown package npm:@ccllc/not-real")));
});

test("validation rejects dependency cycles", async () => {
  const broken = structuredClone(catalog);
  featureFrom(broken, "arcade.foundation").requires.push("feature:arcade.input");
  const errors = await validateCatalog(broken, { checkEvidence: false });
  assert.ok(errors.some((error) => error.includes("Feature dependency cycle")));
});

test("validation checks evidence and demo source paths", async () => {
  const broken = structuredClone(catalog);
  broken.caveats[0].evidence = ["docs/not-a-real-document.md"];
  const errors = await validateCatalog(broken);
  assert.ok(errors.some((error) => error.includes("Missing evidence docs/not-a-real-document.md")));
});

test("the checked-in catalog validates without exceptions", async () => {
  assert.deepEqual(await validateCatalog(catalog), []);
});

function featureFrom(source, id) {
  const found = source.features.find((item) => item.id === id);
  assert.ok(found, "missing test fixture feature " + id);
  return found;
}

test("every package can come from the feed or be linked from the clone", () => {
  assert.deepEqual(catalog.packageOrigins.map((origin) => origin.id), ["feed", "clone"]);
  for (const pkg of catalog.packages) {
    assert.ok(pkg.caveats.includes("feed.private"), pkg.id + " should say what the feed asks of a machine");
    assert.ok(pkg.caveats.includes("packages.clone"), pkg.id + " should say what a link asks of a clone");
    assert.match(pkg.directory, /^packages\/[a-z-]+$/);
  }

  // Which packages a link has to find built is read from the manifests, so a
  // package that gains a compile step is refused unbuilt without being told.
  const compiled = catalog.packages.filter((pkg) => pkg.build).map((pkg) => pkg.name);
  assert.deepEqual(compiled, ["@ccllc/coop", "@ccllc/coop-testkit", "@ccllc/studio"]);
  for (const pkg of catalog.packages.filter((item) => item.build)) {
    assert.ok(pkg.caveats.includes("packages.clone-build"), pkg.id + " is compiled and should say so");
    assert.ok(pkg.entryFiles.every((file) => file.startsWith("dist/") || !/\.(js|d\.ts)$/.test(file)), pkg.id + " should promise only compiled code");
  }
  const arcade = catalog.packages.find((pkg) => pkg.name === "@ccllc/arcade");
  assert.equal(arcade.build, null);
  assert.ok(arcade.entryFiles.includes("index.js"));
});

test("the relay's linked source list names every source file it has", async () => {
  // A linked host compiles these by name. A second .cs file added to the
  // relay and left off the list would be missing from every linked game, and
  // only there: the package and this repository's own build would have it.
  const relay = catalog.packages.find((pkg) => pkg.ecosystem === "nuget");
  const onDisk = (await readdir(resolve(PROJECT_ROOT, relay.directory)))
    .filter((name) => name.endsWith(".cs"))
    .sort();
  assert.deepEqual([...relay.sourceFiles].sort(), onDisk);
});

test("validation rejects a caveat conditional on an origin that does not exist", async () => {
  const broken = structuredClone(catalog);
  broken.caveats[0].when = { packagesFrom: "carrier-pigeon" };
  const errors = await validateCatalog(broken, { checkEvidence: false });
  assert.ok(errors.some((error) => /unknown package origin carrier-pigeon/.test(error)));
});
