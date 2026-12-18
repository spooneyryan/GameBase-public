// Writes the site's game pages: site/games.html, the index of every game built
// on GameBase, and one site/game-<slug>.html per game, from the entries in
// scripts/site-games-data.mjs.
//
//   node scripts/site-games.mjs           rewrite the pages
//   node scripts/site-games.mjs --check   fail if a committed page is stale
//
// The pages are committed, like every other page of the site, so the site still
// needs no build to be read: this is how they are WRITTEN, and the check in
// tests/site-nav.test.mjs keeps a hand edit from drifting away from the data.
// Their menus come from scripts/site-nav.mjs, the same functions that rewrite
// every other page's, so running site-nav over them changes nothing.
//
// Screenshots live in site/assets/games/<slug>-<n>.webp, 1280 by 720. They are
// taken from the running game, not drawn, and are named in each entry's `shots`.

import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { GAMES } from "./site-games-data.mjs";
import { footerNav, topNav } from "./site-nav.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export { GAMES };

/** The page a game's entry becomes. */
export const gamePage = (game) => `game-${game.slug}.html`;

/** Every page this script owns, index first. */
export const GAME_PAGES = ["games.html", ...GAMES.map(gamePage)];

const esc = (text) => String(text)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;");

// ------------------------------------------------------------- packages --

// The families a call can come from. The colour is a skin token, so a page
// recolours with the skin picker like everything else on the site.
const FAMILIES = {
  arcade: { label: "@ccllc/arcade", what: "the arcade engine" },
  coop: { label: "@ccllc/coop", what: "two-player online play" },
  studio: { label: "@ccllc/studio", what: "the creative tools" },
  relay: { label: "CCLLC.Coop.Relay", what: "the .NET relay" },
  testkit: { label: "@ccllc/coop-testkit", what: "network tests" },
};

const family = (pkg) => {
  if (pkg.startsWith("arcade")) return "arcade";
  if (pkg.startsWith("coop")) return "coop";
  if (pkg.startsWith("studio")) return "studio";
  if (pkg === "relay") return "relay";
  if (pkg === "testkit") return "testkit";
  throw new Error(`site-games: no package family for "${pkg}"`);
};

const pkgLabel = (pkg) => {
  const fam = family(pkg);
  if (fam === "relay" || fam === "testkit") return FAMILIES[fam].label;
  return `@ccllc/${pkg}`;
};

const familiesOf = (game) => {
  const seen = new Set();
  for (const [, pkg] of game.features) seen.add(family(pkg));
  for (const [, , , uses] of game.arch) for (const [pkg] of uses) seen.add(family(pkg));
  return Object.keys(FAMILIES).filter((name) => seen.has(name));
};

const usesCoop = (game) => familiesOf(game).includes("coop");

/** The genre pack a game is built on, if any. */
const GENRE_PACKS = { shmup: "Shooter", runnjump: "2DRunNJump", racing: "Racing", cannon: "Cannon", maze: "Maze", topdown: "Top-down", wheels: "Wheels" };
const genrePack = (game) => {
  for (const [, pkg] of game.features) {
    const layer = pkg.split("/")[1];
    if (pkg.startsWith("arcade/") && GENRE_PACKS[layer]) return GENRE_PACKS[layer];
  }
  return null;
};

const layersOf = (game) => {
  const layers = new Set();
  for (const [, pkg] of game.features) if (pkg.startsWith("arcade/")) layers.add(pkg.split("/")[1]);
  return [...layers];
};

// ------------------------------------------------------------- the frame --

