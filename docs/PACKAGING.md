# Packaging and releasing GameBase

Instructions for anyone — human or agent — working **on** this repository:
how the packages are built, versioned, and published.

Building a *game* on the packages, co-op included, is a different job and a
different document: [AGENTS.md](../AGENTS.md).

Two companions, both with a checker script behind them:

- **[SETUP.md](SETUP.md)** — getting publishing working at all, and what to do
  on every code change. Start there if a release is failing.
- **[CONSUMING.md](CONSUMING.md)** — the other side: getting the packages into
  a game.

This file is the standards: how packages are shaped, and the one version rule.

## What this is

GameBase is the shared library behind Chris and Ryan's games. It is a
**polyglot monorepo**: TypeScript packages published to npm and .NET packages
published to NuGet, from one repository, on one version, through one pipeline.

It holds the two halves of the co-op component and their test harness, the
browser game runtime and the React authoring surfaces over it, and is built to
hold more.

| Path | Package | Feed |
|---|---|---|
| `packages/coop` | `@ccllc/coop` | npm |
| `packages/coop-testkit` | `@ccllc/coop-testkit` | npm |
| `packages/arcade` | `@ccllc/arcade` | npm |
| `packages/studio` | `@ccllc/studio` | npm |
| `packages/relay` | `CCLLC.Coop.Relay` | NuGet |

The npm packages are the root manifest's `workspaces`; the relay is the one
packable project in `GameBase.sln`.

Both feeds are one Azure Artifacts feed named **GameBase** in the `Games`
project. Azure feeds are multi-protocol; there is not a separate npm server and
NuGet server, there is one feed answering on two protocols.

## The rule that is not negotiable

**One version number, in every package, released by one tag.**

The wire format is a contract between the TypeScript client and the C# relay.
A 1.3 client talking to a 1.2 relay is a lobby that never pairs and nothing in
either log explaining why. So the halves are not versioned independently, ever,
even when a change touches only one of them.

Three mechanisms enforce it, and none of them should be weakened:

