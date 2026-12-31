// The site's navigation, written once.
//
// The hand-written pages under site/ are static HTML that open straight off
// the disk, so each carries its own copy of the top bar and the footer. That
// is deliberate, and it is also how the copies drifted: by the time anybody
// compared them there were four menus on one site -- the four overview pages
// said "Start a game / Features / Examples", ten example pages said
// "Game systems" and listed the examples in another order under other names,
// five newer ones still said "Co-op netcode / Arcade runtime / GameMaker /
// Live demos", and the rendered guides had a fourth list that had never heard
// of the shell, the explosion designer or the HUD designer. A reader moving
// between two pages watched the menu rearrange itself.
//
// So the menu lives here, and the pages are kept in step with it:
//
//   node scripts/site-nav.mjs           rewrite the <nav> blocks in site/*.html
//   node scripts/site-nav.mjs --check   exit 1 if any page differs (the test)
//
// scripts/render-docs.mjs imports the same functions for the guides, so a new
// page is one line in EXAMPLES or DESIGNERS and one run of this script.
//
// Only the two <nav> elements are owned here -- the one in the top bar and the
// one in the footer. Everything else on a page stays hand-written.

import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { GAMES as GAME_DATA } from "./site-games-data.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The pages a visitor can play with, in the order the overview page lists them. */
export const EXAMPLES = [
  ["runnjump.html", "2D platformer"],
  ["playground.html", "Scrolling shooter"],
  ["cannon.html", "Cannon siege"],
  ["maze.html", "Maze bomber"],
  ["topdown.html", "Top-down action"],
  ["wheels.html", "Rover and stunt bike"],
  ["racing.html", "RC and tabletop racing"],
  ["rollback.html", "Multiplayer lab"],
  ["skins.html", "Skins"],
];

/**
 * The tools for making what a game is built from, in the order the overview
 * page lists them: the designers, and last the shell an editor of your own
 * sits in. They were entries of EXAMPLES until 2026-12; a designer is a thing
 * to make with, not a thing to play, and seven of them had come to outnumber
 * the examples they were filed among.
 */
export const DESIGNERS = [
  ["studio.html", "Sprite studio"],
  ["patterns.html", "Pattern designer"],
  ["sfx.html", "Sound designer"],
  ["music.html", "Music designer"],
  ["burst.html", "Explosion designer"],
  ["hud.html", "HUD designer"],
  ["shell.html", "Construction-set shell"],
];

/**
 * The games built on GameBase, each with a page of its own on this site
 * (site/game-<slug>.html, written by scripts/site-games.mjs) and the index of
 * them all at site/games.html. The menu lists them as [page, name, blurb]; the
 * entries themselves, and everything a game page says, are in
 * scripts/site-games-data.mjs.
 */
export const GAMES = GAME_DATA.map((game) => [`game-${game.slug}.html`, game.name, game.blurb]);

/** The games index, first in the Games menu. */
export const GAMES_INDEX = "games.html";

/**
 * Where the site sends a reader for the source: the public copy on GitHub,
 * which holds one commit per release and asks for no account.
 *
 * The repository of record is in Azure DevOps, and until 2026-12 this was its
 * address -- which answers a visitor with a sign-in page. Every link the site
 * makes to a file in the repository is built from this, here and in
 * render-docs.mjs, and tests/site-nav.test.mjs fails a page that links to a
 * repository a visitor cannot open.
 */
export const REPOSITORY = "https://github.com/spooneyryan/GameBase-public";

/** The branch of the public copy that holds the latest release. */
export const REPOSITORY_BRANCH = "main";

/**
 * The address of one file or folder of the repository, for a reader.
 * `isFolder` chooses GitHub's folder view; the root is the repository itself.
 */
export function repositoryUrl(repoPath = "", isFolder = false) {
  const path = String(repoPath).replace(/^\/+|\/+$/g, "");
  if (!path) return REPOSITORY;
  return `${REPOSITORY}/${isFolder ? "tree" : "blob"}/${REPOSITORY_BRANCH}/${encodeURI(path)}`;
}

const TOP = [
  ["index.html", "Overview"],
  ["gamemaker.html", "Start a game"],
  ["arcade.html", "Features"],
];

// `current` is the page's own file name ("index.html", "cannon.html"), or
// "docs" for every rendered guide. `prefix` is "" beside the pages and "../"
// one directory down, where the guides live.
const link = (prefix, current) => (href) => {
  if (current === "docs" && href === "docs/") return "index.html";
  // On the overview page "Features", "Examples" and "Designers" are sections
  // of the page you are already on; everywhere else they are places to go.
  if (current === "index.html" && href === "arcade.html") return "#features";
  if (current === "index.html" && href === "index.html#examples") return "#examples";
  if (current === "index.html" && href === "index.html#designers") return "#designers";
  return `${prefix}${href}`;
};

const here = (current, href) => (current === href || (current === "docs" && href === "docs/") ? ' aria-current="page"' : "");

