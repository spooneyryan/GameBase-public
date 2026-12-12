// Composable generated-project files.
//
// Feature-specific examples live in demo-recipes.mjs. This file owns only the
// project shell, dependency roles, navigation, and guide chrome shared by every
// demo.

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { createAgentGuide } from "./agent-guide.mjs";
import { cloneReadmeSection, linkRelayProject } from "./clone-links.mjs";
import { arcadeImportMap, createDemoFiles } from "./demo-recipes.mjs";

const json = (value) => JSON.stringify(value, null, 2) + "\n";
const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#39;");

function dependenciesFor(selection, major, links) {
  const dependencies = {};
  const devDependencies = selection.shell.id === "vite-ts" ? {
    "@types/node": "^22.9.0",
    typescript: "^5.6.3",
    vite: "^5.4.10",
  } : {};

  for (const pkg of selection.packages) {
    if (pkg.ecosystem !== "npm") continue;
    const destination = pkg.role === "development" ? devDependencies : dependencies;
    // A feature may raise the floor to the version that first carried its
    // contract. The `-0` suffix admits that version's prereleases too, so the
    // project installs from the dev channel until the stable release exists,
    // then resolves the stable automatically — npm prefers the higher version.
    const range = pkg.minVersion ? `^${pkg.minVersion}-0` : `^${major}.0.0`;
    destination[pkg.name] = pkg.name.startsWith("@ccllc/") ? range : pkg.version;
  }
  // Linked to the clone, a range means nothing: each package is a path, and
  // the list includes the peers a feed install would have fetched unasked.
  for (const link of links?.npm ?? []) {
    (link.role === "development" ? devDependencies : dependencies)[link.name] = link.spec;
  }
  for (const dependency of selection.externalDependencies) dependencies[dependency.name] = dependency.range;
  if (selection.features.some((feature) => feature.id.startsWith("studio."))) {
    devDependencies["@types/react"] = "^19.0.0";
    devDependencies["@types/react-dom"] = "^19.0.0";
  }

  return {
    dependencies: Object.fromEntries(Object.entries(dependencies).sort()),
    devDependencies: Object.fromEntries(Object.entries(devDependencies).sort()),
  };
}

function packageFile(selection, project, major, links) {
  const { dependencies, devDependencies } = dependenciesFor(selection, major, links);
  const scripts = selection.shell.id === "vite-ts" ? {
    dev: "vite",
    build: "tsc -p tsconfig.json && vite build",
    preview: "vite preview",
    test: "node --test \"tests/**/*.test.mjs\"",
  } : {
    stage: "node scripts/stage-arcade.mjs",
    dev: "npm run stage && node scripts/serve.mjs",
    build: "npm run stage",
    test: "node --test \"tests/**/*.test.mjs\"",
  };
  if (selection.packages.some((pkg) => pkg.ecosystem === "nuget")) {
    scripts.pretest = "tsc -p tsconfig.build.json";
    scripts["test:sim"] = "npm run pretest && node --test tests/sim.test.mjs";
    scripts["test:match"] = "npm run pretest && node --test tests/match.test.mjs";
    scripts.serve = "dotnet run --project host";
  }
  return json({ name: project.slug, private: true, type: "module", scripts, dependencies, devDependencies });
}

function mainPage(project, demos, importMap = null) {
  const cards = demos.length > 0
    ? demos.map((demo) => `        <a class="demo-card" href="./demos/${demo.id}/">\n          <strong>${demo.label}</strong>\n          <span>${demo.summary}</span>\n        </a>`).join("\n")
    : "        <p>No feature demos were selected. Add a feature and generate again to receive its focused example.</p>";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(project.name)}</title>
    <link rel="stylesheet" href="./src/styles.css" />${importMap ? `\n    <script type="importmap">${JSON.stringify({ imports: importMap }, null, 2)}</script>` : ""}
  </head>
  <body>
    <main class="home-shell">
      <p class="eyebrow">GameBase starter</p>
      <h1>${escapeHtml(project.name)}</h1>
      <p class="lede">Your project is ready. Each selected capability has a small runnable demo and a guide that explains how to move the code into your game.</p>
      <section class="demo-grid" aria-label="Selected feature demos">
