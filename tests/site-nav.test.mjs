// One menu on every page of the site.
//
// The pages under site/ are hand-written and each carries its own copy of the
// top bar and the footer. By 2026-12 the copies had drifted into four menus on
// one site. scripts/site-nav.mjs now holds the menu and rewrites the pages;
// this is the check that a page edited by hand, or added by copying an old
// one, still agrees with it. Reads files, and renders the guides into a
// temporary folder to read their links; binds no port and needs no install.
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isPrivate } from "../scripts/public-copy.mjs";
import { renderDocs } from "../scripts/render-docs.mjs";
import { GAME_PAGES, gamePages } from "../scripts/site-games.mjs";
import { DESIGNERS, EXAMPLES, GAMES, GAMES_INDEX, REPOSITORY, footerNav, repositoryUrl, sitePages, topNav } from "../scripts/site-nav.mjs";
import { TEST_COUNT, unwrappedVersion } from "../scripts/site-stamp.mjs";

const count = (text, needle) => text.split(needle).length - 1;

test("every hand-written page carries the menu scripts/site-nav.mjs describes", async () => {
  const pages = await sitePages();
  assert.ok(pages.length >= 19, "site/ should hold at least the nineteen pages it had");
  const stale = pages.filter((page) => page.html !== page.wanted).map((page) => page.name);
  assert.deepEqual(stale, [], "run `node scripts/site-nav.mjs` to rewrite these pages' menus");
});

test("every example in the menu is a page that exists, and every page is on the menu", async () => {
  const names = new Set((await sitePages()).map((page) => page.name));
  for (const [href] of EXAMPLES) assert.ok(names.has(href), `the Examples menu lists ${href}, which is not a page`);
  for (const [href] of DESIGNERS) assert.ok(names.has(href), `the Designers menu lists ${href}, which is not a page`);
  for (const [href] of GAMES) assert.ok(names.has(href), `the Games menu lists ${href}, which is not a page: run \`node scripts/site-games.mjs\``);
  const linked = new Set([...EXAMPLES.map(([href]) => href), ...DESIGNERS.map(([href]) => href), ...GAMES.map(([href]) => href), GAMES_INDEX, "index.html", "gamemaker.html", "arcade.html", "coop.html"]);
  for (const name of names) assert.ok(linked.has(name), `site/${name} is on no menu: add it to EXAMPLES or DESIGNERS in scripts/site-nav.mjs`);
});

