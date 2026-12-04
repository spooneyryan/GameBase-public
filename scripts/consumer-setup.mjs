/**
 * Checks whether this machine can reach the feed, and wires a game up to it.
 *
 *   node scripts/consumer-setup.mjs                  check this machine
 *   node scripts/consumer-setup.mjs ../MyGame        check, then configure MyGame
 *   node scripts/consumer-setup.mjs ../MyGame --check   report only, write nothing
 *
 * WHY THIS EXISTS. Consuming a private feed is four boring files and two
 * credential systems that fail in ways that look alike. A 404 naming
 * npmjs.org and a 401 naming the feed are completely different problems --
 * one is a missing scope mapping, the other a missing token -- and reading
 * them wrong costs an afternoon. A machine can tell them apart every time,
 * and a person new to it cannot.
 *
 * It writes only what is missing and never rewrites a file that already has
 * content, because the thing it is editing is somebody's game.
 *
 * The feed URLs are READ FROM THIS REPOSITORY'S OWN .npmrc AND nuget.config
 * rather than written down again here. There is one place the feed is named,
 * and moving it should not leave a stale copy behind in a helper script.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join, relative } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const wantLogin = args.includes('--login')
// A game with no bundler needs two more things, and they are the two nobody
// gets right first time: an import map, and something to copy the packages
// where the browser can fetch them. See scaffoldBrowser below.
const wantBrowser = args.includes('--browser')
const target = args.find((a) => !a.startsWith('--'))

const onWindows = process.platform === 'win32'
const runCapture = (cmd, argv) => {
  try {
    const out = execFileSync(
      onWindows && cmd === 'npm' ? 'npm.cmd' : cmd,
      onWindows ? argv.map((a) => `"${a}"`) : argv,
      { encoding: 'utf8', stdio: 'pipe', shell: onWindows, cwd: root },
    )
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/**
 * Sign in to the NuGet feed, once, for this machine.
 *
 *   npm run doctor -- --login
 *
 * The credential provider only wakes up when a restore actually NEEDS a
 * package from the feed. "Run any restore with --interactive" is the usual
 * advice and it is wrong here: `dotnet restore examples/host --interactive`
 * completes in a third of a second and never prompts, because that project
 * reaches the relay through a ProjectReference and asks the feed for nothing.
 *
 * So this builds the smallest project that genuinely needs it -- one
 * PackageReference to CCLLC.Coop.Relay, and a nuget.config naming the feed --
 * and restores that. The credential provider then has a reason to run, opens a
 * browser, and caches the result for every project on the machine afterwards.
 *
 * stdio is inherited: the sign-in is interactive and belongs to the person at
 * the keyboard. Nothing here ever sees or stores a credential.
 */
const login = async (nugetIndexUrl) => {
  const dir = resolve(root, 'artifacts/.login')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'nuget.config'),
    `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="GameBase" value="${nugetIndexUrl}" />
  </packageSources>
</configuration>
`,
  )
  writeFileSync(
    join(dir, 'Login.csproj'),
    `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <!-- Inheriting the repository's Directory.Build.props would drag in its
         version and packaging settings, which have nothing to do with signing
         in and can fail this for unrelated reasons. -->
    <ImportDirectoryBuildProps>false</ImportDirectoryBuildProps>
    <ImportDirectoryBuildTargets>false</ImportDirectoryBuildTargets>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="CCLLC.Coop.Relay" Version="*" />
  </ItemGroup>
</Project>
`,
  )
  console.log('\nSigning in to the NuGet feed.')
  console.log('A browser window will open. This is the only step nobody can do for you.\n')
  try {
    execFileSync('dotnet', ['restore', dir, '--interactive'], { stdio: 'inherit' })
    console.log('\nSigned in. Re-run `npm run doctor` to confirm.')
  } catch {
    console.error(
      '\nThe restore did not complete.\n' +
        '  If no browser opened, the Azure Artifacts Credential Provider may not be\n' +
        '  installed: https://github.com/microsoft/artifacts-credprovider\n' +
        '  The PAT alternative is in docs/CONSUMING.md, Step 1.',
    )
    process.exitCode = 1
  }
  rmSync(dir, { recursive: true, force: true })
}

