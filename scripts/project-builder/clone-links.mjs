// A generated project that takes GameBase from this clone instead of the feed.
//
// It LINKS the checkout and never copies it: `file:` dependencies npm turns
// into links, and a `<Compile Include>` of the relay's source. The repository
// README is flat about a game holding no second copy of GameBase -- a bug once
// lived in one copy of the relay for a week because every test exercised the
// other -- and a generator that vendored packages into each new project would
// manufacture exactly that. So everything here is a path, and the one thing a
// path cannot promise is checked: that the clone has built what it points at.

import { readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

/** `a`, `a and b`, `a, b and c`. */
export function listNames(names) {
  return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names.at(-1);
}

/** What somebody runs in the clone when a linked package is not ready. */
export const CLONE_BUILD_COMMANDS = ["npm install", "npm run build:npm"];

/**
 * The path from one folder to another, as a generated file should spell it:
 * relative, so the project and the clone can move together and no home
 * directory is written into a file somebody will commit. Two Windows drives
 * share no relative path, and only then is the result absolute.
 */
export function portablePath(from, to) {
  const path = relative(from, to);
  if (path === "") return ".";
  if (isAbsolute(path)) return to.replaceAll("\\", "/");
  const posix = path.replaceAll("\\", "/");
  return posix.startsWith(".") ? posix : "./" + posix;
}

async function newestChange(directory) {
  let newest = 0;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true, recursive: true });
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const info = await stat(join(entry.parentPath ?? entry.path, entry.name));
    if (info.mtimeMs > newest) newest = info.mtimeMs;
  }
  return newest;
}

/**
 * Whether a link to this package would find working code: "ready", "missing"
 * when a file its exports promise is not there, or "stale" when its source
 * has changed since it was compiled. Stale matters as much as missing. After
 * a pull, an old build of the co-op client beside the new relay source is two
 * halves of the wire format that no longer agree.
 */
export async function packageBuildState(rootDir, pkg) {
  const directory = resolve(rootDir, pkg.directory);
  for (const file of pkg.entryFiles ?? []) {
    try {
      await stat(resolve(directory, file));
    } catch (error) {
      if (error.code === "ENOENT") return "missing";
      throw error;
    }
  }
  if (!pkg.build) return "ready";
  const [source, output] = await Promise.all([
    newestChange(resolve(directory, pkg.build.source)),
    newestChange(resolve(directory, pkg.build.output)),
  ]);
  return source > output ? "stale" : "ready";
}

/**
 * Plan the links for one project. Reads the clone and writes nothing.
 *
 * `npmNames` is what the project depends on directly. A linked folder brings
 * no dependencies with it -- npm installs nothing for a folder outside the
 * project -- so a package's `@ccllc` peers are linked beside it here, where
 * a feed install would have fetched them.
 */
export async function planCloneLinks({ rootDir, targetDir, catalog, npmNames, roles = {}, relay = false }) {
  const npmPackages = catalog.packages.filter((pkg) => pkg.ecosystem === "npm");
  const byName = new Map(npmPackages.map((pkg) => [pkg.name, pkg]));

  const wanted = new Map();
  const include = (name, role) => {
    if (wanted.has(name) || !byName.has(name)) return;
    wanted.set(name, role);
    for (const peer of Object.keys(byName.get(name).peerDependencies ?? {})) include(peer, role);
  };
  for (const name of npmNames) include(name, roles[name] ?? "runtime");

  const npm = [];
  const unbuilt = [];
  for (const pkg of npmPackages) {
    if (!wanted.has(pkg.name)) continue;
    npm.push({
      name: pkg.name,
      role: wanted.get(pkg.name),
      directory: pkg.directory,
      spec: "file:" + portablePath(targetDir, resolve(rootDir, pkg.directory)),
    });
    const state = await packageBuildState(rootDir, pkg);
    if (state !== "ready") unbuilt.push({ name: pkg.name, state });
  }

  const relayPackage = relay ? catalog.packages.find((pkg) => pkg.ecosystem === "nuget") : null;
  return {
    // Shown to the person at the keyboard, and never written into the project.
    cloneDir: rootDir,
    // Written into the project's guides.
    root: portablePath(targetDir, rootDir),
    relative: !isAbsolute(relative(targetDir, rootDir)),
    npm,
    relay: relayPackage
      ? relayPackage.sourceFiles.map((file) => ({
          file,
          include: portablePath(resolve(targetDir, "host"), resolve(rootDir, relayPackage.directory, file)),
        }))
      : [],
    compiled: npm.filter((link) => byName.get(link.name).build).map((link) => link.name),
    unbuilt,
  };
}

/** The refusal, worded for whoever has to act on it. Empty when everything is built. */
export function cloneBuildProblem(links) {
  if (!links?.unbuilt.length) return "";
  const reasons = links.unbuilt.map((item) =>
    "- " + item.name + (item.state === "missing" ? " has not been compiled" : " was compiled before its source last changed"));
  return [
    "This project would link packages the clone has not built:",
    ...reasons,
    "",
    "Run these in " + links.cloneDir + ", then try again:",
    ...CLONE_BUILD_COMMANDS.map((command) => "  " + command),
  ].join("\n");
}