function frame({ current, title, description, body, indent = "" }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#07070a">
<link rel="icon" href="assets/logo.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/site.css">
<script>
/* Replays the last chosen skin's resolved custom properties BEFORE first paint.
   assets/skins.js is a deferred module -- it cannot run this early -- so without
   this, a saved light skin renders dark and then flips. Nothing here knows any
   colour: it replays a cache that module wrote from the package, and that module
   overwrites it a moment later from the real palette. */
try {
  var s = JSON.parse(localStorage.getItem("gamebase.site.skin.css") || "null");
  if (s) for (var k in s) document.documentElement.style.setProperty(k, s[k]);
} catch (e) { /* private mode, or a cache written by an older build */ }
</script>
</head>
<body>
<!-- Written by scripts/site-games.mjs from scripts/site-games-data.mjs. Edit those, not this. -->
<a class="skip" href="#main">Skip to content</a>

<header class="topbar">
  <a class="brand" href="index.html">
    <img src="assets/logo.svg" alt="" width="30" height="30">
    <span>Game<em>Base</em></span>
  </a>
${topNav({ current, indent: "  " })}
  <div id="skin-picker"></div>
</header>

<main id="main" class="games">
${body}
</main>

<footer>
  <div class="wrap">
    <span>GameBase <span data-gb-version>2.0.4</span> — a practical foundation for browser games.</span>
${footerNav({ current, indent: "    " })}
  </div>
</footer>

<script src="assets/site.js"></script>
<script type="module" src="assets/skins.js"></script>
</body>
</html>
`;
}

// ---------------------------------------------------------- the diagram --

// One row per part of the game: the part on the left, a line to each GameBase
// call it makes on the right, the call coloured by its package. Laid out here,
// in fixed coordinates; the SVG scales to its column.
const MAX_FNS = 50;

function diagram(game) {
  const W = 960, BOX_W = 300, CHIP_X = 380, CHIP_W = W - CHIP_X, CHIP_H = 30, GAP = 8, ROW_GAP = 18;
  let y = 0;
  const parts = [];
  for (const [module, path, does, uses] of game.arch) {
    const chipsH = uses.length * CHIP_H + (uses.length - 1) * GAP;
    const rowH = Math.max(76, chipsH);
    const boxY = y + (rowH - 76) / 2;
    const boxMid = boxY + 38;
    parts.push(`  <g class="arch-row">`);
    parts.push(`    <rect class="arch-box" x="0" y="${boxY}" width="${BOX_W}" height="76" rx="8"/>`);
    parts.push(`    <text class="arch-name" x="16" y="${boxY + 27}">${esc(module)}</text>`);
    parts.push(`    <text class="arch-path" x="16" y="${boxY + 47}">${esc(path)}</text>`);
    parts.push(`    <text class="arch-does" x="16" y="${boxY + 65}">${esc(does)}</text>`);
    let cy = y + (rowH - chipsH) / 2;
    for (const [pkg, fns] of uses) {
      // A chip is one line of 12.5px monospace with room for about this many
      // characters; past it the names run out of the chip. Split the list.
      if (fns.length > MAX_FNS) throw new Error(`site-games: ${game.slug}: "${fns}" is longer than a diagram chip holds (${MAX_FNS}); split it into two`);
      const fam = family(pkg);
      const mid = cy + CHIP_H / 2;
      parts.push(`    <path class="arch-link pkg-${fam}" d="M ${BOX_W} ${boxMid} C ${BOX_W + 40} ${boxMid}, ${CHIP_X - 40} ${mid}, ${CHIP_X} ${mid}"/>`);
      parts.push(`    <rect class="arch-chip pkg-${fam}" x="${CHIP_X}" y="${cy}" width="${CHIP_W}" height="${CHIP_H}" rx="6"/>`);
      parts.push(`    <text class="arch-pkg pkg-${fam}" x="${CHIP_X + 12}" y="${cy + 20}">${esc(pkgLabel(pkg))}</text>`);
      parts.push(`    <text class="arch-fns" x="${CHIP_X + 200}" y="${cy + 20}">${esc(fns)}</text>`);
      cy += CHIP_H + GAP;
    }
    parts.push("  </g>");
    y += rowH + ROW_GAP;
  }
  const H = y - ROW_GAP;
  return `<svg class="arch" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="arch-title-${game.slug}">
  <title id="arch-title-${game.slug}">${esc(game.name)}'s parts and the GameBase calls each one makes</title>
${parts.join("\n")}
</svg>`;
}

function legend(families) {
  return `<ul class="pkg-legend">
${families.map((fam) => `          <li class="pkg-${fam}"><code>${FAMILIES[fam].label}</code> ${FAMILIES[fam].what}</li>`).join("\n")}
        </ul>`;
}

// ----------------------------------------------------------- a game page --

function gameHtml(game) {
  const families = familiesOf(game);
  const pack = genrePack(game);
  const [hero, ...more] = game.shots;
  const chips = [
    game.players,
    pack ? `${pack} genre pack` : null,
    usesCoop(game) ? "Online co-op" : null,
    game.gamemaker ? "Made with GameMaker" : null,
  ].filter(Boolean);

  const cta = [];
  if (game.live) cta.push(`<a class="btn" href="${esc(game.live)}" target="_blank" rel="noopener">Play ${esc(game.name)} &rarr;</a>`);
  if (game.source) cta.push(`<a class="btn ghost" href="${esc(game.source)}">Source on GitHub &rarr;</a>`);
  cta.push(`<a class="btn ghost" href="#gamebase">What it uses &darr;</a>`);

  const layerCount = layersOf(game).length;
  const famNames = families.map((fam) => `<code>${FAMILIES[fam].label}</code>`);
  const famList = famNames.length > 1 ? `${famNames.slice(0, -1).join(", ")} and ${famNames.at(-1)}` : famNames[0];

  const body = `
  <section class="hero game-hero">
    <div class="wrap game-hero-grid">
      <div>
        <p class="eyebrow">${esc(game.genre)} · built on GameBase</p>
        <h1>${esc(game.name)}</h1>
        <p class="lede">${esc(game.tagline)}</p>
${game.pitch.map((text) => `        <p>${esc(text)}</p>`).join("\n")}
        <div class="cta">
${cta.map((line) => `          ${line}`).join("\n")}
        </div>
        <ul class="chips">
${chips.map((chip) => `          <li>${esc(chip)}</li>`).join("\n")}
${game.live ? "" : "          <li class=\"offline\">Not online yet</li>\n"}        </ul>
      </div>
      <figure class="shot">
        <img src="assets/games/${hero[0]}" alt="${esc(hero[1])}" width="1280" height="720" fetchpriority="high">
      </figure>
    </div>
  </section>

  <section id="highlights">
    <div class="wrap">
      <p class="eyebrow">Why play it</p>
      <h2>What ${esc(game.name)} does</h2>
      <div class="grid three">
${game.highlights.map(([title, text]) => `        <div class="card">
          <h3>${esc(title)}</h3>
          <p>${esc(text)}</p>
        </div>`).join("\n")}
      </div>
${more.length ? `      <div class="shot-row">
${more.map(([file, alt]) => `        <figure class="shot"><img src="assets/games/${file}" alt="${esc(alt)}" width="1280" height="720" loading="lazy"></figure>`).join("\n")}
      </div>
` : ""}    </div>
  </section>

  <section id="gamebase">
    <div class="wrap">
      <p class="eyebrow">GameBase inside</p>
      <h2>${game.features.length} GameBase features, from ${families.length === 1 ? "one package" : `${families.length} packages`}</h2>
      <p class="lede">
        ${esc(game.name)} uses ${famList}${layerCount ? `, drawing on ${layerCount} of the arcade engine's layers` : ""}.
        ${esc(game.linked)}
      </p>
      <div class="tablewrap">
        <table class="feature-table">
          <thead><tr><th>Feature</th><th>Package</th><th>Called</th><th>What it does in ${esc(game.name)}</th></tr></thead>
          <tbody>
${game.features.map(([feature, pkg, fns, what]) => `            <tr class="pkg-${family(pkg)}"><th scope="row">${esc(feature)}</th><td><span class="pkg-dot"></span><code>${esc(pkgLabel(pkg))}</code></td><td><code>${esc(fns)}</code></td><td>${esc(what)}</td></tr>`).join("\n")}
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section id="architecture">
    <div class="wrap">
      <p class="eyebrow">Architecture</p>
      <h2>Where each piece plugs in</h2>
      <p class="lede">
        Each row is one part of ${esc(game.name)}, with the GameBase calls it makes,
        coloured by the package they come from.
      </p>
      <figure class="arch-figure">
        ${legend(families)}
        ${diagram(game).split("\n").join("\n        ")}
      </figure>
    </div>
  </section>

  <section id="usage">
    <div class="wrap">
      <p class="eyebrow">How it is used</p>
      <h2>A closer look</h2>
      <div class="usage">
${game.usage.map(([title, text, code]) => `        <div class="usage-item">
          <h3>${esc(title)}</h3>
          <p>${esc(text)}</p>
${code ? `          <pre><code>${esc(code)}</code></pre>\n` : ""}        </div>`).join("\n")}
      </div>
      <div class="note">
        <strong>What it leaves out.</strong> ${esc(game.notUsed)}
        GameBase is modular: a game takes the pieces it needs and nothing else.
      </div>
    </div>
  </section>

  <section class="final-cta">
    <div class="wrap">
      <h2>Make a game like this</h2>
      <p class="lede">
        Start from a running project with the same pieces ${esc(game.name)} uses,
        or add one of them to a game you already have.
      </p>
      <div class="cta">
        <a class="btn" href="gamemaker.html">Start with GameMaker &rarr;</a>
        <a class="btn ghost" href="games.html">More games &rarr;</a>
        <a class="btn ghost" href="arcade.html">All the features &rarr;</a>
      </div>
    </div>
  </section>
`;
  return frame({
    current: gamePage(game),
    title: `${game.name} — built on GameBase`,
    description: `${game.tagline} ${game.name} is built on GameBase: see the features it uses and how.`,
    body,
  });
}

// ------------------------------------------------------- the games index --

// The columns of the at-a-glance table: what a reader would ask of each game.
const COLUMNS = [
  ["Engine core", (game) => game.features.some(([, pkg]) => pkg === "arcade/core")],
  ["Genre pack", (game) => genrePack(game)],
  ["Creative tools", (game) => familiesOf(game).includes("studio")],
  ["Online co-op", (game) => usesCoop(game)],
  ["Relay", (game) => familiesOf(game).includes("relay")],
  ["Network tests", (game) => familiesOf(game).includes("testkit")],
  ["GameMaker", (game) => game.gamemaker],
];

function indexHtml() {
  const cards = GAMES.map((game) => {
    const tags = [game.genre, usesCoop(game) ? "Online co-op" : null, game.live ? null : "Not online yet"].filter(Boolean);
    return `        <a class="card link game-card" href="${gamePage(game)}">
          <img src="assets/games/${game.shots[0][0]}" alt="" width="1280" height="720" loading="lazy">
          <div class="game-card-body">
            <h3>${esc(game.name)}</h3>
            <p>${esc(game.tagline)}</p>
            <p class="game-tags">${tags.map((tag) => `<span class="tag ghost">${esc(tag)}</span>`).join(" ")}</p>
            <span class="more">${game.features.length} GameBase features &rarr;</span>
          </div>
        </a>`;
  }).join("\n");

  const cell = (value) => (value === true ? '<td class="yes">✓</td>' : value ? `<td class="yes">${esc(value)}</td>` : '<td class="no">—</td>');
  const rows = GAMES.map((game) => `            <tr><th scope="row"><a href="${gamePage(game)}">${esc(game.name)}</a></th>${COLUMNS.map(([, test]) => cell(test(game))).join("")}<td class="num">${game.features.length}</td></tr>`).join("\n");

  const body = `
  <section class="hero">
    <div class="wrap">
      <p class="eyebrow">Built with GameBase</p>
      <h1>Games built on GameBase.<br><span class="split">Play them, then see how they work.</span></h1>
      <p class="lede">
        Shooters, racers, artillery, pinball, platformers and puzzles, all made
        on the same foundation. Each page shows the game, what it lets you do,
        and exactly which GameBase features it uses and where.
      </p>
      <div class="cta">
        <a class="btn" href="#all-games">See the games &darr;</a>
        <a class="btn ghost" href="#at-a-glance">Compare what they use &darr;</a>
        <a class="btn ghost" href="gamemaker.html">Start your own &rarr;</a>
      </div>
    </div>
  </section>

  <section id="all-games">
    <div class="wrap">
      <p class="eyebrow">The games</p>
      <h2>${GAMES.length} games, one foundation</h2>
      <div class="grid three games-grid">
${cards}
      </div>
    </div>
  </section>

  <section id="at-a-glance">
    <div class="wrap">
      <p class="eyebrow">At a glance</p>
      <h2>What each game takes from GameBase</h2>
      <p class="lede">
        No two games use the same set. A small puzzle takes the loop, settings
        and skins; a construction set takes the editor shell and the studios; the
        two-player games add the online session, the relay and the network tests.
      </p>
      <div class="tablewrap">
        <table class="glance-table">
          <thead><tr><th>Game</th>${COLUMNS.map(([label]) => `<th>${label}</th>`).join("")}<th>Features</th></tr></thead>
          <tbody>
${rows}
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="final-cta">
    <div class="wrap">
      <h2>Your game could be next</h2>
      <p class="lede">
        GameMaker generates a running project with the pieces you choose, the
        same way several of these games started.
      </p>
      <div class="cta">
        <a class="btn" href="gamemaker.html">Start with GameMaker &rarr;</a>
        <a class="btn ghost" href="arcade.html">See every feature &rarr;</a>
      </div>
    </div>
  </section>
`;
  return frame({
    current: "games.html",
    title: "Games built on GameBase",
    description: "Games built on GameBase: play them, and see which GameBase features each one uses and how.",
    body,
  });
}

/** Every page this script writes, as [file name, html]. */
export function gamePages() {
  return [["games.html", indexHtml()], ...GAMES.map((game) => [gamePage(game), gameHtml(game)])];
}

async function main() {
  const check = process.argv.includes("--check");
  const stale = [];
  for (const [name, html] of gamePages()) {
    const path = resolve(root, "site", name);
    let current = null;
    try { current = (await readFile(path, "utf8")).replaceAll("\r\n", "\n"); } catch { /* a new page */ }
    if (current === html) continue;
    if (check) stale.push(name);
    else { await writeFile(path, html); console.log(`wrote site/${name}`); }
  }
  if (check && stale.length) {
    console.error(`stale game pages: ${stale.join(", ")}. Run \`node scripts/site-games.mjs\`.`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
