import test from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";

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
import { listNames, packageBuildState, planCloneLinks, portablePath } from "../scripts/project-builder/clone-links.mjs";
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

// The generated host routes after its static files, as the sample host does.
// Routing first picks the index.html fallback for /editor/ before
// UseDefaultFiles can serve /editor/index.html, and every page of a game but
// the home page answers with the home page (Carnage and Burrow Brawl, live,
// 2026-12-13). `npm run test:relay` proves the order on the running sample
// host; this holds the template, which nothing runs, to the same order.
test("a generated host serves a folder's own index before falling back", async () => {
  const { target } = await temporaryTarget();
  const plan = await planProject({ targetDir: target, displayName: "Host Order", featureIds: ["coop.session"] });
  const generated = plan.files.find((file) => file.path === "host/Program.cs").content;
  const sample = await readFile(join(PROJECT_ROOT, "examples/host/Program.cs"), "utf8");
  for (const [name, source] of [["generated", generated], ["sample", sample]]) {
    const at = (call) => source.indexOf(`app.${call}(`);
    assert.ok(at("UseStaticFiles") > at("UseDefaultFiles") && at("UseDefaultFiles") >= 0, `${name}: default files, then static files`);
    assert.ok(at("UseRouting") > at("UseStaticFiles"), `${name}: routing must come after the static files`);
    assert.ok(at("MapFallbackToFile") > at("UseRouting"), `${name}: the fallback is mapped after routing`);
  }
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
  // The generated guide is a snapshot of one day's catalog. It has to send an
  // agent on to GameBase's own guide, at an address that asks for no account.
  assert.match(agentGuide, /<https:\/\/github\.com\/spooneyryan\/GameBase-public\/blob\/main\/AGENTS\.md>/);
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

test("the .gitignore covers what each build writes, the relay host's included", async () => {
  const { target } = await temporaryTarget("ignores");
  const ignored = async (options) => {
    const plan = await planProject({ targetDir: target, ...options });
    return plan.files.find((file) => file.path === ".gitignore").content.trim().split("\n");
  };

  // The co-op preset's template is the reference: a composable project with
  // a relay host ignores everything it does, bin/ and obj/ among them.
  const preset = (await readFile(join(PROJECT_ROOT, "templates/game/.gitignore"), "utf8")).trim().split(/\r?\n/);
  const relay = await ignored({ featureIds: ["coop.session"] });
  for (const line of preset) assert.ok(relay.includes(line), "a relay project ignores " + line);
  assert.ok(relay.includes("host/bin/") && relay.includes("host/obj/"));

  // No host, no host lines; each build ignores its own output.
  assert.deepEqual(await ignored({ shellId: "vite-ts", featureIds: ["arcade.hud"] }), ["node_modules/", "dist/"]);
  assert.deepEqual(await ignored({ shellId: "plain-esm", featureIds: ["arcade.hud"] }), ["node_modules/", "vendor/"]);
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

// -- linked to the clone instead of the feed ---------------------------------
//
// The same generator, taking GameBase from this checkout by path. Whether the
// clone's TypeScript packages happen to be built is the machine's business and
// not these tests': a plan may be made and read either way, so most of what
// follows reads plans, and the two that write say how they stay independent.

const sameDrive = (target) => !isAbsolute(relative(target, PROJECT_ROOT));
const linkTarget = (from, spec) => resolve(from, spec.replace(/^file:/, ""));
const fileIn = (plan, path) => plan.files.find((file) => file.path === path)?.content;

test("paths to the clone are relative, and say so when they cannot be", () => {
  const base = resolve(tmpdir(), "gamebase-portable");
  assert.equal(portablePath(join(base, "game"), join(base, "GameBase")), "../GameBase");
  assert.equal(portablePath(base, join(base, "GameBase", "packages")), "./GameBase/packages");
  assert.equal(portablePath(base, base), ".");
  assert.equal(listNames(["a"]), "a");
  assert.equal(listNames(["a", "b"]), "a and b");
  assert.equal(listNames(["a", "b", "c"]), "a, b and c");
});

test("a project linked to the clone carries paths and nothing that reaches the feed", async () => {
  // Arcade is plain JavaScript and is ready in any clone, built or not, so
  // this one can go all the way to disk.
  const { target } = await temporaryTarget("linked");
  const plan = await planProject({
    targetDir: target,
    displayName: "Linked Game",
    featureIds: ["arcade.input", "genre.runnjump"],
    packagesFrom: "clone",
  });
  assert.equal(plan.summary.packagesFrom.id, "clone");
  assert.deepEqual(plan.summary.clone.unbuilt, []);
  const result = await writeProject(plan);
  assert.equal(result.linkedTo, PROJECT_ROOT);
  assert.deepEqual(result.compiledLinks, []);

  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  assert.match(pkg.dependencies["@ccllc/arcade"], /^file:/);
  assert.equal(linkTarget(target, pkg.dependencies["@ccllc/arcade"]), resolve(PROJECT_ROOT, "packages/arcade"));
  await assert.rejects(readFile(join(target, ".npmrc")), { code: "ENOENT" });

  const selection = JSON.parse(await readFile(join(target, "builder-selection.json"), "utf8"));
  assert.equal(selection.packagesFrom, "clone");
  assert.equal(selection.links["@ccllc/arcade"], pkg.dependencies["@ccllc/arcade"]);

  const guide = await readFile(join(target, "README.md"), "utf8");
  assert.match(guide, /linked from a local clone, by path/);
  assert.match(guide, /Nothing here needs building/);
  assert.doesNotMatch(guide, /vsts-npm-auth|private Azure Artifacts feed/);
  assert.match(await readFile(join(target, "AGENTS.md"), "utf8"), /GameBase stays a link/);

  if (sameDrive(target)) {
    // These files get committed. A relative path names nobody's machine.
    assert.match(pkg.dependencies["@ccllc/arcade"], /^file:\.\.?\//);
    for (const file of plan.files) {
      assert.ok(!file.content.includes(PROJECT_ROOT), file.path + " should not carry this machine's path to the clone");
      assert.ok(!file.content.includes(PROJECT_ROOT.replaceAll("\\", "/")), file.path + " should not carry this machine's path to the clone");
    }
  }
});

test("a linked co-op and Studio plan compiles the relay from source and keeps one React", async () => {
  const { target } = await temporaryTarget("linked-coop");
  const plan = await planProject({
    targetDir: target,
    featureIds: ["coop.session", "studio.sprites"],
    packagesFrom: "clone",
  });

  const pkg = JSON.parse(fileIn(plan, "package.json"));
  for (const name of ["@ccllc/arcade", "@ccllc/coop", "@ccllc/studio"]) assert.match(pkg.dependencies[name], /^file:/, name);
  // Still a devDependency: being linked does not move it into the bundle.
  assert.match(pkg.devDependencies["@ccllc/coop-testkit"], /^file:/);
  assert.equal(pkg.dependencies["@ccllc/coop-testkit"], undefined);
  assert.equal(pkg.dependencies.react, ">=19");

  // The relay is compiled from the clone's source: no package, so no feed.
  const host = fileIn(plan, "host/Host.csproj");
  const include = host.match(/<Compile Include="([^"]+)" Link="Relay\.cs" \/>/)?.[1];
  assert.ok(include, "the host should compile Relay.cs by path");
  assert.equal(resolve(target, "host", include), resolve(PROJECT_ROOT, "packages/relay/Relay.cs"));
  await access(resolve(target, "host", include));
  assert.doesNotMatch(host.replace(/<!--[\s\S]*?-->/g, ""), /PackageReference/);
  for (const comment of host.match(/<!--[\s\S]*?-->/g) ?? []) {
    // XML forbids a double hyphen inside a comment, and it fails restore.
    assert.ok(!comment.slice(4, -3).includes("--"), "a double hyphen inside an XML comment breaks the host project");
  }
  assert.equal(fileIn(plan, "nuget.config"), undefined);
  assert.equal(fileIn(plan, ".npmrc"), undefined);

  // A linked package resolves its own imports from the clone, which has a
  // React of its own. Seen: two copies in the bundle until this was written.
  assert.match(fileIn(plan, "vite.config.ts"), /resolve: \{ dedupe: \["react", "react-dom"\] \}/);
  assert.equal(JSON.parse(fileIn(plan, "tsconfig.json")).compilerOptions.preserveSymlinks, true);

  assert.match(fileIn(plan, "README.md"), /`@ccllc\/coop`, `@ccllc\/coop-testkit` and `@ccllc\/studio` are compiled/);
  assert.deepEqual(
    plan.summary.clone.links.map((link) => link.name),
    ["@ccllc/arcade", "@ccllc/coop", "@ccllc/coop-testkit", "@ccllc/studio", "Relay.cs"],
  );
  assert.ok(plan.summary.caveats.some((item) => item.id === "packages.clone-build"));
  assert.ok(!plan.summary.caveats.some((item) => item.id === "feed.private"));
});

test("the feed remains the default and gains none of the link's settings", async () => {
  const { target } = await temporaryTarget("feed-default");
  const plan = await planProject({ targetDir: target, featureIds: ["coop.session", "studio.sprites"] });

  assert.equal(plan.summary.packagesFrom.id, "feed");
  assert.equal(plan.summary.clone, null);
  assert.match(fileIn(plan, ".npmrc"), /@ccllc:registry=/);
  assert.match(fileIn(plan, "nuget.config"), /pkgs\.dev\.azure\.com/);
  assert.match(fileIn(plan, "host/Host.csproj"), /<PackageReference Include="CCLLC\.Coop\.Relay" Version="2\.\*" \/>/);
  assert.doesNotMatch(fileIn(plan, "vite.config.ts"), /dedupe/);
  assert.equal(JSON.parse(fileIn(plan, "tsconfig.json")).compilerOptions.preserveSymlinks, undefined);
  assert.equal(JSON.parse(fileIn(plan, "builder-selection.json")).packagesFrom, "feed");
});

test("a studio feature links the arcade peer a feed install would have fetched", async () => {
  // npm installs nothing for a linked folder outside the project, so a peer
  // nobody listed would simply be missing.
  const catalog = await loadCatalog();
  const links = await planCloneLinks({
    rootDir: PROJECT_ROOT,
    targetDir: resolve(tmpdir(), "gamebase-peers"),
    catalog,
    npmNames: ["@ccllc/studio"],
  });
  assert.deepEqual(links.npm.map((link) => link.name).sort(), ["@ccllc/arcade", "@ccllc/studio"]);
  assert.deepEqual(links.compiled, ["@ccllc/studio"]);
  assert.deepEqual(links.relay, []);
});

test("a package is ready to link only when it is built, and built since its source changed", async () => {
  const { root } = await temporaryTarget();
  const pkg = { directory: "pkg", entryFiles: ["dist/index.js"], build: { source: "src", output: "dist" } };
  await mkdir(join(root, "pkg/src"), { recursive: true });
  await writeFile(join(root, "pkg/src/index.ts"), "export {};\n", "utf8");
  assert.equal(await packageBuildState(root, pkg), "missing");

  await mkdir(join(root, "pkg/dist"), { recursive: true });
  await writeFile(join(root, "pkg/dist/index.js"), "export {};\n", "utf8");
  const earlier = new Date(Date.now() - 60_000);
  const later = new Date();
  await utimes(join(root, "pkg/src/index.ts"), later, later);
  await utimes(join(root, "pkg/dist/index.js"), earlier, earlier);
  // After a pull: the build is there, and it is the old one.
  assert.equal(await packageBuildState(root, pkg), "stale");

  await utimes(join(root, "pkg/src/index.ts"), earlier, earlier);
  await utimes(join(root, "pkg/dist/index.js"), later, later);
  assert.equal(await packageBuildState(root, pkg), "ready");

  // Plain JavaScript has nothing to compile: present is ready.
  await mkdir(join(root, "plain"), { recursive: true });
  await writeFile(join(root, "plain/index.js"), "export {};\n", "utf8");
  assert.equal(await packageBuildState(root, { directory: "plain", entryFiles: ["index.js"], build: null }), "ready");
});

test("the writer refuses to link what the clone has not built, and leaves no folder", async () => {
  const { target } = await temporaryTarget("unbuilt");
  const plan = await planProject({ targetDir: target, featureIds: ["arcade.input"], packagesFrom: "clone" });
  // Stand in for a clone that has never run its build.
  plan.links.unbuilt = [{ name: "@ccllc/coop", state: "missing" }, { name: "@ccllc/studio", state: "stale" }];

  await assert.rejects(writeProject(plan), (error) => {
    assert.ok(error instanceof GenerationError);
    assert.equal(error.code, "clone-not-built");
    assert.match(error.message, /@ccllc\/coop has not been compiled/);
    assert.match(error.message, /@ccllc\/studio was compiled before its source last changed/);
    assert.match(error.message, /npm install\n {2}npm run build:npm/);
    return true;
  });
  await assert.rejects(readdir(target), { code: "ENOENT" });
});

test("the linked co-op preset rewrites the template's four feed-shaped pieces", async () => {
  // This is also the alarm for the template drifting: the rewrite finds its
  // places by what the template says, and throws when it cannot.
  const { target } = await temporaryTarget("linked-preset");
  const plan = await planLegacyProject({ targetDir: target, displayName: "Linked Preset", packagesFrom: "clone" });
  assert.deepEqual(plan.links.npm.map((link) => link.name).sort(), ["@ccllc/arcade", "@ccllc/coop", "@ccllc/coop-testkit"]);
  // Written whatever this clone has built: the rewrite is what is under test.
  plan.links.unbuilt = [];
  await writeProject(plan);

  const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
  assert.equal(linkTarget(target, pkg.dependencies["@ccllc/coop"]), resolve(PROJECT_ROOT, "packages/coop"));
  assert.equal(linkTarget(target, pkg.dependencies["@ccllc/arcade"]), resolve(PROJECT_ROOT, "packages/arcade"));
  assert.equal(linkTarget(target, pkg.devDependencies["@ccllc/coop-testkit"]), resolve(PROJECT_ROOT, "packages/coop-testkit"));
  assert.equal(pkg.devDependencies.vite, "^5.4.10", "nothing but the GameBase entries should change");

  await assert.rejects(readFile(join(target, ".npmrc")), { code: "ENOENT" });
  await assert.rejects(readFile(join(target, "nuget.config")), { code: "ENOENT" });
  const host = await readFile(join(target, "host/Host.csproj"), "utf8");
  assert.match(host, /<Compile Include="[^"]+packages\/relay\/Relay\.cs" Link="Relay\.cs" \/>/);
  assert.match(host, /<RootNamespace>LinkedPreset\.Host<\/RootNamespace>/);
  const guide = await readFile(join(target, "README.md"), "utf8");
  assert.match(guide, /linked from a local clone, by path/);
  assert.doesNotMatch(guide, /vsts-npm-auth|private\s+Azure Artifacts feed/);
  const linkedGuide = await readFile(join(target, "AGENTS.md"), "utf8");
  assert.match(linkedGuide, /linked from the local clone/);
  // A linked project has the guide on disk too, in the clone it links.
  assert.match(linkedGuide, /or as `AGENTS\.md` in the clone at `/);
});
