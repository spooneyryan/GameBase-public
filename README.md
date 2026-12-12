# GameBase

Shared components for Chris and Ryan's games. One repository, one version, one
feed answering two protocols.

This is the public copy: the packages, GameMaker, the guides and the site's
source, one commit per release. The pipelines, the release tooling and the
maintainers' own records (a journal, a list of ideas the guides call
`future.md`, and the guides to releasing and hosting) are kept in the private
repository this is made from. A guide that names one of those in passing is
naming something that is not here.

## Make a game

Clone this repository and run three commands in it. It needs Node 22.13 or
newer.

```bash
npm install
```

```bash
npm run build:npm
```

```bash
npm start
```

**On Windows, double-click `GameMaker.bat`** in this folder instead. It runs
the first two for you when they are needed, and then the third.

`npm start` opens **GameMaker** in your browser. Pick a folder, pick what the
game needs, and it writes a project that runs, with a demo and a guide for
everything you picked.

**What the first two are for.** A game made from this clone uses the packages
in this folder, and co-op and the React editors have to be installed and
compiled here before a game can use them. Run both once after cloning and
again after every `git pull`. GameMaker checks, and tells you to run them
before it writes a project that needs them. `npm run setup:clone` runs the
two together and skips whichever is not needed. A game that uses only
`@ccllc/arcade` needs neither.

**The clone is enough.** Step 02 of the form asks where GameBase comes from.
**This clone** links the packages from this folder by path, with no package
feed and no sign-in, and it is already selected on a machine that has never
signed in to the feed. `npm run create:game` is the same command as
`npm start` under its longer name, and
[docs/GAMEMAKER.md](docs/GAMEMAKER.md) is the guide.

## Finding your way

**New here, or pointing an agent at this?** Start at [AGENTS.md](AGENTS.md) —
the map: what GameBase includes, which piece to use when, how to consume it,
and the ordered procedure for adding co-op.

**Not sure which document you want?** [docs/README.md](docs/README.md) is a
one-page map of all of them — and [docs/QUICKSTART.md](docs/QUICKSTART.md) is
the two everyday jobs (ship a change, consume the packages) on one page.
[docs/FEATURES.md](docs/FEATURES.md) is the list of everything GameBase
ships, for the question of whether something already exists.

**Want to browse rather than read?** [site/](site/) is the project site: an
overview, a page each for GameMaker, the game systems and two-player
multiplayer, and the pages that run a piece of the library live — the
platformer, the scrolling shooter, cannon siege, the maze bomber, top-down
action, the rover and stunt bike, racing, the sprite studio, the
construction-set shell, the pattern, sound, explosion and HUD designers, the
skin system, and **the rollback lab**, two complete co-op clients over a link
you can ruin. The guides in `docs/` are rendered into it too. `npm run site`
serves it locally.

### Building a game on it

