/**
 * The two halves must agree, and nothing else checks that they do.
 *
 * A TypeScript client and a C# relay cannot share a constant, so the one thing
 * binding them — the wire format — is a number written twice. Written twice
 * means eventually written differently, and the failure mode is the worst
 * kind: everything compiles, everything deploys, and two players sit looking
 * at a lobby that never pairs.
 *
 * Same for the package versions. They ship as one thing on one version, so a
 * release where the npm package says 1.2.0 and the NuGet package says 1.1.0 is
 * a release nobody can reason about afterwards.
 *
 * Run in CI before anything is published. Exits non-zero with the mismatch.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { readWorkspaces } from './workspaces.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const read = (p) => readFileSync(resolve(root, p), 'utf8')

const pick = (text, re, what, file) => {
  const m = text.match(re)
  if (!m) {
    console.error(`could not find ${what} in ${file}`)
    process.exit(2)
  }
  return m[1]
}

const tsProtocol = pick(
  read('packages/coop/src/coop.ts'),
  /export const PROTOCOL_VERSION\s*=\s*(\d+)/,
  'PROTOCOL_VERSION',
  'packages/coop/src/coop.ts',
)
const csProtocol = pick(
  read('packages/relay/Relay.cs'),
  /public const int ProtocolVersion\s*=\s*(\d+)/,
  'ProtocolVersion',
  'packages/relay/Relay.cs',
)
// EVERY npm package, not a named one. One version covers the whole repository,
// so a second package that quietly stays behind would be packed under a name
// the publish step then cannot find -- and it would get that far without
// anything failing first.
const npmPackages = readWorkspaces(root).map((w) => ({
  name: w.name,
  file: w.manifest,
  version: pick(read(w.manifest), /"version"\s*:\s*"([^"]+)"/, 'version', w.manifest),
}))
const npmVersion = npmPackages[0]?.version ?? ''
// The .NET version lives in Directory.Build.props, not in the csproj: every
// project in the repository inherits it there, so a second .NET package cannot
// be added on a version of its own without someone deciding to.
const nugetVersion = pick(
  read('Directory.Build.props'),
  /<Version>([^<]+)<\/Version>/,
  'Version',
  'Directory.Build.props',
)

// A constant both halves agree on and NEITHER READS is worse than no constant
// at all: it was declared, checked here, guarded by a CI gate and described in
// the README, and bumping it did nothing, because pairing compared only the
// game's own token. Two versions that should have refused to pair did so
// happily and desynced. So this checks the numbers are USED, not merely equal.
// Comments are removed before matching. Without this the guard is satisfied by
// a MENTION rather than a use: commenting out `v: PROTOCOL_VERSION` and leaving
// the text behind left a client that sent no version, could pair with nobody,
// and still passed this check. A guard against decorative code that is itself
// decorative is the worst of both.
//
// Heuristic, not a parser -- the `[^:]` is there so `https://` survives -- and
// it does not need to be more than that. The authoritative proof that the
// version is enforced is tests/relay.test.mjs, which pairs real sockets and
// fails against a relay that ignores it. This is the cheap check that runs on
// every build.
const stripComments = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1')

const usedIn = (file, re, what, where) => {
  if (!re.test(stripComments(read(file)))) {
    console.error(
      `${what} is declared but never used in ${where}.\n` +
        `  A protocol version nothing reads cannot refuse a mismatched pair,\n` +
        `  which is the only thing it is for.`,
    )
    return false
  }
  return true
}

let bad = false
if (
  !usedIn(
    'packages/coop/src/coop.ts',
    /v:\s*PROTOCOL_VERSION/,
    'PROTOCOL_VERSION',
    'the host/join messages',
  )
) {
  bad = true
}
if (
  !usedIn(
    'packages/relay/Relay.cs',
    /Num\(msg,\s*"v"\)\s*!=\s*ProtocolVersion/,
    'ProtocolVersion',
    'the host/join handlers',
  )
) {
  bad = true
}
// THE PASS-THROUGH LIST, held the same way. It was written in each relay by
// hand, and ./direct now routes by it too: a type the client sends over a
// direct link that the C# relay would drop plays over the channel and dies the
// moment the match falls back to the relay. So Relay.cs's list must be
// exactly PEER_BOUND, and `sig` must have a branch of its own.
const peerBound = pick(
  read('packages/coop/src/protocol.ts'),
  /export const PEER_BOUND\s*=\s*\[([^\]]*)\]/,
  'PEER_BOUND',
  'packages/coop/src/protocol.ts',
)
const tsList = [...peerBound.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()
const csLine = pick(
  stripComments(read('packages/relay/Relay.cs')),
  /else if \(t is ((?:"[^"]+"(?: or )?)+)\)/,
  'the pass-through list',
  'packages/relay/Relay.cs',
)
const csList = [...csLine.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort()
if (tsList.join(',') !== csList.join(',')) {
  console.error(
    `PASS-THROUGH MISMATCH: protocol.ts forwards [${tsList.join(', ')}],\n` +
      `  Relay.cs forwards [${csList.join(', ')}].\n` +
      `  packages/coop/src/protocol.ts is the list; change Relay.cs to match it.`,
  )
  bad = true
}
if (!/else if \(t == "sig"\)/.test(stripComments(read('packages/relay/Relay.cs')))) {
  console.error(
    `Relay.cs has no branch for "sig", so no direct link can be signalled through it.\n` +
      `  See docs/COOP-DIRECT.md.`,
  )
  bad = true
}
if (tsProtocol !== csProtocol) {
  console.error(
    `PROTOCOL MISMATCH: client speaks ${tsProtocol}, relay speaks ${csProtocol}.\n` +
      `  Both halves implement one wire format. Change one, change the other.`,
  )
  bad = true
}
for (const p of npmPackages) {
  if (p.version !== npmVersion) {
    console.error(
      `VERSION MISMATCH: ${p.name} is ${p.version}, ${npmPackages[0].name} is ${npmVersion}.\n` +
        `  Every package in this repository ships on one version. Run\n` +
        `  \`npm run version:set ${npmVersion}\` rather than editing ${p.file}.`,
    )
    bad = true
  }
}
if (npmVersion !== nugetVersion) {
  console.error(
    `VERSION MISMATCH: the npm packages are ${npmVersion}, the .NET side is ${nugetVersion}.\n` +
      `  They ship together on one version, so a set that disagrees cannot be\n` +
      `  described to anybody afterwards.`,
  )
  bad = true
}

// A WORKSPACE MAY NOT DEPEND ON A SIBLING AT A VERSION THE SIBLING IS NOT.
//
// This one cost a release. `packages/coop-testkit` dev-depended on
// `@ccllc/coop` at exactly "1.3.6" and `packages/studio` on `@ccllc/arcade`
// at "^1.3.2". Both resolved to the workspace next door and everything was
// fine -- right up until `version:set 2.0.0`, which moves every version and
// no range. From that commit on, npm could no longer satisfy either from the
// workspace, so it went to the REGISTRY for a package sitting in the next
// directory. On a laptop with a warm node_modules nothing happened at all. On
// a CI agent, `npm ci` died with E401 before a single file was compiled, and
// every build after the bump failed the same way -- including the release tag.
//
// The failure is invisible locally and total in CI, which is the worst
// combination available, so it is checked here rather than left to be
// rediscovered. An unbounded "*" is the right range for a sibling: it always
// resolves to the workspace, which is the only copy that should ever be used.
const siblings = new Map(npmPackages.map((p) => [p.name, p.version]))
const RANGE_FIELDS = ["dependencies", "devDependencies", "peerDependencies"]
for (const p of npmPackages) {
  let manifest
  try {
    manifest = JSON.parse(read(p.file))
  } catch (error) {
    console.error(`UNPARSEABLE: ${p.file} is not valid JSON -- ${error.message}`)
    bad = true
    continue
  }
  for (const field of RANGE_FIELDS) {
    for (const [dep, range] of Object.entries(manifest[field] ?? {})) {
      const siblingVersion = siblings.get(dep)
      if (siblingVersion === undefined) continue
      // Deliberately not a semver library: this repository has no runtime
      // dependencies and this check does not warrant the first one. The only
      // range that is always right for a sibling is the unbounded one, so
      // that is what is required -- anything else is a range that will expire.
      if (range === "*") continue
      console.error(
        `SIBLING RANGE: ${p.name} wants ${dep}@${range} in ${field}, but ${dep} is ${siblingVersion}.\n` +
        `  A bounded range stops resolving to the workspace the moment the\n` +
        `  versions move past it, and npm then fetches a package that is\n` +
        `  sitting in the next directory -- which fails a CI install with E401\n` +
        `  before anything is built. Use "*" in ${p.file}.`,
      )
      bad = true
    }
  }
}

if (bad) process.exit(1)

console.log(
  `ok — protocol ${tsProtocol}, ${tsList.length} pass-through types, version ${npmVersion}, ` +
    `${npmPackages.length} npm + 1 nuget package agree`,
)
