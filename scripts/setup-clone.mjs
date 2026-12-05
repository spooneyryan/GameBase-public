// Get this clone ready for GameMaker to link a game to it.
//
//   npm run setup:clone
//
// A game made from a clone links the packages in this folder by path, so it
// sees only what this folder has built. `@ccllc/arcade` is plain JavaScript
// and works as cloned. `@ccllc/coop`, `@ccllc/coop-testkit` and
// `@ccllc/studio` compile to a `dist` that is not committed, and GameMaker
// refuses to write a project that would link one of them unbuilt or stale.
// The fix is always the same two commands, so this runs them, and only when
// they are needed: on a clone that is installed and built it prints one line
// and is done in well under a second.
//
// GameMaker.bat runs this before it opens the form. It never stops the form
// from opening: a project that uses arcade alone needs none of it, and if a
// step fails here GameMaker still says exactly what is missing before it
// writes anything.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { PROJECT_ROOT, loadCatalog } from "./project-builder/catalog.mjs";
import { CLONE_BUILD_COMMANDS, listNames, packageBuildState } from "./project-builder/clone-links.mjs";

/**
 * What the clone still needs: whether its dependencies are installed, and
 * which compiled packages are missing their build or have one older than
 * their source. Reads the folder and changes nothing.
 */
export async function cloneState({ rootDir = PROJECT_ROOT } = {}) {
  const catalog = await loadCatalog({ rootDir });
  const unbuilt = [];
  for (const pkg of catalog.packages) {
    if (pkg.ecosystem !== "npm") continue;
    const state = await packageBuildState(rootDir, pkg);
    if (state !== "ready") unbuilt.push({ name: pkg.name, state });
  }
  // The compiler is what the build needs from the install, so it is the
  // thing looked for; a node_modules folder alone can be an interrupted one.
  const installed = existsSync(resolve(rootDir, "node_modules/typescript/package.json"));
  return { installed, unbuilt };
}

/** The commands a clone in this state needs, in order. None when it is ready. */
export function commandsFor({ installed, unbuilt }) {
  if (!unbuilt.length) return [];
  return installed ? CLONE_BUILD_COMMANDS.slice(1) : [...CLONE_BUILD_COMMANDS];
}

const defaultRun = (command, rootDir) => spawnSync(command, { cwd: rootDir, shell: true, stdio: "inherit" }).status ?? 1;

/**
 * Bring the clone up to date. Returns true when every package can be linked.
 * `run` is the one thing that changes anything; tests pass it in, and `read`
 * with it, to stand in for a clone in a state this one is not in.
 */
export async function setupClone({ rootDir = PROJECT_ROOT, run = defaultRun, log = console.log, read = cloneState } = {}) {
  const before = await read({ rootDir });
  const commands = commandsFor(before);
  if (!commands.length) {
    log("This clone is installed and built. Nothing to do.");
    return true;
  }
  const why = before.unbuilt.map((item) => item.name + (item.state === "stale" ? " (its source is newer than its build)" : " (not built yet)"));
  log("Getting this clone ready: " + listNames(why) + ".");
  if (!before.installed) log("The first time takes a minute or two, while npm downloads what the build needs.");
  for (const command of commands) {
    log("\n> " + command);
    let status = run(command, rootDir);
    // A pull can add a dependency. The build then fails on an install that
    // was fine yesterday, and installing is what fixes it.
    if (status !== 0 && command === CLONE_BUILD_COMMANDS[1] && before.installed) {
      log("\nThe build failed. Installing, then building once more.");
      log("\n> " + CLONE_BUILD_COMMANDS[0]);
      if (run(CLONE_BUILD_COMMANDS[0], rootDir) === 0) {
        log("\n> " + command);
        status = run(command, rootDir);
      }
    }
    if (status !== 0) {
      log(`\n"${command}" did not finish. GameMaker still opens, and a game that uses only @ccllc/arcade needs none of this.`);
      log("A game with co-op or the React editors needs these to succeed in this folder first: " + CLONE_BUILD_COMMANDS.join(", then ") + ".");
      return false;
    }
  }
  const after = await read({ rootDir });
  if (after.unbuilt.length) {
    log("\nStill not built: " + listNames(after.unbuilt.map((item) => item.name)) + ". GameMaker will say so if a project needs one of them.");
    return false;
  }
  log("\nThis clone is ready.");
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit((await setupClone()) ? 0 : 1);
}
