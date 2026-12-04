// docs/FEATURES.md is the list of everything GameBase ships, and a list is
// only worth reading while it is complete.
//
// Before it existed the question "is every feature documented?" was answered
// by an audit, by hand, and the audit found a scoreboard, three editors, the
// touch controls, the music player and the IndexedDB shelf that no page of
// the site mentioned at all. An audit is right on the day it is run. So this
// reads the things that DEFINE what GameBase has -- the package manifests,
// the modules behind every entry point, the GameMaker catalog, the site's
// pages -- and fails when one of them holds something the page does not name.
//
// It checks presence, not prose: a name has to appear, and a link's fragment
// has to be a heading that exists. What is said about each thing is still a
// person's job.
//
// Reads files and imports the built packages; binds no port. It runs after
// the workspace tests in `npm test`, which is what builds the dist/ folders
// the TypeScript packages are imported from.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FEATURES } from "../scripts/project-builder/catalog.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const page = (await readFile(resolve(root, "docs/FEATURES.md"), "utf8")).replaceAll("\r\n", "\n");

const PACKAGES = ["arcade", "studio", "coop", "coop-testkit"];

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Is `name` on the page as a word of its own (not as part of a longer one)? */
const names = (name) => new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`).test(page);

async function manifest(folder) {
  return JSON.parse(await readFile(resolve(root, "packages", folder, "package.json"), "utf8"));
}

/** Every entry point of a package: its import name, and its module when there is one to load. */
async function entryPoints(folder) {
  const pkg = await manifest(folder);
  const dir = resolve(root, "packages", folder);
  const out = [];
  for (const [key, target] of Object.entries(pkg.exports ?? { ".": pkg.main })) {
    if (key === "./package.json") continue;
    const specifier = key === "." ? pkg.name : `${pkg.name}/${key.slice(2)}`;
    const file = typeof target === "string" ? target : (target.import ?? target.default);
    const loadable = !key.includes("*") && /\.(js|mjs)$/.test(file ?? "");
    out.push({ specifier, wildcard: key.includes("*"), file: loadable ? resolve(dir, file) : null });
  }
  return out;
}

async function exportsOf(entry) {
  assert.ok(existsSync(entry.file), `${entry.specifier} is not built (${entry.file}); run \`npm run build:npm\` first`);
  return Object.keys(await import(pathToFileURL(entry.file).href));
}

test("every entry point of every package is named", async () => {
  const missing = [];
  for (const folder of PACKAGES) {
    const entries = await entryPoints(folder);
    const plain = new Set(entries.filter((entry) => !entry.wildcard).map((entry) => entry.specifier));
    for (const entry of entries) {
      // "./core/*" is the deep form of "./core", which is the one a reader
      // imports and the one that has to be here. A wildcard with no plain
      // sibling -- "./desktop/*" -- is on the page as the directory it opens.
      const wanted = entry.wildcard ? entry.specifier.replace(/\*.*$/, "") : entry.specifier;
      if (entry.wildcard && plain.has(wanted.replace(/\/$/, ""))) continue;
      if (!page.includes(`\`${wanted}`)) missing.push(wanted);
    }
  }
  assert.deepEqual(missing, [], "docs/FEATURES.md does not name these imports");
});

test("every factory @ccllc/arcade exports is named", async () => {
  // The names a game starts from: createX, defineX, mountX, useX, replayX and
  // the sample documents. Constants, normalizers and geometry helpers are the
  // reference's business -- naming a thousand of them here would bury the map.
  const factory = /^(create|define|mount|use|replay|sample)[A-Z]/;
  const missing = new Set();
  for (const entry of await entryPoints("arcade")) {
    if (!entry.file) continue;
    for (const name of await exportsOf(entry)) if (factory.test(name) && !names(name)) missing.add(`${name}  (${entry.specifier})`);
  }
  assert.deepEqual([...missing], [], "docs/FEATURES.md does not name these @ccllc/arcade factories");
});

test("every studio component and hook, and everything a game draws with, is named", async () => {
  const [main, render] = (await entryPoints("studio")).filter((entry) => entry.file);
  assert.equal(main.specifier, "@ccllc/studio");
  const missing = [];
  for (const name of await exportsOf(main)) {
    const component = /^[A-Z][a-z]/.test(name);
    const hook = /^use[A-Z]/.test(name);
    if ((component || hook) && !names(name)) missing.push(name);
  }
  for (const name of await exportsOf(render)) if (!names(name)) missing.push(`${name}  (${render.specifier})`);
  assert.deepEqual(missing, [], "docs/FEATURES.md does not name these @ccllc/studio exports");
});

test("everything the co-op packages export is named", async () => {
  const missing = [];
  for (const folder of ["coop", "coop-testkit"]) {
    for (const entry of await entryPoints(folder)) {
      if (!entry.file) continue;
      for (const name of await exportsOf(entry)) if (!names(name)) missing.push(`${name}  (${entry.specifier})`);
    }
  }
  assert.deepEqual(missing, [], "docs/FEATURES.md does not name these co-op exports");
});

