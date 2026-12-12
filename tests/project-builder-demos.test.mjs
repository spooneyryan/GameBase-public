// Every demo GameMaker writes into a TypeScript project, typechecked the way
// that project's own `npm run build` checks it: under the tsconfig.json the
// generator wrote, which is strict with `noUncheckedIndexedAccess`, against
// the packages the project links.
//
// Nothing checked this until a game made with `arcade.hud` stopped at its
// first build on sixteen errors in the HUD designer demo, and the two wheels
// demos had a dozen each. A recipe is one text written as demo.js for plain
// browser modules and as demo.ts for Vite, so `node --check` passing proves
// nothing about the second.
//
// The project is assembled the way a `--local` one is: the plan's own
// tsconfig.json and demos in a temporary folder outside any repository, and
// node_modules holding links into this clone, as npm makes for a `file:`
// dependency. Arcade is plain JavaScript and is ready as cloned. Coop and
// studio are compiled, and whether this clone has built them is the
// machine's business, so their demos wait for `npm run build:npm` with a
// visible skip rather than a failure.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { planProject } from "../scripts/project-builder/generator.mjs";
import { PROJECT_ROOT, loadCatalog } from "../scripts/project-builder/catalog.mjs";
import { resolveSelection } from "../scripts/project-builder/resolver.mjs";
import { CLONE_BUILD_COMMANDS } from "../scripts/project-builder/clone-links.mjs";

const fromClone = createRequire(join(PROJECT_ROOT, "package.json"));
const ts = fromClone("typescript");

const roots = [];
test.after(async () => {
  // fs.rm removes a link and never what it points at, so the clone's
  // packages are safe; they are named here because that is the risk.
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

/**
 * Two Vite projects linked to this clone that between them choose every
 * feature with a TypeScript demo: one whose features need only arcade, and
 * one whose features need a compiled package. A recipe's text does not
 * depend on what else was chosen, so two projects write the same demos as
 * one project per feature would.
 */
async function demoPlans() {
  const catalog = await loadCatalog();
  const compiled = new Set(catalog.packages.filter((pkg) => pkg.build).map((pkg) => pkg.name));
  const featureIds = { arcade: [], compiled: [] };
  for (const feature of catalog.features) {
    if (!feature.demo || !feature.supportedShells.includes("vite-ts")) continue;
    const selection = resolveSelection(catalog, { shellId: "vite-ts", featureIds: [feature.id], packagesFrom: "clone" });
    featureIds[selection.packages.some((pkg) => compiled.has(pkg.name)) ? "compiled" : "arcade"].push(feature.id);
  }
  const plan = (ids) => planProject({
    targetDir: join(tmpdir(), "gamebase-demo-typecheck-plan"),
    displayName: "Demo Typecheck",
    shellId: "vite-ts",
    featureIds: ids,
    packagesFrom: "clone",
    catalog,
  });
  return {
    arcade: { featureIds: featureIds.arcade, plan: await plan(featureIds.arcade) },
    compiled: { featureIds: featureIds.compiled, plan: await plan(featureIds.compiled) },
  };
}

const plansReady = demoPlans();

/** The installed copy of a third-party package, from this clone's own install. */
function installed(name) {
  return dirname(fromClone.resolve(name + "/package.json"));
}

async function link(root, name, target) {
  const path = join(root, "node_modules", name);
  await mkdir(dirname(path), { recursive: true });
  // A junction on Windows needs no elevation; elsewhere the type is ignored.
  await symlink(target, path, "junction");
}

/**
 * React's DOM bindings carry no types, and a generated project installs
 * @types/react-dom for them. This clone does not, so when it is missing the
 * one entry point a demo imports is declared here as that package declares
 * it. Everything else a demo touches is the real declaration.
 */
async function reactDomTypes(root) {
  try {
    await link(root, "@types/react-dom", installed("@types/react-dom"));
    return;
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
  }
  const directory = join(root, "node_modules", "@types", "react-dom");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "package.json"), JSON.stringify({ name: "@types/react-dom", version: "0.0.0", types: "index.d.ts" }));
  await writeFile(join(directory, "index.d.ts"), "export {};\n");
  await writeFile(join(directory, "client.d.ts"), [
    'import type { ReactNode } from "react";',
    "export interface Root { render(children: ReactNode): void; unmount(): void; }",
    "export function createRoot(container: Element | DocumentFragment): Root;",
    "",
  ].join("\n"));
}

