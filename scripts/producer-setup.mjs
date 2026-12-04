/**
 * Verifies -- and can create -- the Azure DevOps side of publishing.
 *
 *   npm run setup:pipeline              verify everything, change nothing
 *   npm run setup:pipeline -- --create  create the feed and grant the build
 *                                       identities permission to publish
 *
 * WHY. The producer side is four things that live outside the repository: a
 * feed, permissions on that feed, a registered pipeline, and a token. Three of
 * them fail late and identically -- the build goes green through pack and
 * artifact, then the push returns 403 at the last step -- so a check that runs
 * in two seconds is worth a great deal more than it costs.
 *
 * AUTHENTICATION. Everything here needs a PAT, read from the AZDO_PAT
 * environment variable and nowhere else. Never passed as an argument (argv
 * lands in your shell history and in `ps`), never written to a file, never
 * printed. See docs/SETUP.md for the scopes.
 *
 *   PowerShell:  $env:AZDO_PAT = 'paste-here'
 *   bash:        export AZDO_PAT='paste-here'
 *
 * Unset it when you are done. A Packaging+Build PAT can publish packages and
 * queue builds, so it is worth the same care as a password.
 *
 * SCOPES, and the one asymmetry worth knowing. Verifying needs Packaging and
 * Build, and that is all. `--create` additionally needs Identity (Read),
 * because granting a permission means resolving a display name to a descriptor
 * first, and that call lives on vssps rather than the feed. A Packaging+Build
 * token therefore verifies everything and then cannot grant anything -- which
 * looks like a naming problem and is not. The portal needs no such scope, so
 * granting by hand is the shorter path unless you are setting up several orgs.
 *
 * --create is IDEMPOTENT: it skips anything already in place, so running it on
 * a working org does nothing. It prints each mutating call before making it,
 * and stops at the first failure rather than half-configuring the feed.
 */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const args = process.argv.slice(2)
const create = args.includes('--create')
const pat = process.env.AZDO_PAT ?? ''

// --------------------------------------------------------- where are we?

/** org and project, from the git remote -- not written down twice. */
const { org, project } = (() => {
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
  // https://ORG.visualstudio.com/PROJECT/_git/REPO  (older form, still issued)
  // https://dev.azure.com/ORG/PROJECT/_git/REPO
  let m = url.match(/https:\/\/([^.]+)\.visualstudio\.com\/(?:DefaultCollection\/)?([^/]+)\/_git\//)
  if (m) return { org: m[1], project: m[2] }
  m = url.match(/https:\/\/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\//)
  if (m) return { org: m[1], project: m[2] }
  console.error(`could not read an org and project out of the remote:\n  ${url}`)
  process.exit(2)
})()

/**
 * One guarded read, so a missing field names its file instead of throwing
 * `Cannot read properties of null` from somewhere in the middle of the script.
 * check-protocol.mjs has the same helper for the same reason.
 */
const pick = (file, re, what) => {
  const m = readFileSync(resolve(root, file), 'utf8').match(re)
  if (!m) {
    console.error(`could not find ${what} in ${file}`)
    process.exit(2)
  }
  return m[1]
}

/** The feed name, taken from the URL this repository already publishes to. */
const feedName = pick('nuget.config', /_packaging\/([^/]+)\/nuget/, 'the feed name')

const pipelineName = 'GameBase'

// The two identities a pipeline can run as. Which one applies depends on
// "Limit job authorization scope to current project" in Project Settings, and
// the 403 masks the name -- so both are granted rather than guessed at.
const buildIdentities = [
  `${project} Build Service (${org})`,
  `Project Collection Build Service (${org})`,
]

// -------------------------------------------------------------- plumbing

const auth = 'Basic ' + Buffer.from(`:${pat}`).toString('base64')

const api = async (url, init = {}) => {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: auth,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const text = await res.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // Azure DevOps answers an unauthenticated request with a sign-in HTML page
    // and a 200, which is the single most confusing failure it produces.
    if (/^\s*</.test(text)) {
      return { ok: false, status: 401, body: null, signInPage: true }
    }
  }
  return { ok: res.ok, status: res.status, body }
}

const results = []
const say = (ok, name, detail) => {
  results.push({ ok, name })
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}`)
  if (detail) console.log(detail.replace(/^/gm, '        '))
}

// ------------------------------------------------------------ local checks

console.log(`\norganisation  ${org}`)
console.log(`project       ${project}`)
console.log(`feed          ${feedName}`)
console.log(`pipeline      ${pipelineName}\n`)

console.log('local toolchain')
{
  const major = Number(process.versions.node.split('.')[0])
  say(major >= 22, `node ${process.versions.node}`, major >= 22 ? null : 'need 22 or newer')
}
{
  try {
    const v = execFileSync('dotnet', ['--version'], { encoding: 'utf8' }).trim()
    say(v.startsWith('10.'), `dotnet SDK ${v}`, v.startsWith('10.') ? null : 'need a 10.x SDK')
  } catch {
    say(false, 'dotnet SDK', 'not on PATH')
  }
}
{
  const npmV = pick('packages/coop/package.json', /"version"\s*:\s*"([^"]+)"/, 'the version')
  const nuV = pick('Directory.Build.props', /<Version>([^<]+)<\/Version>/, 'the version')
  say(npmV === nuV, `both halves declare ${npmV}`, npmV === nuV ? null : `npm ${npmV} vs nuget ${nuV}`)
}

// ------------------------------------------------------------ remote checks

if (!pat) {
  console.log('\nazure devops')
  say(
    false,
    'AZDO_PAT is not set',
    'The remaining checks need a token. Create one at\n' +
      `  https://dev.azure.com/${org}/_usersSettings/tokens\n` +
      'with scopes: Packaging (Read, write, & manage) and Build (Read).\n' +
      'Add Identity (Read) as well if you intend to use --create, which has\n' +
      'to resolve a build identity by name before it can grant it anything.\n' +
      'Then, in this shell only:\n' +
      "  PowerShell:  $env:AZDO_PAT = 'paste-here'\n" +
      "  bash:        export AZDO_PAT='paste-here'\n" +
      'Everything above this line is already fine; nothing else can be\n' +
      'checked without a token. See docs/SETUP.md.',
  )
  summarise()
}