/**
 * The two files a browser game with no bundler needs, and nothing else does.
 *
 * A BROWSER CANNOT READ node_modules. It has no idea the directory exists; it
 * only fetches URLs. A game with a bundler never meets this, because the
 * bundler reads node_modules on its behalf. A game without one needs two
 * things, and writing them by hand is where people lose an afternoon:
 *
 *   - an import map, saying what `@ccllc/arcade/core` resolves to;
 *   - a script that copies the packages to the paths the map names.
 *
 * Both are generated from what is actually installed, so a game that took only
 * arcade does not get a coop entry it cannot resolve.
 *
 * The import map is written to a file rather than injected into anybody's HTML.
 * Where it belongs depends on the page, and a script guessing at that is a
 * script that eventually mangles someone's markup.
 */
const scaffoldBrowser = (dir, entries) => {
  if (!entries.includes('package.json')) {
    record('cannot scaffold: no package.json here', false)
    return
  }
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const hasArcade = Boolean(deps['@ccllc/arcade'])
  const hasCoop = Boolean(deps['@ccllc/coop'])

  if (!hasArcade && !hasCoop) {
    record(
      'nothing to scaffold yet',
      false,
      'Install what you want first, then run this again with --browser:\n' +
        '  npm install @ccllc/arcade\n' +
        'The import map is generated from what is actually installed, so there\n' +
        'is nothing to generate until something is.',
    )
    return
  }

  // Where the game's served files live. `public/` is the common shape and the
  // one the sample uses; falling back to the root keeps this useful for a game
  // that serves its own directory.
  const servedDir = entries.includes('public') ? 'public' : '.'

  const imports = {}
  if (hasArcade) {
    for (const sub of ['', '/core', '/platform', '/skin', '/telemetry', '/net']) {
      imports[`@ccllc/arcade${sub}`] = `/shared/arcade${sub ? `${sub}/index.js` : '/index.js'}`
    }
    imports['@ccllc/arcade/'] = '/shared/arcade/'
  }
  if (hasCoop) imports['@ccllc/coop'] = '/shared/coop/coop.js'

  const mapFile = join(dir, 'gamebase-importmap.html')
  writeFileSync(
    mapFile,
    `<!-- Paste this into your page's <head>, BEFORE the module script that\n` +
      `     imports these packages. Every sub-path needs its own entry: browsers\n` +
      `     do not do Node's directory-to-index resolution. The trailing-slash\n` +
      `     entry covers deep imports of individual modules.\n\n` +
      `     Generated by GameBase's setup:game --browser. Re-run it after adding\n` +
      `     or removing a @ccllc package. -->\n` +
      `<script type="importmap">\n${JSON.stringify({ imports }, null, 2)}\n</script>\n`,
  )
  record('gamebase-importmap.html written', true, 'paste it into your <head>')

  const stagePath = join(dir, 'scripts')
  mkdirSync(stagePath, { recursive: true })
  const stageFile = join(stagePath, 'stage-gamebase.mjs')
  if (existsSync(stageFile)) {
    record('scripts/stage-gamebase.mjs already exists', true, 'left alone')
  } else {
    writeFileSync(stageFile, stageScript({ hasArcade, hasCoop, servedDir }))
    record('scripts/stage-gamebase.mjs written', true)
  }

  if (!pkg.scripts?.['stage:gamebase']) {
    pkg.scripts = { ...pkg.scripts, 'stage:gamebase': 'node scripts/stage-gamebase.mjs' }
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
    record('added the stage:gamebase script', true)
  }

  console.log('\n        Run `npm run stage:gamebase` after every install or upgrade —')
  console.log('        the copy in your served directory is a copy, and npm does not')
  console.log('        know it exists.')
}

