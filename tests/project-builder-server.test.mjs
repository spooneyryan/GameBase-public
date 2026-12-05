import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildProfileNotice } from "../scripts/project-builder/app/build-profile-notice.js";
import { PROJECT_ROOT } from "../scripts/project-builder/catalog.mjs";
import { hasFeedSignIn, startBuilderServer } from "../scripts/project-builder/server.mjs";

let builder;
let root;
const revealed = [];
test.before(async () => {
  root = await mkdtemp(join(tmpdir(), "gamebase-builder-server-"));
  builder = await startBuilderServer({
    open: false,
    quiet: true,
    shutdownAfterGeneration: false,
    cwd: root,
    // Said outright, so these tests do not depend on whether the machine
    // running them has ever signed in to the feed.
    packagesFrom: "feed",
    pickDirectory: async () => join(root, "picked-with-native-dialog"),
    openDirectory: async (dir) => { revealed.push(dir); },
  });
});
test.after(async () => {
  await builder?.close();
  await rm(root, { recursive: true, force: true });
});

const apiHeaders = () => ({
  "content-type": "application/json",
  "x-gamebase-token": builder.token,
  origin: builder.origin,
});

test("the wizard is loopback-only and serves a locked-down application", async () => {
  assert.equal(builder.host, "127.0.0.1");
  const response = await fetch(builder.origin + "/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(await response.text(), /GameBase Project Builder/);
  assert.doesNotMatch(await (await fetch(builder.origin + "/", { cache: "no-store" })).text(), /Choose a project shell/);
  const page = await (await fetch(builder.origin + "/", { cache: "no-store" })).text();
  assert.match(page, /Browse…/);
  assert.match(page, /id="build-toast"[^>]+role="status"/);
  assert.match(page, /id="close-success"/);
  assert.match(page, /id="return-to-settings"[^>]*>Back to settings/);
  assert.match(page, /id="open-created"[^>]*>Open destination folder/);
  assert.match(page, /id="copy-path"[^>]*>Copy path/);
  assert.equal((await fetch(builder.origin + "/build-profile-notice.js")).status, 200);
});

test("build notices appear only when feature choices cross the Vite boundary", () => {
  const plain = { id: "plain-esm", label: "Plain browser modules" };
  const vite = { id: "vite-ts", label: "TypeScript + Vite" };

  assert.equal(buildProfileNotice(undefined, plain), null);
  assert.equal(buildProfileNotice(plain, plain), null);
  assert.deepEqual(buildProfileNotice(plain, vite), {
    title: "Vite is now required",
    message: "Your feature choices switched the project from Plain browser modules to TypeScript + Vite.",
  });
  assert.deepEqual(buildProfileNotice(vite, plain), {
    title: "Vite is no longer needed",
    message: "Your feature choices switched the project from TypeScript + Vite to Plain browser modules.",
  });
});

test("the protected browse endpoint returns only the chosen folder path", async () => {
  const response = await fetch(builder.origin + "/api/browse", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ initialDir: "not-created-yet" }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { path: join(root, "picked-with-native-dialog"), cancelled: false });
});

test("the Windows folder chooser opens in front of the browser that asked for it", async () => {
  // Opened with no owner it went behind the browser, with no taskbar button,
  // and Browse looked dead. It is owned by a topmost window, so it is in front.
  const { WINDOWS_FOLDER_PICKER } = await import("../scripts/project-builder/server.mjs");
  assert.ok(WINDOWS_FOLDER_PICKER.includes("$owner.TopMost = $true"));
  assert.ok(WINDOWS_FOLDER_PICKER.includes("$dialog.ShowDialog($owner)"));
  assert.equal(WINDOWS_FOLDER_PICKER.includes("ShowDialog()"), false);

  // And a refusal is shown beside the button that was pressed.
  const page = await (await fetch(builder.origin + "/?token=" + builder.token)).text();
  const button = page.indexOf('id="browse-target"');
  const error = page.indexOf('id="browse-error"');
  assert.ok(button > 0 && error > button && error < page.indexOf("</label>", button), "the browse error belongs in the folder field");
});

test("catalog APIs require the per-run token", async () => {
  const refused = await fetch(builder.origin + "/api/catalog");
  assert.equal(refused.status, 403);

  const allowed = await fetch(builder.origin + "/api/catalog", { headers: { "x-gamebase-token": builder.token } });
  assert.equal(allowed.status, 200);
  const catalog = await allowed.json();
  assert.ok(catalog.features.length >= 20);
  assert.ok(catalog.shells.some((shell) => shell.id === "vite-ts"));
});