${cards}
      </section>
    </main>
  </body>
</html>
`;
}

function feedReadmeSection() {
  return "GameBase packages come from a private Azure Artifacts feed. The committed `.npmrc` contains only the feed address, never a credential. If this machine has not authenticated before:\n\n```bash\nnpx vsts-npm-auth -config .npmrc\n```";
}

function readme(project, selection, links) {
  const requested = selection.requestedFeatures.length > 0
    ? selection.requestedFeatures.map((feature) => {
      const id = selection.demos.find((demo) => demo.featureId === feature.id)?.id;
      return `- **${feature.label}** — [open its demo](./demos/${id}/index.html)`;
    }).join("\n")
    : "- No optional features selected.";
  const automatic = selection.automaticFeatures.length > 0
    ? "\n## Added automatically\n\n" + selection.automaticFeatures.map((feature) => `- ${feature.label}, required by ${feature.requiredBy.join(", ")}`).join("\n") + "\n"
    : "";
  const caveats = selection.caveats.length > 0
    ? selection.caveats.map((item) => `- **${item.level}:** ${item.text}`).join("\n")
    : "- None for this selection.";
  const hasRelay = selection.packages.some((pkg) => pkg.ecosystem === "nuget");
  const runDescription = selection.shell.id === "vite-ts" ? "Open the URL Vite prints." : "Open the local URL the static server prints. The dev command stages the installed arcade runtime first.";
  return `# ${project.name}

Generated by the GameBase Project Builder. The project is deliberately not installed for you: review \`package.json\`, ${links ? "" : "authenticate to the private feed on this machine, "}then install.

## Start here

\`\`\`bash
npm install
npm run dev
\`\`\`

${runDescription} The home page links to one runnable, documented demo for every capability you explicitly selected.

${links ? cloneReadmeSection(links) : feedReadmeSection()}

## Your demos

${requested}
${automatic}
## Caveats to keep

${caveats}

## Useful commands

- \`npm run dev\` — development server and demo index.
- \`npm run build\` — typecheck and production build.
- \`npm test\` — generated offline tests.${hasRelay ? "\n- `npm run serve` — run the .NET static host and co-op relay after building." : ""}

## Project layout

- \`src/\` is the neutral game entry point and shared visual style.
- \`demos/<feature>/\` keeps each example isolated and easy to copy.
- Every demo page contains **What it does**, **Run it**, **How it works**, **Caveats**, **Use it in your game**, and **Read next**.
- \`builder-selection.json\` records the choices and consequences that produced this folder.
- \`AGENTS.md\` teaches an implementation agent the selected project, architectural rules, every available feature, and the public API surface demonstrated for each one.
`;
}

