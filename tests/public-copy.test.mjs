// The public copy: what it leaves out, and that what is left stands without it.
//
// scripts/public-copy.mjs turns a commit here into the tree published on
// GitHub. Removing a file is the easy half. The other half is everything that
// pointed at it: a guide that sends a reader to a file that is not there, a
// page of the site that links to it, a script in package.json that runs it.
// Each of those is checked here against the files as they are on disk, so the
// change that adds the pointer is the change that fails.
//
// It reads files and runs git to list them. It binds no port.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  PRIVATE_PATHS,
  PRIVATE_SCRIPTS,
  isPrivate,
  linkedPath,
  mayChange,
  toPublicFile,
  toPublicMarkdown,
  toPublicManifest,
  withoutMarkers,
} from "../scripts/public-copy.mjs";
import { CAVEATS, FEATURES } from "../scripts/project-builder/catalog.mjs";
import { REPOSITORY, sitePages } from "../scripts/site-nav.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFile(resolve(root, path), "utf8");

// In the public copy itself none of the private files exist, and that is the
// one place the first test has nothing to say.
const here = PRIVATE_PATHS.filter((path) => existsSync(resolve(root, path)));
const isThePublicCopy = here.length === 0;

const tracked = () => execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const LINK = /\[((?:[^[\]]|`[^`]*`)+)\]\(([^)\s]+)\)/g;

test("every private path names something that is here", { skip: isThePublicCopy ? "this is the public copy" : false }, () => {
  // A path that was renamed stays on the list and removes nothing, and the
  // file under its new name is published.
  assert.deepEqual(PRIVATE_PATHS.filter((path) => !here.includes(path)), []);
});

test("a private path is the file, or anything under the folder", () => {
  assert.equal(isPrivate("JOURNAL.md"), true);
  assert.equal(isPrivate("./JOURNAL.md"), true);
  assert.equal(isPrivate("docs/JOURNAL.md"), false);
  assert.equal(isPrivate("deploy/appservice/server.mjs"), true);
  assert.equal(isPrivate("deploy"), true);
  assert.equal(isPrivate("deployment.md"), false);
  assert.equal(isPrivate("scripts\\release.mjs"), true);
  assert.equal(isPrivate("scripts/release.mjs.bak"), false);
});

test("a link names a repository path however it is written", () => {
  assert.equal(linkedPath("SETUP.md#releasing", "docs/README.md"), "docs/SETUP.md");
  assert.equal(linkedPath("../JOURNAL.md", "docs/README.md"), "JOURNAL.md");
  assert.equal(linkedPath("docs/future.md", "AGENTS.md"), "docs/future.md");
  assert.equal(linkedPath(`${REPOSITORY}/blob/main/docs/future.md`, "site/README.md"), "docs/future.md");
  assert.equal(linkedPath("https://ccllc.visualstudio.com/Games/_git/GameBase?path=/docs/future.md", "packages/arcade/README.md"), "docs/future.md");
  assert.equal(linkedPath("https://nodejs.org/", "README.md"), null);
  assert.equal(linkedPath("#releasing", "README.md"), null);
});

test("Markdown loses what points at a private file, and nothing else", () => {
  const source = [
    "# Guide",
    "",
    "<!-- public",
    "Only the public copy says this.",
    "-->",
    "Read [the setup](SETUP.md#releasing) and [the map](README.md).",
    "It also has a working agreement. <!-- private -->",
    "",
    "| Doc | |",
    "|---|---|",
    "| [SETUP.md](SETUP.md) | the feed |",
    "| **publish** | [SETUP.md](SETUP.md) has it |",
    "| `deploy/appservice/` | the old host |",
    "| `npm run release` | the ceremony |",
    "| **consume** | [CONSUMING.md](CONSUMING.md), and [SETUP.md](SETUP.md) for the other side |",
    "",
    "<!-- private -->",
    "## Releasing",
    "",
    "Tag it.",
    "<!-- /private -->",
    "```md",
    "[kept as written](SETUP.md)",
    "```",
    "",
  ].join("\n");
  assert.equal(toPublicMarkdown("docs/GUIDE.md", source), [
    "# Guide",
    "",
    "Only the public copy says this.",
    "Read the setup and [the map](README.md).",
    "",
    "| Doc | |",
    "|---|---|",
    "| **consume** | [CONSUMING.md](CONSUMING.md), and SETUP.md for the other side |",
    "",
    "```md",
    "[kept as written](SETUP.md)",
    "```",
    "",
  ].join("\n"));

  // What the site and this repository read: every word, and no marker.
  const here = withoutMarkers(source);
  assert.doesNotMatch(here, /<!--/);
  assert.doesNotMatch(here, /Only the public copy/);
  assert.match(here, /It also has a working agreement\.\n/);
  assert.match(here, /## Releasing\n\nTag it\.\n```md/);
});