test("mutating requests require the builder's exact origin", async () => {
  const response = await fetch(builder.origin + "/api/resolve", {
    method: "POST",
    headers: { ...apiHeaders(), origin: "http://example.invalid" },
    body: JSON.stringify({ shellId: "vite-ts", featureIds: [] }),
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "invalid-origin");
});

test("live resolution returns automatic prerequisites and caveats", async () => {
  const response = await fetch(builder.origin + "/api/resolve", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ shellId: "plain-esm", featureIds: ["studio.sfx"] }),
  });
  assert.equal(response.status, 200);
  const selection = await response.json();
  assert.equal(selection.shell.id, "vite-ts");
  assert.ok(selection.automaticFeatures.some((feature) => feature.id === "arcade.sfx"));
  assert.ok(selection.caveats.some((caveat) => caveat.id === "studio.react-bundler"));
});

test("the folder cannot be revealed before anything exists to reveal", async () => {
  const early = await fetch(builder.origin + "/api/open-created", {
    method: "POST",
    headers: apiHeaders(),
    body: "{}",
  });
  assert.equal(early.status, 400);
  assert.equal((await early.json()).code, "nothing-generated");
  assert.deepEqual(revealed, []);
});

test("generation redeems the exact reviewed plan once", async () => {
  const planResponse = await fetch(builder.origin + "/api/plan", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({
      targetDir: "wizard-game",
      displayName: "Wizard Game",
      featureIds: ["arcade.input"],
    }),
  });
  assert.equal(planResponse.status, 200);
  const review = await planResponse.json();
  assert.equal(review.plan.targetDir, join(root, "wizard-game"));
  assert.equal(review.plan.shell.id, "plain-esm");
  assert.deepEqual(review.plan.demos.map((demo) => demo.id), ["input-controls"]);

  const unreviewed = await fetch(builder.origin + "/api/generate", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ reviewId: "not-the-review" }),
  });
  assert.equal(unreviewed.status, 400);

  const generated = await fetch(builder.origin + "/api/generate", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ reviewId: review.reviewId }),
  });
  assert.equal(generated.status, 201);
  assert.equal(JSON.parse(await readFile(join(root, "wizard-game/package.json"), "utf8")).name, "wizard-game");

  const again = await fetch(builder.origin + "/api/generate", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ reviewId: review.reviewId }),
  });
  assert.equal(again.status, 400);
  assert.equal((await again.json()).code, "already-generated");
});

test("the reveal endpoint opens only the folder this run created", async () => {
  // The request deliberately carries no path — and one smuggled in anyway
  // must not change what gets opened.
  const opened = await fetch(builder.origin + "/api/open-created", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ path: "C:/somewhere/else" }),
  });
  assert.equal(opened.status, 200);
  assert.deepEqual(await opened.json(), { opened: true, path: join(root, "wizard-game") });
  assert.deepEqual(revealed, [join(root, "wizard-game")]);
});

test("done accepts the beacon form and leaves a non-shutdown server running", async () => {
  // A closing tab's beacon cannot set headers, so the token rides the URL.
  const done = await fetch(builder.origin + "/api/done?token=" + encodeURIComponent(builder.token), {
    method: "POST",
    headers: { origin: builder.origin },
    body: "{}",
  });
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { closing: false });
  // shutdownAfterGeneration is off here, so the server must still answer.
  const alive = await fetch(builder.origin + "/api/catalog", { headers: { "x-gamebase-token": builder.token } });
  assert.equal(alive.status, 200);
});

// -- where GameBase comes from ----------------------------------------------

test("the catalog offers both package origins and says which one it started on", async () => {
  const response = await fetch(builder.origin + "/api/catalog", { headers: { "x-gamebase-token": builder.token } });
  const catalog = await response.json();
  assert.deepEqual(catalog.packageOrigins.map((origin) => origin.id), ["feed", "clone"]);
  assert.equal(catalog.packagesFrom, "feed");
  assert.equal(catalog.cloneDirectory, PROJECT_ROOT);
  const page = await (await fetch(builder.origin + "/")).text();
  assert.match(page, /Where GameBase comes from/);
});

