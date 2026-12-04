/**
 * Publishes every packed npm workspace to the feed.
 *
 * Publishes the TARBALL rather than the working directory. npm skips lifecycle
 * scripts when it is handed a tarball, so the bits that reach the feed are
 * exactly the bits the build stage produced and attached to the run, not a
 * rebuild that happens to be running on a different agent a few minutes later.
 *
 * THE VERSION COMES FROM artifacts/release.json, never from the checkout. The
 * publish stage checks out the repository fresh, so its package.json still
 * says the base version while the tarballs say 1.0.1-dev.4271. Only the names
 * are read from the workspace, and a name does not drift.
 *
 * A published version is immutable, so this checks the feed before pushing and
 * skips what is already there. That is the npm equivalent of NuGet's
 * --skip-duplicate, and it is what makes re-running a half-failed publish safe
 * instead of a thing you have to reason about at the time.
 *
 * The dist-tag is the expensive mistake available in this file. npm's default
 * is `latest`, so publishing a prerelease without saying otherwise silently
 * makes `npm install @ccllc/coop` resolve to it for every consumer until the
 * next stable publish.
 *
 * Discovers packages rather than naming them: add a workspace and it is
 * published here with no edit.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const artifacts = resolve(root, 'artifacts')

// `npm run publish:npm -- --dry-run` rehearses the whole thing locally without
// touching the network: which packages, which versions, which dist-tag. Worth
// running once before the first real release, when the cost of finding out
// that the dist-tag was wrong is highest.
const dryRun = process.argv.includes('--dry-run')

// Node refuses to spawn a .cmd without a shell, so npm on Windows needs one --
// and a shell needs its arguments quoted, or the first path containing a space
// becomes two arguments. Linux agents take neither.
const onWindows = process.platform === 'win32'
const run = (args, opts = {}) =>
  execFileSync(
    onWindows ? 'npm.cmd' : 'npm',
    onWindows ? args.map((a) => `"${a}"`) : args,
    { cwd: root, encoding: 'utf8', shell: onWindows, ...opts },
  )

/**
 * The publishable workspaces, read from the manifests rather than from
 * `npm query`, so a dry run needs no subprocess at all and behaves the same on
 * a Windows laptop as on a Linux agent. Handles a plain path and a trailing
 * `/*`, which is every form this repository's workspaces field will take.
 */
const readWorkspaces = () => {
  const rootPkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  const dirs = []
  for (const entry of rootPkg.workspaces ?? []) {
    if (entry.endsWith('/*')) {
      const parent = entry.slice(0, -2)
      for (const child of readdirSync(resolve(root, parent), { withFileTypes: true })) {
        if (child.isDirectory() && existsSync(resolve(root, parent, child.name, 'package.json'))) {
          dirs.push(`${parent}/${child.name}`)
        }
      }
    } else {
      dirs.push(entry)
    }
  }
  return dirs.map((location) => ({
    location,
    ...JSON.parse(readFileSync(resolve(root, location, 'package.json'), 'utf8')),
  }))
}

const releasePath = resolve(artifacts, 'release.json')
if (!existsSync(releasePath)) {
  console.error(
    'artifacts/release.json is missing.\n' +
      '  Run `node scripts/resolve-version.mjs` first, or download the build artifact.',
  )
  process.exit(2)
}
const release = JSON.parse(readFileSync(releasePath, 'utf8'))

if (release.channel === 'none') {
  console.log(
    `channel is "none" (${release.branch || 'no branch'}); nothing is published from here`,
  )
  process.exit(0)
}

// npm's tarball name: the leading @ is dropped and the / becomes a dash.
const tarballName = (name, version) =>
  `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`

const all = readWorkspaces()
const workspaces = all.filter((pkg) => pkg.private !== true)

if (workspaces.length === 0) {
  console.log('no publishable workspaces')
  process.exit(0)
}

