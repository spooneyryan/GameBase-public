// One menu on every page of the site.
//
// The pages under site/ are hand-written and each carries its own copy of the
// top bar and the footer. By 2026-12 the copies had drifted into four menus on
// one site. scripts/site-nav.mjs now holds the menu and rewrites the pages;
// this is the check that a page edited by hand, or added by copying an old
// one, still agrees with it. Reads files and nothing else.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { EXAMPLES, footerNav, sitePages, topNav } from "../scripts/site-nav.mjs";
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
  const linked = new Set([...EXAMPLES.map(([href]) => href), "index.html", "gamemaker.html", "arcade.html", "coop.html"]);
  for (const name of names) assert.ok(linked.has(name), `site/${name} is on no menu: add it to EXAMPLES in scripts/site-nav.mjs`);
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
  const start = html.indexOf('<section id="examples">');
  assert.ok(start >= 0, "site/index.html has an examples section");
  const section = html.slice(start, html.indexOf("</section>", start));
  const cards = [...section.matchAll(/<a class="card link" href="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(cards, EXAMPLES.map(([href]) => href));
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