/**
 * Write a plan's tsconfig.json and demos into a temporary project, link what
 * it links, and typecheck it. Returns the files checked and every
 * diagnostic as `path:line TScode message`.
 */
async function typecheck(plan) {
  const root = await mkdtemp(join(tmpdir(), "gamebase-demo-typecheck-"));
  roots.push(root);
  const tsconfig = plan.files.find((file) => file.path === "tsconfig.json").content;
  await writeFile(join(root, "tsconfig.json"), tsconfig);
  for (const file of plan.files) {
    if (!/^demos\/[^/]+\/demo\.tsx?$/.test(file.path)) continue;
    await mkdir(dirname(join(root, file.path)), { recursive: true });
    await writeFile(join(root, file.path), file.content);
  }
  for (const pkg of plan.links.npm) await link(root, pkg.name, resolve(PROJECT_ROOT, pkg.directory));
  for (const name of ["react", "react-dom", "@types/react"]) await link(root, name, installed(name));
  await reactDomTypes(root);

  // The project's own include list, less vite.config.ts: it needs Vite's
  // types, which this clone does not install, and it is not a demo.
  const parsed = ts.parseJsonConfigFileContent(JSON.parse(tsconfig), ts.sys, root);
  assert.deepEqual(parsed.errors, [], "the generated tsconfig.json parses");
  const files = parsed.fileNames.filter((file) => !file.endsWith("vite.config.ts"));
  const problems = ts.getPreEmitDiagnostics(ts.createProgram(files, parsed.options)).map((diagnostic) => {
    const where = diagnostic.file
      ? relative(root, diagnostic.file.fileName).replaceAll("\\", "/") + ":" +
        (diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1)
      : "(project)";
    return where + " TS" + diagnostic.code + " " + ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
  });
  return { checked: files.map((file) => relative(root, file).replaceAll("\\", "/")), problems };
}

test("every demo over arcade alone passes the generated project's strict tsc", async () => {
  const { featureIds, plan } = (await plansReady).arcade;
  assert.deepEqual(plan.links.compiled, [], "these demos link nothing compiled");
  const { checked, problems } = await typecheck(plan);

  // One demo per feature, the three that once failed among them, so a run
  // that found no files cannot pass for a clean one.
  assert.equal(checked.length, featureIds.length, featureIds.length + " features, " + checked.length + " demos checked");
  for (const path of ["demos/hud-designer/demo.ts", "demos/moon-rover/demo.ts", "demos/trials-bike/demo.ts"]) {
    assert.ok(checked.includes(path), path + " was typechecked");
  }
  assert.deepEqual(problems, [], "generated demos fail tsc:\n" + problems.join("\n"));
});

test("every demo over a compiled package (coop, studio) passes it too, once the clone has built them", async (t) => {
  const { featureIds, plan } = (await plansReady).compiled;
  assert.ok(featureIds.length > 0, "some demos link coop or studio");
  if (plan.links.unbuilt.length > 0) {
    t.skip(plan.links.unbuilt.map((item) => item.name + " is " + item.state).join(", ") +
      "; run " + CLONE_BUILD_COMMANDS.join(" and ") + " in this clone to check these demos");
    return;
  }
  const { checked, problems } = await typecheck(plan);
  assert.equal(checked.length, featureIds.length, featureIds.length + " features, " + checked.length + " demos checked");
  assert.ok(checked.some((path) => path.endsWith(".tsx")), "the React editors were typechecked");
  assert.deepEqual(problems, [], "generated demos fail tsc:\n" + problems.join("\n"));
});
