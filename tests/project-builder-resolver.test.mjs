/**
 * Selection resolution is the builder's central promise: choosing a feature
 * must always produce the same prerequisites, packages, caveats, and demos.
 * The resolver is pure so these cases need neither a browser nor a filesystem.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { loadCatalog } from "../scripts/project-builder/catalog.mjs";
import {
  SelectionError,
  renderSelectionReport,
  resolveSelection,
} from "../scripts/project-builder/resolver.mjs";

const catalog = await loadCatalog();

test("a Studio SFX choice adds its runtime, React, and prerequisites", () => {
  const result = resolveSelection(catalog, {
    shellId: "vite-ts",
    featureIds: ["studio.sfx"],
  });

  assert.equal(result.canGenerate, true);
  assert.deepEqual(result.requestedFeatures.map((item) => item.id), ["studio.sfx"]);
  assert.deepEqual(
    result.features.map((item) => item.id),
    ["arcade.foundation", "arcade.sfx", "studio.sfx"],
  );
  assert.deepEqual(
    result.packages.map((item) => item.id),
    ["npm:@ccllc/arcade", "npm:@ccllc/studio"],
  );
  assert.deepEqual(
    result.externalDependencies.map((item) => item.name),
    ["react", "react-dom"],
  );
  assert.deepEqual(result.demos, [{
    featureId: "studio.sfx",
    id: "sfx-designer",
    status: "generated",
    sources: ["site/demo/sfx-demo.jsx", "site/sfx.html"],
  }]);
  assert.ok(result.caveats.some((item) => item.id === "studio.react-bundler"));
  assert.ok(!result.caveats.some((item) => item.id === "arcade.no-bundler"));
});

test("a package floor travels from the feature to the resolved package once", () => {
  const withMusic = resolveSelection(catalog, { featureIds: ["arcade.music", "arcade.input"] });
  const arcade = withMusic.packages.find((item) => item.id === "npm:@ccllc/arcade");
  assert.equal(arcade.minVersion, "2.0.3");
  assert.ok(withMusic.caveats.some((item) => item.id === "music.contract"));

  const withoutMusic = resolveSelection(catalog, { featureIds: ["arcade.input"] });
  const plain = withoutMusic.packages.find((item) => item.id === "npm:@ccllc/arcade");
  assert.equal(plain.minVersion, undefined, "only the feature that needs the floor may raise it");

  // Two floors on the same package: the higher demand wins.
  const both = resolveSelection(catalog, { featureIds: ["arcade.music", "arcade.physics"] });
  const highest = both.packages.find((item) => item.id === "npm:@ccllc/arcade");
  assert.equal(highest.minVersion, "2.0.4");
});

test("the selected modules choose the least-complex compatible build", () => {
  const runtime = resolveSelection(catalog, { featureIds: ["arcade.input", "genre.runnjump"] });
  assert.equal(runtime.shell.id, "plain-esm");
  assert.equal(runtime.shell.automatic, true);
  assert.match(runtime.shell.reason, /no bundler is necessary/i);

  const studio = resolveSelection(catalog, { featureIds: ["studio.sfx"] });
  assert.equal(studio.shell.id, "vite-ts");
  assert.equal(studio.canGenerate, true);
  assert.match(studio.shell.reason, /Vite was added automatically/);
});

test("co-op assigns runtime, development, and server packages once", () => {
  const result = resolveSelection(catalog, {
    featureIds: ["coop.session"],
  });

  assert.equal(result.canGenerate, true);
  assert.deepEqual(
    result.features.map((item) => item.id),
    ["coop.determinism", "coop.session"],
  );
  assert.deepEqual(
    result.packages.map((item) => [item.id, item.role]),
    [
      ["npm:@ccllc/coop", "runtime"],
      ["npm:@ccllc/coop-testkit", "development"],
      ["nuget:CCLLC.Coop.Relay", "server"],
    ],
  );
  assert.ok(result.requirements.some((item) => item.id === "tool:dotnet>=10"));
  assert.ok(result.caveats.some((item) => item.id === "coop.version-family"));
  assert.deepEqual(result.demos.map((item) => item.id), ["coop"]);
});

test("selection order does not affect the resolved plan", () => {
  const first = resolveSelection(catalog, {
    featureIds: ["arcade.skins", "genre.runnjump"],
  });
  const second = resolveSelection(catalog, {
    featureIds: ["genre.runnjump", "arcade.skins"],
  });
  assert.deepEqual(first, second);
});

test("plain ESM keeps its conditional caveat and blocks unsupported features", () => {
  const arcade = resolveSelection(catalog, {
    shellId: "plain-esm",
    featureIds: ["arcade.skins"],
  });
  assert.equal(arcade.canGenerate, true);
  assert.ok(arcade.caveats.some((item) => item.id === "arcade.no-bundler"));

  const studio = resolveSelection(catalog, {
    shellId: "plain-esm",
    featureIds: ["studio.sfx"],
  });
  assert.equal(studio.canGenerate, false);
  assert.ok(studio.conflicts.some((item) => item.id === "unsupported-shell:studio.sfx"));
});

test("only direct choices receive demo pages", () => {
  const result = resolveSelection(catalog, {
    featureIds: ["genre.runnjump"],
  });
  assert.deepEqual(result.demos.map((item) => item.id), ["runnjump"]);
  assert.ok(result.automaticFeatures.some((item) => item.id === "arcade.input"));
  assert.ok(result.automaticFeatures.some((item) => item.id === "arcade.render"));
});

test("the selection report exposes automatic additions and caveats", () => {
  const report = renderSelectionReport(resolveSelection(catalog, {
    featureIds: ["studio.sfx"],
  }));
  assert.match(report, /Can generate: yes/);
  assert.match(report, /Build: TypeScript \+ Vite \(vite-ts\) — automatic/);
  assert.match(report, /arcade\.sfx — required by studio\.sfx/);
  assert.match(report, /react >=19 \[runtime\]/);
  assert.match(report, /demos\/sfx-designer — studio\.sfx/);
});

test("unknown choices fail before a plan is produced", () => {
  assert.throws(
    () => resolveSelection(catalog, { featureIds: ["not.real"] }),
    (error) => error instanceof SelectionError && /Unknown feature not\.real/.test(error.message),
  );
  assert.throws(
    () => resolveSelection(catalog, { shellId: "not-real", featureIds: [] }),
    (error) => error instanceof SelectionError && /Unknown project shell not-real/.test(error.message),
  );
});

test("taking packages from the clone swaps the feed's caveat for the link's", () => {
  const feed = resolveSelection(catalog, { featureIds: ["coop.session"] });
  assert.equal(feed.packagesFrom.id, "feed", "the feed stays the default for anything that does not ask");
  assert.ok(feed.caveats.some((item) => item.id === "feed.private"));
  assert.ok(!feed.caveats.some((item) => item.id.startsWith("packages.clone")));

  const clone = resolveSelection(catalog, { featureIds: ["coop.session"], packagesFrom: "clone" });
  assert.deepEqual(clone.packagesFrom, { id: "clone", label: "This clone" });
  assert.ok(!clone.caveats.some((item) => item.id === "feed.private"));
  assert.ok(clone.caveats.some((item) => item.id === "packages.clone"));
  assert.ok(clone.caveats.some((item) => item.id === "packages.clone-build"));

  // Where the packages come from changes how they arrive and nothing else.
  for (const key of ["shell", "requestedFeatures", "automaticFeatures", "packages", "demos", "requirements"]) {
    assert.deepEqual(clone[key], feed[key], key + " should not depend on the package origin");
  }

  // Arcade is plain JavaScript: linked, there is nothing to compile.
  const arcade = resolveSelection(catalog, { featureIds: ["arcade.input"], packagesFrom: "clone" });
  assert.ok(arcade.caveats.some((item) => item.id === "packages.clone"));
  assert.ok(!arcade.caveats.some((item) => item.id === "packages.clone-build"));

  assert.match(renderSelectionReport(clone), /Packages from: This clone \(clone\)/);
  assert.throws(
    () => resolveSelection(catalog, { featureIds: [], packagesFrom: "somewhere" }),
    (error) => error instanceof SelectionError && /Unknown package origin/.test(error.message),
  );
});
