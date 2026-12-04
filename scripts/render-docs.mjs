// Renders the repository's Markdown documentation into the site as HTML.
//
// THE .md FILES ARE THE ONLY SOURCE. Nothing under site/docs or site-dist/docs
// is ever edited by hand -- these pages are generated on every `npm run site`
// and every `npm run build:site`, so the docs a visitor reads are the docs a
// contributor edits, and there is no second copy to drift. That is the entire
// reason this script exists; a hand-maintained HTML mirror of docs/ would be
// wrong within a month.
//
// node: builtins only, deliberately. The games repository's deploy clones this
// repo and runs build-site.mjs (which calls this) WITH NO INSTALL -- a markdown
// dependency here would silently drop the docs out of every deploy. The
// renderer below covers what our docs actually use (headings, fenced code,
// tables, lists, quotes, <details> blocks, inline code/bold/links) rather than
// all of Markdown, and the right response to a construct it mangles is to
// extend it or simplify the doc, whichever is less code.
//
// Links between published documents become links between the pages. Links to
// anything unpublished -- the journal, the design records, source files -- go to
// the public copy of the repository, so no link on a rendered page is ever dead
// and none asks the reader to sign in.

import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
// The top bar and footer menus are the ones every hand-written page carries.
import { footerNav, repositoryUrl, topNav } from "./site-nav.mjs";

const root = resolve(import.meta.dirname, "..");

// What gets published, in sidebar order. future.md and the root JOURNAL.md
// stay unpublished on purpose: they are the idea list and working record, not
// documentation, and links to them resolve to the repo instead. So do the
// genre and product plans (CANNON, MAZE, TOPDOWN, WHEELS, RACING, PLATFORMER,
// RACER-CONSTRUCTION-SET, COOP-RELAY, PROJECT-BUILDER, EDITOR-UX): they are
// design records, written before or while the thing was built.
//
// The package READMEs ARE published, since 2026-12: they are the reference
// for every import, the hand-written pages and docs/FEATURES.md both send a
// reader to them, and when they were added the repository asked for a sign-in a visitor
// to the site may not have.
const PAGES = [
  { source: "docs/README.md", out: "index.html", label: "The map" },
  // The list of everything, kept complete by tests/feature-map.test.mjs.
  { source: "docs/FEATURES.md", out: "FEATURES.html", label: "Everything in GameBase" },
  { source: "docs/QUICKSTART.md", out: "QUICKSTART.html", label: "Quickstart" },
  { source: "AGENTS.md", out: "AGENTS.html", label: "For agents" },
  { source: "docs/INTEGRATION.md", out: "INTEGRATION.html", label: "Integration" },
  { source: "docs/DETERMINISM.md", out: "DETERMINISM.html", label: "Determinism" },
  { source: "docs/TROUBLESHOOTING.md", out: "TROUBLESHOOTING.html", label: "Troubleshooting" },
  { source: "docs/WORKING-TOGETHER.md", out: "WORKING-TOGETHER.html", label: "Working together" },
  { source: "docs/CONSUMING.md", out: "CONSUMING.html", label: "Consuming the packages" },
  { source: "docs/GAMEMAKER.md", out: "GAMEMAKER.html", label: "GameMaker" },
  { source: "packages/arcade/README.md", out: "PACKAGE-ARCADE.html", label: "Reference: @ccllc/arcade" },
  { source: "packages/studio/README.md", out: "PACKAGE-STUDIO.html", label: "Reference: @ccllc/studio" },
  { source: "packages/coop/README.md", out: "PACKAGE-COOP.html", label: "Reference: @ccllc/coop" },
  { source: "packages/coop-testkit/README.md", out: "PACKAGE-COOP-TESTKIT.html", label: "Reference: @ccllc/coop-testkit" },
  { source: "packages/relay/README.md", out: "PACKAGE-RELAY.html", label: "Reference: CCLLC.Coop.Relay" },
  { source: "examples/README.md", out: "SAMPLES.html", label: "Samples" },
  { source: "docs/SETUP.md", out: "SETUP.html", label: "Publishing setup" },
  { source: "docs/PACKAGING.md", out: "PACKAGING.html", label: "Packaging standards" },
  { source: "docs/MAINTENANCE.md", out: "MAINTENANCE.html", label: "Maintenance" },
  { source: "docs/STATIC-WEB-APP.md", out: "STATIC-WEB-APP.html", label: "Static Web Apps" },
  { source: "docs/APP-SERVICE.md", out: "APP-SERVICE.html", label: "App Service" },
  // The one standard the site links to from a live page (site/shell.html).
  { source: "docs/SHELL.md", out: "SHELL.html", label: "The construction-set shell" },
  { source: "docs/GAMEBASE-APP.md", out: "GAMEBASE-APP.html", label: "The GameBase app" },
];

