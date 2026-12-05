// GameMaker.bat, the double-click way in.
//
// The file is fifty lines of batch, and batch fails quietly: a wrong line
// ending, a bracket in the wrong place, or a `node` that is really a script
// each end it with no message and a window that has already closed. So the
// paths a person can actually take are run for real here, on Windows, where
// it runs. The checks that need no Windows run everywhere, CI included.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { PROJECT_ROOT } from "../scripts/project-builder/catalog.mjs";

const bat = resolve(PROJECT_ROOT, "GameMaker.bat");
const windows = process.platform === "win32";
const onWindows = { skip: windows ? false : "GameMaker.bat runs on Windows only" };

/** The environment with PATH replaced, whatever case this machine spells it in. */
function withPath(path) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "path"));
  return { ...env, PATH: path };
}

const system32 = windows ? join(process.env.SystemRoot, "System32") : "";

/**
 * Run the file the way a double-click or a terminal does: through cmd, by its
 * full path, quoted. Nothing is on stdin, so a `pause` returns at once and a
 * path that waits for a key cannot hang the suite.
 */
function runBat(args = "", options = {}) {
  return spawnSync("cmd.exe", ["/d", "/s", "/c", `""${bat}" ${args}"`], {
    windowsVerbatimArguments: true,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
    ...options,
  });
}

test("GameMaker.bat is at the top of the repository, in the line endings cmd needs", async () => {
  const content = await readFile(bat, "utf8");
  // .gitattributes checks *.bat out with CRLF on every platform. A batch file
  // with bare LF mostly works, and then a `goto` misses its label.
  assert.equal(/[^\r]\n/.test(content), false, "GameMaker.bat has a line that does not end in CRLF");
  assert.match(content, /^@echo off\r\n/);
});

test("GameMaker.bat starts the same script npm start does", async () => {
  const content = await readFile(bat, "utf8");
  const manifest = JSON.parse(await readFile(resolve(PROJECT_ROOT, "package.json"), "utf8"));
  const started = [...content.matchAll(/^(?:call )?node (scripts\\[\w.-]+)/gm)].map((match) => match[1].replaceAll("\\", "/"));
  // Two scripts and no third: the one that gets the clone ready, on the
  // double-click path only, and GameMaker itself on both paths.
  assert.deepEqual(started, ["scripts/setup-clone.mjs", "scripts/create-game.mjs", "scripts/create-game.mjs"]);
  assert.equal(manifest.scripts.start, "node scripts/create-game.mjs");
  assert.equal(manifest.scripts["setup:clone"], "node scripts/setup-clone.mjs");
  for (const script of new Set(started)) await stat(resolve(PROJECT_ROOT, script));
});

test("GameMaker.bat asks for the Node version package.json asks for", async () => {
  const content = await readFile(bat, "utf8");
  const manifest = JSON.parse(await readFile(resolve(PROJECT_ROOT, "package.json"), "utf8"));
  const [, major, minor] = manifest.engines.node.match(/^>=(\d+)\.(\d+)\.\d+$/);
  // The floor is written twice in the file, once as a test and once as words.
  assert.ok(
    content.includes(`major > ${major} || (major === ${major} && minor >= ${minor})`),
    "the version check in GameMaker.bat does not match engines.node",
  );
  const said = [...content.matchAll(/Node\.js (\d+\.\d+) or newer/g)].map((match) => match[1]);
  assert.ok(said.length >= 2);
  assert.deepEqual([...new Set(said)], [`${major}.${minor}`]);
});

test("with arguments it is the command line, exit code and all", onWindows, () => {
  const help = runBat("--help", { cwd: tmpdir() });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /GameBase Project Builder/);
  assert.match(help.stdout, /--local/);

  // A refusal comes back as the script's own exit code, and at once: with
  // arguments there is no waiting for a key.
  const refused = runBat("--out");
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--out needs a value/);
  assert.doesNotMatch(refused.stdout, /stopped before it finished/);
});

