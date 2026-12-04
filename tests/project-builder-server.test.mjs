import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildProfileNotice } from "../scripts/project-builder/app/build-profile-notice.js";
import { startBuilderServer } from "../scripts/project-builder/server.mjs";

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
