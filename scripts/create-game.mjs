// GameBase Project Builder command-line entry point.
//
// Historical compatibility:
//   npm run create:game -- ../my-game "My Game"
//
// Composable non-interactive generation:
//   npm run create:game -- --out ../my-game --name "My Game" --features arcade.input,arcade.sfx
//   npm run create:game -- --out ../my-game --features arcade.input --plan
//
// With no arguments this launches the local browser wizard.

import { GenerationError, planLegacyProject, planProject, writeProject } from "./project-builder/generator.mjs";

const args = process.argv.slice(2).filter((argument) => argument !== "--");

function option(name) {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new GenerationError(name + " needs a value.", "invalid-arguments");
  return value;
}

function printHelp() {
  console.log(`GameBase Project Builder

Browser wizard:
  npm run create:game

Composable CLI:
  npm run create:game -- --out <directory> [--name "Display Name"]
    --features <id,id,...>   Features from npm run builder:catalog
    --shell <id>             Override the build inferred from selected modules
    --plan                   Print the resolved plan; do not write
    --no-open                Do not open the wizard browser automatically

Historical co-op preset (unchanged):
  npm run create:game -- <directory> ["Display Name"]`);
}

function printResult(result, targetArgument) {
  console.log(`${result.name} -> ${result.targetDir}`);
  console.log(`  ${result.filesWritten} files written safely`);
  console.log(`  ${result.demos.length} documented demo${result.demos.length === 1 ? "" : "s"}`);
  console.log("");
  console.log("Next:");
  console.log(`  cd ${targetArgument}`);
  console.log("  npm install");
  console.log("  npm run dev");
}

async function main() {
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }

  if (args.length === 0 || (args.length === 1 && args[0] === "--no-open")) {
    const { startBuilderServer } = await import("./project-builder/server.mjs");
    await startBuilderServer({ open: !args.includes("--no-open") });
    return;
  }

  const isLegacy = !args[0].startsWith("--");
  if (isLegacy) {
    const plan = await planLegacyProject({ targetDir: args[0], displayName: args[1] });
    const result = await writeProject(plan);
    printResult(result, args[0]);
    console.log("  npm run test:sim      # prove the simulation before testing the network");
    console.log("  npm test");
    console.log("  npm run build && npm run serve");
    console.log("");
    console.log("Then open http://localhost:5123 in two windows and host from one.");
    return;
  }

  const targetDir = option("--out");
  const featureIds = (option("--features") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const plan = await planProject({
    targetDir,
    displayName: option("--name"),
    shellId: option("--shell") ?? "auto",
    featureIds,
  });
  if (args.includes("--plan")) {
    console.log(JSON.stringify(plan.summary, null, 2));
    return;
  }
  const result = await writeProject(plan);
  printResult(result, targetDir);
}

main().catch((error) => {
  console.error(error instanceof GenerationError ? error.message : error.stack ?? error.message);
  process.exitCode = error.code === "invalid-arguments" || error.code === "target-required" ? 2 : 1;
});
