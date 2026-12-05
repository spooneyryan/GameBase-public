// Shared project planning and atomic writing for every Project Builder front end.
//
// The CLI and browser wizard are intentionally thin: they resolve choices,
// ask this module for an immutable plan, and hand that plan back here to write.
// Keeping path validation and staging in one place means a new UI cannot grow a
// second, subtly less safe scaffolder.

import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { createAgentGuide } from "./agent-guide.mjs";
import { PROJECT_ROOT, loadCatalog } from "./catalog.mjs";
import { cloneBuildProblem, linkStagedTemplate, planCloneLinks } from "./clone-links.mjs";
import { resolveSelection } from "./resolver.mjs";
import { createProjectFiles } from "./project-files.mjs";

const TEXT_FILE = /\.(?:ts|tsx|js|jsx|mjs|json|html|css|cs|csproj|md|config|npmrc|gitignore)$/;

export class GenerationError extends Error {
  constructor(message, code = "generation-error") {
    super(message);
    this.name = "GenerationError";
    this.code = code;
  }
}

/** `My Game` -> `my-game`. Safe for npm names, folders, and pairing tokens. */
export function slugify(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "my-game";
}

/** `my-game` -> `MyGame`. C# namespace segments cannot contain hyphens. */
export function namespaceFromSlug(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("") || "Game";
}