test("resolving for the clone reports what would have to be built first", async () => {
  const response = await fetch(builder.origin + "/api/resolve", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ featureIds: ["coop.session"], packagesFrom: "clone" }),
  });
  assert.equal(response.status, 200);
  const selection = await response.json();
  assert.equal(selection.packagesFrom.id, "clone");
  assert.ok(selection.caveats.some((caveat) => caveat.id === "packages.clone"));
  assert.deepEqual(selection.cloneBuild.commands, ["npm install", "npm run build:npm"]);
  assert.deepEqual(selection.cloneBuild.compiled, ["@ccllc/coop", "@ccllc/coop-testkit"]);
  // Either answer is right for some machine; what matters is that it is said.
  assert.ok(Array.isArray(selection.cloneBuild.unbuilt));

  const fromFeed = await (await fetch(builder.origin + "/api/resolve", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ featureIds: ["coop.session"] }),
  })).json();
  assert.equal(fromFeed.packagesFrom.id, "feed", "an unsaid origin is the one the builder started on");
  assert.equal(fromFeed.cloneBuild, undefined);

  const unknown = await fetch(builder.origin + "/api/resolve", {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ featureIds: [], packagesFrom: "somewhere" }),
  });
  assert.equal(unknown.status, 400);
});

test("a wizard started on the clone reviews and writes a linked project", async () => {
  // Its own builder: the one above has already spent its single generation.
  // Arcade only, which is plain JavaScript and ready to link in any clone.
  const linked = await startBuilderServer({
    open: false,
    quiet: true,
    shutdownAfterGeneration: false,
    cwd: root,
    packagesFrom: "clone",
  });
  try {
    const headers = { "content-type": "application/json", "x-gamebase-token": linked.token, origin: linked.origin };
    // No origin in the request: it is the one the builder was started on.
    const response = await fetch(linked.origin + "/api/plan", {
      method: "POST",
      headers,
      body: JSON.stringify({ targetDir: "linked-wizard-game", featureIds: ["arcade.input"] }),
    });
    assert.equal(response.status, 200);
    const review = await response.json();
    assert.equal(review.plan.packagesFrom.id, "clone");
    assert.equal(review.plan.clone.directory, PROJECT_ROOT);
    assert.deepEqual(review.plan.clone.links.map((link) => link.name), ["@ccllc/arcade"]);
    assert.ok(!review.plan.files.includes(".npmrc"));

    const generated = await fetch(linked.origin + "/api/generate", {
      method: "POST",
      headers,
      body: JSON.stringify({ reviewId: review.reviewId }),
    });
    assert.equal(generated.status, 201);
    const { result } = await generated.json();
    assert.equal(result.linkedTo, PROJECT_ROOT);
    const pkg = JSON.parse(await readFile(join(root, "linked-wizard-game/package.json"), "utf8"));
    assert.match(pkg.dependencies["@ccllc/arcade"], /^file:/);
  } finally {
    await linked.close();
  }
});

test("the starting origin follows whether this machine has signed in to the feed", async () => {
  for (const [signedIn, expected] of [[true, "feed"], [false, "clone"]]) {
    const other = await startBuilderServer({ open: false, quiet: true, cwd: root, feedSignedIn: async () => signedIn });
    try {
      const catalog = await (await fetch(other.origin + "/api/catalog", { headers: { "x-gamebase-token": other.token } })).json();
      assert.equal(catalog.packagesFrom, expected);
      assert.match(catalog.packagesFromReason, signedIn ? /has signed in to the feed before/ : /has never signed in to the feed/);
    } finally {
      await other.close();
    }
  }
  await assert.rejects(
    startBuilderServer({ open: false, quiet: true, cwd: root, packagesFrom: "somewhere" }),
    (error) => error.code === "invalid-arguments",
  );
});

test("a feed sign-in is recognised by the line it leaves, in either spelling", async () => {
  const feed = "//pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/npm/";
  const config = join(root, "user-npmrc");
  const signedIn = (body) => writeFile(config, body, "utf8").then(() => hasFeedSignIn({ userConfig: config }));

  assert.equal(await signedIn(feed + "registry/:_authToken=not-a-real-token\n"), true);
  assert.equal(await signedIn("; a PAT\r\n" + feed + ":username=anything\r\n" + feed + ":_password=bm90LXJlYWw=\r\n"), true);
  // The route alone is what every committed .npmrc carries: not a sign-in.
  assert.equal(await signedIn("@ccllc:registry=https:" + feed + "registry/\nalways-auth=true\n"), false);
  // Somebody else's feed.
  assert.equal(await signedIn("//pkgs.dev.azure.com/other/_packaging/Other/npm/registry/:_authToken=x\n"), false);
  assert.equal(await hasFeedSignIn({ userConfig: join(root, "no-such-npmrc") }), false);
});
