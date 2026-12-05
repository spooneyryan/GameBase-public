// npm run setup:clone, the step GameMaker.bat runs before it opens the form.
//
// It decides which of two commands a clone needs and runs them. The deciding
// is tested against this checkout and against made-up states; the running is
// tested with a stand-in for the command runner, so nothing here installs or
// builds anything.

import assert from "node:assert/strict";
import { test } from "node:test";

import { CLONE_BUILD_COMMANDS } from "../scripts/project-builder/clone-links.mjs";
import { cloneState, commandsFor, setupClone } from "../scripts/setup-clone.mjs";

const [install, build] = CLONE_BUILD_COMMANDS;
const coop = { name: "@ccllc/coop", state: "missing" };
const studio = { name: "@ccllc/studio", state: "stale" };
const ready = { installed: true, unbuilt: [] };

test("it reads this checkout without changing it", async () => {
  const state = await cloneState();
  assert.equal(typeof state.installed, "boolean");
  assert.ok(Array.isArray(state.unbuilt));
  // Arcade is plain JavaScript, ready as cloned, and never asks for a build.
  assert.equal(state.unbuilt.some((item) => item.name === "@ccllc/arcade"), false);
  for (const item of state.unbuilt) assert.ok(["missing", "stale"].includes(item.state));
});

test("it runs only the commands the clone needs", () => {
  assert.deepEqual(commandsFor(ready), []);
  // Built and not installed is a clone somebody cleaned: nothing to link is missing.
  assert.deepEqual(commandsFor({ installed: false, unbuilt: [] }), []);
  assert.deepEqual(commandsFor({ installed: true, unbuilt: [studio] }), [build]);
  assert.deepEqual(commandsFor({ installed: false, unbuilt: [coop] }), [install, build]);
});

// A clone in a state this one is not in. `read` answers the first state
// before the commands and the second after them; `run` records what was asked
// and answers with an exit code. Nothing is installed or built.
async function setup(before, after, exits = []) {
  const states = [before];
  const ran = [];
  const said = [];
  const ok = await setupClone({
    read: async () => states.shift() ?? after,
    run: (command) => { ran.push(command); return exits.shift() ?? 0; },
    log: (line) => said.push(line),
  });
  return { ok, ran, said: said.join(" ") };
}

test("a ready clone says so and runs nothing", async () => {
  const { ok, ran, said } = await setup(ready, ready);
  assert.equal(ok, true);
  assert.deepEqual(ran, []);
  assert.ok(said.includes("Nothing to do"));
});

test("a fresh clone is installed and then built, and told it takes a while", async () => {
  const { ok, ran, said } = await setup({ installed: false, unbuilt: [coop, studio] }, ready);
  assert.equal(ok, true);
  assert.deepEqual(ran, [install, build]);
  assert.ok(said.includes("@ccllc/coop (not built yet)"));
  assert.ok(said.includes("first time takes a minute"));
  assert.ok(said.includes("This clone is ready"));
});

test("after a pull, a stale build is rebuilt without installing", async () => {
  const { ok, ran, said } = await setup({ installed: true, unbuilt: [studio] }, ready);
  assert.equal(ok, true);
  assert.deepEqual(ran, [build]);
  assert.ok(said.includes("@ccllc/studio (its source is newer than its build)"));
  assert.equal(said.includes("first time"), false);
});

test("a build that fails on an old install is retried after installing", async () => {
  // A pull added a dependency: the build fails, the install fixes it.
  const { ok, ran } = await setup({ installed: true, unbuilt: [studio] }, ready, [1, 0, 0]);
  assert.equal(ok, true);
  assert.deepEqual(ran, [build, install, build]);
});

test("a command that fails stops it, and it says GameMaker still opens", async () => {
  const unbuilt = { installed: false, unbuilt: [coop] };
  const { ok, ran, said } = await setup(unbuilt, unbuilt, [1]);
  assert.equal(ok, false);
  assert.deepEqual(ran, [install]);
  assert.ok(said.includes("GameMaker still opens"));
  assert.ok(said.includes("npm install, then npm run build:npm"));
});

test("commands that succeed and build nothing are not called ready", async () => {
  const unbuilt = { installed: true, unbuilt: [coop] };
  const { ok, said } = await setup(unbuilt, unbuilt);
  assert.equal(ok, false);
  assert.ok(said.includes("Still not built: @ccllc/coop"));
});
