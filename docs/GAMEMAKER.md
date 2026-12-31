# GameMaker

GameMaker is the GameBase folder generator. It asks what a game needs, explains
the consequences of those choices, and creates a new starter project with a
runnable, documented demo for every directly selected feature.

The command and browser title still say **GameBase Project Builder**. GameMaker
is the shorter product name for that same tool; there is only one generator.

## Create a project

From the GameBase repository, run:

```bash
npm start
```

On Windows, `GameMaker.bat` at the top of the repository is the same thing
for a double-click. It checks that Node is installed and new enough, says so
in plain words when it is not, gets the clone ready for a game to link it
(`npm run setup:clone`, below), and keeps its window open if GameMaker stops
with an error. From a terminal it takes the same arguments
(`.\GameMaker.bat --local` in PowerShell), and with arguments it runs only
what was typed.

`npm run create:game` is the same command, and the name this guide uses
wherever arguments follow it. A clone of the repository and Node 22.13 or
newer are all it needs: GameMaker itself installs nothing and needs nothing
installed.

The command opens a browser wizard that is available only on the local machine
and only for that run. In the wizard:

1. Name the project and type or browse to its destination folder.
2. Say where GameBase comes from: the package feed, or
   [this clone](#use-a-clone-instead-of-the-feed), which needs no feed access.
3. Select the capabilities the game needs.
4. Read the live list of automatic prerequisites, packages, caveats, and the
   inferred build type.
5. Review the exact destination and generated file list.
6. Create the project, then run the commands shown on the success screen. That
   screen can also open the destination folder in the file manager and copy
   its path.

GameMaker chooses the least-complex build supported by the selected modules.
Browser-only features can use plain ES modules. Selecting a feature that needs
a bundler, such as a Studio editor or co-op, changes the project to Vite and
TypeScript; removing the last such feature changes it back. The wizard calls
out either transition when it happens.

After generation, the success window can be closed to inspect the selections,
but that GameMaker run cannot write a second project. Restart
`npm run create:game` when another project is needed.

## What GameMaker creates

Every project is standalone and contains only the dependencies and supporting
files implied by its selection. The usual result includes:

- `README.md` with setup, run, test, and caveat guidance;
- `AGENTS.md` with the selected workflow and the complete GameBase feature/API
  map, so an implementation agent can begin productively without this checkout;
- `package.json` and the files needed by the inferred build, with an `.npmrc`
  when the packages come from the feed;
- a small project home page and source entry point;
- `demos/` with one runnable, heavily commented example and an on-page usage
  guide for every directly selected capability;
- tests required by the chosen features; and
- a .NET relay host only when co-op requires it, with NuGet configuration when
  the relay comes from the feed.

Automatic prerequisites can add support code and their packages without adding
another top-level demo. The review screen distinguishes those prerequisites
from the features the user chose directly.

GameMaker writes source files only. It does not install dependencies, sign in
to the private feed, run generated code, deploy anything, start a git
repository, or place credentials in the project. The folder has a
`.gitignore`; `git init` and where the project is kept are the owner's to
decide.

## Run the generated project

From the newly created folder:

```bash
npm install
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run dev
```

The first three prove the project before anything in it is changed: every
generated project has tests and a build, and both pass as written. Then open
the project home shown by the development server and follow its links into
`demos/`. Each demo includes what it proves, how it works, integration steps,
and caveats next to the executable example.

A project made from the feed installs GameBase from a private Azure Artifacts
feed. Its generated configuration routes package names to that feed but
deliberately contains no credential. If installation cannot authenticate,
follow [CONSUMING.md](CONSUMING.md) from the GameBase checkout — or make the
project from the clone instead, which is the next section and asks for no
credential at all.

## Use a clone instead of the feed

GameMaker can link a new project to the copy of GameBase it was run from. A
clone of this repository is then all anybody needs: no feed, no account and no
sign-in.

In the wizard, step 02 asks where GameBase comes from. Choose **This clone**;
it is already chosen on a machine that has never signed in to the feed. From
the command line, add `--local`:

```bash
npm run create:game -- --local --name "My Game" --out ../MyGame --features arcade.input,genre.runnjump
```

`--local` works with every form of the command. Alone, it opens the wizard
with the clone chosen; before the positional form, it makes the co-op preset
from the clone:

```bash
npm run create:game -- --local ../MyGame "My Game"
```

What the choice changes in the generated project, and nothing else does:

| | From the feed | From this clone |
|---|---|---|
| `package.json` | `"@ccllc/arcade": "^2.0.0"` | `"@ccllc/arcade": "file:../GameBase/packages/arcade"` |
| `.npmrc` | routes `@ccllc` to the feed | not written |
| the relay, in `host/Host.csproj` | a `PackageReference`, with a `nuget.config` beside it | `<Compile Include="../../GameBase/packages/relay/Relay.cs" />`, and no `nuget.config` |
| `vite.config.ts`, with a Studio editor | nothing extra | `resolve.dedupe` for React |
| `tsconfig.json` | nothing extra | `preserveSymlinks` |

The demos, the tests and every import are the same either way: a demo still
imports `@ccllc/arcade/core`, and npm resolves that name to the clone.

**It is a link, never a copy.** A game holds no second copy of GameBase — the
[README](../README.md#consuming-it) says why — so the project points at the
clone and reads it in place. That decides everything a linked project needs:

- **Keep the clone where it is.** The paths are written relative to the new
  project, so the two folders can move together. Moved apart, `npm install`
  and every import fail until the `file:` paths in `package.json` (and the
  `Compile Include` in `host/Host.csproj`) are corrected. When the project and
  the clone are on different drives no relative path exists, and the paths
  are absolute.
- **Update by pulling.** `git pull` in the clone, and the project is on the
  new code. There is nothing to reinstall.
- **Three packages are compiled.** `@ccllc/arcade` is plain JavaScript and
  works as cloned. `@ccllc/coop`, `@ccllc/coop-testkit` and `@ccllc/studio`
  are TypeScript, and a link sees only what the clone has built — so in the
  clone, once, and again after every pull:

  ```bash
  npm install
  ```

  ```bash
  npm run build:npm
  ```

  GameMaker refuses to create a project that links one of them unbuilt, or
  built before its source last changed, and prints those two commands.
  `npm run setup:clone` runs the two together, each only when the clone
  needs it, and says so in one line when there is nothing to do.
  `GameMaker.bat` runs it before it opens the form, so a double-click needs
  neither command typed.
- **Another machine needs the same layout**, the clone at the same relative
  path, or the feed. A build server that checks out only the game cannot
  build a linked project.

The two extra settings exist because a linked package resolves its own
imports from the clone, which has a `node_modules` of its own. Without
`resolve.dedupe`, Studio takes React from there and the page gets two copies
of it — an "Invalid hook call" the moment an editor opens. `preserveSymlinks`
keeps the type checker reading React's types from the project for the same
reason.

To move a linked project to the feed later, replace each `file:` path with
the range the feed column shows, then run `npm run setup:game -- ../MyGame`
from this repository for the `.npmrc` and `nuget.config`;
[CONSUMING.md](CONSUMING.md) has the rest.

## Use GameMaker without the browser

List the current selectable feature IDs and their consequences:

```bash
npm run builder:catalog
```

Preview a reproducible plan without writing a folder:

```bash
npm run create:game -- --name "My Game" --out ../MyGame --features arcade.input,arcade.skins,genre.runnjump --plan
```

Remove `--plan` to create the project. Selection order does not affect the
result. GameMaker normally infers the build, though automation can deliberately
override it with `--shell <id>`; an incompatible override fails instead of
silently changing the selection.

The original positional command remains the complete co-op preset:

```bash
npm run create:game -- ../MyGame "My Game"
```

To start the wizard without it opening a browser — on a machine where you
would rather paste the address yourself — pass `--no-open`. The address is
printed either way:

```bash
npm run create:game -- --no-open
```

Every argument the command takes:

| Argument | What it does |
|---|---|
| *(none)* | starts the wizard and opens it in the default browser |
| `--no-open` | starts the wizard and leaves the browser alone. It means this only when it is the sole argument |
| `--out <directory>` | the folder to create. The flag form needs it. A relative path is taken from the root of the GameBase checkout, whichever folder the command is run in, so `../MyGame` is a folder beside the checkout. Keep projects outside the checkout; `targetDir` in the `--plan` output is the folder in full |
| `--name "Display Name"` | the project's name. Left out, it is made from the folder's name |
| `--features <id,id,...>` | the features to include, by ID from [the catalog below](#the-feature-catalog), comma-separated |
| `--shell <id>` | overrides the inferred build: `vite-ts` (TypeScript + Vite) or `plain-esm` (plain browser modules) |
| `--plan` | prints the resolved plan as JSON and writes nothing |
| `--local` | links GameBase from this clone instead of the feed. Goes with any form here; alone, it opens the wizard with the clone chosen. [Use a clone instead of the feed](#use-a-clone-instead-of-the-feed) |
| `<directory> ["Display Name"]` | the co-op preset: a first argument that is not a flag selects it |
| `--help`, `-h` | prints the synopsis |

`npm run builder:catalog` takes arguments too. `-- --select <id,id,...>`
resolves a selection and reports what it would add, `--shell <id>` chooses
the build it resolves against, `--local` resolves it as a project linked to
the clone, and `--json` prints either report as data.

## The feature catalog

Every feature GameMaker can generate, as the catalog groups them. The ID is
what `--features` takes; the title is what the wizard shows. **Build** says
whether the feature also works as plain browser modules or needs the Vite
project.

| ID | Title | Group | Build |
|---|---|---|---|
| `arcade.foundation` | Game loop and display | Browser foundation | either |
| `arcade.input` | Keyboard, gamepad, touch, and twin-stick input | Browser foundation | either |
| `arcade.settings` | Settings and resilient storage | Browser foundation | either |
| `arcade.scores` | High-score board | Browser foundation | either |
| `arcade.documents` | Documents and libraries | Browser foundation | either |
| `arcade.skins` | Skins | Browser foundation | either |
| `arcade.sfx` | Runtime sound effects | Browser foundation | either |
| `arcade.music` | Background music | Browser foundation | either |
| `arcade.song` | Designed music | Browser foundation | either |
| `arcade.midi` | MIDI file player | Browser foundation | either |
| `arcade.physics` | Rigid-body physics | Browser foundation | either |
| `arcade.burst` | Explosion designer | Browser foundation | either |
| `arcade.hud` | HUD designer | Browser foundation | either |
| `arcade.render` | Pixel presentation and caches | Browser foundation | either |
| `arcade.patterns` | Bullet-pattern runtime | Browser foundation | either |
| `arcade.telemetry` | Telemetry | Browser foundation | either |
| `genre.shmup` | Scrolling shooter | Genre foundations | either |
| `genre.runnjump` | 2DRunNJump platformer | Genre foundations | either |
| `genre.cannon` | Cannon siege | Genre foundations | either |
| `genre.maze` | Maze bomber | Genre foundations | either |
| `genre.topdown` | Top-down action | Genre foundations | either |
| `genre.patrol` | Moon rover patrol | Genre foundations | either |
| `genre.trials` | Stunt bike trials | Genre foundations | either |
| `genre.circuit` | RC circuit racer | Genre foundations | either |
| `genre.tabletop` | Tabletop micro racer | Genre foundations | either |
| `coop.determinism` | Determinism kit | Multiplayer | Vite |
| `coop.session` | Two-player co-op and relay | Multiplayer | Vite |
| `coop.rollback` | Rollback | Multiplayer | Vite |
| `coop.replay` | Match recording and replay | Multiplayer | Vite |
| `coop.spectate` | Spectating | Multiplayer | Vite |
| `studio.sprites` | Pixel, image and vector sprite editors | Authoring | Vite |
| `studio.animations` | Animation editor | Authoring | Vite |
| `studio.tilesets` | Tileset editor | Authoring | Vite |
| `studio.patterns` | Bullet-pattern designer | Authoring | Vite |
| `studio.sfx` | Sound-effect designer | Authoring | Vite |
| `studio.music` | Music designer | Authoring | Vite |
| `studio.fields` | Schema-driven property fields | Authoring | Vite |
| `studio.shell` | Construction-set shell | Authoring | Vite |

The table is a copy of
[`scripts/project-builder/catalog.mjs`](../scripts/project-builder/catalog.mjs),
which is the source. `npm run builder:catalog` prints the same list from the
catalog itself, with each feature's requirements, packages and caveats, and
is the one to believe if the two ever differ. A feature added to the catalog
needs a row here. [FEATURES.md](FEATURES.md) carries the same list, in its
map of everything else GameBase ships.

A feature can pull in others: every other Browser foundation feature requires
`arcade.foundation`, and `genre.cannon` brings `arcade.physics` and
`arcade.input` with it. The wizard and `--plan` both list those automatic
prerequisites separately from what was chosen directly.

## Filesystem and browser safety

GameMaker is intentionally conservative because it has permission to create a
folder on the local machine:

- it binds the browser application only to `127.0.0.1`;
- every API request needs the unguessable token in that run's URL;
- it accepts requests only from its own browser origin;
- the browser can request a folder picker, and after a successful generation
  it can ask the server to show the folder this run created — never any other
  path — in the file manager; it cannot read arbitrary files or execute
  commands;
- the reviewed plan is the plan that gets written;
- files are assembled in a temporary sibling folder and moved into place only
  after verification; and
- it refuses to merge into a non-empty destination or overwrite existing work.

Dependency installation remains a separate user action because it needs
network access and, for a project made from the feed, private-feed
credentials.

Choosing the clone adds one read and no write: GameMaker looks at the clone's
package folders to see whether what it would link is built. To decide which
choice the wizard starts on, it also looks in the user's npm configuration for
a line naming the GameBase feed. It checks only that such a line exists, and
the credential on it is never used, sent or shown.

## How GameMaker is built

All entry points share one catalog, resolver, planner, and writer:

| File | Responsibility |
|---|---|
| [`scripts/create-game.mjs`](../scripts/create-game.mjs) | browser and command-line entry point |
| [`GameMaker.bat`](../GameMaker.bat) | starts that entry point from a double-click on Windows, after checking for Node and running `npm run setup:clone` |
| [`scripts/setup-clone.mjs`](../scripts/setup-clone.mjs) | `npm run setup:clone`: installs and builds the clone when a compiled package is missing its build or has one older than its source |
| [`scripts/project-builder/catalog.mjs`](../scripts/project-builder/catalog.mjs) | packages, selectable features, requirements, caveats, supported builds, recipes, and public API facts |
| [`scripts/project-builder/resolver.mjs`](../scripts/project-builder/resolver.mjs) | expands prerequisites and derives a stable compatible build plan without filesystem access |
| [`scripts/project-builder/project-files.mjs`](../scripts/project-builder/project-files.mjs) | assembles shared project files and selected recipes |
| [`scripts/project-builder/demo-recipes.mjs`](../scripts/project-builder/demo-recipes.mjs) | owns the runnable, documented feature demos |
| [`scripts/project-builder/agent-guide.mjs`](../scripts/project-builder/agent-guide.mjs) | creates the generated project's selection-aware `AGENTS.md` |
| [`scripts/project-builder/clone-links.mjs`](../scripts/project-builder/clone-links.mjs) | plans the by-path links for a project made from the clone, and checks the clone has built what they point at |
| [`scripts/project-builder/generator.mjs`](../scripts/project-builder/generator.mjs) | validates plans and performs the atomic, non-overwriting write |
| [`scripts/project-builder/server.mjs`](../scripts/project-builder/server.mjs) | exposes the small loopback-only browser API and native folder picker |
| [`scripts/project-builder/app/`](../scripts/project-builder/app/) | presents the wizard, live consequences, review, and success states |

The catalog is executable product data, not a second documentation list. The
browser, CLI report, resolver, generated dependencies, demos, and generated
agent guide all derive from it. See [PROJECT-BUILDER.md](PROJECT-BUILDER.md) for
the original product decisions and the complete generation contract.

## Change or add a feature

A selectable feature is complete only when the catalog and generated consumer
remain true together:

1. Add or update the catalog entry, including requirements, supported builds,
   packages, caveats, recipe, demo, evidence, and public API facts. When the
   recipe needs a newer package contract than the current stable release,
   raise the package assignment's `minVersion` — the generated dependency
   range then accepts that version's dev-channel prereleases until its stable
   release exists.
2. Add or update the owned demo recipe. Import only a public package entry
   point and make success or failure visible on the page. A recipe that
   supports both builds is one text written as `demo.js` for plain browser
   modules and as `demo.ts` for Vite, so it carries no type annotations and
   still has to pass the Vite project's strict `tsc`: guard what can be
   null, give a parameter a default, and let the package's declarations
   type the rest. `tests/project-builder-demos.test.mjs` typechecks every
   TypeScript demo under the generated `tsconfig.json`; the coop and studio
   ones wait for `npm run build:npm` in the clone, and say so as a skip.
3. Keep the source unusually well commented and the adjacent guide useful to a
   developer who has not read the GameBase repository.
4. Update shared project assembly only when the feature genuinely changes the
   shell or project-wide files.
5. Verify the generated `AGENTS.md` teaches the same supported API and caveats.
6. Extend the catalog, resolver, generator, or server contract tests as
   appropriate.
7. Generate outside this repository, install the package versions the manifest
   really resolves from the feed, and exercise the demo in a browser. A build
   against repository-local source does not prove the generated project works.
   A project made with `--local` is that repository-local build: it proves the
   linked form, which also has to work, and nothing about the feed.

Run the focused contract suite while developing:

```bash
npm run test:builder
```

Before handing off a change, also run:

```bash
npm run typecheck
npm test
node scripts/render-docs.mjs
```

The generated output—not merely a rendered wizard—is the product. A feature is
not ready if its project cannot install, build, run, demonstrate the behavior,
and teach the next developer how to use it.

## Common failures

| Symptom | Meaning and response |
|---|---|
| The destination is refused | It already contains files or is not a directory. Choose a new or empty folder; GameMaker never merges. |
| `npm install` reports a feed authentication error | Authenticate this machine using [CONSUMING.md](CONSUMING.md). Do not put a token in the generated `.npmrc`. Without access to the feed, make the project [from the clone](#use-a-clone-instead-of-the-feed) instead. |
| "This project would link packages the clone has not built" | The selection uses `@ccllc/coop`, `@ccllc/coop-testkit` or `@ccllc/studio`, and the clone's build of one is missing or older than its source. Run `npm install` and `npm run build:npm` in the clone, then create the project again. |
| A linked project cannot find `@ccllc/...`, or `Relay.cs` | The project and the clone have moved apart. Correct the `file:` paths in `package.json` and the `Compile Include` in `host/Host.csproj`, then run `npm install`. |
| A linked project fails after `git pull` in the clone, in co-op or a Studio editor | The compiled packages are older than the source just pulled. Run `npm install` and `npm run build:npm` in the clone. |
| "Invalid hook call" in a linked project with a Studio editor | Two copies of React: `resolve.dedupe` is missing from `vite.config.ts`. GameMaker writes it; put it back if it was removed. |
| A selection switches to Vite | At least one chosen feature requires a bundler. Read the live caveat to see which feature caused it. |
| Double-clicking `GameMaker.bat` prints npm output for a minute before the browser opens | It is getting the clone ready: `npm install` and `npm run build:npm`, the first time and after a pull that changed a compiled package. If one of them fails the form still opens, and the lines above the failure say why. |
| Double-clicking `GameMaker.bat` says Node.js is missing or too old | Install Node 22.13 or newer from nodejs.org and run the file again. |
| The folder browser cannot open | Type the path directly. Linux environments need an available native directory picker such as Zenity. |
| The page remains open after creation but cannot generate again | This is deliberate one-shot write authority. Restart GameMaker for another project. |
| A generated Vite project's `npm run build` stops on errors in `demos/` | A recipe does not pass the project's strict `tsc`. `npm run test:builder` names the line in GameBase; fix the recipe there, without annotations, since the same text is also `demo.js`. The project's own copy can be fixed by hand meanwhile. |
| A generated demo builds here but fails after a fresh install | Compare the recipe's API with the actual package version resolved from the feed and raise the declared minimum if the recipe requires a newer contract. |