// Where a link to an unpublished file goes: the public copy of the repository,
// whose address scripts/site-nav.mjs owns. Until 2026-12 it was the Azure
// DevOps web view, which answers a visitor with a sign-in page.
const repoLink = (repoPath) => {
  const onDisk = resolve(root, repoPath);
  return repositoryUrl(repoPath, existsSync(onDisk) && statSync(onDisk).isDirectory());
};

// A package README writes its links to this repository out in full, to the
// Azure web view, because it is also read on the feed, far from here. Such a
// link names a file the way a relative one does, so it is resolved the same
// way: to the published guide when there is one, to the public copy when not.
const AZURE_WEB = "https://ccllc.visualstudio.com/Games/_git/GameBase?path=/";

const byRepoPath = new Map(PAGES.map((p) => [p.source, p.out]));

// ------------------------------------------------------------------- inline --

const escapeHtml = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// GitHub's heading-slug rules, because the docs' own #fragment links were
// written against them: lowercase, drop everything but word chars, spaces and
// hyphens, then turn EACH space into a hyphen (so an em dash leaves a double).
const slugify = (raw) =>
  raw
    .replace(/`/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .trim()
    .toLowerCase()
    .replace(/[^\w\- ]+/g, "")
    .replace(/ /g, "-");

// "docs" + "../AGENTS.md" -> "AGENTS.md"; "docs" + "SETUP.md" -> "docs/SETUP.md"
const resolveRepoPath = (fromDir, href) => {
  const stack = [];
  for (const part of (fromDir ? fromDir + "/" + href : href).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
};

const rewriteHref = (href, ctx) => {
  const written = href.startsWith(AZURE_WEB);
  if (!written && /^(https?:|mailto:|#)/.test(href)) return href;
  const [path, fragment] = (written ? decodeURI(href.slice(AZURE_WEB.length)) : href).split("#");
  const repoPath = resolveRepoPath(written ? "" : ctx.dir, path);
  const published = byRepoPath.get(repoPath);
  if (published) return published + (fragment ? "#" + fragment : "");
  // A hand-written page of the site: it is one directory up from the guides,
  // on the site itself, and not a file to look at in the repository.
  const sitePage = /^site\/([\w-]+\.html)$/.exec(repoPath);
  if (sitePage) return "../" + sitePage[1] + (fragment ? "#" + fragment : "");
  // GitHub gives a Markdown heading the anchor this renderer does, so a
  // fragment into an unpublished document still lands on its heading.
  return repoLink(repoPath) + (fragment && repoPath.endsWith(".md") ? "#" + fragment : "");
};

// Code spans first (their contents are literal), then autolinks, on escaped text.
const basicInline = (text) => {
  let out = "";
  let last = 0;
  const re = /`([^`]+)`/g;
  let m;
  const autolink = (s) =>
    s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>');
  while ((m = re.exec(text))) {
    out += autolink(escapeHtml(text.slice(last, m.index)));
    out += "<code>" + escapeHtml(m[1]) + "</code>";
    last = m.index + m[0].length;
  }
  out += autolink(escapeHtml(text.slice(last)));
  return out;
};

const inline = (text, ctx) => {
  // Links before emphasis, so **[X](Y)** nests as <strong><a>.
  const re = /\[((?:[^[\]]|`[^`]*`)+)\]\(([^)\s]+)\)/g;
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    out += basicInline(text.slice(last, m.index));
    out += '<a href="' + escapeHtml(rewriteHref(m[2], ctx)) + '">' + basicInline(m[1]) + "</a>";
    last = m.index + m[0].length;
  }
  out += basicInline(text.slice(last));
  // A lone * inside strong text is allowed (it is nested emphasis, handled on
  // the next line); only a ** pair terminates the strong span.
  out = out.replace(/\*\*((?:[^*]|\*(?!\*))+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(>;])\*([^*\n]+)\*(?=[\s.,;:!?)<]|$)/g, "$1<em>$2</em>");
  return out;
};

// ------------------------------------------------------------------- blocks --

const isRawHtml = (line) => /^\s*<\/?[a-zA-Z][\w-]*(\s|>|\/)/.test(line.trim());
const isListItem = (line) => /^(\s*)([-*]|\d+\.)\s+/.test(line);
const isTableDelimiter = (line) => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes("-");

const splitRow = (line) => {
  const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
  return cells.map((c) => c.trim());
};

function renderList(items, ctx) {
  // items: { indent, ordered, number, text }, in source order. A deeper
  // indent nests inside the previous item, so the <li> stays open until the
  // next sibling or the end of the level.
  let i = 0;
  const renderLevel = (indent) => {
    const ordered = items[i].ordered;
    let out = ordered
      ? (items[i].number !== 1 ? '<ol start="' + items[i].number + '">' : "<ol>")
      : "<ul>";
    let open = false;
    while (i < items.length && items[i].indent >= indent) {
      if (items[i].indent > indent) {
        out += renderLevel(items[i].indent);
        continue;
      }
      if (open) out += "</li>";
      out += "<li>" + inline(items[i].text, ctx);
      open = true;
      i += 1;
    }
    if (open) out += "</li>";
    return out + (ordered ? "</ol>" : "</ul>");
  };
  return renderLevel(items[0].indent);
}

function render(markdown, ctx) {
  const lines = markdown.split(/\r?\n/);
  const headings = [];
  let html = "";
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) { i += 1; continue; }

    // Fenced code.
    const fence = /^```(\S*)\s*$/.exec(line);
    if (fence) {
      const body = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { body.push(lines[i]); i += 1; }
      i += 1; // the closing fence
      const lang = fence[1] ? ' class="lang-' + escapeHtml(fence[1]) + '"' : "";
      html += "<pre><code" + lang + ">" + escapeHtml(body.join("\n")) + "</code></pre>";
      continue;
    }

    // Headings.
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const id = slugify(heading[2]);
      if (level >= 2 && level <= 3) headings.push({ level, id, text: slugTitle(heading[2]) });
      html += "<h" + level + (level > 1 ? ' id="' + id + '"' : "") + ">" + inline(heading[2], ctx) + "</h" + level + ">";
      i += 1;
      continue;
    }

    // Horizontal rule.
    if (/^-{3,}\s*$/.test(line)) { html += "<hr>"; i += 1; continue; }

    // Raw HTML lines (the docs' <details>/<summary> blocks) pass through;
    // the markdown BETWEEN the tags still renders normally.
    if (isRawHtml(line)) { html += line.trim(); i += 1; continue; }

    // Blockquote.
    if (/^\s*>/.test(line)) {
      const inner = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*> ?/, ""));
        i += 1;
      }
      const paragraphs = inner.join("\n").split(/\n\s*\n/).filter((p) => p.trim());
      html += "<blockquote>" + paragraphs.map((p) => "<p>" + inline(p.replace(/\n/g, " "), ctx) + "</p>").join("") + "</blockquote>";
      continue;
    }

    // Table.
    if (line.trimStart().startsWith("|") && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
      const header = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trimStart().startsWith("|")) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      html += '<div class="tablewrap"><table><thead><tr>'
        + header.map((h) => "<th>" + inline(h, ctx) + "</th>").join("")
        + "</tr></thead><tbody>"
        + rows.map((r) => "<tr>" + r.map((c, n) =>
            (n === 0 ? "<th>" : "<td>") + inline(c, ctx) + (n === 0 ? "</th>" : "</td>")).join("") + "</tr>").join("")
        + "</tbody></table></div>";
      continue;
    }

    // Lists, with nesting by indent and continuation lines folded in.
    if (isListItem(line)) {
      const items = [];
      while (i < lines.length) {
        const current = lines[i];
        if (/^\s*$/.test(current)) {
          if (i + 1 < lines.length && isListItem(lines[i + 1])) { i += 1; continue; }
          break;
        }
        const item = /^(\s*)([-*]|(\d+)\.)\s+(.*)$/.exec(current);
        if (item) {
          items.push({
            indent: item[1].length,
            ordered: item[3] !== undefined,
            number: item[3] ? Number(item[3]) : 1,
            text: item[4],
          });
          i += 1;
        } else if (/^\s+\S/.test(current) && items.length) {
          items[items.length - 1].text += " " + current.trim();
          i += 1;
        } else {
          break;
        }
      }
      html += renderList(items, ctx);
      continue;
    }

    // Paragraph: consecutive plain lines.
    const para = [];
    while (
      i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6})\s/.test(lines[i])
      && !/^```/.test(lines[i]) && !/^\s*>/.test(lines[i]) && !isRawHtml(lines[i])
      && !isListItem(lines[i]) && !/^-{3,}\s*$/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    html += "<p>" + inline(para.join(" "), ctx) + "</p>";
  }

  return { html, headings };
}

// A heading's sidebar text: markdown stripped, code kept as plain words.
const slugTitle = (raw) =>
  raw.replace(/`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();