function sharedStyles() {
  return `:root {
  color: #e9f0ff;
  background: #07111f;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  font-synthesis: none;
}
* { box-sizing: border-box; }
body { margin: 0; min-width: 320px; min-height: 100vh; background: radial-gradient(circle at 20% 0%, #16335a 0, transparent 38rem), #07111f; }
a { color: inherit; }
.home-shell, .guide { width: min(1100px, calc(100% - 2rem)); margin: 0 auto; padding: 4rem 0 6rem; }
.eyebrow { color: #65d6c3; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
h1 { margin: .2rem 0 1rem; font-size: clamp(2.4rem, 8vw, 5.6rem); line-height: .95; }
.lede { max-width: 48rem; color: #b9c8dd; font-size: 1.15rem; line-height: 1.7; }
.demo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1rem; margin-top: 2.5rem; }
.demo-card { display: grid; gap: .65rem; min-height: 9rem; padding: 1.25rem; text-decoration: none; border: 1px solid #294664; border-radius: 1rem; background: #0d1c2fdd; transition: transform .15s ease, border-color .15s ease; }
.demo-card:hover { transform: translateY(-2px); border-color: #65d6c3; }
.demo-card span, .guide p, .guide li { color: #b9c8dd; line-height: 1.65; }
.demo-top { display: flex; justify-content: space-between; gap: 1rem; align-items: center; }
.back { color: #65d6c3; text-decoration: none; font-weight: 750; }
.stage { margin: 2rem 0; min-height: 18rem; padding: 1rem; border: 1px solid #294664; border-radius: 1rem; background: #050b13; overflow: hidden; }
.stage canvas { display: block; width: 100%; max-height: 32rem; border-radius: .6rem; background: #0a1524; }
.stage canvas:focus-visible { outline: 3px solid #65d6c3; outline-offset: 3px; }
.stage button, .stage input, .stage select { font: inherit; }
.stage button { padding: .7rem 1rem; border: 0; border-radius: .55rem; color: #06101d; background: #65d6c3; font-weight: 800; cursor: pointer; }
.play-hint { margin: 0 0 1rem; }
.control-deck { display: grid; grid-template-columns: 1fr auto 1fr; gap: 1rem; align-items: center; margin: 1rem auto; max-width: 42rem; }
.control-cluster { display: grid; gap: .4rem; justify-items: center; color: #b9c8dd; }
.control-grid { display: grid; grid-template-columns: repeat(4, minmax(2.6rem, 1fr)); gap: .35rem; width: 100%; }
.control-grid button, .fire-control { touch-action: none; user-select: none; }
.control-grid button.is-held, .fire-control.is-held { color: #fff; background: #d95d45; transform: translateY(1px); }
.fire-control { min-width: 5rem; min-height: 3.5rem; }
.demo-controls { display: flex; flex-wrap: wrap; gap: .75rem; align-items: center; margin-bottom: 1rem; }
.demo-controls label { display: flex; gap: .6rem; align-items: center; color: #b9c8dd; }
.demo-controls input { accent-color: #65d6c3; }
.guide-section { margin-top: 2.25rem; padding-top: 1.25rem; border-top: 1px solid #294664; }
pre { overflow: auto; padding: 1rem; border-radius: .75rem; color: #dcecff; background: #02070d; line-height: 1.55; }
code { font-family: "Cascadia Code", "SFMono-Regular", Consolas, monospace; }
.status { color: #65d6c3; font-weight: 700; }
@media (max-width: 680px) { .control-deck { grid-template-columns: 1fr; } }
`;
}

function viteConfig(demos, { hasReact, hasRelay, linked }) {
  const inputs = [
    '      home: resolve(__dirname, "index.html"),',
    ...demos.map((demo) => `      "demo-${demo.id}": resolve(__dirname, "demos/${demo.id}/index.html"),`),
  ].join("\n");
  return `import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  // Relative assets keep the built project working under a virtual directory.
  base: "./",
  build: {
    target: "es2022",
${hasRelay ? '    outDir: resolve(__dirname, "host/wwwroot"),\n    emptyOutDir: true,\n' : ""}
    // Vite only discovers one HTML entry by default. Listing every selected
    // demo is what makes the production build contain the same pages as dev.
    rollupOptions: { input: {
${inputs}
    } },
  },${hasReact ? "\n  // TSX is compiled by Vite; React remains a host-owned peer dependency." : ""}${hasReact && linked ? `
  // GameBase is linked from a clone, and a linked package resolves its own
  // imports from where it really lives. The clone has a node_modules too, so
  // without this Studio takes React from there and the page gets two copies:
  // an "Invalid hook call" the moment an editor opens.
  resolve: { dedupe: ["react", "react-dom"] },` : ""}
});
`;
}

/**
 * What a build writes into the project and nobody commits. The relay host's
 * lines are the co-op preset's (templates/game/.gitignore): Vite builds the
 * page into host/wwwroot, and `dotnet build` writes bin/ and obj/ beside
 * Host.csproj. This list once had only the first, and a game's first
 * `git add -A` after `npm run serve` took the other two.
 */
