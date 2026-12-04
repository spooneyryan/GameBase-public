import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  GenerationError,
  namespaceFromSlug,
  planLegacyProject,
  planProject,
  slugify,
  validateFilePlan,
  writeProject,
} from "../scripts/project-builder/generator.mjs";
import { PROJECT_ROOT, loadCatalog } from "../scripts/project-builder/catalog.mjs";
import { arcadeImportMap } from "../scripts/project-builder/demo-recipes.mjs";

const roots = [];
test.after(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

async function temporaryTarget(name = "output") {
  const root = await mkdtemp(join(tmpdir(), "gamebase-builder-test-"));
  roots.push(root);
  return { root, target: join(root, name) };
}

test("project names become safe npm names and C# namespaces", () => {
  assert.equal(slugify(" Rock & Roll!! "), "rock-roll");
  assert.equal(slugify("---"), "my-game");
  assert.equal(namespaceFromSlug("rock-roll"), "RockRoll");
});

test("display names are bounded and safe in generated HTML and C# strings", async () => {
  const { target } = await temporaryTarget("escaped");
  const plan = await planProject({
    targetDir: target,
    displayName: '  <Rocket> & "Roll"\nNight  ',
    featureIds: ["coop.session"],
  });

  assert.equal(plan.project.name, '<Rocket> & "Roll" Night');
  assert.match(plan.files.find((file) => file.path === "index.html").content, /&lt;Rocket&gt; &amp; &quot;Roll&quot; Night/);
  assert.match(plan.files.find((file) => file.path === "AGENTS.md").content, /# Agent instructions for \\<Rocket\\> & "Roll" Night/);
  assert.match(plan.files.find((file) => file.path === "host/Program.cs").content, /\\"Roll\\"/);
});

test("a composable plan is reviewable and performs no write", async () => {
  const { target } = await temporaryTarget();
  const plan = await planProject({
    targetDir: target,
    displayName: "Builder Test",
    featureIds: ["arcade.sfx", "arcade.input"],
  });

  await assert.rejects(readFile(join(target, "package.json")), { code: "ENOENT" });
  assert.equal(plan.summary.project.slug, "builder-test");
  assert.equal(plan.summary.shell.id, "plain-esm");
  assert.deepEqual(plan.summary.requestedFeatures.map((item) => item.id), ["arcade.input", "arcade.sfx"]);
  assert.deepEqual(plan.summary.automaticFeatures.map((item) => item.id), ["arcade.foundation"]);
  assert.deepEqual(plan.summary.demos.map((item) => item.id), ["input-controls", "sound-effects"]);
  assert.ok(plan.summary.files.includes("AGENTS.md"));
  assert.ok(plan.summary.files.includes("builder-selection.json"));
});

test("the writer creates a complete project and one guide per direct choice", async () => {
  const { target } = await temporaryTarget("composable");
  const plan = await planProject({
    targetDir: target,
    displayName: "Documented Game",
    featureIds: ["arcade.input", "arcade.sfx"],
  });
  const result = await writeProject(plan);
  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  const selection = JSON.parse(await readFile(join(target, "builder-selection.json"), "utf8"));
  const agentGuide = await readFile(join(target, "AGENTS.md"), "utf8");

  assert.equal(result.name, "Documented Game");
  assert.equal(pkg.dependencies["@ccllc/arcade"], "^2.0.0");
  assert.deepEqual(selection.demos.map((item) => item.featureId), ["arcade.input", "arcade.sfx"]);
  assert.equal((await readdir(join(target, "demos"))).length, 2);
  assert.match(agentGuide, /# Agent instructions for Documented Game/);
  assert.match(agentGuide, /Keyboard, gamepad, touch, and twin-stick input/);
  assert.match(agentGuide, /@ccllc\/arcade\/platform.*createInput/);

  for (const id of ["input-controls", "sound-effects"]) {
    const page = await readFile(join(target, "demos", id, "index.html"), "utf8");
    for (const heading of ["What it does", "Run it", "How it works", "Caveats", "Use it in your game", "Read next"]) {
      assert.match(page, new RegExp(`<h2>${heading}</h2>`));
    }
    assert.match(await readFile(join(target, "demos", id, "demo.js"), "utf8"), /from "@ccllc\//);
  }
});

test("the music selection raises the arcade floor and generates the level demo", async () => {
  const { target } = await temporaryTarget("music");
  const plan = await planProject({
    targetDir: target,
    displayName: "Music Game",
    featureIds: ["arcade.music"],
  });
  await writeProject(plan);

  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  // ^2.0.3-0 rather than ^2.0.0: createMusic first shipped in 2.0.3, and the
  // -0 admits its dev-channel prereleases until the stable release exists.
  assert.equal(pkg.dependencies["@ccllc/arcade"], "^2.0.3-0");
  assert.equal(plan.summary.shell.id, "plain-esm");

  const page = await readFile(join(target, "demos/background-music/index.html"), "utf8");
  const source = await readFile(join(target, "demos/background-music/demo.js"), "utf8");
  assert.match(page, /data-level="boss"/);
  assert.match(page, /gate sound on a user gesture/);
  assert.match(source, /createMusic\(\{/);
  assert.match(source, /levels: \{ 1: "overworld", 2: "overworld", 3: "caves", boss: null \}/);
  assert.match(source, /music\.playFor\(level\)/);
  assert.match(source, /music\.resume\(\)/);
  assert.match(source, /data:audio\/wav;base64/);

  const agentGuide = await readFile(join(target, "AGENTS.md"), "utf8");
  assert.match(agentGuide, /@ccllc\/arcade\/platform.*createMusic/);
  assert.match(agentGuide, /raises the generated dependency floor/);
});

test("the physics selection raises the arcade floor and generates the playable cannon demo", async () => {
  const { target } = await temporaryTarget("physics");
  const plan = await planProject({
    targetDir: target,
    displayName: "Cannon Game",
    featureIds: ["arcade.physics"],
  });
  await writeProject(plan);

  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  assert.equal(pkg.dependencies["@ccllc/arcade"], "^2.0.4-0");
  assert.equal(plan.summary.shell.id, "plain-esm");

  const page = await readFile(join(target, "demos/cannon-crates/index.html"), "utf8");
  const source = await readFile(join(target, "demos/cannon-crates/demo.js"), "utf8");
  assert.match(page, /Place TNT/);
  assert.match(page, /Restart \(R\)/);
  assert.match(page, /"@ccllc\/arcade\/physics": ".*vendor\/arcade\/physics\/index\.js"/);
  assert.match(source, /createPhysicsWorld\(\{/);
  assert.match(source, /world\.explode\(/);
  assert.match(source, /input\.onPress\("restart", restart\)/);
  assert.match(source, /layout\.push\(piece\)/, "placing keeps the layout that a restart rebuilds");
  assert.match(source, /event\.impulse < TNT\.threshold/, "the explosive rule reads drained contact events");

  const agentGuide = await readFile(join(target, "AGENTS.md"), "utf8");
  assert.match(agentGuide, /@ccllc\/arcade\/physics.*createPhysicsWorld/);
});

test("relay selections add the host, NuGet feed, and development-only testkit", async () => {
  const { target } = await temporaryTarget("relay");
  const plan = await planProject({ targetDir: target, featureIds: ["coop.session"] });
  await writeProject(plan);

  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  assert.equal(pkg.dependencies["@ccllc/coop"], "^2.0.0");
  assert.equal(pkg.devDependencies["@ccllc/coop-testkit"], "^2.0.0");
  assert.equal(pkg.dependencies["@ccllc/arcade"], undefined);
  assert.match(await readFile(join(target, "host/Host.csproj"), "utf8"), /CCLLC\.Coop\.Relay" Version="2\.\*"/);
  assert.match(await readFile(join(target, "nuget.config"), "utf8"), /pkgs\.dev\.azure\.com/);
  assert.equal(pkg.scripts.pretest, "tsc -p tsconfig.build.json");
  assert.match(await readFile(join(target, "src/sim.ts"), "utf8"), /Everything the outcome depends on/);
  assert.match(await readFile(join(target, "tests/match.test.mjs"), "utf8"), /two clients agree over/);
  assert.match(await readFile(join(target, "AGENTS.md"), "utf8"), /@ccllc\/coop-testkit.*createMatch.*expectHealthy/);
  assert.match(await readFile(join(target, "tests/sim.test.mjs"), "utf8"), /snapshot restores EXACTLY/);
});

test("all selectable Vite features have collision-free owned recipes and demos", async () => {
  const { target } = await temporaryTarget("everything");
  const catalog = await loadCatalog();
  const featureIds = catalog.features.filter((feature) => feature.supportedShells.includes("vite-ts")).map((feature) => feature.id);
  const plan = await planProject({ targetDir: target, featureIds, catalog });

  assert.equal(plan.selection.requestedFeatures.length, featureIds.length);
  assert.equal(plan.selection.demos.length, featureIds.length);
  assert.doesNotThrow(() => validateFilePlan(plan.files));
  assert.equal(new Set(plan.files.map((file) => file.path)).size, plan.files.length);
  const sources = plan.files.filter((file) => /demos\/.+\/demo\.(?:ts|tsx)$/.test(file.path));
  assert.equal(sources.length, featureIds.length);
  assert.ok(sources.every((file) => !file.content.includes("Public exports")), "every selectable feature should have a behavioral recipe");
  const agentGuide = plan.files.find((file) => file.path === "AGENTS.md")?.content ?? "";
  assert.equal((agentGuide.match(/^### /gm) ?? []).length, featureIds.length);
  for (const feature of catalog.features) {
    assert.match(agentGuide, new RegExp("### " + feature.label.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&") + " — `" + feature.id.replaceAll(".", "\\.") + "`"));
  }
});

test("the plain-ESM shell stages arcade and emits browser-native imports", async () => {
  const { target } = await temporaryTarget("plain");
  const plan = await planProject({
    targetDir: target,
    shellId: "plain-esm",
    featureIds: ["arcade.settings", "genre.runnjump"],
  });
  await writeProject(plan);

  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  assert.equal(pkg.scripts.dev, "npm run stage && node scripts/serve.mjs");
  assert.equal(pkg.devDependencies.vite, undefined);
  assert.equal(pkg.devDependencies.typescript, undefined);
  // RunNJump pulls in arcade.render for its caches; that capability also
  // promises createPixelPresenter with its crt filter, which first ships on
  // the 2.0.18 line.
  assert.equal(pkg.dependencies["@ccllc/arcade"], "^2.0.18-0");
  assert.match(await readFile(join(target, "scripts/stage-arcade.mjs"), "utf8"), /runtimeOnly/);
  assert.match(await readFile(join(target, "demos/settings/index.html"), "utf8"), /type="importmap"/);
  assert.match(await readFile(join(target, "demos/settings/demo.js"), "utf8"), /@ccllc\/arcade\/core/);
  // The server must answer a directory request with a redirect, never a
  // read stream — an unhandled EISDIR once took the whole process down.
  assert.match(await readFile(join(target, "scripts/serve.mjs"), "utf8"), /isDirectory/);
  await assert.rejects(readFile(join(target, "vite.config.ts")), { code: "ENOENT" });
});

test("every bare arcade subpath has an exact import-map entry, derived from the manifest", async () => {
  // The expectations come from the arcade manifest, not a second list: a
  // future module added to the package's exports without a map entry fails
  // here, instead of failing in a generated project where the bare import
  // falls through to the prefix mapping and requests a directory. That is
  // how the maze demo page died on the day the maze module shipped — the
  // map was two hand-kept copies, and only one had learned the new names.
  const manifest = JSON.parse(await readFile(join(PROJECT_ROOT, "packages", "arcade", "package.json"), "utf8"));
  const bare = Object.keys(manifest.exports)
    .filter((key) => /^\.\/[a-z]+$/.test(key) && key !== "./deploy")
    .map((key) => key.slice(2));
  assert.ok(bare.includes("cannon") && bare.includes("maze"), "the manifest still exports the genre packs");
  for (const prefix of ["./vendor/", "../../vendor/"]) {
    const map = arcadeImportMap(prefix);
    for (const name of bare) {
      assert.equal(
        map["@ccllc/arcade/" + name],
        prefix + "arcade/" + name + "/index.js",
        "@ccllc/arcade/" + name + " needs an exact entry — the prefix mapping would send the browser to a bare directory",
      );
    }
  }
});

test("the controls and RunNJump demos generate playable, user-driven examples", async () => {
  const { target } = await temporaryTarget("playable-demos");
  const plan = await planProject({
    targetDir: target,
    featureIds: ["arcade.input", "genre.runnjump"],
  });
  await writeProject(plan);

  const controlsPage = await readFile(join(target, "demos/input-controls/index.html"), "utf8");
  const controlsSource = await readFile(join(target, "demos/input-controls/demo.js"), "utf8");
  assert.match(controlsPage, /tabindex="0"/);
  assert.match(controlsPage, /data-hold="moveLeft"/);
  assert.match(controlsPage, /data-hold="fire"/);
  assert.match(controlsSource, /createInput\(\{ target: canvas/);
  assert.equal((controlsSource.match(/input\.axis\(/g) ?? []).length, 4);
  assert.doesNotMatch(controlsSource, /input\.stick\(/);
  assert.match(controlsSource, /input\.onPress\(action/);
  assert.match(controlsSource, /pendingPresses\.has\("moveRight"\)/);
  assert.match(controlsSource, /minimumHoldMs = 90/);
  assert.match(controlsSource, /canvas\.focus\(\{ preventScroll: true \}\)/);
  assert.match(controlsSource, /position " \+ Math\.round\(position\.x\)/);

  const runnjumpPage = await readFile(join(target, "demos/runnjump/index.html"), "utf8");
  const runnjumpSource = await readFile(join(target, "demos/runnjump/demo.js"), "utf8");
  assert.match(runnjumpPage, /Restart level/);
  assert.match(runnjumpSource, /normalizeGame/);
  assert.match(runnjumpSource, /createInput\(\{ target: canvas/);
  assert.match(runnjumpSource, /####################/);
  assert.doesNotMatch(runnjumpSource, /emptyGame|right:\s*true/);
});

test("existing non-empty folders are refused without changing their files", async () => {
  const { target } = await temporaryTarget("occupied");
  await mkdir(target);
  await writeFile(join(target, "keep.txt"), "mine\n", "utf8");
  const plan = await planProject({ targetDir: target, featureIds: ["arcade.foundation"] });

  await assert.rejects(writeProject(plan), (error) => error instanceof GenerationError && error.code === "target-not-empty");
  assert.equal(await readFile(join(target, "keep.txt"), "utf8"), "mine\n");
  assert.deepEqual(await readdir(target), ["keep.txt"]);
});

test("existing empty folders retain the legacy scaffolder behavior", async () => {
  const { target } = await temporaryTarget("empty");
  await mkdir(target);
  const plan = await planLegacyProject({ targetDir: target, displayName: "Legacy Empty" });
  await writeProject(plan);
  assert.equal(JSON.parse(await readFile(join(target, "package.json"), "utf8")).name, "legacy-empty");
  const agentGuide = await readFile(join(target, "AGENTS.md"), "utf8");
  assert.match(agentGuide, /Two-player co-op and relay/);
  assert.match(agentGuide, /SELECTED — implemented in this preset/);
  assert.match(agentGuide, /implemented directly.*src\/main\.ts/);
  assert.doesNotMatch(agentGuide, /builder-selection\.json|demos\/coop/);
});

test("unsafe and duplicate recipe paths are rejected before writing", () => {
  assert.throws(
    () => validateFilePlan([{ path: "../escape", content: "x" }]),
    (error) => error instanceof GenerationError && error.code === "unsafe-generated-path",
  );
  assert.throws(
    () => validateFilePlan([{ path: "a.txt", content: "x" }, { path: "a.txt", content: "y" }]),
    (error) => error instanceof GenerationError && error.code === "duplicate-generated-path",
  );
});