export function defaultDisplayName(target) {
  return basename(target)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

async function currentMajor(rootDir) {
  const body = await readFile(resolve(rootDir, "Directory.Build.props"), "utf8");
  const major = body.match(/<Version>(\d+)\./)?.[1];
  if (!major) throw new GenerationError("Could not read the GameBase major version.", "version-unavailable");
  return major;
}

function identity({ targetDir, displayName }) {
  const name = String(displayName || defaultDisplayName(targetDir))
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "My Game";
  const slug = slugify(name);
  return { name, slug, namespace: namespaceFromSlug(slug), token: slug };
}

function targetPath(targetDir, cwd) {
  if (!targetDir || !String(targetDir).trim()) {
    throw new GenerationError("Choose a project folder.", "target-required");
  }
  return resolve(cwd, String(targetDir));
}

function replacementMap(project, major) {
  return {
    __GAME_NAME__: project.name,
    __GAME_SLUG__: project.slug,
    __GAME_TOKEN__: project.token,
    __GAME_NAMESPACE__: project.namespace,
    __GB_MAJOR__: major,
  };
}

function replaceTokens(body, replacements) {
  let result = body;
  for (const [token, value] of Object.entries(replacements)) result = result.split(token).join(value);
  return result;
}

function publicPlan(plan) {
  return {
    schemaVersion: plan.schemaVersion,
    mode: plan.mode,
    targetDir: plan.targetDir,
    project: plan.project,
    shell: plan.selection?.shell ?? null,
    packagesFrom: plan.selection?.packagesFrom ?? null,
    // The clone's own folder is for the review screen. It is in no generated
    // file: those carry the relative path, which names nobody's machine.
    clone: plan.links ? {
      directory: plan.links.cloneDir,
      linkedAs: plan.links.root,
      links: [
        ...plan.links.npm.map((link) => ({ name: link.name, path: link.spec })),
        ...plan.links.relay.map((item) => ({ name: item.file, path: item.include })),
      ],
      unbuilt: plan.links.unbuilt,
    } : null,
    requestedFeatures: plan.selection?.requestedFeatures ?? [],
    automaticFeatures: plan.selection?.automaticFeatures ?? [],
    packages: plan.selection?.packages ?? [],
    externalDependencies: plan.selection?.externalDependencies ?? [],
    caveats: plan.selection?.caveats ?? [],
    demos: plan.selection?.demos ?? [],
    files: plan.files?.map((file) => file.path) ?? [],
    sourceTemplate: plan.sourceTemplate ? relative(PROJECT_ROOT, plan.sourceTemplate).replaceAll("\\", "/") : null,
  };
}

/** Plan the historical co-op preset without writing it. */
export async function planLegacyProject({
  targetDir,
  displayName,
  packagesFrom = "feed",
  cwd = process.cwd(),
  rootDir = PROJECT_ROOT,
} = {}) {
  const absoluteTarget = targetPath(targetDir, cwd);
  const project = identity({ targetDir: absoluteTarget, displayName });
  const major = await currentMajor(rootDir);
  const catalog = await loadCatalog({ rootDir });
  const selection = resolveSelection(catalog, { featureIds: ["coop.session"], packagesFrom });
  const sourceTemplate = resolve(rootDir, "templates/game");
  let links = null;
  if (packagesFrom === "clone") {
    // The preset is a template, not a selection: what it depends on is
    // whatever its own manifest says, arcade included.
    const manifest = JSON.parse(await readFile(resolve(sourceTemplate, "package.json"), "utf8"));
    const roles = {};
    for (const name of Object.keys(manifest.devDependencies ?? {})) roles[name] = "development";
    for (const name of Object.keys(manifest.dependencies ?? {})) roles[name] = "runtime";
    links = await planCloneLinks({
      rootDir,
      targetDir: absoluteTarget,
      catalog,
      npmNames: Object.keys(roles).filter((name) => name.startsWith("@ccllc/")),
      roles,
      relay: true,
    });
  }
  const plan = {
    schemaVersion: 1,
    mode: "legacy-coop",
    targetDir: absoluteTarget,
    project,
    major,
    selection: { packagesFrom: selection.packagesFrom },
    links,
    replacements: replacementMap(project, major),
    sourceTemplate,
    files: [{ path: "AGENTS.md", content: createAgentGuide({ catalog, selection, project, legacy: true, links }), owner: "agent-guide" }],
  };
  return Object.assign(plan, { summary: publicPlan(plan) });
}

/** Plan a composable project without touching the requested output folder. */
export async function planProject({
  targetDir,
  displayName,
  shellId = "auto",
  featureIds = [],
  packagesFrom = "feed",
  cwd = process.cwd(),
  rootDir = PROJECT_ROOT,
  catalog,
} = {}) {
  const absoluteTarget = targetPath(targetDir, cwd);
  const project = identity({ targetDir: absoluteTarget, displayName });
  const loadedCatalog = catalog ?? await loadCatalog({ rootDir });
  const selection = resolveSelection(loadedCatalog, { shellId, featureIds, packagesFrom });
  if (!selection.canGenerate) {
    throw new GenerationError(
      "This selection cannot be generated:\n- " + selection.conflicts.map((item) => item.message).join("\n- "),
      "selection-conflict",
    );
  }
  const major = await currentMajor(rootDir);
  const npmPackages = selection.packages.filter((pkg) => pkg.ecosystem === "npm");
  const links = selection.packagesFrom.id === "clone"
    ? await planCloneLinks({
        rootDir,
        targetDir: absoluteTarget,
        catalog: loadedCatalog,
        npmNames: npmPackages.map((pkg) => pkg.name),
        roles: Object.fromEntries(npmPackages.map((pkg) => [pkg.name, pkg.role])),
        relay: selection.packages.some((pkg) => pkg.ecosystem === "nuget"),
      })
    : null;
  const files = await createProjectFiles({ rootDir, catalog: loadedCatalog, selection, project, major, links });
  validateFilePlan(files);
  const plan = {
    schemaVersion: 1,
    mode: "composable",
    targetDir: absoluteTarget,
    project,
    major,
    selection,
    links,
    files,
  };
  return Object.assign(plan, { summary: publicPlan(plan) });
}

function safeRelativePath(value) {
  if (!value || isAbsolute(value)) return false;
  const normalized = value.replaceAll("\\", "/");
  return !normalized.split("/").some((part) => part === ".." || part === "");
}

export function validateFilePlan(files) {
  const paths = new Set();
  for (const file of files) {
    if (!safeRelativePath(file.path)) {
      throw new GenerationError("Unsafe generated path: " + file.path, "unsafe-generated-path");
    }
    if (paths.has(file.path)) {
      throw new GenerationError("Two recipes own the generated path " + file.path, "duplicate-generated-path");
    }
    if (typeof file.content !== "string") {
      throw new GenerationError("Generated file has no text content: " + file.path, "invalid-generated-file");
    }
    paths.add(file.path);
  }
}

async function directoryState(path) {
  try {
    const info = await stat(path);
    if (!info.isDirectory()) return "not-directory";
    return (await readdir(path)).length === 0 ? "empty" : "nonempty";
  } catch (error) {
    if (error.code === "ENOENT") return "missing";
    throw error;
  }
}

async function rewriteTemplateFiles(directory, replacements) {
  let rewritten = 0;
  for (const entry of await readdir(directory, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath ?? entry.path, entry.name);
    if (!TEXT_FILE.test(entry.name) && ![".gitignore", ".npmrc"].includes(entry.name)) continue;
    const before = await readFile(path, "utf8");
    const after = replaceTokens(before, replacements);
    if (after === before) continue;
    await writeFile(path, after, "utf8");
    rewritten += 1;
  }
  return rewritten;
}

async function writeFiles(stageDir, files) {
  for (const file of files) {
    const destination = resolve(stageDir, file.path);
    const inside = destination === stageDir || destination.startsWith(stageDir + sep);
    if (!inside) throw new GenerationError("Generated path escaped the staging folder: " + file.path, "unsafe-generated-path");
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, "utf8");
  }
}