console.log('\nazure devops')

{
  const r = await api(`https://dev.azure.com/${org}/_apis/projects/${project}?api-version=7.1`)
  if (r.signInPage || r.status === 401 || r.status === 203) {
    say(false, 'PAT is valid', 'The token was rejected. It may be expired, or lack Build (Read).')
    summarise()
  } else if (!r.ok) {
    say(false, `project ${project} reachable`, `HTTP ${r.status}`)
    summarise()
  } else {
    say(true, `PAT works, project ${project} found`)
  }
}

let feedId = null
{
  const r = await api(
    `https://feeds.dev.azure.com/${org}/${project}/_apis/packaging/feeds/${feedName}?api-version=7.1`,
  )
  if (r.ok && r.body?.id) {
    feedId = r.body.id
    say(true, `feed ${feedName} exists`, `id ${feedId}`)
  } else if (r.status === 404) {
    if (!create) {
      say(
        false,
        `feed ${feedName} does not exist`,
        'Create it in the portal (Artifacts -> Create Feed, scope Project,\n' +
          'upstreams off), or re-run this with --create.',
      )
    } else {
      console.log(`        POST .../packaging/feeds  (creating ${feedName})`)
      const c = await api(
        `https://feeds.dev.azure.com/${org}/${project}/_apis/packaging/feeds?api-version=7.1`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: feedName,
            description: 'GameBase packages: @ccllc/* (npm) and CCLLC.* (NuGet).',
            // Public upstreams stay off: .npmrc only redirects @ccllc and
            // nuget.config only routes CCLLC.*, so nothing public would come
            // through here anyway.
            upstreamEnabled: false,
            hideDeletedPackageVersions: true,
          }),
        },
      )
      if (c.ok && c.body?.id) {
        feedId = c.body.id
        say(true, `feed ${feedName} created`, `id ${feedId}`)
      } else {
        say(false, `could not create feed ${feedName}`, `HTTP ${c.status}. Needs Packaging (read, write, & manage).`)
        summarise()
      }
    }
  } else {
    say(false, `feed ${feedName} check failed`, `HTTP ${r.status}`)
  }
}

