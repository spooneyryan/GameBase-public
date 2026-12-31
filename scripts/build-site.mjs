// Assembles the deployable copy of site/ into site-dist/.
//
// The site is static and every link in it is relative, so it needs no build to
// be READ -- open site/index.html and it works. What it needs a build for is one
// thing: site/assets/skins.js imports the skin system out of packages/arcade,
// which is deliberate (the site is skinned by the library it documents, and
// carries no copy of the palettes) and which has no packages/ above it once the
// site is deployed on its own. So this stages the library beside the site and
// repoints that one import at it.
//
// NOT scripts/serve-site.mjs's job. That serves the repository so the import
// resolves as written; this produces the thing that ships.
//
// NOT the same script as stage-site.mjs in the games repository, which assembles
// the arcade -- the games plus this library -- into that repository's site/. Both
// stage @ccllc/arcade and both use runtimeOnly from the package to decide what
// "the library" means, which is the whole reason that helper is exported.

import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { runtimeOnly } from "../packages/arcade/deploy.mjs";
import { renderDocs } from "./render-docs.mjs";
import { stampVersion, TEST_COUNT, unwrappedVersion } from "./site-stamp.mjs";

const root = resolve(import.meta.dirname, "..");
const src = resolve(root, "site");
const out = resolve(root, "site-dist");

// Where the library lands, RELATIVE TO THE SITE ROOT -- which is why this is not
// ARCADE_PUBLIC_PATH. That constant is "/shared/arcade/", absolute from the
// served root, and correct for the games because they are the site root. This
// site is served under a sub-path (/GameBase/), where an absolute path would
// resolve to the arcade's own copy at the domain root: a different version of
// the library, updated by a different pipeline, and nothing would look wrong
// until the day the two disagreed.
const ARCADE_DIR = "shared/arcade";

// The lines this script owns inside source files. Served from the repository
// root these modules import the real packages/arcade by relative path;
// deployed, there is no packages/ above the site, so every import is
// repointed at the staged copy. Each entry asserts its count both before and
// after, because a silent miss ships a page whose feature is simply absent --
// and absent is exactly how it behaves when everything is fine but unserved.
const REPOINTS = [
  { file: "assets/skins.js", what: "the skin import", from: '"../../packages/arcade/skin/index.js"', count: 1 },
  { file: "assets/runnjump-demo.js", what: "the runnjump demo's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/cannon-demo.js", what: "the cannon demo's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/maze-demo.js", what: "the maze demo's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/topdown-demo.js", what: "the top-down demo's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/wheels-demo.js", what: "the wheels demo's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/racing-demo.js", what: "the racing demo's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/burst-demo.js", what: "the explosion designer's package import", from: '"../../packages/arcade/', count: 1 },
  { file: "assets/midi-demo.js", what: "the MIDI player's package import", from: '"../../packages/arcade/', count: 1 },
  { file: "assets/hud-demo.js", what: "the HUD designer's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/playground.js", what: "the playground's package imports", from: '"../../packages/arcade/', count: 2 },
  { file: "assets/skin-demo.js", what: "the skin lab's package imports", from: '"../../packages/arcade/', count: 2 },
];
const repointed = (from) => from.replace("../../packages/arcade", "../" + ARCADE_DIR);

// How a version is stamped into a page, and the two things a hand-written page
// may not carry (a version outside a marker, a test count), are in
// site-stamp.mjs, shared with the test that holds site/ to them.

const measure = async (dir) => {
  let files = 0;
  let bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    files += 1;
    bytes += (await stat(join(entry.parentPath, entry.name))).size;
  }
  return { files, bytes };
};

console.log("Building site-dist/");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// The site itself. README.md is for somebody working on it, not for a visitor,
// and site/docs is a locally generated copy that render-docs rebuilds fresh
// below -- copying it would let a page whose .md source was deleted survive
// into the deploy.
await cp(src, out, {
  recursive: true,
  filter: (from) => !/README\.md$/.test(from) && !/[\\/]site[\\/]docs([\\/]|$)/.test(from),
});
console.log("  staged site/");