async function requireUnusedPaths(stageDir, files) {
  for (const file of files) {
    try {
      await stat(resolve(stageDir, file.path));
      throw new GenerationError("A template and generated recipe both own " + file.path, "duplicate-generated-path");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
}

async function verifyStage(stageDir) {
  const packageJson = JSON.parse(await readFile(resolve(stageDir, "package.json"), "utf8"));
  if (!packageJson.name || !packageJson.scripts) {
    throw new GenerationError("Generated package.json is missing its name or scripts.", "invalid-output");
  }

  for (const entry of await readdir(stageDir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath ?? entry.path, entry.name);
    if (!TEXT_FILE.test(entry.name) && ![".gitignore", ".npmrc"].includes(entry.name)) continue;
    const body = await readFile(path, "utf8");
    const token = body.match(/__[A-Z_]+__/);
    if (token) throw new GenerationError("Unresolved template token " + token[0] + " in " + relative(stageDir, path), "invalid-output");
  }
}

/**
 * Refuse a plan that links a package the clone has not built. A plan may be
 * made and read without this -- `--plan` reports the same thing as data --
 * but a folder is written only when what it points at is there.
 */
export function requireCloneBuilt(plan) {
  const problem = cloneBuildProblem(plan?.links);
  if (problem) throw new GenerationError(problem, "clone-not-built");
}

/** Write through a sibling staging folder; never merge a non-empty target. */
export async function writeProject(plan) {
  if (!plan?.targetDir || !["legacy-coop", "composable"].includes(plan.mode)) {
    throw new GenerationError("Invalid project plan.", "invalid-plan");
  }
  requireCloneBuilt(plan);

  const targetState = await directoryState(plan.targetDir);
  if (targetState === "nonempty") {
    throw new GenerationError(plan.targetDir + " already exists and is not empty.", "target-not-empty");
  }
  if (targetState === "not-directory") {
    throw new GenerationError(plan.targetDir + " already exists and is not a directory.", "target-not-directory");
  }

  const parent = dirname(plan.targetDir);
  await mkdir(parent, { recursive: true });
  const stageDir = await mkdtemp(resolve(parent, ".gamebase-builder-"));
  let rewritten = 0;

  try {
    if (plan.mode === "legacy-coop") {
      await cp(plan.sourceTemplate, stageDir, { recursive: true });
      rewritten = await rewriteTemplateFiles(stageDir, plan.replacements);
      if (plan.links) await linkStagedTemplate(stageDir, plan.links, plan.major);
      validateFilePlan(plan.files ?? []);
      await requireUnusedPaths(stageDir, plan.files ?? []);
      await writeFiles(stageDir, plan.files ?? []);
      rewritten += plan.files?.length ?? 0;
    } else {
      validateFilePlan(plan.files);
      await writeFiles(stageDir, plan.files);
      rewritten = plan.files.length;
    }

    await verifyStage(stageDir);
    if (targetState === "empty") await rmdir(plan.targetDir);
    await rename(stageDir, plan.targetDir);
    return {
      targetDir: plan.targetDir,
      name: plan.project.name,
      slug: plan.project.slug,
      filesWritten: rewritten,
      demos: plan.selection?.demos?.map((demo) => demo.id) ?? ["coop"],
      linkedTo: plan.links?.cloneDir ?? null,
      compiledLinks: plan.links?.compiled ?? [],
    };
  } catch (error) {
    await rm(stageDir, { recursive: true, force: true });
    throw error;
  }
}