const RELAY_PACKAGE_REFERENCE = /<ItemGroup>\s*(?:<!--[\s\S]*?-->\s*)?<PackageReference Include="CCLLC\.Coop\.Relay"[^>]*\/>\s*<\/ItemGroup>/;

/** Swap the host project's relay package for the clone's source, compiled in place. */
export function linkRelayProject(content, links, major) {
  if (!RELAY_PACKAGE_REFERENCE.test(content)) {
    throw new Error("The host project no longer references CCLLC.Coop.Relay the way the clone link expects.");
  }
  const includes = links.relay
    .map((item) => `    <Compile Include="${item.include}" Link="${item.file}" />`)
    .join("\n");
  // No double hyphen anywhere below: XML forbids one inside a comment, and it
  // fails restore rather than the build.
  return content.replace(RELAY_PACKAGE_REFERENCE, `<ItemGroup>
    <!-- The relay, compiled straight from the GameBase clone this project is
         linked to. It is the same checkout the client half comes from, so the
         two cannot disagree about the wire format, and there is one copy of
         the source rather than two. To take the published package instead,
         replace this with
         <PackageReference Include="CCLLC.Coop.Relay" Version="${major}.*" />
         and add a nuget.config: docs/CONSUMING.md in the clone has both. -->
${includes}
  </ItemGroup>`);
}

/** The paragraph a generated README carries about being linked. */
export function cloneReadmeSection(links) {
  const lines = [
    `GameBase is linked from a local clone, by path. \`package.json\` points at \`${links.root}/packages/*\`${links.relay.length ? ", and `host/Host.csproj` compiles the relay from the same folder" : ""}. Nothing was copied and no feed or sign-in is involved, which leaves four things to know:`,
    "",
    `- **Keep the clone where it is.** ${links.relative ? "The paths are relative, so this folder and the clone can move together." : "This folder and the clone are on different drives, so the paths are absolute and belong to this machine."} If they come apart, correct the \`file:\` paths in \`package.json\`${links.relay.length ? " and the `Compile Include` in `host/Host.csproj`" : ""}, then run \`npm install\` again.`,
    "- **Update by pulling there.** `git pull` in the clone and this project is on the new code. There is nothing to reinstall.",
  ];
  if (links.compiled.length) {
    lines.push(`- **${listNames(links.compiled.map((name) => "`" + name + "`"))} ${links.compiled.length === 1 ? "is" : "are"} compiled.** In the clone, run \`npm install\` and then \`npm run build:npm\` once before the first run here, and again after every pull.`);
  } else {
    lines.push("- **Nothing here needs building.** `@ccllc/arcade` is plain JavaScript and works as cloned. Adding `@ccllc/coop` or `@ccllc/studio` later means running `npm install` and `npm run build:npm` in the clone first.");
  }
  lines.push("- **Another machine needs the same layout**, the clone at the same path relative to this folder, or the feed. `docs/GAMEMAKER.md` in the clone says how to move a linked project to the feed.");
  return lines.join("\n");
}

const TEMPLATE_FEED_PARAGRAPH = /`@ccllc\/coop`, `@ccllc\/arcade` and `CCLLC\.Coop\.Relay` come from a private[\s\S]*?it is this step and not the code\.\n/;

/**
 * Turn a staged copy of templates/game into its linked form. The co-op preset
 * is a whole template copied to disk rather than a list of planned files, so
 * its four feed-shaped pieces are rewritten where they land.
 */
export async function linkStagedTemplate(stageDir, links, major) {
  const manifestPath = join(stageDir, "package.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const specs = new Map(links.npm.map((link) => [link.name, link.spec]));
  for (const section of ["dependencies", "devDependencies"]) {
    for (const name of Object.keys(manifest[section] ?? {})) {
      if (specs.has(name)) manifest[section][name] = specs.get(name);
      else if (name.startsWith("@ccllc/")) throw new Error("The template depends on " + name + ", which the clone link does not know.");
    }
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const hostPath = join(stageDir, "host/Host.csproj");
  await writeFile(hostPath, linkRelayProject(await readFile(hostPath, "utf8"), links, major), "utf8");

  const readmePath = join(stageDir, "README.md");
  const readme = await readFile(readmePath, "utf8");
  if (!TEMPLATE_FEED_PARAGRAPH.test(readme)) {
    throw new Error("The template README no longer has the feed paragraph the clone link replaces.");
  }
  await writeFile(readmePath, readme.replace(TEMPLATE_FEED_PARAGRAPH, cloneReadmeSection(links) + "\n"), "utf8");

  // The two files that exist only to reach the feed.
  await rm(join(stageDir, ".npmrc"), { force: true });
  await rm(join(stageDir, "nuget.config"), { force: true });
}