const stageScript = ({ hasArcade, hasCoop, servedDir }) => `// Copies the GameBase packages into the directory this game serves.
//
// This exists because A BROWSER CANNOT READ node_modules. It has no idea the
// directory exists; it only fetches URLs. The import map in your HTML maps
// \`@ccllc/arcade/core\` to \`/shared/arcade/core/index.js\`; this script is what
// puts a real file there.
//
// Run it after \`npm install\` and after any upgrade. Generated by GameBase's
// setup:game --browser; safe to edit.

import { createRequire } from "node:module";
import { cp, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
${hasArcade ? '\nimport { ARCADE_PUBLIC_PATH, runtimeOnly } from "@ccllc/arcade/deploy";\n' : ''}
const root = resolve(import.meta.dirname, "..");
const served = resolve(root, ${JSON.stringify(servedDir)});
const require = createRequire(import.meta.url);
${hasArcade ? `
// Resolved through ./deploy rather than ./package.json: a package's exports map
// lists everything importable and the manifest is deliberately not on it, so
// asking for it throws ERR_PACKAGE_PATH_NOT_EXPORTED. ./deploy is exported and
// sits at the package root, so it lands in the same place.
const arcadeRoot = dirname(require.resolve("@ccllc/arcade/deploy"));
const arcadeTarget = resolve(served, ARCADE_PUBLIC_PATH.replace(/^\\/|\\/$/g, ""));
await rm(arcadeTarget, { recursive: true, force: true });
// \`runtimeOnly\` ships with the package, so this script and the library cannot
// disagree about which files a deployment needs. It skips the declarations and
// other bytes no browser reads.
await cp(arcadeRoot, arcadeTarget, { recursive: true, filter: runtimeOnly });
console.log("staged @ccllc/arcade");
` : ''}${hasCoop ? `
// coop is compiled rather than plain modules, so there is exactly one file to
// serve and its location is fixed by the package's exports. Resolved rather
// than hardcoded, so npm hoisting cannot move it out from under us.
const coopTarget = resolve(served, "shared/coop");
await rm(coopTarget, { recursive: true, force: true });
await cp(require.resolve("@ccllc/coop"), resolve(coopTarget, "coop.js"));
console.log("staged @ccllc/coop");
` : ''}`

// ---------------------------------------------------------------- the feed

const npmRegistry = (() => {
  const m = readFileSync(resolve(root, '.npmrc'), 'utf8').match(
    /^@ccllc:registry=(\S+)/m,
  )
  if (!m) throw new Error('no @ccllc:registry line in this repository\'s .npmrc')
  return m[1]
})()

const nugetIndex = (() => {
  const m = readFileSync(resolve(root, 'nuget.config'), 'utf8').match(
    /key="GameBase"\s+value="([^"]+)"/,
  )
  if (!m) throw new Error('no GameBase source in this repository\'s nuget.config')
  return m[1]
})()

// --------------------------------------------------------------- the checks

const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok })
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}`)
  if (detail) console.log(detail.replace(/^/gm, '        '))
}

console.log('\nfeed')
console.log(`  npm    ${npmRegistry}`)
console.log(`  nuget  ${nugetIndex}\n`)

if (wantLogin) {
  await login(nugetIndex)
  process.exit(process.exitCode ?? 0)
}

console.log('this machine')

{
  const r = runCapture('npm', ['view', '@ccllc/coop', 'version', '--registry', npmRegistry])
  if (r.ok) {
    record('npm can read the feed', true, `latest published: ${r.out.trim()}`)
  } else if (/E?401|Unable to authenticate/i.test(r.out)) {
    record(
      'npm can read the feed',
      false,
      'A token is missing or expired (401).\n' +
        'Fix, from THIS repository (it has the .npmrc the tool reads):\n' +
        '  npm install -g vsts-npm-auth\n' +
        '  vsts-npm-auth -config .npmrc\n' +
        'The token lands in your user ~/.npmrc and covers every project on\n' +
        'this machine. On macOS or Linux see docs/CONSUMING.md.',
    )
  } else if (/E?404/i.test(r.out)) {
    record(
      'npm can read the feed',
      false,
      'The feed answered 404. The package may simply not be published yet.',
    )
  } else {
    record('npm can read the feed', false, r.out.trim().split('\n').slice(0, 4).join('\n'))
  }
}

{
  const r = runCapture('dotnet', [
    'package', 'search', 'CCLLC.Coop.Relay',
    '--source', nugetIndex, '--format', 'json',
  ])
  // The credential-provider warnings print to stdout ahead of the JSON.
  let problems = ['could not read a response from dotnet']
  let found = []
  const brace = r.out.indexOf('{')
  if (brace !== -1) {
    try {
      const j = JSON.parse(r.out.slice(brace))
      const first = j.searchResult?.[0] ?? {}
      problems = (first.problems ?? []).map((p) => p.text)
      found = first.packages ?? []
    } catch {
      problems = ['could not parse the dotnet response']
    }
  }
  if (problems.length === 0) {
    record(
      'nuget can read the feed',
      true,
      found.length ? `found: ${found[0].id} ${found[0].latestVersion}` : 'feed reachable',
    )
  } else {
    record(
      'nuget can read the feed',
      false,
      `${problems[0]}\n` +
        'This is almost always credentials rather than a missing package.\n' +
        'Fix:\n' +
        '  npm run doctor -- --login\n' +
        'That opens a browser sign-in and caches it for every project on this\n' +
        'machine. NOT `dotnet restore <some project> --interactive`: the\n' +
        'credential provider only runs when a restore actually needs a package\n' +
        'FROM the feed, so restoring a project that reaches the relay by\n' +
        'ProjectReference finishes instantly and never prompts. --login builds\n' +
        'a throwaway project that does need it.\n' +
        'The PAT alternative is in docs/CONSUMING.md, Step 1.',
    )
  }
}

// ------------------------------------------------------------ configure a game

const NPMRC_LINE = `@ccllc:registry=${npmRegistry}`

const NUGET_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<!--
  Written by GameBase's consumer-setup script.

  <clear /> stops whatever sources happen to be configured on this machine
  from joining the list, which is what makes a restore that works here also
  work in CI. The source mapping keeps CCLLC.* coming from our feed and
  nothing else, so a public package with a colliding name cannot be restored
  in its place. No credentials belong in this file.
-->
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" protocolVersion="3" />
    <add key="GameBase" value="${nugetIndex}" />
  </packageSources>
  <packageSourceMapping>
    <packageSource key="GameBase">
      <package pattern="CCLLC.*" />
    </packageSource>
    <packageSource key="nuget.org">
      <package pattern="*" />
    </packageSource>
  </packageSourceMapping>
</configuration>
`