if (feedId) {
  const permUrl = `https://feeds.dev.azure.com/${org}/${project}/_apis/packaging/feeds/${feedId}/permissions?api-version=7.1`
  const r = await api(permUrl)
  const existing = r.ok ? (r.body?.value ?? []) : []

  // ONLY contributor and administrator can push. `collaborator` sounds like it
  // should qualify and does not: Feed Collaborator may save packages from an
  // upstream source but cannot publish one. Accepting it here would report a
  // cheerful "can publish" for an identity that then fails a release with
  // 403 AddPackage -- masking the exact failure this script exists to predict.
  const PUBLISHING_ROLES = ['contributor', 'administrator']

  const canPublish = (name) =>
    existing.some(
      (p) =>
        (p.displayName ?? '').toLowerCase() === name.toLowerCase() &&
        PUBLISHING_ROLES.includes((p.role ?? '').toLowerCase()),
    )

  for (const identity of buildIdentities) {
    if (canPublish(identity)) {
      say(true, `${identity} can publish`)
      continue
    }
    if (!create) {
      say(
        false,
        `${identity} cannot publish`,
        'This is the 403 "lacks permission ... AddPackage" you would hit at the\n' +
          'very last step of a release. Grant it:\n' +
          `  Artifacts -> ${feedName} -> Feed settings -> Permissions ->\n` +
          '  Add users/groups -> Feed Publisher (Contributor)\n' +
          'or re-run this with --create.',
      )
      continue
    }
    // Resolve the identity to a descriptor before granting; the permissions
    // API takes a descriptor, not a display name.
    const lookup = await api(
      `https://vssps.dev.azure.com/${org}/_apis/identities?searchFilter=DisplayName&filterValue=${encodeURIComponent(identity)}&api-version=7.1`,
    )
    // EXACT display name, not merely the first hit. searchFilter=DisplayName
    // is not an exact match, so a query for "Games Build Service (ccllc)" can
    // return several identities -- anything sharing the prefix -- and taking
    // [0] would PATCH package-push rights onto whichever the service happened
    // to order first, then report success. Granting a private feed's publish
    // permission to an unintended principal is not a mistake worth being
    // relaxed about.
    // Three different failures, and they used to print the same sentence.
    //
    // The identity API lives on vssps and needs an Identity scope, which the
    // Packaging+Build PAT this script asks for does NOT carry -- so the usual
    // reason --create cannot resolve a name is that the *request* was refused,
    // not that the name is wrong. Reporting that as "the display name may
    // differ in this org" sends you looking for a naming problem you do not
    // have. Observed doing exactly that; hence the split.
    if (!lookup.ok) {
      say(
        false,
        `could not look up "${identity}" (HTTP ${lookup.status})`,
        'The identity search was refused, so --create cannot resolve a name to\n' +
          'a descriptor. This is almost always the token rather than the name:\n' +
          'the scopes this script asks for -- Packaging and Build -- do not\n' +
          'include Identity (Read), which this one call needs.\n' +
          'Two ways out, and the first is usually quicker:\n' +
          `  - grant it in the portal: Artifacts -> ${feedName} -> Feed settings\n` +
          '    -> Permissions -> Add users/groups -> Feed Publisher (Contributor).\n' +
          '    The portal searches the directory itself and does not need this.\n' +
          '  - or re-mint the PAT adding Identity (Read) and run --create again.',
      )
      continue
    }

    const candidates = lookup.body?.value ?? []
    const found = candidates.find(
      (c) => (c.providerDisplayName ?? c.displayName ?? '').toLowerCase() === identity.toLowerCase(),
    )
    if (!found?.descriptor) {
      say(
        false,
        `could not find the identity "${identity}"`,
        candidates.length
          ? `The search returned ${candidates.length} identit${candidates.length === 1 ? 'y' : 'ies'}, ` +
            `none named exactly that:\n` +
            candidates
              .slice(0, 5)
              .map((c) => `  - ${c.providerDisplayName ?? c.displayName ?? '(unnamed)'}`)
              .join('\n') +
            `\nGrant it in the portal instead; the name may differ in this org.` +
            `\nIf one of those IS the identity you meant, its name has changed;\n` +
            `grant it in the portal and the check above will start passing.`
          : 'The search succeeded and matched nothing, so this name does not\n' +
            'exist in this org -- build identities are usually\n' +
            `"${project} Build Service (${org})" and\n` +
            `"Project Collection Build Service (${org})", but an org can differ.\n` +
            'Find the real name in the portal and grant it there:\n' +
            `  Artifacts -> ${feedName} -> Feed settings -> Permissions.`,
      )
      continue
    }
    console.log(`        PATCH .../permissions  (${identity} -> contributor)`)
    const g = await api(permUrl, {
      method: 'PATCH',
      body: JSON.stringify([
        { identityDescriptor: found.descriptor, role: 'contributor' },
      ]),
    })
    say(g.ok, g.ok ? `${identity} granted publish` : `could not grant ${identity}`,
      g.ok ? null : `HTTP ${g.status}`)
  }
}

{
  const r = await api(
    `https://dev.azure.com/${org}/${project}/_apis/pipelines?api-version=7.1`,
  )
  const pipelines = r.ok ? (r.body?.value ?? []) : []
  const match = pipelines.find((p) => (p.name ?? '').toLowerCase() === pipelineName.toLowerCase())
  if (match) {
    say(true, `pipeline "${match.name}" is registered`, `id ${match.id}`)
  } else {
    say(
      false,
      `no pipeline named "${pipelineName}"`,
      'A YAML file in the repository is not a pipeline until it is registered\n' +
        'once in the portal: Pipelines -> New pipeline -> Azure Repos Git ->\n' +
        'GameBase -> Existing Azure Pipelines YAML file -> /azure-pipelines.yml.\n' +
        'Creating it from the API needs a service connection, so this one step\n' +
        'stays manual. It is genuinely once, ever.' +
        (pipelines.length ? `\nFound instead: ${pipelines.map((p) => p.name).join(', ')}` : ''),
    )
  }
}

summarise()

function summarise() {
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} ok`)
  if (failed.length) {
    console.log('\nFix the FAIL lines above, then run this again.')
    if (!create && failed.some((f) => /does not exist|cannot publish/.test(f.name))) {
      console.log('Some of it can be done for you:  npm run setup:pipeline -- --create')
    }
    process.exit(1)
  }
  console.log('\nThe publishing side is ready. Release with:  see docs/SETUP.md')
  process.exit(0)
}