test("a marker with no partner is refused, not guessed at", () => {
  assert.throws(() => toPublicMarkdown("x.md", "a\n<!-- private -->\nb\n"), /no partner/);
  assert.throws(() => toPublicMarkdown("x.md", "a\n<!-- /private -->\nb\n"), /no partner/);
});

test("package.json reaches the public copy with no script that runs something private", async () => {
  const before = JSON.parse(await read("package.json"));
  const after = JSON.parse(toPublicManifest(await read("package.json")));
  for (const name of PRIVATE_SCRIPTS) {
    assert.equal(name in after.scripts, false, name);
    assert.equal("//" + name in after.scripts, false, "//" + name);
  }
  for (const [name, command] of Object.entries(after.scripts)) {
    if (name.startsWith("//")) continue;
    for (const path of PRIVATE_PATHS) assert.equal(command.includes(path), false, `${name} runs ${path}`);
  }
  // Everything else is as it was: the front door, and the whole test chain
  // less the one suite in it that tests the release tooling. In the public
  // copy that suite is already gone, so there the manifest passes unchanged.
  assert.equal(after.scripts.start, before.scripts.start);
  assert.equal(after.scripts.test, before.scripts.test);
  const releaseSuite = " && npm run test:release";
  assert.equal(before.scripts["test:npm"].includes(releaseSuite), !isThePublicCopy);
  assert.equal(after.scripts["test:npm"], before.scripts["test:npm"].replace(releaseSuite, ""));
  assert.deepEqual({ ...after, scripts: null }, { ...before, scripts: null });
  // A script added later that runs a private file is an error, not a quiet pass.
  const withOne = JSON.stringify({ scripts: { ship: "node scripts/release.mjs --yes" } });
  assert.throws(() => toPublicManifest(withOne), /still runs scripts\/release\.mjs/);
});

test("every file is published without a link to a private one, or a marker", async () => {
  const wrong = [];
  for (const path of tracked()) {
    if (isPrivate(path) || !mayChange(path)) continue;
    const published = toPublicFile(path, await read(path));
    if (!path.endsWith(".md")) continue;
    if (/<!-- \/?private -->|<!-- public\s*$/m.test(published)) wrong.push(`${path}: a marker is left`);
    let fenced = false;
    for (const line of published.split("\n")) {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) continue;
      for (const [, , href] of line.matchAll(LINK)) {
        const target = linkedPath(href, path);
        if (target !== null && isPrivate(target)) wrong.push(`${path}: links to ${target}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("the guide list is published without the private guides", async () => {
  const published = toPublicFile("scripts/render-docs.mjs", await read("scripts/render-docs.mjs"));
  const sources = [...published.matchAll(/^\s*\{ source: "([^"]+)"/gm)].map((match) => match[1]);
  assert.ok(sources.length >= 10, "the guide list should still be there");
  assert.deepEqual(sources.filter(isPrivate), []);
});

test("GameMaker's catalog cites no private file as evidence", () => {
  // Evidence is checked on disk every time the catalog loads, so one private
  // file cited here stops GameMaker in the public copy with a missing file.
  const cited = [...CAVEATS, ...FEATURES].flatMap((entry) => entry.evidence ?? []).map((item) => item.split("#")[0]);
  assert.ok(cited.length > 20, "the catalog should cite its evidence");
  assert.deepEqual([...new Set(cited)].filter(isPrivate), []);
});

test("no hand-written page of the site links to a file the public copy does not hold", async () => {
  // The site is built from this repository and links into the public one, so
  // a link that is good here can be dead for every visitor.
  const wrong = [];
  for (const page of await sitePages()) {
    for (const [, href] of page.html.matchAll(/href="([^"]+)"/g)) {
      if (!href.startsWith(REPOSITORY + "/")) continue;
      const target = linkedPath(href, "site/" + page.name);
      if (target !== null && isPrivate(target)) wrong.push(`${page.name}: ${href}`);
    }
  }
  assert.deepEqual(wrong, []);
});
