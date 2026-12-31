// What the public copy of this repository leaves out, and the tree it holds.
//
// The public copy on GitHub is this repository as somebody outside reads it:
// the packages, GameMaker, the guides, the site's source. It is a GitHub
// repository and nothing else, so the files that exist only to run this
// repository's own pipelines, releases and hosting are not in it, and neither
// are the working records. This file is the one list of those, and the one
// place that turns a commit here into the tree that is published there.
//
//   node scripts/public-copy.mjs v2.0.51     print the tree to publish
//
// It writes a tree object and prints its id. It makes no commit and pushes
// nothing: publishing is a step somebody is asked for, every time.
//
// THREE THINGS HAPPEN TO A COMMIT ON ITS WAY THERE.
//
// 1. The private paths below are removed.
// 2. package.json loses the scripts that ran them.
// 3. Markdown that pointed at them is made to stand without them: a table row
//    that exists to send a reader to a private file goes, any other link to
//    one becomes its words, and a span between `<!-- private -->` and
//    `<!-- /private -->` is cut. One line goes when it ends in
//    `<!-- private -->`, which is how a table row or a clause is marked. A `<!-- public` ... `-->` block is the
//    reverse: a comment here, and text there.
//
// Nothing under packages/ is rewritten. Those files are what a release
// shipped, and the public copy holds them as shipped.
//
// The site is built from this repository and links into the public copy, so
// it reads this list too: scripts/render-docs.mjs writes a link to a private
// file as plain words, and tests/site-nav.test.mjs fails a page that links to
// one. tests/public-copy.test.mjs holds the rest.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { REPOSITORY } from "./site-nav.mjs";

const root = resolve(import.meta.dirname, "..");

/** The public copy, by the one address the site links to it with. */
const PUBLIC_WEB = REPOSITORY;
/** How older text links to a file here: the private repository's own viewer. */
const PRIVATE_WEB = "https://ccllc.visualstudio.com/Games/_git/GameBase?path=/";

/**
 * Paths the public copy does not hold. A trailing slash is a whole folder.
 * Add a path here in the change that adds the file.
 */
export const PRIVATE_PATHS = [
  // The pipelines, and the host one of them deploys.
  "azure-pipelines.yml",
  "azure-pipelines-site.yml",
  "deploy/",
  // Releasing and publishing: the feed, the version, the tag.
  "scripts/producer-setup.mjs",
  "scripts/publish-npm.mjs",
  "scripts/release.mjs",
  "scripts/resolve-version.mjs",
  "scripts/set-version.mjs",
  "tests/release.test.mjs",
  "docs/SETUP.md",
  "docs/PACKAGING.md",
  "docs/STATIC-WEB-APP.md",
  "docs/APP-SERVICE.md",
  // The working records of the people who maintain it.
  "JOURNAL.md",
  "docs/future.md",
  "docs/WORKING-TOGETHER.md",
  "docs/MAINTENANCE.md",
  "CLAUDE.md",
  // Development leftovers at the root.
  "pacing-demo.html",
  "twin-stick-demo.html",
  "controls-demo.html",
  ".phase4-check.log",
];

/** package.json scripts that run something private, or only make sense beside it. */
export const PRIVATE_SCRIPTS = [
  "pack",
  "pack:npm",
  "pack:nuget",
  "setup:pipeline",
  "release",
  "test:release",
  "version:resolve",
  "version:set",
  "publish:npm",
];