// --------------------------------------------------------------------- page --

const chrome = ({ title, description, toc, docsNav, article, version }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — GameBase docs</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="theme-color" content="#07070a">
<link rel="icon" href="../assets/logo.svg" type="image/svg+xml">
<link rel="stylesheet" href="../assets/site.css">
<script>
/* Replays the last chosen skin's resolved custom properties BEFORE first paint.
   assets/skins.js is a deferred module -- it cannot run this early -- so without
   this, a saved light skin renders dark and then flips. */
try {
  var s = JSON.parse(localStorage.getItem("gamebase.site.skin.css") || "null");
  if (s) for (var k in s) document.documentElement.style.setProperty(k, s[k]);
} catch (e) { /* private mode, or a cache written by an older build */ }
</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>

<header class="topbar">
  <a class="brand" href="../index.html">
    <img src="../assets/logo.svg" alt="" width="30" height="30">
    <span>Game<em>Base</em></span>
  </a>
${topNav({ prefix: "../", current: "docs" })}
  <div id="skin-picker"></div>
</header>

<main id="main" class="doc">
  <div class="wrap">
    <div class="doc-grid">

      <aside class="toc">
${toc}
        <h2>All documents</h2>
        <ol>
${docsNav}
        </ol>
      </aside>

      <article>
${article}
      </article>
    </div>
  </div>
</main>

<footer>
  <div class="wrap">
    <span>GameBase ${escapeHtml(version)} — a practical foundation for browser games.</span>
${footerNav({ prefix: "../", current: "docs" })}
  </div>
</footer>

<script src="../assets/site.js"></script>
<script type="module" src="../assets/skins.js"></script>
</body>
</html>
`;

// ------------------------------------------------------------------- driver --

export async function renderDocs(outDir) {
  const manifest = JSON.parse(await readFile(resolve(root, "packages/coop/package.json"), "utf8"));
  const version = manifest.version;

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  for (const page of PAGES) {
    const markdown = await readFile(resolve(root, page.source), "utf8");
    const dir = page.source.includes("/") ? page.source.slice(0, page.source.lastIndexOf("/")) : "";
    const { html, headings } = render(markdown, { dir });

    const titleMatch = /^#\s+(.*)$/m.exec(markdown);
    const title = titleMatch ? slugTitle(titleMatch[1]) : page.label;

    const toc = headings.length
      ? "        <h2>On this page</h2>\n        <ol>\n"
        + headings.map((h) =>
            '          <li' + (h.level === 3 ? ' class="sub"' : "") + '><a href="#' + h.id + '">' + escapeHtml(h.text) + "</a></li>").join("\n")
        + "\n        </ol>"
      : "";

    const docsNav = PAGES.map((p) =>
      '          <li><a href="' + p.out + '"' + (p === page ? ' aria-current="page" class="on"' : "") + ">" + escapeHtml(p.label) + "</a></li>").join("\n");

    const article = '<p class="eyebrow">' + escapeHtml(page.source) + "</p>\n" + html;

    await writeFile(join(outDir, page.out), chrome({
      title,
      description: title + " — GameBase documentation, generated from " + page.source + ".",
      toc,
      docsNav,
      article,
      version,
    }));
  }

  console.log("  rendered " + PAGES.length + " docs pages -> " + outDir);
}

// CLI: render into site/docs for local serving. Gitignored; regenerated on
// every `npm run site`.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname, "render-docs.mjs")) {
  await renderDocs(resolve(root, "site/docs"));
}