| Doc | |
|---|---|
| [AGENTS.md](AGENTS.md) | the map of everything here, and the co-op procedure in order with the traps called out |
| [docs/INTEGRATION.md](docs/INTEGRATION.md) | every hook, the server, the lobby, and a test harness to copy |
| [docs/DETERMINISM.md](docs/DETERMINISM.md) | the hard part: making an existing game reproducible |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | symptoms → causes, all of them things that actually happened |
| [examples/](examples/) | **a complete game in one file** — `npm run sample` plays it |
| **starting a new game?** | `npm start`, or `npm run create:game`, opens the guided builder: browse for a folder, choose capabilities, let those choices determine the build, then get a runnable demo for each choice and a generated `AGENTS.md` that teaches every capability in the catalog and its public API. The original co-op preset still works as `npm run create:game -- ../my-game "My Game"` |
| **no access to the package feed?** | none is needed. Choose **This clone** in the builder, or add `--local` to any `create:game` command, and the project links this checkout by path. [GAMEMAKER.md](docs/GAMEMAKER.md#use-a-clone-instead-of-the-feed) says what that changes |
| **automating a scaffold?** | `npm run create:game -- --name "My Game" --out ../my-game --features arcade.input,arcade.skins,genre.runnjump`; add `--plan` to review without writing. [GAMEMAKER.md](docs/GAMEMAKER.md#the-feature-catalog) lists every feature ID and the safety rules, `npm run builder:catalog` prints the catalog with each feature's consequences, and [PROJECT-BUILDER.md](docs/PROJECT-BUILDER.md) is the design record |

### Packaging and the feed

| I want to… | |
|---|---|
| **use these packages in a game** | [docs/CONSUMING.md](docs/CONSUMING.md) — auth, config, secrets. `npm run doctor` |

### What is in the repository

The packages, all on one version:

| | |
|---|---|
| `packages/coop` | **`@ccllc/coop`** (npm) — lockstep + rollback netcode, client half, with `./determinism`, `./replay` and `./spectate` beside it |
| `packages/relay` | **`CCLLC.Coop.Relay`** (NuGet) — the server half |
| `packages/coop-testkit` | **`@ccllc/coop-testkit`** (npm) — the two-client test harness: a conformant fake relay, a simulated link with latency, jitter and loss. A devDependency, never a dependency |
| `packages/arcade` | **`@ccllc/arcade`** (npm) — the browser game runtime: settings, document formats, the loop and frame pacing, input, display, skinning, sprites, the sfx synth, explosions, the HUD, rigid-body physics and telemetry, and the genre simulations over them — the scrolling shooter, the platformer, cannon siege, the maze bomber, top-down action, wheels and racing |
| `packages/studio` | **`@ccllc/studio`** (npm) — React authoring surfaces over arcade's documents: the sprite, animation and tileset editors, the bullet-pattern, sound-effect and explosion designers, schema-driven property fields, and the construction-set shell |

And everything that is not a package:

| | |
|---|---|
| `examples/` | `air-hockey`, a complete two-player game in one file; `host`, the ASP.NET host that serves it and runs the relay; `raylib-pacing`, a native frame-pacing probe. [examples/README.md](examples/README.md) |
| `templates/game` | the co-op starter project that `npm run create:game -- <directory>` copies |
| `scripts/` | the build, version, release and feed-setup scripts; GameMaker, in `project-builder/`, and `setup-clone.mjs`, which gets a clone ready for it; the site's build, its Markdown renderer, its menu and its local server; the telemetry receiver; and `public-copy.mjs`, the list of what the public copy leaves out |
| `site/` | the project site. [site/README.md](site/README.md) |
| `docs/` | the guides. [docs/README.md](docs/README.md) is the map |
| `tests/` | the suites that span packages: the relay and two real clients over sockets, the determinism kit, the scaffold and GameMaker contracts, the maze, top-down and racing packs over co-op, the site's menus, the feature map, the public copy, the telemetry receiver. Arcade, studio and the testkit keep their own in `packages/<name>/tests` |

## Why the co-op halves live in one repo

Because they are one thing written in two languages. The wire format is a
contract *between* the TypeScript client and the C# relay, so a change to one
is almost always a change to the other. Split across two repositories, there is
no single commit that is right or wrong — just a 1.3 client eventually talking
to a 1.2 relay, in a lobby that never pairs, with nothing in either log
explaining it.

So: **one version number, appearing in every package, released by one tag.**
`scripts/check-protocol.mjs` fails the build if the two halves disagree about
the protocol number, or if any package disagrees about the version, and the
pipeline fails if the tag disagrees with the files. It is a few greps and it
removes an entire class of bad afternoon.


## Building

```bash
npm ci                 # install; the npm packages are workspaces, one lockfile
npm run check          # the two halves agree, and every package is on one version
npm run build          # check, then every package compiles
npm test               # check, then every suite except the two that boot the relay
```


`npm test` does **not** exercise the relay. There are no .NET test projects yet,
so its `dotnet test` step discovers nothing and passes in silence. The relay is
tested by `npm run test:relay`, over real sockets, which is kept out of `npm
test` because it binds a port — so run it by hand before touching `Relay.cs`.

And the things that run rather than build:

```bash
npm run sample         # the air-hockey sample and its relay, on http://localhost:5123
npm run site           # the project site, on http://localhost:8177/site/
npm start              # GameMaker, the project generator: a form in your browser
GameMaker.bat          # the same, for a double-click on Windows, after getting the clone ready
npm run setup:clone    # npm install and npm run build:npm, each only when this clone needs it
npm run create:game    # the same thing, and the name the arguments go after
npm run telemetry      # a development receiver for createTelemetry, on http://localhost:8178
```

`npm run telemetry` is for a development machine only: it has no auth, no
quota and no retention policy, and must never face the internet.
[docs/CONSUMING.md](docs/CONSUMING.md#seeing-what-telemetry-reports) has how
to point a game at it.


### Feeds

Every package goes to **one Azure Artifacts feed** named `GameBase` in the `Games`
project. Azure feeds are multi-protocol: not an npm server and a NuGet server,
one feed answering on two protocols.

`.npmrc` and `nuget.config` at the root point at it and contain no credentials.
CI authenticates with the build identity; a developer machine uses
`vsts-npm-auth` or a PAT. **[docs/CONSUMING.md](docs/CONSUMING.md)** has the
feed setup, the auth, and the troubleshooting table.

## Consuming it

**[docs/CONSUMING.md](docs/CONSUMING.md)** is the full guide. In short:

```bash
npm install @ccllc/coop
```

```bash
npm install @ccllc/arcade
```

```bash
dotnet add package CCLLC.Coop.Relay
```

And the two that only some games want — the React editors, and the co-op test
harness, which is a devDependency and never a dependency:

```bash
npm install @ccllc/studio
```

```bash
npm install --save-dev @ccllc/coop-testkit
```

A game can also reference this repository **by path**, which needs no
infrastructure at all and keeps exactly one copy of the source:

```ts
// vite.config.ts
resolve: { alias: { '@coop': resolve(__dirname, '../GameBase/packages/coop/src/coop.ts') } }
```

```xml
<!-- the host's csproj -->
<Compile Include="..\..\GameBase\packages\relay\Relay.cs" Link="Relay.cs" />
```

GameMaker writes this form for a new project when you choose **This clone**,
or pass `--local`: a `file:` dependency for each npm package, which npm
installs as a link, and that `Compile Include` for the relay.
[docs/GAMEMAKER.md](docs/GAMEMAKER.md#use-a-clone-instead-of-the-feed) has the
details.

Switching to packages changes those lines to a dependency and nothing else,
and the path form stays valid afterwards — it is still the right choice while
changing both sides of the wire format at once, where a package round trip is
minutes and a path reference is instant. Both forms are one copy of the source;
**neither game vendors it**, and that is not negotiable — a second copy of the
relay is precisely how the previous architecture went wrong, with a concurrency
bug living in one copy for a week because every test exercised the other.

## What the component is

Two players, one deterministic simulation each, and nothing on the wire but
inputs. The server never simulates and never needs to understand the game.

Without `snapshot`/`restore`, a tick advances only when both players' inputs
are in hand — correct, but at 150ms one-way the world runs at 30% of real time.
With them, local input applies on the next tick, the peer's is predicted, and
the game winds back and replays when the truth disagrees. Measured over ten
seconds at 60fps:

| one-way latency | rollback | waiting for every input |
|---|---|---|
| 33ms | 100% of real time | 100% |
| 100ms | 100% | 43% |
| 150ms | 100% | 30% |
| 334ms | 100% | 14% |

Validated in the field: GateRunner (a lane shooter, ~110µs a tick, thousands of
pooled entities) and Air Hockey (a puck and two paddles, ~1µs a tick) played
between Plano TX and St Paul MN, reported as feeling nearly local.

### Things that will bite

- **Your game must be deterministic.** No `Date.now`, no `Math.random`, and
  no `Math.sin` — trigonometry is not specified to the last bit and engines
  genuinely differ. Seed an integer PRNG and stick to `+ - * /` and `sqrt`.
- **The pairing token must change when your game's rules change.** Two versions
  that pair happily and then disagree is a worse failure than refusing to pair.
  The relay enforces its own `PROTOCOL_VERSION` and will refuse a client that
  disagrees — but that only covers *this component's* wire format. It knows
  nothing about your physics constants, and cannot.
- **A tick is not a frame.** A client drawing at 30fps still owes the
  simulation 60 ticks a second.