export const isPrivate = (path) => {
  const clean = String(path).replaceAll("\\", "/").replace(/^\.?\//, "");
  return PRIVATE_PATHS.some((entry) => (entry.endsWith("/") ? clean === entry.slice(0, -1) || clean.startsWith(entry) : clean === entry));
};

// "docs" + "../AGENTS.md" -> "AGENTS.md"; "docs" + "SETUP.md" -> "docs/SETUP.md"
const join2 = (fromDir, href) => {
  const stack = [];
  for (const part of (fromDir ? fromDir + "/" + href : href).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
};

/**
 * The repository path a Markdown link names, or null when it names something
 * else (another site, an anchor on the same page).
 */
export function linkedPath(href, fromFile) {
  const target = href.split("#")[0];
  if (target === "") return null;
  if (target.startsWith(PRIVATE_WEB)) return join2("", decodeURI(target.slice(PRIVATE_WEB.length)));
  if (target.startsWith(PUBLIC_WEB + "/")) {
    const match = /^\/(?:blob|tree)\/main\/([^?]+)/.exec(target.slice(PUBLIC_WEB.length));
    return match ? join2("", decodeURI(match[1])) : null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  const dir = fromFile.includes("/") ? fromFile.slice(0, fromFile.lastIndexOf("/")) : "";
  return join2(dir, target);
}

// The same shape scripts/render-docs.mjs reads a link with.
const LINK = /\[((?:[^[\]]|`[^`]*`)+)\]\(([^)\s]+)\)/g;

const PRIVATE_OPEN = /^[ \t]*<!-- private -->[ \t]*\r?\n/gm;
const PRIVATE_SPAN = /^[ \t]*<!-- private -->[ \t]*\r?\n[\s\S]*?^[ \t]*<!-- \/private -->[ \t]*(?:\r?\n|$)/gm;
const PRIVATE_MARK = /^[ \t]*<!-- \/?private -->[ \t]*(?:\r?\n|$)/gm;
// The marker at the end of a line that has words before it: that one line goes.
const PRIVATE_LINE = /^(?![ \t]*<!-- private -->).*<!-- private -->[ \t]*(?:\r?\n|$)/gm;
const PRIVATE_TAIL = /[ \t]*<!-- private -->(?=[ \t]*\r?$)/gm;
const PUBLIC_BLOCK = /^[ \t]*<!-- public[ \t]*\r?\n([\s\S]*?)^[ \t]*-->[ \t]*(?:\r?\n|$)/gm;

/**
 * Markdown as the site and the private repository read it: every word of it,
 * with the two markers taken out and the public-only blocks left out.
 */
export const withoutMarkers = (markdown) => markdown.replace(PUBLIC_BLOCK, "").replace(PRIVATE_MARK, "").replace(PRIVATE_TAIL, "");

const namesPrivateScript = (text) => PRIVATE_SCRIPTS.some((name) => new RegExp("`npm run " + name.replace(":", "\\:") + "(?:`| )").test(text));
const namesPrivatePath = (text) => [...text.matchAll(/`([^`]+)`/g)].some((code) => isPrivate(code[1]));

/** One Markdown file as the public copy holds it. */
export function toPublicMarkdown(path, markdown) {
  const opened = (markdown.match(PRIVATE_OPEN) ?? []).length;
  let text = markdown.replace(PRIVATE_SPAN, "");
  if ((text.match(PRIVATE_MARK) ?? []).length || opened !== (markdown.match(/^[ \t]*<!-- \/private -->/gm) ?? []).length) {
    throw new Error(`${path}: a <!-- private --> marker has no partner`);
  }
  text = text.replace(PRIVATE_LINE, "").replace(PUBLIC_BLOCK, "$1");

  const privateLink = (href) => {
    const target = linkedPath(href, path);
    return target !== null && isPrivate(target);
  };
  let fenced = false;
  const lines = text.split("\n").flatMap((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return [line];
    if (/^\s*\|/.test(line)) {
      // A table row. The first cell says what the row is about; a row about
      // something private goes, and so does one whose every link is private,
      // because it exists to send the reader there.
      const first = line.trim().replace(/^\|/, "").split("|")[0];
      const links = [...line.matchAll(LINK)].map((match) => match[2]);
      const aboutPrivate = [...first.matchAll(LINK)].some((match) => privateLink(match[2])) || namesPrivatePath(first) || namesPrivateScript(first);
      if (aboutPrivate || (links.length > 0 && links.every(privateLink))) return [];
    }
    return [line.replace(LINK, (whole, words, href) => (privateLink(href) ? words : whole))];
  });
  return lines.join("\n");
}

/** package.json without the scripts that ran something private. */
export function toPublicManifest(json) {
  const manifest = JSON.parse(json);
  const scripts = {};
  for (const [name, command] of Object.entries(manifest.scripts ?? {})) {
    if (PRIVATE_SCRIPTS.includes(name.replace(/^\/\//, ""))) continue;
    scripts[name] = name.startsWith("//") ? command : PRIVATE_SCRIPTS.reduce((kept, gone) => kept.replaceAll(` && npm run ${gone}`, ""), command);
  }
  for (const [name, command] of Object.entries(scripts)) {
    if (name.startsWith("//")) continue;
    const left = PRIVATE_SCRIPTS.find((gone) => new RegExp(`npm run ${gone}(?![\\w:-])`).test(command)) ?? PRIVATE_PATHS.find((path) => command.includes(path));
    if (left) throw new Error(`package.json: "${name}" still runs ${left}, which the public copy does not hold`);
  }
  const trailing = json.endsWith("\n") ? "\n" : "";
  return JSON.stringify({ ...manifest, scripts }, null, 2) + trailing;
}

/** The guide list in scripts/render-docs.mjs, without the guides that are private. */
const toPublicGuideList = (source) => source.split("\n").filter((line) => {
  const entry = /^\s*\{ source: "([^"]+)"/.exec(line);
  return !(entry && isPrivate(entry[1]));
}).join("\n");

/**
 * One file as the public copy holds it: null when it is not there at all,
 * the same text when nothing in it changes.
 */
export function toPublicFile(path, text) {
  if (isPrivate(path)) return null;
  if (path === "package.json") return toPublicManifest(text);
  if (path === "scripts/render-docs.mjs") return toPublicGuideList(text);
  if (path.startsWith("packages/")) return text;
  if (path.endsWith(".md")) return toPublicMarkdown(path, text);
  return text;
}

/** Whether toPublicFile can change a file, so only those are read. */
export const mayChange = (path) => path === "package.json" || path === "scripts/render-docs.mjs" || (path.endsWith(".md") && !path.startsWith("packages/"));

/**
 * Write the public tree of a commit into the object store and return its id.
 * Works in an index of its own: the checkout, its index and its branches are
 * not touched.
 */
export function writePublicTree(ref, { cwd = root } = {}) {
  const scratch = mkdtempSync(join(tmpdir(), "gamebase-public-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(scratch, "index") };
  const git = (args, input) => execFileSync("git", args, { cwd, env, input, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  try {
    git(["read-tree", ref]);
    const entries = git(["ls-files", "-s", "-z"]).split("\0").filter(Boolean).map((line) => {
      const [meta, path] = line.split("\t");
      const [mode, sha] = meta.split(" ");
      return { mode, sha, path };
    });
    const removed = entries.filter((entry) => isPrivate(entry.path)).map((entry) => entry.path);
    if (removed.length) git(["update-index", "--force-remove", "-z", "--stdin"], removed.join("\0") + "\0");
    const changed = [];
    for (const entry of entries) {
      if (isPrivate(entry.path) || !mayChange(entry.path)) continue;
      const before = git(["cat-file", "blob", entry.sha]);
      const after = toPublicFile(entry.path, before);
      if (after === before) continue;
      const sha = git(["hash-object", "-w", "--stdin"], after).trim();
      git(["update-index", "--cacheinfo", `${entry.mode},${sha},${entry.path}`]);
      changed.push(entry.path);
    }
    return { tree: git(["write-tree"]).trim(), removed, changed };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ref = process.argv[2];
  if (!ref || ref.startsWith("-")) {
    console.error("usage: node scripts/public-copy.mjs <commit>\n\nPrints the tree the public copy holds for that commit. It commits and pushes nothing.");
    process.exit(2);
  }
  const { tree, removed, changed } = writePublicTree(ref);
  console.error(`removed ${removed.length} files:\n${removed.map((path) => "  " + path).join("\n")}`);
  console.error(`rewrote ${changed.length} files:\n${changed.map((path) => "  " + path).join("\n")}`);
  console.log(tree);
}