test("the game pages are what scripts/site-games.mjs writes from its data", async () => {
  const stale = [];
  for (const [name, html] of gamePages()) {
    let current = null;
    try { current = (await readFile(new URL(`../site/${name}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n"); } catch { /* missing */ }
    if (current !== html) stale.push(name);
  }
  assert.deepEqual(stale, [], "run `node scripts/site-games.mjs` to rewrite these pages");
  assert.deepEqual(GAME_PAGES, [GAMES_INDEX, ...GAMES.map(([href]) => href)]);
});

test("every screenshot a game page shows is in site/assets/games", async () => {
  const missing = [];
  for (const [name, html] of gamePages()) {
    for (const [, src] of html.matchAll(/<img src="(assets\/games\/[^"]+)"/g)) {
      if (!existsSync(new URL(`../site/${src}`, import.meta.url))) missing.push(`${name}: ${src}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("the Games menu lights on a game page and on the index of them", () => {
  for (const current of [GAMES_INDEX, GAMES[0][0]]) {
    const nav = topNav({ current });
    assert.ok(nav.includes('<details class="nav-menu games-menu" data-current="">'), `${current} should light the Games menu`);
    assert.equal(count(nav, 'aria-current="page"'), 1);
  }
  assert.ok(!topNav({ current: "cannon.html" }).includes('games-menu" data-current'));
  assert.ok(topNav({ prefix: "../", current: "docs" }).includes(`href="../${GAMES_INDEX}"`), "the guides link up to the games");
});

test("a designer is under Designers and nowhere else, and lights that menu alone", () => {
  // Until 2026-12 the designers were entries of the Examples menu.
  const both = new Set([...EXAMPLES, ...DESIGNERS].map(([href]) => href));
  assert.equal(both.size, EXAMPLES.length + DESIGNERS.length, "no page is on both menus");
  for (const page of ["studio.html", "patterns.html", "sfx.html", "music.html", "burst.html", "hud.html"]) {
    assert.ok(DESIGNERS.some(([href]) => href === page), `${page} is a designer`);
  }
  const nav = topNav({ current: "music.html" });
  const menu = (title) => {
    const end = nav.indexOf(`<summary>${title}</summary>`);
    assert.ok(end >= 0, `the top bar has a ${title} menu`);
    return { open: nav.slice(nav.lastIndexOf("<details", end), end), panel: nav.slice(end, nav.indexOf("</details>", end)) };
  };
  assert.ok(menu("Designers").open.includes('data-current=""'), "the Designers menu lights on a designer's page");
  assert.ok(!menu("Examples").open.includes("data-current"));
  assert.ok(menu("Designers").panel.includes('<a href="music.html" aria-current="page">Music designer</a>'));
  assert.ok(!menu("Examples").panel.includes("music.html"));
  assert.ok(nav.indexOf("<summary>Examples</summary>") < nav.indexOf("<summary>Designers</summary>"));
  assert.ok(nav.indexOf("<summary>Designers</summary>") < nav.indexOf("<summary>Games</summary>"));
  assert.equal(count(nav, 'aria-current="page"'), 1);
  // On the overview it is a section of the page; from anywhere else, a place to go.
  assert.ok(footerNav({ current: "index.html" }).includes('<a href="#designers">Designers</a>'));
  assert.ok(footerNav({ current: "music.html" }).includes('<a href="index.html#designers">Designers</a>'));
});

test("a page marks itself, and only itself, as the current one", () => {
  const cannon = topNav({ current: "cannon.html" });
  assert.equal(count(cannon, 'aria-current="page"'), 1);
  assert.ok(cannon.includes('<a href="cannon.html" aria-current="page">Cannon siege</a>'));
  assert.ok(cannon.includes('<details class="nav-menu" data-current="">'), "the Examples menu lights when the page is one of its entries");

  const overview = topNav({ current: "index.html" });
  assert.equal(count(overview, 'aria-current="page"'), 1);
  assert.ok(overview.includes('<a href="index.html" aria-current="page">Overview</a>'));
  assert.ok(overview.includes('<a href="#features">Features</a>'), "on the overview page Features is a section of that page");
  assert.ok(!overview.includes("data-current"));
});

test("the footer lists the same places and never the page it is on", () => {
  const foot = footerNav({ current: "coop.html" });
  assert.ok(!foot.includes(">Multiplayer<"));
  assert.ok(foot.includes('<a href="arcade.html">Features</a>'));
  assert.ok(foot.includes(">Repository</a>"));
  assert.ok(!foot.includes("aria-current"));
});

test("the guides, one directory down, link back up and mark Guides", () => {
  const top = topNav({ prefix: "../", current: "docs" });
  assert.ok(top.includes('<a href="../shell.html">Construction-set shell</a>'));
  assert.ok(top.includes('<a href="index.html" aria-current="page">Guides</a>'));
  const foot = footerNav({ prefix: "../", current: "docs" });
  assert.ok(foot.includes('<a href="../index.html#examples">Examples</a>'));
  assert.ok(foot.includes('<a href="index.html">Guides</a>'));
});

test("the overview page shows a card for every example, in the menu's order", async () => {
  // The menu says it lists the examples "in the order the overview page lists
  // them", and for a while the overview listed nine of fifteen: the shell and
  // the pattern, sound, explosion and HUD designers were pages you could only
  // reach if you already knew to open the menu.
  const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  // The designers have a section of their own, held to their menu the same way.
  for (const [id, list] of [["examples", EXAMPLES], ["designers", DESIGNERS]]) {
    const start = html.indexOf(`<section id="${id}">`);
    assert.ok(start >= 0, `site/index.html has a section with the id ${id}`);
    const section = html.slice(start, html.indexOf("</section>", start));
    const cards = [...section.matchAll(/<a class="card link" href="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(cards, list.map(([href]) => href), `the ${id} section's cards`);
  }
});

test("no page states a version outside a marker, or a count of tests", async () => {
  // scripts/build-site.mjs refuses to build a page that does either, and the
  // build is not in the gate: a sentence naming a release in prose passed
  // `npm test` and would have failed the deploy. Same rules, same functions,
  // one step earlier.
  const stale = [];
  for (const page of await sitePages()) {
    const version = unwrappedVersion(page.html);
    if (version) stale.push(`${page.name}: "${version}" is not inside <span data-gb-version> or <span data-gb-base>`);
    const count = page.html.match(TEST_COUNT)?.[0];
    if (count) stale.push(`${page.name}: "${count}" -- say what the suite proves, not how big it is`);
  }
  assert.deepEqual(stale, []);
});

// ------------------------------------------------- links to the repository --
//
// The repository of record is in Azure DevOps, which answers a visitor with a
// sign-in page. Until 2026-12 the footer of every page, one link in a page's
// body and sixty-odd links in the rendered guides all went there. The site now
// sends a reader to the public copy on GitHub, and these keep it that way.

const repoRoot = resolve(fileURLToPath(import.meta.url), "../..");

// An address in a git host that asks for an account before it shows a file.
const NEEDS_SIGN_IN = /https?:\/\/[^"'\s<>]*(?:visualstudio\.com|dev\.azure\.com)[^"'\s<>]*\/_git\/[^"'\s<>]*/g;

const hrefs = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1].replaceAll("&amp;", "&"));

test("the repository link is one a visitor can open without an account", () => {
  assert.match(REPOSITORY, /^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/);
  assert.ok(footerNav({ current: "index.html" }).includes(`<a href="${REPOSITORY}">Repository</a>`));
  assert.equal(repositoryUrl(), REPOSITORY);
  assert.equal(repositoryUrl("docs/RACING.md"), `${REPOSITORY}/blob/main/docs/RACING.md`);
  assert.equal(repositoryUrl("/templates/game/", true), `${REPOSITORY}/tree/main/templates/game`);
});

test("no hand-written page links to a repository that asks for a sign-in", async () => {
  const found = [];
  for (const page of await sitePages()) {
    for (const address of page.html.match(NEEDS_SIGN_IN) ?? []) found.push(`${page.name}: ${address}`);
  }
  assert.deepEqual(found, [], "link to the public copy instead: REPOSITORY in scripts/site-nav.mjs");
});

test("every guide's link into the repository names something that is there, in public", async () => {
  // The guides are rendered from Markdown whose links are written for a
  // reader in the repository: a link to a file the site does not publish
  // becomes a link to that file in the public copy. Rendered here the way the
  // build renders them, so the test reads the links a visitor would follow.
  const out = await mkdtemp(join(tmpdir(), "gamebase-guides-"));
  try {
    await renderDocs(out);
    const guides = (await readdir(out)).filter((name) => name.endsWith(".html"));
    // Seventeen in the public copy, which renders no private guide, and more here.
    assert.ok(guides.length >= 15, "the guides should have rendered");
    const wrong = [];
    let intoRepository = 0;
    for (const name of guides) {
      const html = await readFile(join(out, name), "utf8");
      for (const address of html.match(NEEDS_SIGN_IN) ?? []) wrong.push(`${name}: ${address} asks for a sign-in`);
      for (const href of hrefs(html)) {
        if (!href.startsWith(REPOSITORY + "/")) continue;
        intoRepository += 1;
        const match = /^\/(blob|tree)\/main\/([^#?]+)/.exec(href.slice(REPOSITORY.length));
        if (!match) {
          wrong.push(`${name}: ${href} is not a file or a folder on main`);
          continue;
        }
        const onDisk = resolve(repoRoot, decodeURI(match[2]));
        if (!existsSync(onDisk)) wrong.push(`${name}: ${href} names nothing in the repository`);
        else if (isPrivate(decodeURI(match[2]))) wrong.push(`${name}: ${href} names a file the public copy does not hold`);
        else if (statSync(onDisk).isDirectory() !== (match[1] === "tree")) {
          wrong.push(`${name}: ${href} uses ${match[1]} for a ${match[1] === "tree" ? "file" : "folder"}`);
        }
      }
    }
    assert.deepEqual(wrong, []);
    assert.ok(intoRepository > 0, "the guides link to files the site does not publish; none was found");
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