function gitignore({ plain, hasRelay }) {
  return [
    "node_modules/",
    plain ? "vendor/" : "dist/",
    ...(hasRelay ? ["host/wwwroot/", "host/bin/", "host/obj/"] : []),
  ].join("\n") + "\n";
}

function tsconfig({ linked }) {
  return json({
    compilerOptions: {
      // Linked to the clone, a package's types must still resolve React and
      // its other peers from THIS project. Following the link to the clone
      // finds the clone's copies instead. (JSON carries no comments; the
      // README's note on the link says the same.)
      ...(linked ? { preserveSymlinks: true } : {}),
      target: "ES2022",
      useDefineForClassFields: true,
      module: "ESNext",
      lib: ["ES2022", "DOM", "DOM.Iterable"],
      skipLibCheck: true,
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      resolveJsonModule: true,
      isolatedModules: true,
      noEmit: true,
      jsx: "react-jsx",
      strict: true,
      noUncheckedIndexedAccess: true,
    },
    include: ["src", "demos", "vite.config.ts"],
  });
}

function stageArcadeScript() {
  return `// Copy the installed browser runtime into this project's served tree.
// Import maps can map names, but a browser still needs real files at URLs.
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runtimeOnly } from "@ccllc/arcade/deploy";

const packageRoot = dirname(fileURLToPath(import.meta.resolve("@ccllc/arcade/package.json")));
const destination = resolve(import.meta.dirname, "../vendor/arcade");
await mkdir(dirname(destination), { recursive: true });
await rm(destination, { recursive: true, force: true });
await cp(packageRoot, destination, { recursive: true, filter: runtimeOnly });
console.log("staged @ccllc/arcade -> vendor/arcade");
`;
}

function staticServerScript() {
  return `// Tiny loopback static server for the no-bundler shell.
import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const host = "127.0.0.1";
const port = Number(process.env.PORT || 5173);
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8" };

createServer(async (request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url || "/", "http://localhost").pathname);
  } catch {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end("bad request");
    return;
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const path = resolve(join(root, normalize(pathname)));
  if (path !== root && !path.startsWith(root + sep)) { response.writeHead(403); response.end("forbidden"); return; }
  try {
    const info = await stat(path);
    if (info.isDirectory()) {
      // A directory is a page's address, not a file. Redirect to its index
      // rather than opening a read stream on it -- the stream's EISDIR is
      // an unhandled 'error' event, and one stray extensionless URL used
      // to take the whole server down with it.
      response.writeHead(301, { location: pathname + "/" });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream", "content-length": info.size, "cache-control": "no-cache" });
    const file = createReadStream(path);
    file.on("error", () => response.destroy());
    file.pipe(response);
  } catch {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("not found");
  }
}).listen(port, host, () => console.log("Game -> http://" + host + ":" + port + "/"));
`;
}

async function relayFiles(rootDir, project, major, links) {
  const replacements = {
    __GAME_NAME__: project.name,
    __GAME_SLUG__: project.slug,
    __GAME_TOKEN__: project.token,
    __GAME_NAMESPACE__: project.namespace,
    __GB_MAJOR__: major,
  };
  const paths = [
    // nuget.config exists only to reach the feed; a linked host restores
    // nothing from it.
    ...(links ? [] : ["nuget.config"]),
    "host/Host.csproj",
    "host/Program.cs",
    "host/Properties/launchSettings.json",
    "src/sim.ts",
    "src/input.ts",
    "tests/sim.test.mjs",
    "tests/match.test.mjs",
    "tsconfig.build.json",
  ];
  const files = [];
  for (const path of paths) {
    let content = await readFile(resolve(rootDir, "templates/game", path), "utf8");
    if (path === "tsconfig.build.json") {
      content = content.replace('"noEmit": false,', '"noEmit": false,\n    "allowImportingTsExtensions": false,');
    }
    if (path === "host/Host.csproj" && links) content = linkRelayProject(content, links, major);
    for (const [token, value] of Object.entries(replacements)) {
      const safeValue = path === "host/Program.cs" && token === "__GAME_NAME__"
        ? value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')
        : value;
      content = content.split(token).join(safeValue);
    }
    files.push({ path, content, owner: "coop-session" });
  }
  return files;
}