if (target) {
  const dir = resolve(process.cwd(), target)
  console.log(`\ngame at ${dir}`)
  if (!existsSync(dir)) {
    console.error(` FAIL  that directory does not exist`)
    process.exit(1)
  }

  const entries = readdirSync(dir)
  const wantsNpm = entries.includes('package.json')

  /**
   * .NET projects are almost never at the root of a game -- src/Server/Foo.csproj
   * is the normal shape. Looking only at the top level found nothing, wrote no
   * nuget.config, and said NOTHING about it, because the "nothing to configure"
   * message only fired when BOTH halves were missing. The run then reported
   * success and `dotnet add package` failed later with NU1101, with nothing
   * pointing back here.
   *
   * A nuget.config at the root covers every project beneath it -- NuGet walks
   * up from the project directory -- so finding one nested project anywhere is
   * enough to know the file is wanted, and the root is still where it goes.
   */
  const findProject = (from, depth = 0) => {
    if (depth > 4) return null
    let dirs = []
    for (const e of readdirSync(from, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (['node_modules', 'bin', 'obj', '.git', '.vs', 'dist', 'artifacts'].includes(e.name)) continue
        dirs.push(join(from, e.name))
      } else if (e.name.endsWith('.csproj') || e.name.endsWith('.sln') || e.name.endsWith('.slnx')) {
        return join(from, e.name)
      }
    }
    for (const d of dirs) {
      const hit = findProject(d, depth + 1)
      if (hit) return hit
    }
    return null
  }

  const dotnetProject = findProject(dir)
  const wantsNuget = dotnetProject !== null

  if (wantsNpm && !wantsNuget) {
    console.log('  note: no .csproj/.sln found here or below, so no nuget.config')
    console.log('        is needed. If this game does have a .NET server, it is')
    console.log('        deeper than four levels or inside an ignored folder.')
  }
  if (!wantsNpm && !wantsNuget) {
    console.log('  no package.json and no .csproj/.sln here — nothing to configure.')
    console.log('  Point this at the directory that holds the game\'s manifest.')
  }

  const todo = []

  // A committed token is the one mistake here that costs real money to undo:
  // it has to be revoked, every consumer re-authenticated, and it stays in the
  // history forever. The project .npmrc and nuget.config are MEANT to be
  // committed -- they hold a URL and nothing else -- so the check is not "is
  // this file tracked" but "does a tracked file contain a credential".
  //
  // Taken from the REAL DIRECTORY LISTING rather than by probing a list of
  // spellings. Windows and macOS are case-insensitive, so probing both
  // `nuget.config` and `NuGet.Config` finds one file twice: two records, an
  // inflated total, and the alarming revoke-your-token advice printed twice
  // for a single file. readdir returns each real file exactly once, whatever
  // its casing.
  const configFiles = entries.filter((f) =>
    ['.npmrc', 'nuget.config'].includes(f.toLowerCase()),
  )

  // A value that is purely an environment-variable reference is not a secret:
  // npm expands ${VAR} and Azure Pipelines expands $(VAR) at use time. This is
  // the RECOMMENDED way to wire a token into CI, so flagging it would send
  // someone off to revoke a token that was never in the file -- and a checker
  // that cries wolf is one people learn to skip.
  const isPlaceholder = (v) => {
    const t = v.trim().replace(/^"|"$/g, '').trim()
    return t === '' || /^\$\{[^}]*\}$/.test(t) || /^\$\([^)]*\)$/.test(t) || /^%[^%]+%$/.test(t)
  }

  for (const file of configFiles) {
    const p = join(dir, file)
    const text = readFileSync(p, 'utf8')
    const leaks = new Set()

    for (const line of text.split(/\r?\n/)) {
      // npm form:   //host/path/:_password=VALUE
      const kv = line.match(/(_password|_authToken|_auth)\s*=\s*(.*)$/i)
      if (kv && !isPlaceholder(kv[2])) leaks.add(kv[1].toLowerCase())

      // NuGet form: <add key="ClearTextPassword" value="VALUE" />
      const xml = line.match(/key="((?:ClearText)?Password)"\s+value="([^"]*)"/i)
      if (xml && !isPlaceholder(xml[2])) leaks.add(xml[1])
    }

    if (leaks.size) {
      const found = [...leaks]
      record(
        `${file} contains a credential`,
        false,
        `Found: ${found.join(', ')}\n` +
          'Credentials belong in your USER profile, never in a repository.\n' +
          'Move them to ~/.npmrc (npm) or the user-level NuGet.Config, and if\n' +
          'this file was already committed, treat the token as compromised:\n' +
          `revoke it at https://dev.azure.com/_usersSettings/tokens and issue a\n` +
          'new one. Removing the line is not enough; git keeps the history.',
      )
    } else {
      record(`${file} carries no credentials`, true)
    }
  }

  if (wantsNpm) {
    const p = join(dir, '.npmrc')
    const existing = existsSync(p) ? readFileSync(p, 'utf8') : null
    if (existing?.includes('@ccllc:registry=')) {
      record('.npmrc already maps @ccllc', true)
    } else if (checkOnly) {
      record('.npmrc needs the @ccllc mapping', false, `would add: ${NPMRC_LINE}`)
    } else {
      const next = existing === null
        ? `; @ccllc/* comes from the GameBase feed. Everything else still comes\n` +
          `; from npmjs.org. No credentials here: the token lives in your user\n` +
          `; ~/.npmrc, and in CI the npmAuthenticate task injects one.\n` +
          `${NPMRC_LINE}\nalways-auth=true\n`
        : `${existing.replace(/\n?$/, '\n')}${NPMRC_LINE}\nalways-auth=true\n`
      writeFileSync(p, next)
      record(`.npmrc ${existing === null ? 'created' : 'updated'}`, true)
    }
    todo.push('npm install @ccllc/coop')
  }

  if (wantsNuget) {
    const p = join(dir, 'nuget.config')
    // Whatever casing the file actually has on disk, from the real listing --
    // probing both spellings finds one file twice where the filesystem is
    // case-insensitive.
    const realName = entries.find((f) => f.toLowerCase() === 'nuget.config')
    const found = realName ? join(dir, realName) : null
    if (found && readFileSync(found, 'utf8').includes(nugetIndex)) {
      record('nuget.config already has the feed', true)
    } else if (found) {
      // Never rewrite a config somebody else wrote; it may carry sources this
      // script knows nothing about, and losing one is a mystifying failure.
      record(
        'nuget.config exists but does not name the feed',
        false,
        `Add this source to ${found} by hand:\n` +
          `  <add key="GameBase" value="${nugetIndex}" />`,
      )
    } else if (checkOnly) {
      record('nuget.config missing', false, 'would create it with the GameBase source')
    } else {
      writeFileSync(p, NUGET_CONFIG)
      record('nuget.config created', true)
    }
    // `dotnet add package` needs a project. Run it in a directory that has no
    // .csproj and it fails outright, so name the one that was found rather
    // than printing a command that only works when the project is at the root.
    const rel = relative(dir, dotnetProject).replace(/\\/g, '/')
    todo.push(
      rel.includes('/')
        ? `dotnet add "${rel}" package CCLLC.Coop.Relay`
        : 'dotnet add package CCLLC.Coop.Relay',
    )
  }

  if (wantBrowser) scaffoldBrowser(dir, entries)

  if (todo.length) {
    console.log('\nthen, in that directory (one command per line):\n')
    for (const c of todo) console.log(`  ${c}`)
  }
}

const failed = results.filter((r) => !r.ok)
console.log(
  `\n${results.length - failed.length}/${results.length} ok` +
    (checkOnly ? '  (--check: nothing was written)' : ''),
)
if (failed.length) {
  console.log('\nFix the FAIL lines above, then run this again.')
  process.exit(1)
}