/** The top bar's <nav>, indented to sit where the pages put it. */
export function topNav({ prefix = "", current = "", indent = "  " } = {}) {
  const to = link(prefix, current);
  const inExamples = EXAMPLES.some(([href]) => href === current);
  const inDesigners = DESIGNERS.some(([href]) => href === current);
  const inGames = current === GAMES_INDEX || GAMES.some(([href]) => href === current);
  const lines = [];
  const a = (href, label) => `<a href="${to(href)}"${here(current, href)}>${label}</a>`;
  lines.push("<nav>");
  for (const [href, label] of TOP) lines.push(`  ${a(href, label)}`);
  // data-current lights the menu itself when the open page is one of its
  // entries; site.css reads the attribute, and the entry carries aria-current.
  lines.push(`  <details class="nav-menu"${inExamples ? ' data-current=""' : ""}>`);
  lines.push("    <summary>Examples</summary>");
  lines.push('    <div class="nav-menu-panel">');
  for (const [href, label] of EXAMPLES) lines.push(`      ${a(href, label)}`);
  lines.push("    </div>");
  lines.push("  </details>");
  lines.push(`  <details class="nav-menu designers-menu"${inDesigners ? ' data-current=""' : ""}>`);
  lines.push("    <summary>Designers</summary>");
  lines.push('    <div class="nav-menu-panel">');
  for (const [href, label] of DESIGNERS) lines.push(`      ${a(href, label)}`);
  lines.push("    </div>");
  lines.push("  </details>");
  lines.push(`  <details class="nav-menu games-menu"${inGames ? ' data-current=""' : ""}>`);
  lines.push("    <summary>Games</summary>");
  lines.push('    <div class="nav-menu-panel">');
  lines.push(`      <a class="games-all" href="${to(GAMES_INDEX)}"${here(current, GAMES_INDEX)}><strong>All games</strong><em>Every game built on GameBase, and what each one uses</em></a>`);
  for (const [href, name, blurb] of GAMES) {
    lines.push(`      <a href="${to(href)}"${here(current, href)}><strong>${name}</strong><em>${blurb}</em></a>`);
  }
  lines.push("    </div>");
  lines.push("  </details>");
  lines.push(`  ${a("coop.html", "Multiplayer")}`);
  lines.push(`  ${a("docs/", "Guides")}`);
  lines.push("</nav>");
  return lines.map((line) => `${indent}${line}`).join("\n");
}

/** The footer's <nav>: the same places, flat, and the repository. A page does
 *  not list itself. */
export function footerNav({ prefix = "", current = "", indent = "    " } = {}) {
  const to = link(prefix, current);
  const entries = [
    ...TOP,
    ["index.html#examples", "Examples"],
    ["index.html#designers", "Designers"],
    ["coop.html", "Multiplayer"],
    ["docs/", "Guides"],
  ].filter(([href]) => href !== current);
  const lines = ["<nav>"];
  for (const [href, label] of entries) lines.push(`  <a href="${to(href)}">${label}</a>`);
  lines.push(`  <a href="${REPOSITORY}">Repository</a>`);
  lines.push("</nav>");
  return lines.map((line) => `${indent}${line}`).join("\n");
}

const TOP_NAV = /^([ \t]*)<nav>[\s\S]*?<\/nav>/m;

function replaceNavIn(html, open, close, build, name) {
  const start = html.indexOf(open);
  const end = start < 0 ? -1 : html.indexOf(close, start);
  if (start < 0 || end < 0) throw new Error(`${name}: no ${open} … ${close} to put a menu in`);
  const block = html.slice(start, end);
  const match = TOP_NAV.exec(block);
  if (!match) throw new Error(`${name}: ${open} has no <nav>`);
  const next = block.slice(0, match.index) + build(match[1]) + block.slice(match.index + match[0].length);
  return html.slice(0, start) + next + html.slice(end);
}

/** One page's HTML with both menus as this file says they should be. */
export function withSiteNav(html, { prefix = "", current = "", name = current } = {}) {
  let out = replaceNavIn(html, '<header class="topbar">', "</header>", (indent) => topNav({ prefix, current, indent }), name);
  out = replaceNavIn(out, "<footer>", "</footer>", (indent) => footerNav({ prefix, current, indent }), name);
  return out;
}

/** Every hand-written page, with what it holds and what it should hold. */
export async function sitePages() {
  const dir = resolve(root, "site");
  const names = (await readdir(dir)).filter((name) => name.endsWith(".html")).sort();
  return Promise.all(names.map(async (name) => {
    const path = resolve(dir, name);
    // Compared and written with the file's own line endings left alone.
    const html = await readFile(path, "utf8");
    const eol = html.includes("\r\n") ? "\r\n" : "\n";
    const wanted = withSiteNav(html.replaceAll("\r\n", "\n"), { current: name }).replaceAll("\n", eol);
    return { name, path, html, wanted };
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes("--check");
  const pages = await sitePages();
  const stale = pages.filter((page) => page.html !== page.wanted);
  if (check) {
    if (stale.length) {
      console.error(`The menu on ${stale.map((page) => `site/${page.name}`).join(", ")} is not the one scripts/site-nav.mjs describes.`);
      console.error("Run `node scripts/site-nav.mjs` to rewrite it, or change the menu there.");
      process.exit(1);
    }
    console.log(`${pages.length} pages, one menu.`);
  } else {
    for (const page of stale) await writeFile(page.path, page.wanted);
    console.log(stale.length ? `Rewrote the menu on ${stale.map((page) => page.name).join(", ")}.` : `${pages.length} pages already agree.`);
  }
}