- `scripts/check-protocol.mjs` — fails if `PROTOCOL_VERSION` (TypeScript) and
  `ProtocolVersion` (C#) disagree, or if the npm and NuGet versions do.
- `scripts/resolve-version.mjs` — fails if a release tag disagrees with the
  files, and is the only thing that decides what version a build is.
- `scripts/set-version.mjs` — writes the version to every place it appears at
  once, so the drift the first script catches never gets created.

**Never hand-edit a version.** Run `npm run version:set 1.2.1`.

## Commands

```bash
npm ci                    # install (root only; packages/ is an npm workspace)
npm run check             # the two halves agree
npm run build             # check, then build both halves
npm test                  # check, then the client tests (NOT the relay — see below)
npm run pack              # build and produce .tgz + .nupkg + release.json in artifacts/
npm run version:resolve   # what version would this build be?
npm run version:set 1.2.1 # set it everywhere it appears
npm run doctor            # can this machine reach the feed? what is published?
npm run doctor -- --login # sign in to the NuGet feed (browser, once per machine)
npm run setup:game -- ../MyGame   # wire a game up to the feed
npm run setup:pipeline    # is the feed, its permissions and the pipeline still right?
```

**`npm test` does not test the relay.** Its `dotnet test` step is a placeholder:
there are no .NET test projects in the solution, so it discovers nothing, prints
nothing and exits 0. It is kept so that adding the first one needs no wiring,
which is worth having — but it means the C# half is covered by the first of the
two suites below and by nothing else.

Two suites that need a port and so are not part of `npm test`. Both drive the
built artifact rather than the source, and both have been watched failing —
which is the only thing that makes a passing test mean anything:

```bash
npm run test:relay        # the relay, over real sockets
```

```bash
npm run test:coop         # two clients, one relay, one deterministic simulation
```

`doctor` is the first thing to run when anything feed-shaped goes wrong. It
tells a missing token from a missing scope mapping, which is the distinction
that costs the most time to work out by hand — see
[CONSUMING.md](CONSUMING.md).

A local `pack` resolves to channel `none`, so `npm run publish:npm` refuses it —
you cannot publish from a laptop by accident. To rehearse what a real release
would do, without touching the network, put the branch in the environment for
the whole chain (`pack` re-resolves, so setting it for only one step is
overwritten by the next):

```bash
BUILD_SOURCEBRANCH=refs/tags/v1.0.0 npm run pack
npm run publish:npm -- --dry-run
```

In PowerShell: `$env:BUILD_SOURCEBRANCH = 'refs/tags/v1.0.0'; npm run pack`,
and `Remove-Item Env:\BUILD_SOURCEBRANCH` afterwards.

CI runs these same scripts. That is deliberate: what the pipeline produces is
what you can reproduce by hand, and a packaging change that breaks CI breaks
locally first.

## Where the version lives

Three kinds of place, because a TypeScript package and an MSBuild project
cannot share a constant, and npm records each workspace's version a second
time:

- every workspace's `package.json` → `"version"`
- `Directory.Build.props` → `<Version>` (inherited by **every** .NET project;
  it is not in the csproj, so a second .NET package cannot get a version of its
  own by accident)
- `package-lock.json` → each workspace's entry. Easy to forget, and it silently
  drifted across two releases before `version:set` learned to write it.

`npm run version:set` writes all three. `npm run check` compares the first two;
a stale lockfile is not an error npm raises, which is exactly why it drifted.

**The version in the files is the version being worked toward, not the last one
released.** Bump immediately *after* releasing, not before. This is what makes
the dev channel usable: with the files at 1.0.1, a dev build is `1.0.1-dev.42`,
which sorts *below* 1.0.1 in both semver and NuGet. Leave the files at the
already-released 1.0.0 and every dev build claims to be an unfinished version of
something that has already shipped.

## Release channels

| Trigger | Version | Published | npm dist-tag |
|---|---|---|---|
| push to `dev` | `1.0.1-dev.<build>` | yes | `dev` |
| tag `v1.0.1` | `1.0.1` | yes | `latest` |
| PR, push to `main` | `1.0.1-ci.<build>` | **no** | — |

Every build packs, including pull requests, and attaches the packages to the
run. A packaging problem that only shows up on release day is a packaging
problem found at the worst possible moment.

### Releasing

The files normally already declare the version you are shipping, so a release
is a tag — and `npm run release` performs the whole ceremony with a
confirmation prompt. Full procedure, and what to do when it fails, in
[SETUP.md](SETUP.md#releasing).

```bash
git tag v1.2.1
```

```bash
git push origin v1.2.1
```

Then start the next version straight away, or every later `dev` build sorts
below the release you just shipped:

```bash
npm run version:set 1.2.2
```

One command per block: PowerShell 5.1 has no `&&`, and chaining is a parse
error that runs nothing at all.

## Packaging standards

### Every npm package

- **Scope `@ccllc`.** One scope means one registry line in every consumer's
  `.npmrc`. A second scope needs its own line in every consuming project,
  forever, and a missing one fails as a confusing 404.
- **A workspace**, listed in the root `package.json`. One lockfile at the root.
- **`files` allowlist**, not `.npmignore`. Ship `dist` and `README.md`; nothing
  else. Check with `npm pack --dry-run`.
- **`exports`** with a `types` condition. No `main`-only packages.
- **`publishConfig.registry`** pointing at the feed, so a publish cannot fall
  back to npmjs.org because an `.npmrc` was missing.
- **`private: false`** explicitly if it publishes. The publish script skips
  `private: true` workspaces, and the pipeline fails if a tarball in the drop
  belongs to none of them.

### Every .NET package

- **Inherits `Directory.Build.props`.** Version, authors, repository URL,
  symbol and SourceLink settings all come from there. A csproj declares only
  `PackageId`, `Description`, `PackageTags`, `AssemblyName`, `RootNamespace`,
  and its own references.
- **`PackageId` starts with `CCLLC.`** — `nuget.config`'s package source
  mapping routes `CCLLC.*` to our feed and everything else to nuget.org, so a
  public package with a colliding name cannot be restored in place of ours.
- **Symbols are embedded** (`DebugType=embedded`), not shipped as a `.snupkg`.
  Azure Artifacts does not accept symbol packages; pushing a `.nupkg` with a
  sibling `.snupkg` fails on the second file *after* the first has already gone
  through and become permanent.
- **XML docs on the public surface.** `GenerateDocumentationFile` is on, so an
  undocumented public member is a build warning.
- **`README.md` packed** via `<None Include="README.md" Pack="true" />`.

## Adding a package to this repository

**Nothing in the pipeline or the scripts needs editing.** Both sides discover
what to build: `npm run build:npm` and `pack:npm` use `--workspaces`, and the
.NET side builds the solution. Adding a package is adding a package.

### A new npm package

Create `packages/<name>/package.json`. The fields that are not optional:

```json
{
  "name": "@ccllc/<name>",
  "version": "1.2.0",
  "license": "UNLICENSED",
  "private": false,
  "type": "module",
  "exports": { ".": { "types": "./dist/<name>.d.ts", "default": "./dist/<name>.js" } },
  "files": ["dist", "README.md"],
  "publishConfig": {
    "registry": "https://pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/npm/registry/",
    "access": "restricted"
  },
  "scripts": { "build": "tsc -p tsconfig.json" }
}
```

- `version` must match what the other packages say. `npm run check` fails
  otherwise, and `npm run version:set` keeps them together from then on.
- `private: false` explicitly. The publish script skips `private: true`
  workspaces — useful for an internal helper that should be packed with the
  rest but never shipped.
- A `build` script, or none at all. `--if-present` means a package with no
  build step (plain ES modules, no bundler) simply works.

Then register it and refresh the lockfile:

```bash
npm pkg set "workspaces[]=packages/<name>"
```

```bash
npm install
```

Add a `README.md` — it is in `files`, so it becomes the package's front page.

### A new .NET package

Create `packages/<name>/<PackageId>.csproj`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <PackageId>CCLLC.<Name></PackageId>
    <AssemblyName>CCLLC.<Name></AssemblyName>
    <RootNamespace>CCLLC.<Name></RootNamespace>
    <Description>One sentence, shown on the feed.</Description>
    <PackageTags>semicolon;separated</PackageTags>
  </PropertyGroup>
  <ItemGroup>
    <None Include="README.md" Pack="true" PackagePath="\" />
  </ItemGroup>
</Project>
```

**Do not set `<Version>`, `<TargetFramework>`, `<Authors>` or any symbol or
SourceLink property.** All of it is inherited from `Directory.Build.props`, and
setting a version locally is how a second package quietly starts shipping on a
number of its own.

```bash
dotnet sln GameBase.sln add packages/<name>/<PackageId>.csproj
```

`PackageId` must start with `CCLLC.` — `nuget.config` routes `CCLLC.*` to our
feed and everything else to nuget.org, so a package named otherwise will be
looked for in the wrong place.

### Anything that is not a package

Samples, test hosts and tools go in the solution too, so they keep compiling —
but they must not ship:

```xml
<IsPackable>false</IsPackable>
```

Without it, `dotnet pack GameBase.sln` builds a package for it and the pipeline
pushes it to the feed alongside the real ones.

### Then

- If the new package has a cross-language counterpart, extend
  `check-protocol.mjs` so their shared constant is checked too — and assert it
  is **used**, not merely declared. See [the trap below](#things-that-will-bite).
- Add tests. `tests/relay.test.mjs` and `tests/coop.test.mjs` are the pattern:
  drive the built artifact over a real socket, and **watch the test fail before
  trusting it**.
- `npm run pack` and inspect the drop. `npm pack --dry-run` lists exactly what
  a tarball will contain.

## Supplying packages from a different repository

The same shape, if you ever want a second producer repo rather than another
package here. In dependency order:

| | |
|---|---|
| `.npmrc` at the root | the `@ccllc:registry=` line, no credentials |
| `nuget.config` at the root | `<clear />`, nuget.org, the feed, and package source mapping |
| `Directory.Build.props` | one `<Version>`, shared package metadata, `DebugType=embedded` |
| a solution | so one command builds and packs every .NET package |
| `package.json` | `private: true`, `workspaces`, the script names the pipeline calls |
| a version script | writes every place the version appears, including the lockfile |
| `azure-pipelines.yml` | build → pack → artifact → publish, publishing only on a tag or `dev` |

Copy `scripts/` wholesale — `resolve-version`, `set-version`, `publish-npm`,
`consumer-setup` and `producer-setup` are not specific to co-op, only to this
feed, and the feed is read out of `.npmrc` and `nuget.config` rather than
written into them.

The feed itself is shared: a second repository publishes to the same
`GameBase` feed, needs the same two build identities granted, and needs its
pipeline registered once. See [SETUP.md](SETUP.md).

## Things that will bite

- **Games must be deterministic.** No `Date.now`, no `Math.random`, no
  `Math.sin` — trigonometry is not specified to the last bit and engines
  genuinely differ. Seed an integer PRNG and stick to `+ - * /` and `sqrt`.
- **A tick is not a frame.** A client drawing at 30fps still owes the
  simulation 60 ticks a second.
- **`npm --prefix <dir> install` corrupts the target package.** It walks up,
  finds the private root manifest, and writes `"gamebase": "file:../.."` into
  the package's dependencies — a private root silently becoming a dependency of
  a published package. Declaring the workspace is what fixed it. Use `npm ci`
  at the root, or `-w @ccllc/coop`, and never `--prefix ... install`.
- **`Directory.Build.props` is imported *before* the project body.** So a
  property there conditioned on something the csproj sets — an
  `IsPackable`-guarded `PropertyGroup`, say — evaluates against the default,
  does nothing, and never errors; the failure is packages quietly shipping
  without whatever the property was for. Conditional *properties* belong in a
  `Directory.Build.targets` (imported after the body). Conditional *items* are
  fine in the props file — items evaluate after all properties.
- **`--` cannot appear inside an XML comment.** MSBuild and NuGet both refuse to
  parse the file, and the error names a line and column in `NuGet.targets`
  rather than in your file. This bites when writing prose comments about
  command-line flags in `.csproj`, `.props`, and `nuget.config`.
- **A published version is immutable.** You cannot re-push `1.0.1` with
  different bits. Both publish paths skip versions the feed already has, so
  re-running a half-failed publish is safe; getting the *contents* wrong is not
  recoverable without a new version number.
- **npm's default dist-tag is `latest`.** Publishing a prerelease without
  `--tag` makes plain `npm install @ccllc/coop` resolve to it for everyone,
  everywhere, until the next stable publish.
- **Neither game vendors a copy.** Both consume one copy of the source, by
  package or by path. A second copy of the relay is precisely how the previous
  architecture went wrong: a concurrency bug lived in one copy for a week
  because every test exercised the other.

## Style

The comments in this repository explain **why**, not what, and they are written
in prose. `check-protocol.mjs` spends fifteen lines explaining what class of
afternoon it prevents; `Relay.cs` explains why a `ConditionalWeakTable` of
semaphores is not over-engineering. Match that. A comment restating the code is
worse than none, and a config file with no comments is a file nobody will dare
change in two years.

## `@ccllc/arcade`, and packages with no build step

`@ccllc/arcade` arrived from the "Chris and Ryan Shared Games" repository,
where it was `@candr/arcade`. It is worth knowing why it looks different from
`@ccllc/coop`:

- **No build step, ever.** It ships plain ES modules with hand-written `.d.ts`
  beside them. Pinball Construction Set has no bundler and loads these files
  directly through an import map, so anything requiring compilation could not
  be consumed there at all. The root `build:npm` runs `--if-present`, so a
  package with no `build` script is simply skipped.
- **Consumed by copying, not bundling.** A browser game stages the package into
  its served tree. `deploy.mjs` is shipped for exactly that: it says which files
  a deployment needs and where they go, so a game's staging script and the
  library cannot disagree about it.
- **`typecheck` validates the declarations and the JSDoc**, because a
  hand-written `.d.ts` that drifts is worse than none — an editor autocompletes
  a signature nobody implemented. `checkJs` is on in the one `tsconfig.json`, so
  a module destructuring an option its own JSDoc never mentions is a build
  error, rather than something found by whoever reads the source to work out
  what a function accepts. There was briefly a second config for this; it
  existed only because the default check could not pass, which is its own kind
  of green light.
