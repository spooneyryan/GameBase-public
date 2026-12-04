/**
 * What `npm run create:game` actually produces.
 *
 *   npm run test:scaffold
 *
 * In `npm test` for the same reason as determinism.test.mjs: it binds no port,
 * boots no server, and — the part that took some care — reaches no network. The
 * scaffolder only copies files and substitutes tokens, so everything below is
 * decided before anything is installed.
 *
 * THE REASON THIS FILE EXISTS. The template shipped once in a state where the
 * first instruction the scaffolder prints, `npm install`, failed outright: the
 * game depends on `@ccllc/*`, which is on a private feed, and the template
 * carried no `.npmrc`, so npm asked npmjs.org and got a 404. The .NET half was
 * broken identically and independently — no `nuget.config`, so `dotnet build`
 * could not find `CCLLC.Coop.Relay` at all. Both were invisible from inside
 * this repository, because a scaffold generated INTO the repo tree inherits
 * the repo's own two config files and works perfectly. Only a scaffold
 * somewhere else shows it, which is where every real game will be.
 *
 * So these assertions are all about the generated directory standing on its
 * own. That is the property that broke, and it is not one any amount of
 * testing from the repository root would have caught.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Scaffold once, into a directory that is NOT under this repository. */
const out = mkdtempSync(join(tmpdir(), 'gamebase-scaffold-'))
rmSync(out, { recursive: true, force: true })
execFileSync('node', [resolve(root, 'scripts/create-game.mjs'), out, 'Rock Dodge'], {
  cwd: tmpdir(),
  stdio: 'ignore',
})
test.after(() => rmSync(out, { recursive: true, force: true }))

const read = (relative) => readFileSync(join(out, relative), 'utf8')

/** Every text file in the scaffold, recursively. */
const textFiles = () =>
  readdirSync(out, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
    .filter((path) => /\.(ts|tsx|js|mjs|json|html|css|cs|csproj|md|config)$|(^|[\\/])\.(npmrc|gitignore)$/.test(path))

// -- the two files whose absence broke it ------------------------------------

test('the scaffold carries its own npm feed configuration', () => {
  // Without this, `npm install` -- the first thing the scaffolder tells you to
  // run -- fails with E404 against npmjs.org.
  assert.ok(existsSync(join(out, '.npmrc')), '.npmrc is missing from the scaffold')
  const npmrc = read('.npmrc')
  assert.match(npmrc, /@ccllc:registry=/, '.npmrc must map the @ccllc scope to the feed')
  assert.match(npmrc, /pkgs\.dev\.azure\.com/, '.npmrc must name the Azure Artifacts feed')
})

test('the scaffold carries its own NuGet feed configuration', () => {
  // Without this, `dotnet build host` fails with NU1101: the relay is not on
  // nuget.org and never will be.
  assert.ok(existsSync(join(out, 'nuget.config')), 'nuget.config is missing from the scaffold')
  const config = read('nuget.config')
  assert.match(config, /pkgs\.dev\.azure\.com/, 'nuget.config must name the Azure Artifacts feed')
  assert.match(config, /<clear\s*\/>/, 'nuget.config must clear inherited sources')
  assert.match(config, /CCLLC\.\*/, 'CCLLC.* must be mapped to our feed and not to nuget.org')
})

test('neither config file carries a credential', () => {
  // The split that makes committing these two files safe in the first place.
  // A token here would land in the game's own repository on first commit.
  for (const file of ['.npmrc', 'nuget.config']) {
    const body = read(file)
    assert.doesNotMatch(body, /_authToken|_password|<add key="Username"|ClearTextPassword/i, `${file} appears to contain a credential`)
  }
})

// -- the XML comment trap ----------------------------------------------------

test('nuget.config is well-formed XML, double hyphens included', () => {
  // Found by writing one. XML forbids `--` inside a comment, so the aside
  // punctuation used everywhere else in this repository is a SYNTAX ERROR in
  // this one file -- and it fails restore, not build, so the error names
  // NuGet.targets and not the file you typed in.
  const config = read('nuget.config')
  for (const comment of config.match(/<!--[\s\S]*?-->/g) ?? []) {
    const body = comment.slice(4, -3)
    assert.ok(!body.includes('--'), `a double hyphen inside an XML comment makes nuget.config unparseable:\n${comment}`)
    assert.ok(!body.endsWith('-'), 'an XML comment may not end with a hyphen')
  }
})

// -- substitution ------------------------------------------------------------

test('no placeholder survives into the generated game', () => {
  // A token that reaches the output is not cosmetic: `__GB_MAJOR__.0.0` is not
  // a semver range and `__GAME_NAMESPACE__.Host` is not a C# identifier, so
  // whichever one leaks breaks a build somewhere the scaffolder never looks.
  for (const path of textFiles()) {
    const body = readFileSync(path, 'utf8')
    const leaked = body.match(/__[A-Z_]+__/g)
    assert.equal(leaked, null, `${path} still contains ${leaked?.join(', ')}`)
  }
})

test('the game is named and namespaced from the display name', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'rock-dodge')
  // C# will not take a hyphen in a namespace.
  assert.match(read('host/Host.csproj'), /<RootNamespace>RockDodge\.Host<\/RootNamespace>/)
})

test('package.json is valid JSON', () => {
  assert.doesNotThrow(() => JSON.parse(read('package.json')))
})

// -- the ranges --------------------------------------------------------------

/** The major this repository is on, which the scaffold is stamped from. */
const major = readFileSync(resolve(root, 'Directory.Build.props'), 'utf8').match(/<Version>(\d+)\./)[1]

test('the dependency ranges float within the major rather than pinning', () => {
  // A pinned version is the bug this repository has already paid for twice.
  // Files here name the version being WORKED TOWARD, which is by definition
  // not yet on the feed -- so a scaffold stamped with the exact version pins
  // one that does not exist. npm fails outright; NuGet resolves the nearest
  // above and says NU1603, a warning on the first build of every new game.
  const pkg = JSON.parse(read('package.json'))
  const ranges = { ...pkg.dependencies, ...pkg.devDependencies }
  for (const [name, range] of Object.entries(ranges)) {
    if (!name.startsWith('@ccllc/')) continue
    assert.equal(range, `^${major}.0.0`, `${name} should float within the current major`)
  }
  assert.ok(
    Object.keys(ranges).some((n) => n.startsWith('@ccllc/')),
    'the scaffold should depend on this repository at all',
  )
})

test('the relay reference floats within the same major', () => {
  assert.match(
    read('host/Host.csproj'),
    new RegExp(`Include="CCLLC\\.Coop\\.Relay" Version="${major}\\.\\*"`),
    `the relay reference should be ${major}.* rather than a pinned version`,
  )
})

test('the npm and NuGet halves agree about the major', () => {
  // The two halves of this product are versioned together and released
  // together; a scaffold that took coop 2.x and the relay 1.x would fail the
  // protocol check at runtime, as two clients that cannot pair.
  const pkg = JSON.parse(read('package.json'))
  const npmMajor = pkg.dependencies['@ccllc/coop'].match(/(\d+)\./)[1]
  const nugetMajor = read('host/Host.csproj').match(/Version="(\d+)\.\*"/)[1]
  assert.equal(npmMajor, nugetMajor)
})
