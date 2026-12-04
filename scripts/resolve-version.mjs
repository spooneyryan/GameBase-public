/**
 * Decides what version this build is, writes that decision down, and (with
 * --apply) stamps it into both halves.
 *
 * Three kinds of build come out of this repository and they must not be able
 * to be confused for one another:
 *
 *   a tag v1.0.1   ->  1.0.1                 published, npm tag `latest`
 *   a push to dev  ->  1.0.1-dev.4271        published, npm tag `dev`
 *   anything else  ->  1.0.1-ci.4271         built and packed, never published
 *
 * The version in the files is THE VERSION BEING WORKED TOWARD, not the last
 * one released. That is what makes the dev channel usable: `1.0.1-dev.4271`
 * sorts below `1.0.1` in both semver and NuGet, so a prerelease is always an
 * unfinished version of something, never a stale copy of something already
 * out. Bump straight after releasing, not on the way in; see AGENTS.md.
 *
 * A tag that disagrees with the files is refused. The tag is what everyone
 * afterwards uses to find the commit a release came from, so a tag pointing at
 * a build that calls itself something else is worse than a failed release: it
 * is a lie that every later investigation inherits.
 *
 * --apply writes the resolved version into every workspace manifest and
 * Directory.Build.props, which is why `dotnet pack` and `npm pack` downstream
 * take no version argument at all. One place decides, both halves are stamped
 * from it, and there is no command line anywhere that could name a third
 * version. Only ever pass it on a throwaway CI checkout.
 *
 * Always writes artifacts/release.json. The publish stage reads it out of the
 * build artifact rather than recomputing anything, so what gets published is
 * described by what got built and the two cannot drift apart between stages.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { readWorkspaces } from './workspaces.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const apply = process.argv.includes('--apply')

// The RELEASE portion only, with any prerelease suffix stripped. This makes
// the script idempotent, and that matters more than it looks: --apply writes
// its answer back into the file it just read, so a second run would otherwise
// read `1.0.0-dev.6` as the base and produce `1.0.0-dev.6-dev.6`. The pipeline
// happens to call pack:npm/pack:nuget directly and resolve only once, but
// `npm run pack` locally resolves again -- so without this, the rehearsal
// disagrees with CI, which is exactly backwards from the point of a rehearsal.
const workspaces = readWorkspaces(root)
const declared = workspaces[0]?.version ?? ''
const base = declared.split('-')[0]

// Azure Pipelines names these; both are absent when this is run by hand.
const branch = process.env.BUILD_SOURCEBRANCH ?? ''
const buildId = process.env.BUILD_BUILDID ?? '0'
const inCI = /^true$/i.test(process.env.TF_BUILD ?? '')

let version
let channel
let npmTag

if (branch.startsWith('refs/tags/v')) {
  const tag = branch.slice('refs/tags/v'.length)
  if (tag !== base) {
    console.error(
      `TAG MISMATCH: the tag says v${tag}, the packages say ${base}.\n` +
        `  Release the version the files already declare, or set the files first:\n` +
        `    npm run version:set ${tag}\n` +
        `  and commit that before tagging.`,
    )
    process.exit(1)
  }
  version = base
  channel = 'release'
  npmTag = 'latest'
} else if (branch === 'refs/heads/dev') {
  version = `${base}-dev.${buildId}`
  channel = 'prerelease'
  // NOT `latest`. npm's default dist-tag is latest, so publishing a prerelease
  // without saying otherwise makes plain `npm install @ccllc/coop` resolve to
  // it for everyone, everywhere, until the next stable publish.
  npmTag = 'dev'
} else {
  version = `${base}-ci.${buildId}`
  channel = 'none'
  npmTag = 'none'
}

if (apply) {
  const stamp = (file, pattern, replacement) => {
    const path = resolve(root, file)
    const text = readFileSync(path, 'utf8')
    if (!pattern.test(text)) {
      console.error(`could not find the version in ${file}`)
      process.exit(2)
    }
    writeFileSync(path, text.replace(pattern, replacement))
  }
  // Every npm package, not a named one: they share the repository's version,
  // and stamping only the first would pack a tarball whose name the publish
  // step then cannot find.
  for (const w of workspaces) {
    stamp(w.manifest, /("version"\s*:\s*")[^"]+(")/, `$1${version}$2`)
  }
  stamp('Directory.Build.props', /(<Version>)[^<]+(<\/Version>)/, `$1${version}$2`)
}

mkdirSync(resolve(root, 'artifacts'), { recursive: true })
writeFileSync(
  resolve(root, 'artifacts/release.json'),
  JSON.stringify({ version, base, channel, npmTag, branch, buildId }, null, 2) + '\n',
)

console.log(
  `version ${version}  (${channel}, npm tag ${npmTag})${apply ? '  [stamped]' : ''}`,
)

if (inCI) {
  // Usable by later steps in this stage, and shown in the run's title, so the
  // build list reads as a list of versions rather than of commit subjects.
  console.log(`##vso[task.setvariable variable=packageVersion]${version}`)
  console.log(`##vso[task.setvariable variable=releaseChannel]${channel}`)
  console.log(`##vso[task.setvariable variable=npmDistTag]${npmTag}`)
  console.log(`##vso[build.updatebuildnumber]${version}`)
}