test("the relay's public members are named", async () => {
  const source = await readFile(resolve(root, "packages/relay/Relay.cs"), "utf8");
  // Top-level members of the static class only: four spaces of indent.
  const members = [...source.matchAll(/^ {4}public (?:static |const |readonly )+[^=;({]*?\b(\w+)\s*(?:\(|\{|=)/gm)].map((match) => match[1]);
  assert.ok(members.includes("Run") && members.includes("Stats"), `read ${members.join(", ") || "nothing"} out of Relay.cs`);
  const missing = members.filter((name) => name !== "RelayStats" && !page.includes(`Relay.${name}`));
  assert.deepEqual(missing, [], "docs/FEATURES.md does not name these members of Relay");
});

test("every feature GameMaker offers is in the table, under the name the wizard shows", () => {
  const missing = [];
  for (const feature of FEATURES) {
    const row = page.split("\n").find((line) => line.startsWith(`| \`${feature.id}\` |`));
    if (!row) missing.push(feature.id);
    else {
      // The table drops the catalog's serial commas and nothing else.
      const plain = (text) => text.replaceAll(",", "").toLowerCase();
      assert.ok(plain(row).includes(plain(feature.label)), `${feature.id} is "${feature.label}" in the catalog`);
    }
  }
  assert.deepEqual(missing, [], "docs/FEATURES.md has no row for these catalog features");
  const heading = new RegExp(`^## GameMaker: the ${FEATURES.length} features`, "m");
  assert.ok(heading.test(page), `the GameMaker heading should say ${FEATURES.length} features`);
});

test("the catalog table in docs/GAMEMAKER.md is the catalog", async () => {
  // A second copy of the list, for the reader choosing --features. It says
  // the catalog wins; this is what makes that true the day they differ.
  const guide = (await readFile(resolve(root, "docs/GAMEMAKER.md"), "utf8")).replaceAll("\r\n", "\n");
  const rows = new Map();
  for (const line of guide.split("\n")) {
    const cells = /^\| `([a-z]+\.[a-z]+)` \| (.+?) \| (.+?) \| (.+?) \|$/.exec(line);
    if (cells) rows.set(cells[1], { label: cells[2], group: cells[3], build: cells[4] });
  }
  const groups = new Map((await import("../scripts/project-builder/catalog.mjs")).GROUPS.map((group) => [group.id, group.label]));
  const wrong = [];
  for (const feature of FEATURES) {
    const row = rows.get(feature.id);
    const build = feature.supportedShells.includes("plain-esm") ? "either" : "Vite";
    if (!row) wrong.push(`${feature.id}: no row`);
    else if (row.label !== feature.label || row.group !== groups.get(feature.group) || row.build !== build) {
      wrong.push(`${feature.id}: the guide says ${row.label} / ${row.group} / ${row.build}; the catalog says ${feature.label} / ${groups.get(feature.group)} / ${build}`);
    }
  }
  for (const id of rows.keys()) if (!FEATURES.some((feature) => feature.id === id)) wrong.push(`${id}: in the guide, not in the catalog`);
  assert.deepEqual(wrong, [], "docs/GAMEMAKER.md's feature catalog table has drifted from scripts/project-builder/catalog.mjs");
});

test("every page of the site is listed", async () => {
  const pages = (await readdir(resolve(root, "site"))).filter((name) => name.endsWith(".html"));
  const missing = pages.filter((name) => !page.includes(`](../site/${name})`));
  assert.deepEqual(missing, [], "docs/FEATURES.md does not list these pages of the site");
});

test("every link goes somewhere, and every #fragment is a heading that exists", async () => {
  // The same slug the renderer gives a heading (scripts/render-docs.mjs).
  const slug = (raw) => raw.replace(/`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim().toLowerCase().replace(/[^\w\- ]+/g, "").replace(/ /g, "-");
  const headings = new Map();
  const headingsOf = async (path) => {
    if (!headings.has(path)) {
      const text = (await readFile(path, "utf8")).replaceAll("\r\n", "\n");
      headings.set(path, new Set([...text.matchAll(/^#{1,6}\s+(.*)$/gm)].map((match) => slug(match[1]))));
    }
    return headings.get(path);
  };
  const broken = [];
  for (const [, href] of page.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:)/.test(href)) continue;
    const [path, fragment] = href.split("#");
    const target = path ? resolve(root, "docs", path) : resolve(root, "docs/FEATURES.md");
    if (!existsSync(target)) { broken.push(`${href}  (no such file)`); continue; }
    if (fragment && target.endsWith(".md") && !(await headingsOf(target)).has(fragment)) broken.push(`${href}  (no such heading)`);
  }
  assert.deepEqual(broken, [], "docs/FEATURES.md links to things that are not there");
});

test("the page is published with the guides", async () => {
  const renderer = await readFile(resolve(root, "scripts/render-docs.mjs"), "utf8");
  assert.ok(renderer.includes('source: "docs/FEATURES.md"'), "docs/FEATURES.md should be in PAGES in scripts/render-docs.mjs");
});