await cp(resolve(root, "packages/arcade"), resolve(out, ARCADE_DIR), {
  recursive: true,
  filter: runtimeOnly,
});
console.log("  staged @ccllc/arcade -> " + ARCADE_DIR + "/");

const skinEntry = resolve(out, ARCADE_DIR, "skin/index.js");
try {
  await stat(skinEntry);
} catch {
  throw new Error("The staged library has no skin entry point at " + ARCADE_DIR + "/skin/index.js");
}

for (const entry of REPOINTS) {
  const path = resolve(out, entry.file);
  const before = await readFile(path, "utf8");
  const occurrences = before.split(entry.from).length - 1;
  if (occurrences !== entry.count) {
    throw new Error(
      "Expected exactly " + entry.count + " of " + entry.from + " in site/" + entry.file + ", found " + occurrences +
      ". The import was renamed or reformatted; update REPOINTS in scripts/build-site.mjs to match.",
    );
  }
  const to = repointed(entry.from);
  const after = before.replaceAll(entry.from, to);
  if (after.includes(entry.from) || after.split(to).length - 1 !== occurrences) {
    throw new Error("Rewriting " + entry.what + " did not take effect.");
  }
  await writeFile(path, after);
  console.log("  repointed " + entry.what + " -> " + to.replaceAll('"', ""));
}

const manifest = JSON.parse(await readFile(resolve(root, "packages/coop/package.json"), "utf8"));
const version = manifest.version;
if (typeof version !== "string" || !version) {
  throw new Error("packages/coop/package.json has no version to stamp.");
}
const base = version.replace(/-.*$/, "");

// Recursive. A page added under a subdirectory would otherwise never be stamped
// and never be missed, which is the same silent-miss failure in a different hat.
const pages = (await readdir(out, { withFileTypes: true, recursive: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
  .map((entry) => join(entry.parentPath, entry.name));

let stamped = 0;
for (const path of pages) {
  const full = stampVersion(await readFile(path, "utf8"), "data-gb-version", version);
  const short = stampVersion(full.html, "data-gb-base", base);
  await writeFile(path, short.html);
  stamped += full.hits + short.hits;

  const stray = unwrappedVersion(short.html);
  if (stray) {
    throw new Error(
      `${path.slice(out.length + 1)} carries the version "${stray}" outside a marker, so it ` +
      "will not be stamped and will go stale. Wrap it in <span data-gb-version> for the " +
      "build being described, or <span data-gb-base> for MAJOR.MINOR.PATCH.",
    );
  }

  const total = short.html.match(TEST_COUNT)?.[0];
  if (total) {
    throw new Error(
      `${path.slice(out.length + 1)} claims "${total}", and nothing keeps that number ` +
      "honest. Say what the suite proves rather than how much of it there is -- the " +
      "total moves with every slice and the prose does not move with it.",
    );
  }
}
if (stamped === 0) {
  throw new Error("No data-gb-version or data-gb-base markers found in the staged pages.");
}
console.log("  stamped " + version + " into " + stamped + " places across " + pages.length + " pages");

// The documentation, rendered from the repository's own .md files -- the site
// carries no second copy of the docs, so these pages cannot drift from what a
// contributor edits. AFTER the stamp-and-check loop, deliberately: the docs
// quote version numbers as prose examples ("npm run version:set 1.2.1"), which
// the stray-version check would rightly refuse on a hand-written page and must
// not refuse here. The version these pages claim is baked in by the renderer
// from the same manifest the loop above stamps from.
await renderDocs(resolve(out, "docs"));

const { files, bytes } = await measure(out);
console.log("Done. " + files + " files, " + (bytes / 1024).toFixed(0) + " KB in site-dist/");
console.log("Check it under the sub-path it deploys to:");
console.log("  SITE_ROOT=<dir containing GameBase/> npm run site   ->  /GameBase/");
