// The release ceremony as one command, wrapping what docs/SETUP.md#releasing
// prescribes by hand: gate, tag, push the tag, land dev on main, then start
// the next version immediately. CI does the actual publishing when the tag
// arrives -- this script never runs npm publish, because local publishing is
// deliberately impossible here (a laptop pack resolves to channel "none") and
// automating around that guard would be automating a mistake.
//
//   npm run release                  interactive: shows the plan, confirms,
//                                    prompts for the next version (default
//                                    is a patch bump)
//   npm run release -- --dry-run     print the plan, execute nothing
//   npm run release -- --yes         no prompts; use with --next or accept
//                                    the patch bump
//   npm run release -- --next 1.4.0  what version to start afterwards
//
// The one question a release script might ask -- "which version?" -- is the
// one this repository already answered: the files always name the version
// being worked toward (docs/PACKAGING.md), so the release version is READ,
// never typed. Only the next version is a decision, and its default is not.

import { execSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const assumeYes = args.includes("--yes");
const nextArg = args.includes("--next") ? args[args.indexOf("--next") + 1] : null;

const fail = (message) => { console.error("\nrelease: " + message); process.exit(1); };

// git output we need to read; throws on nonzero.
const read = (command) => execSync(command, { cwd: root, encoding: "utf8" }).trim();

// Steps that change things. Every one prints itself first, so a failure
// leaves a transcript of exactly how far the ceremony got -- and dry-run is
// nothing more than printing without doing.
const act = (command) => {
  console.log((dryRun ? "  would run: " : "  running:   ") + command);
  if (dryRun) return;
  const result = spawnSync(command, { cwd: root, shell: true, stdio: "inherit" });
  if (result.status !== 0) fail(`"${command}" failed (exit ${result.status}). Fix and re-run; every step above already ran, none below did.`);
};

const semver = /^(\d+)\.(\d+)\.(\d+)$/;

// ---------------------------------------------------------------- preflight
console.log("Release preflight");

execSync("git fetch --prune", { cwd: root, stdio: "inherit" });

// Tracked changes block a release; untracked files (bundles, artifacts) are
// someone's work in progress and none of this script's business.
const dirty = read("git status --porcelain").split("\n").filter((line) => line && !line.startsWith("??"));
if (dirty.length) fail("the working tree has tracked changes:\n" + dirty.join("\n") + "\nCommit or stash them first -- a release should describe commits, not a desk.");

const version = JSON.parse(readFileSync(resolve(root, "packages/coop/package.json"), "utf8")).version;
if (!semver.test(version)) fail(`the files say "${version}", which is not a plain X.Y.Z. Releases are tagged from a clean version; run npm run version:set first.`);

const tag = "v" + version;
if (read(`git tag --list ${tag}`)) fail(`${tag} already exists locally. The files were not bumped after the last release -- run npm run version:set for the next version instead.`);
if (read(`git ls-remote --tags origin refs/tags/${tag}`)) fail(`${tag} already exists on origin. Same cause as above; bump instead of re-tagging.`);

const sha = read("git rev-parse --short origin/dev");
const subject = read(`git log -1 --format=%s origin/dev`);

// Not a failure -- holding work back from a release is legitimate -- but never
// a silence. A release that quietly excluded a finished slice because nobody
// merged it is the kind of miss this script exists to make loud.
const unmerged = read("git log --oneline origin/dev..dev-claude");
if (unmerged) console.log("  NOTE: dev-claude has work origin/dev does not, which this release will NOT include:\n" + unmerged.split("\n").map((line) => "        " + line).join("\n"));

const [major, minor, patch] = version.match(semver).slice(1).map(Number);
const defaultNext = `${major}.${minor}.${patch + 1}`;
let next = nextArg ?? defaultNext;
if (!semver.test(next)) fail(`--next "${next}" is not a plain X.Y.Z.`);

console.log(`
  releasing:   ${version}  (read from the files -- never typed)
  tagging:     ${tag} on origin/dev ${sha}  "${subject}"
  then main:   fast-forwarded to the same commit (the site deploys from main)
  then next:   ${next}${nextArg ? "" : "  (default patch bump; --next overrides)"}
`);

// The PAT-gated pipeline check catches the three failures that otherwise all
// look identical at the last step of a green build (docs/SETUP.md). Optional
// because it needs AZDO_PAT; a release without it just leans on the last
// green publish run instead.
if (process.env.AZDO_PAT) act("npm run setup:pipeline");
else console.log("  (AZDO_PAT unset -- skipping the pipeline verification; the tag still publishes through CI as usual)");

// The same gate SETUP.md names. The socket suites (test:relay, test:coop)
// stay manual, as everywhere else -- run them yourself if the release touches
// the relay or the session.
act("npm test");

if (!dryRun && !assumeYes) {
  if (!process.stdin.isTTY) fail("no terminal to confirm on. Use --yes (or --dry-run to look first).");
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await readline.question(`Tag ${tag} and push it (CI publishes to "latest")? [y/N] `)).trim().toLowerCase();
  if (answer !== "y" && answer !== "yes") { readline.close(); console.log("Nothing done."); process.exit(0); }
  const answerNext = (await readline.question(`Next version [${next}]: `)).trim();
  readline.close();
  if (answerNext) {
    if (!semver.test(answerNext)) fail(`"${answerNext}" is not a plain X.Y.Z.`);
    next = answerNext;
  }
}

const [nmaj, nmin, npat] = next.match(semver).slice(1).map(Number);
if (nmaj * 1e6 + nmin * 1e3 + npat <= major * 1e6 + minor * 1e3 + patch) {
  fail(`the next version (${next}) must sort above the release (${version}), or every dev build claims to be an unfinished copy of something already shipped.`);
}

// ------------------------------------------------------------------ release
console.log(`\nTag and publish ${version}`);
act(`git tag ${tag} ${sha}`);
act(`git push origin ${tag}`);

console.log("\nLand the release on main (the games pipeline builds the site from it)");
const startBranch = read("git branch --show-current") || sha;
act("git checkout main");
act("git merge --ff-only origin/main");
act(`git merge --no-edit ${sha}`);
act("git push origin main");

console.log(`\nStart ${next} (immediately, per PACKAGING.md -- dev builds must sort above ${version})`);
act("git checkout dev-claude");
act(`git merge --no-edit origin/dev`);
act(`npm run version:set ${next}`);
act("git add -A");
act(`git commit -m "Start ${next}"`);
act("git push origin dev-claude");
act("git checkout dev");
act("git merge --no-edit dev-claude");
act("git push origin dev");
act(`git checkout ${startBranch}`);

console.log(`
Done${dryRun ? " (dry run -- nothing above actually ran)" : ""}.

CI is publishing ${version} now. Check it landed (takes a few minutes):
  npm view @ccllc/studio dist-tags
  npm view @ccllc/coop dist-tags

Still manual, in the games repository, when ready to deploy:
  update Starline's lockfile onto the release:  npm update @ccllc/studio
  then dev -> main-RELEASE and push, which deploys the games and the site.
`);