// Expected covers EVERY workspace, publishable or not, while only the
// non-private ones are published below. `npm pack --workspaces` packs private
// workspaces too -- pack has no opinion about private, only publish does -- so
// scoping this to publishable ones would flag an internal helper's tarball as
// an orphan and refuse a release for a package nobody meant to ship.
const expected = new Set(all.map((pkg) => tarballName(pkg.name, release.version)))

// BEFORE ANY PUBLISH, not after. A published version is immutable, so a check
// that runs at the end can only ever report the thing it was meant to prevent:
// it used to push the packages, then notice a stray .tgz and exit 1, turning a
// successful release into a red run that could not be made green by re-running
// -- the re-run skipped what was already on the feed and failed on the same
// stray file again. The realistic source is a local artifacts/ directory that
// nothing cleans between versions.
const orphans = readdirSync(artifacts).filter(
  (f) => f.endsWith('.tgz') && !expected.has(f),
)
if (orphans.length > 0) {
  console.error(
    `refusing to publish: ${orphans.join(', ')} belongs to no publishable workspace.\n` +
      `  Every .tgz in the drop should be one this run packed. A leftover from an\n` +
      `  earlier version is the usual cause; clear artifacts/ and pack again.`,
  )
  process.exit(1)
}

let published = 0
let skipped = 0

for (const pkg of workspaces) {
  const spec = `${pkg.name}@${release.version}`
  const file = tarballName(pkg.name, release.version)
  const tarball = resolve(artifacts, file)

  if (!existsSync(tarball)) {
    console.error(
      `missing tarball for ${spec}: expected artifacts/${file}\n` +
        `  The build stage packs every non-private workspace; if this one was\n` +
        `  added recently, it may not have been packed in the run being published.`,
    )
    process.exit(1)
  }

  if (dryRun) {
    console.log(`would publish ${spec} from artifacts/${file} with dist-tag ${release.npmTag}`)
    published += 1
    continue
  }

  let alreadyThere = false
  try {
    run(['view', spec, 'version'], { stdio: 'pipe' })
    alreadyThere = true
  } catch {
    // `npm view` exits non-zero for a version that does not exist, which is
    // the answer we wanted. It also exits non-zero when the registry is
    // unreachable or the token is wrong; the publish below then fails loudly,
    // so a false negative here costs a clear error rather than a silent skip.
  }

  if (alreadyThere) {
    console.log(`${spec} is already on the feed; skipping`)
    skipped += 1
    continue
  }

  console.log(`publishing ${spec} with dist-tag ${release.npmTag}`)
  try {
    run(['publish', tarball, '--tag', release.npmTag], { stdio: 'inherit' })
  } catch {
    // npm has already printed the real reason immediately above. Rethrowing
    // buries it under twenty lines of Node stack for a failure that never has
    // anything to do with this file, so say what to do instead and stop.
    console.error(
      `\nfailed to publish ${spec}.\n\n` +
        `  403 / "lacks permission ... AddPackage" -- the identity can reach the\n` +
        `  feed but cannot write to it. Grant Feed Publisher (Contributor) on the\n` +
        `  GameBase feed to BOTH "Games Build Service (ccllc)" and "Project\n` +
        `  Collection Build Service (ccllc)"; which one a pipeline runs as depends\n` +
        `  on the job authorization scope, and the log masks the name. See\n` +
        `  docs/CONSUMING.md, Step 1.\n\n` +
        `  401 -- authentication, not permission. In CI the npmAuthenticate task\n` +
        `  did not run or pointed at the wrong .npmrc; locally, re-run\n` +
        `  vsts-npm-auth or refresh the PAT.\n\n` +
        `  404 -- the @ccllc scope is not mapped to the feed in .npmrc.\n\n` +
        `  EPUBLISHCONFLICT -- that version already exists and is immutable.\n` +
        `  Release a new version; it cannot be overwritten.\n`,
    )
    process.exit(1)
  }
  published += 1
}

console.log(
  dryRun
    ? `npm: ${published} would be published (dry run, nothing sent)`
    : `npm: ${published} published, ${skipped} already present`,
)