test("a bracket or a space in an argument reaches the script whole", onWindows, async () => {
  const out = await mkdtemp(join(tmpdir(), "gamebase-bat-"));
  try {
    const target = join(out, "plan only");
    const plan = runBat(`--plan --out "${target}" --name "Rock (Dodge) & Roll" --features arcade.input`);
    assert.equal(plan.status, 0, plan.stderr);
    const printed = JSON.parse(plan.stdout);
    assert.equal(printed.project.name, "Rock (Dodge) & Roll");
    assert.equal(printed.targetDir, target);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("double-clicked on a machine with no Node, it says so and waits", onWindows, () => {
  const result = runBat("", { env: withPath(system32) });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /needs Node\.js 22\.13 or newer, and none was found/);
  assert.match(result.stdout, /nodejs\.org/);
});

test("double-clicked with an older Node, it names the version it found", onWindows, async () => {
  // A `node` that is a script, as some version managers install it: the case
  // that ends a batch file without `call`.
  const shims = await mkdtemp(join(tmpdir(), "gamebase-oldnode-"));
  try {
    await writeFile(join(shims, "node.cmd"), [
      "@echo off",
      'if "%~1"=="-e" exit /b 1',
      'if "%~1"=="--version" echo v18.19.0',
      "exit /b 0",
      "",
    ].join("\r\n"));
    const result = runBat("", { env: withPath(shims + ";" + system32) });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /needs Node\.js 22\.13 or newer\. This machine has:\s+v18\.19\.0/);
  } finally {
    await rm(shims, { recursive: true, force: true });
  }
});

test("double-clicked, it says what is happening, and a failure keeps the window", onWindows, async () => {
  // A `node` that passes the version check and then fails, standing in for
  // GameMaker stopping with an error. No browser is opened by this test.
  const shims = await mkdtemp(join(tmpdir(), "gamebase-stubnode-"));
  try {
    await writeFile(join(shims, "node.cmd"), [
      "@echo off",
      'if "%~1"=="-e" exit /b 0',
      "echo [asked to run %*]",
      "exit /b 3",
      "",
    ].join("\r\n"));
    const result = runBat("", { env: withPath(shims + ";" + system32) });
    assert.equal(result.status, 3);
    assert.match(result.stdout, /GameMaker is starting\. It opens in your browser\./);
    // The clone is made ready first, and whatever that step returned, the form
    // is still started: the stub fails both, and both were asked for.
    const asked = [...result.stdout.matchAll(/\[asked to run (scripts\\[\w.-]+)\]/g)].map((match) => match[1]);
    assert.deepEqual(asked, ["scripts\\setup-clone.mjs", "scripts\\create-game.mjs"]);
    assert.ok(result.stdout.indexOf("setup-clone") < result.stdout.indexOf("GameMaker is starting"));
    assert.match(result.stdout, /stopped before it finished/);
  } finally {
    await rm(shims, { recursive: true, force: true });
  }
});

test("it starts the real wizard, and the page answers", onWindows, async () => {
  // --no-open is the only difference from a double-click: the same server,
  // and no tab opened in the browser of whoever runs the suite.
  const child = spawn("cmd.exe", ["/d", "/s", "/c", `""${bat}" --no-open"`], {
    windowsVerbatimArguments: true,
    cwd: tmpdir(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const url = await new Promise((found, failed) => {
      let printed = "";
      const timer = setTimeout(() => failed(new Error("GameMaker.bat printed no address:\n" + printed)), 20_000);
      const read = (chunk) => {
        printed += chunk;
        const address = printed.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/);
        if (address) { clearTimeout(timer); found(address[0]); }
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.once("exit", (code) => { clearTimeout(timer); failed(new Error("GameMaker.bat exited with " + code + ":\n" + printed)); });
    });
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>GameBase Project Builder<\/title>/);
  } finally {
    // cmd and the Node it started: the tree, or the server outlives the test.
    try { execFileSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" }); } catch { /* already gone */ }
  }
});