export async function createProjectFiles({ rootDir, catalog, selection, project, major, links = null }) {
  if (!["vite-ts", "plain-esm"].includes(selection.shell.id)) throw new Error("No generated shell recipe for " + selection.shell.id);
  const demos = selection.demos.map((selected) => {
    const feature = catalog.features.find((item) => item.id === selected.featureId);
    return { ...selected, label: feature.label, summary: feature.summary };
  });
  const selectionRecord = {
    schemaVersion: 1,
    generatedBy: "GameBase Project Builder",
    shell: selection.shell,
    packagesFrom: selection.packagesFrom.id,
    // Paths only, and relative wherever one exists: this file is committed.
    ...(links ? { linkedTo: links.root, links: Object.fromEntries(links.npm.map((link) => [link.name, link.spec])) } : {}),
    requestedFeatures: selection.requestedFeatures,
    automaticFeatures: selection.automaticFeatures,
    packages: selection.packages,
    requirements: selection.requirements,
    caveats: selection.caveats.map(({ id, level, kind, text }) => ({ id, level, kind, text })),
    demos: demos.map(({ featureId, id, label }) => ({ featureId, id, label })),
  };
  const hasReact = selection.features.some((feature) => feature.id.startsWith("studio."));
  const hasRelay = selection.packages.some((pkg) => pkg.ecosystem === "nuget");
  const plain = selection.shell.id === "plain-esm";
  // One list renders both this page's map and every demo page's — see
  // arcadeImportMap for the drift that made it one list.
  const importMap = plain ? arcadeImportMap("./vendor/") : null;
  const files = [
    { path: ".gitignore", content: gitignore({ plain, hasRelay }), owner: selection.shell.id },
    // The feed's route. Linked to the clone, no name is ever looked up.
    ...(links ? [] : [{ path: ".npmrc", content: await readFile(resolve(rootDir, "templates/game/.npmrc"), "utf8"), owner: "private-feed" }]),
    { path: "package.json", content: packageFile(selection, project, major, links), owner: selection.shell.id },
    { path: "README.md", content: readme(project, selection, links), owner: "guide" },
    { path: "AGENTS.md", content: createAgentGuide({ catalog, selection, project, links }), owner: "agent-guide" },
    { path: "builder-selection.json", content: json(selectionRecord), owner: "catalog" },
    { path: "index.html", content: mainPage(project, demos, importMap), owner: selection.shell.id },
    { path: "src/styles.css", content: sharedStyles(), owner: selection.shell.id },
    { path: "tests/generated.test.mjs", content: `import test from "node:test";\nimport assert from "node:assert/strict";\nimport { readFile } from "node:fs/promises";\n\ntest("the builder selection remains readable", async () => {\n  const selection = JSON.parse(await readFile(new URL("../builder-selection.json", import.meta.url), "utf8"));\n  assert.equal(selection.generatedBy, "GameBase Project Builder");\n  assert.ok(Array.isArray(selection.requestedFeatures));\n});\n`, owner: selection.shell.id },
    ...createDemoFiles({ selection, demos }),
  ];
  if (plain) {
    files.push(
      { path: "scripts/stage-arcade.mjs", content: stageArcadeScript(), owner: "plain-esm" },
      { path: "scripts/serve.mjs", content: staticServerScript(), owner: "plain-esm" },
    );
  } else {
    files.push(
      { path: "tsconfig.json", content: tsconfig({ linked: Boolean(links) }), owner: "vite-ts" },
      { path: "vite.config.ts", content: viteConfig(demos, { hasReact, hasRelay, linked: Boolean(links) }), owner: "vite-ts" },
    );
  }
  if (selection.packages.some((pkg) => pkg.ecosystem === "nuget")) files.push(...await relayFiles(rootDir, project, major, links));
  return files;
}
