/**
 * Sets the one version number, in every place it has to appear: each npm
 * workspace's manifest, Directory.Build.props, and the lockfile.
 *
 *   npm run version:set 1.0.1
 *
 * A TypeScript package and an MSBuild project cannot share a constant, so the
 * version is written twice and check-protocol.mjs exists to catch the day they
 * disagree. This script is the other half of that: catching the mismatch is
 * good, never creating it is better. Edit by hand and eventually you bump one
 * file, get interrupted, and commit half a release.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { readWorkspaces } from './workspaces.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const next = process.argv[2]
if (!next) {
  console.error('usage: npm run version:set <version>    e.g. npm run version:set 1.0.1')
  process.exit(2)
}

// Deliberately strict: the release channel is decided by the branch and the
// tag, never by someone hand-writing a suffix here. A prerelease version in
// the files would make every dev build a prerelease of a prerelease.
if (!/^\d+\.\d+\.\d+$/.test(next)) {
  console.error(
    `"${next}" is not a plain MAJOR.MINOR.PATCH version.\n` +
      `  Prerelease suffixes are added by CI (-dev.<build>), not written here.`,
  )
  process.exit(2)
}

const edit = (file, pattern, replacement) => {
  const path = resolve(root, file)
  const before = readFileSync(path, 'utf8')
  if (!pattern.test(before)) {
    console.error(`could not find the version in ${file}`)
    process.exit(2)
  }
  const after = before.replace(pattern, replacement)
  writeFileSync(path, after)
  return before === after
}

/**
 * The THIRD place the version lives. package-lock.json records each
 * workspace's own version, and leaving it behind made this script's promise --
 * that writing both places at once is the only way they cannot drift -- false
 * about a copy it was not writing. It had been stale across two releases,
 * saying 1.0.0 while the package said 1.2.0.
 *
 * Edited directly rather than by shelling out to `npm install
 * --package-lock-only`, which would need npm on PATH and a working registry
 * connection to do what is a one-field change.
 */
const editLock = () => {
  const path = resolve(root, 'package-lock.json')
  if (!existsSync(path)) return true
  const lock = JSON.parse(readFileSync(path, 'utf8'))
  const rootPkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  let touched = false
  for (const location of rootPkg.workspaces ?? []) {
    const entry = lock.packages?.[location]
    if (entry && entry.version !== undefined && entry.version !== next) {
      entry.version = next
      touched = true
    }
  }
  if (touched) writeFileSync(path, JSON.stringify(lock, null, 2) + '\n')
  return !touched
}

// EVERY workspace, not a named one. This used to write packages/coop and
// nothing else, which was right until a second npm package existed and then
// silently left it on the old version -- a release that packs one name and
// publishes another.
const workspaces = readWorkspaces(root)

const unchanged = [
  ...workspaces.map((w) =>
    edit(w.manifest, /("version"\s*:\s*")[^"]+(")/, `$1${next}$2`),
  ),
  edit('Directory.Build.props', /(<Version>)[^<]+(<\/Version>)/, `$1${next}$2`),
  editLock(),
]

if (unchanged.every(Boolean)) {
  console.log(`already ${next}; nothing to do`)
} else {
  console.log(`set ${workspaces.length} npm package(s) and the .NET side to ${next}`)
  // One command per line. `&&` is a parse error in PowerShell 5.1, so a
  // chained suggestion fails before git runs at all -- and the error names a
  // character position rather than the problem, which is a bad first
  // experience of a release.
  console.log('  next: commit, then tag and push:')
  console.log(`    git tag v${next}`)
  console.log(`    git push origin v${next}`)
}
