# GameBase Project Builder

A design and implementation record for the guided application that explains
the GameBase catalog, resolves the consequences of a user's choices, creates a
safe starter project, and generates a documented, runnable demo for every
selected feature.

This is a product and engineering plan, not a commitment to dates. It is
grounded in the package manifests, scaffolder, templates, examples, site demos,
and consumption guidance already in this repository as of 2026-08-27.

> **Status, 2026-08-27: implemented.** `npm run create:game` launches the
> loopback-only browser wizard; the positional co-op command and the flag-based
> CLI use the same planner and atomic writer. The catalog has 22 Vite +
> TypeScript features, 11 also supported by plain browser modules, and one
> behavioral demo and visible guide for every direct choice. Generated co-op
> projects include the deterministic simulation and simulated bad-link tests.
> The selected modules now determine the least-complex compatible build, and
> the destination field includes a native folder picker. Focused builder tests
> plus the ten original scaffold tests hold
> the catalog, resolver, writer, server-security, compatibility, and generated
> output contracts. `npm run builder:catalog` remains the text/JSON inspection
> path. Every generated project also carries a selection-aware `AGENTS.md`
> whose complete 22-feature API map is derived from this catalog and the same
> runnable recipes the project receives.
>
> **2026-12-12:** the catalog now has 35 features in four groups, 23 of them
> also supported by plain browser modules, and the generated `AGENTS.md` maps
> all 35. `npm start`, and `GameMaker.bat` on Windows, open the same wizard.
>
> **2026-12-23:** 37 features, 24 of them also supported by plain browser
> modules: `arcade.song` (designed music) and `studio.music` (the music
> designer) joined the catalog. Later the same day `arcade.midi` (the MIDI
> file player) made it 38, 25 of them plain browser modules.

> **Architecture.** This is a local browser wizard launched by the existing
> `npm run create:game` command. A small Node host can safely write
> the chosen folder; the browser supplies the catalog and live caveat UI. Keep
> the current argument-driven command as a non-interactive path over the same
> generator. A hosted-only application cannot reliably create an arbitrary
> folder across browsers, and a terminal-only wizard gives up the part of this
> product that matters most: understanding the consequences while choosing.

> **Added, 2026-12-04: a project can take GameBase from the clone.** Every
> generated project used to need the private feed, so somebody with only a
> clone of this repository could plan a game and not install it. Where
> GameBase comes from is now a second input beside the selection:
> `packagesFrom`, `feed` or `clone`. It is step 02 of the wizard and
> `--local` on the command line, and `npm start` opens the wizard. Three
> decisions shape it.
>
> - **A link, not a copy.** A game holds no second copy of GameBase, so the
>   clone form is a `file:` dependency per npm package, which npm installs as
>   a link, and a `<Compile Include>` of `Relay.cs`. A vendored copy was the
>   first design and was dropped for that rule.
> - **It is not a feature.** The selection, the demos, the tests and every
>   import are identical either way. Only `package.json`, `.npmrc`,
>   `nuget.config`, `host/Host.csproj` and two build settings differ, and the
>   catalog's caveats are conditioned on the origin the way they already were
>   on the build.
> - **It refuses what a path cannot promise.** `@ccllc/coop`,
>   `@ccllc/coop-testkit` and `@ccllc/studio` are compiled, and a link sees
>   only what the clone has built. A plan can be read while they are unbuilt;
>   the writer will not create a project that links a build that is missing
>   or older than its source.
>
> The verification rules in section 10 still describe the feed form. A linked
> project is the repository-local build those rules warn about: it proves
> the linked form and nothing about a published package.
> [GAMEMAKER.md](GAMEMAKER.md#use-a-clone-instead-of-the-feed) is the guide.

---

## 1. The product

The builder answers four questions with the user:

1. **What are you making?** Project name and destination, typed or browsed.
2. **What should it do?** Select capabilities from package-grouped cards.
3. **What do those choices imply?** Show prerequisites, caveats, automatic
   additions, build setup, conflicts, and operational responsibilities
   immediately.
4. **Should this exact project be created?** Preview the dependency changes,
   generated tree, commands, and demos before anything is written.

The result is a standalone project which can be installed outside the GameBase
checkout, has no embedded credential, and contains this shape:

```text
my-game/
  README.md                    generated setup and next steps
  AGENTS.md                    fast agent guide plus complete feature/API map
  package.json                 only the dependencies the selection needs
  .npmrc                       private-feed route, never a token
  nuget.config                 only when a NuGet feature needs it
  index.html                   small project home and demo index
  src/                         an intentionally small starting point
  tests/                       tests required by the selected capabilities
  host/                        only when the chosen server recipe needs it
  demos/
    game-loop/
      index.html               runnable example plus the visible usage guide
      demo.ts                  unusually well-commented consumer code
    skins/
      index.html
      demo.ts
    coop/
      index.html
      demo.ts
```

The builder must not invent a whole game by combining unrelated features into
one `main.ts`. The project home is a clean starting point; each demo is a small,
honest consumer that can be understood and copied independently.

### Definition of done

The product is done when a new author can select a representative combination
such as browser input, skins, sound effects, 2DRunNJump, and co-op, then:

- understand every added tool, runtime, server, peer dependency, and important
  behavioral constraint before confirming;
- see which choices were added automatically and why;
- generate into a new folder without modifying any existing work;
- follow the generated README from a clean machine configuration;
- install, build, and run the project;
- open a `demos/` index and run one page for every directly selected feature;
- learn the feature from the page and from the documented source beside it;
- hand the project to a new implementation agent that can find the selected
  demos, architecture rules, commands, every available feature, and its proven
  public starting API in `AGENTS.md`;
- run the generated tests, including a deterministic simulation test and a
  two-client bad-link test when co-op is selected; and
- regenerate the same file tree from the same answers, apart from explicitly
  random values such as a sample match seed.

“The wizard rendered” is not done. The generated project is the product.

---

## 2. What already exists

Most of the hard-won content is here. It needs extraction and composition, not
a rewrite.

| Existing source | What it contributes | How to use it |
|---|---|---|
| [`scripts/create-game.mjs`](../scripts/create-game.mjs) | target validation, naming, C# namespace generation, repository-major discovery, template copying, and token replacement | extract its pure planning and writing behavior; preserve the current CLI as a compatibility path |
| [`templates/game`](../templates/game) | a complete Vite + TypeScript + .NET co-op project, including simulation separation, rollback hooks, tests, private-feed configuration, and careful explanatory comments | split it into a neutral base and opt-in feature recipes; it currently assumes every game wants co-op |
| [`tests/scaffold.test.mjs`](../tests/scaffold.test.mjs) | the important outside-the-repository test, credential checks, version-range rules, and placeholder checks | keep these as non-negotiable generator contract tests and extend them per recipe |
| [`scripts/consumer-setup.mjs`](../scripts/consumer-setup.mjs) and [`docs/CONSUMING.md`](CONSUMING.md) | feed setup, authentication diagnostics, bundler versus import-map guidance, and real failure messages | reuse the diagnostics and link to the canonical explanations; never duplicate credentials or pretend generation authenticates a machine |
| package manifests and READMEs | actual package names, entry points, peer dependencies, engine requirements, and usage contracts | derive names and versions from manifests; keep curated caveats in the feature catalog with evidence links |
| [`site/index.html`](../site/index.html) and the package pages | an extensive human-readable feature catalog and “things that will bite” guidance | use as source material, not as data to scrape at runtime |
| [`examples/air-hockey/game.ts`](../examples/air-hockey/game.ts) | the complete co-op reference implementation | reduce into the generated co-op recipe while keeping the full example linked |
| [`site/demo`](../site/demo) | the React Studio demos and rollback lab | adapt into standalone consumer recipes that import published package entry points |
| [`site/assets/playground.js`](../site/assets/playground.js), [`site/assets/runnjump-demo.js`](../site/assets/runnjump-demo.js), and [`site/assets/skin-demo.js`](../site/assets/skin-demo.js) | working plain-module demonstrations of the shmup generator, 2DRunNJump, render cache, and skins | extract the feature logic; remove site chrome and repository-relative imports |

The material is not yet a generator library. Site demos assume the site's DOM,
styles, and repository-relative module paths. The current game template is a
single all-co-op template. Those are good source examples but unsafe things to
copy blindly.

The inventory also proves why a maintained catalog is needed. The site calls
its catalog “Four packages” while presenting five installable artifacts, and
`docs/CONSUMING.md` intentionally focuses on only the three needed for its
runtime-and-co-op path. Neither page is wrong for its audience, but neither is
a machine-readable answer to “what can the builder offer today?”

---

## 3. Packages are not the choices

People choose outcomes. Packages are an implementation consequence.

| User-facing choice | What the resolver adds | Caveats the UI must show |
|---|---|---|
| Browser game foundation | `@ccllc/arcade/core` and `/platform` | browser APIs live only in the platform layer; simulation stays separate from presentation |
| Skins | `@ccllc/arcade/skin` | imported CSS values are validated; the canvas has to read the same tokens as the DOM |
| Runtime sound effects | `@ccllc/arcade/sfx` | audio starts only after a user gesture; worker deployment must be verified rather than silently falling back |
| Scrolling shooter | `@ccllc/arcade/shmup`, `/patterns`, `/sprite`, and normally `/render` | the generator is headless and draws nothing; game code owns presentation |
| 2D platformer | `@ccllc/arcade/runnjump` and normally `/render` | the generator is headless; a game document and drawing layer are still required |
| Sprite editor | `@ccllc/studio`, `@ccllc/arcade`, React 19, and the Studio stylesheet | requires React and a bundler; the host owns persistence |
| Sound-effect designer | the Studio package plus the arcade SFX document/runtime | same React and bundler requirement; editing and in-game playback are separate responsibilities |
| Two-player co-op | `@ccllc/coop`, a relay recipe, and `@ccllc/coop-testkit` as a dev dependency | deterministic fixed-timestep simulation first; client and relay versions stay aligned; current match scope is two players |
| Spectating | `@ccllc/coop/spectate` and the co-op prerequisites | a watcher must join early because the relay does not retain old input frames |
| Telemetry | `@ccllc/arcade/telemetry` | off unless explicitly configured; requires an endpoint and a privacy/retention decision |

The UI can still group choices under the package cards so users learn the
catalog. It should display a continuously updated “This will add” panel with
npm packages, NuGet packages, tools, generated services, stylesheets, tests,
and files.

### Initial catalog

Start with coarse, teachable capabilities rather than one checkbox per export:

- **Foundation:** loop and display, input/gamepad/touch, settings and storage,
  documents and libraries, skins, runtime audio and SFX, sprites and render
  caches, telemetry.
- **Genres:** scrolling shooter and 2DRunNJump.
- **Multiplayer:** determinism kit, two-player co-op and relay, rollback,
  recording/replay, spectating, and the two-client testkit.
- **Authoring:** raster/vector sprites, animations, tilesets, bullet patterns,
  sound effects, and schema-driven property fields.

Do not expose tiny internal helpers merely because they are exported. Add a
choice when it represents an outcome somebody can recognize and when a useful
standalone demo can be written for it.

---

## 4. The selection contract

The builder needs one declarative catalog. The UI, resolver, generator,
documentation index, and tests all consume it.

```js
{
  id: "studio.sfx",
  group: "authoring",
  label: "Sound-effect designer",
  summary: "Design, audition, import, and export synthesized effects.",
  packages: ["npm:@ccllc/studio", "npm:@ccllc/arcade"],
  requires: ["shell:bundler", "ui:react>=19", "feature:arcade.sfx"],
  selects: ["feature:arcade.sfx"],
  incompatibleWith: ["shell:plain-esm"],
  caveats: [
    { kind: "tooling", text: "Requires React 19 and a bundler." },
    { kind: "integration", text: "Import @ccllc/studio/styles.css once." },
    { kind: "ownership", text: "Your application owns persistence." }
  ],
  recipe: "studio-sfx",
  demo: "sfx-designer",
  evidence: ["packages/studio/README.md#the-sound-effect-designer"]
}
```

The exact syntax can change; these properties may not:

- stable feature and package IDs;
- explicit prerequisites and incompatibilities;
- dependencies classified as runtime, development, peer, or server-side;
- structured caveats with stable IDs, not prose inferred from package names;
- one owned recipe and demo for each selectable feature;
- links to the repository evidence that justifies a caveat;
- supported project shells; and
- a version or migration rule for the catalog itself.

Package identity and current major come from `package.json`, the relay project,
and `Directory.Build.props`. They are never typed into the catalog. The
catalog's curated facts are the things manifests cannot say: deterministic
simulation is a prerequisite, Studio owns no persistence, a testkit is never a
production dependency, or a spectator cannot reconstruct an old match.

### Resolver rules

The resolver is a pure function: answers in, generation plan out. Selection
order must not change the result.

1. Add transitive prerequisites and say which direct choice caused each one.
2. Reject cycles in the catalog during repository tests, not in a user's run.
3. Disable an incompatible selection with the concrete reason and the choice
   that would have to change.
4. Select the least-complex compatible project shell from the chosen modules,
   and always explain why that build is necessary. A CLI `--shell` remains an
   explicit automation override.
5. De-duplicate dependencies and require compatible ranges.
6. Treat the co-op client, relay, and testkit as one version family.
7. Produce a stable, inspectable generation plan before filesystem access.

The UI has three levels of consequence:

- **Required:** cannot generate until satisfied, such as React for Studio.
- **Important:** generates valid code but creates an ongoing responsibility,
  such as deterministic simulation for co-op.
- **Informational:** explains ownership or behavior, such as editors leaving
  persistence to the host.

No caveat is hidden after acknowledgement. It remains visible in the review
step and is copied into the generated README where it still matters.

---

## 5. Automatically selected build profiles

### TypeScript + Vite

Begin with the shape the repository already tests. It can host every current
runtime package, gives generated demos predictable module resolution, and
avoids multiplying the recipe matrix before the composition engine is proven.

Studio selection adds React 19 and changes only the UI entry points that need
it. Co-op selection adds the .NET 10 host and its NuGet configuration. A project
that selects neither gets neither.

### Plain browser modules

Add the no-bundler shell after the first catalog and recipes are stable. It
needs the existing import-map and runtime-copy guidance from
`docs/CONSUMING.md`. The resolver uses it only when every selected feature has
a verified plain-ESM recipe. Studio therefore selects the Vite profile because
its supported host contract is React 19 plus a bundler.

The application shows every feature. Selecting the sound-effect designer, for
example, changes the inferred build from plain browser modules to Vite +
TypeScript because Studio requires React and a bundler. Removing the last
bundler-only selection returns to the simpler profile. The consequence panel
explains the transition immediately.

Do not add Next, webpack, Electron, or deployment-provider templates until a
real consumer needs one. A shell is a maintained build-and-test matrix, not a
logo in a dropdown.

---

## 6. Architecture

```text
package manifests + feature catalog + recipes
                    |
                    v
             selection resolver
              /              \
      live UI model       generation plan
                               |
                         safe project writer
                               |
                project + tests + demos + guide
```

### 6.1 Catalog loader

Reads repository manifests and the curated feature catalog, validates every
reference, and returns browser-safe data. It fails at development time if a
package disappeared, an evidence link is missing, a feature lacks a recipe, or
the dependency graph cycles.

### 6.2 Selection resolver

Contains no DOM and performs no I/O. It expands prerequisites, calculates
packages and tools, resolves the project shell, and returns caveats, conflicts,
and a deterministic feature order. Both the browser app and non-interactive CLI
use it.

### 6.3 Generation planner

Turns a resolved selection into explicit operations: create this directory,
render this owned template, merge these dependency objects, assemble these
known shared files. The plan can be displayed and tested without touching disk.

Recipes do not get arbitrary post-generation scripts. Shared files such as
`package.json`, Vite input configuration, the demo index, and a .NET project
are assembled by named builders. Each recipe owns its other files. Two recipes
claiming the same path is a validation error rather than “last one wins.”

### 6.4 Safe writer

Preserve the current scaffolder's refusal to merge into non-empty work. Resolve
and display the exact absolute target. Generate into a temporary sibling,
verify the result, then rename it into place so an exception cannot leave half
a project behind. Never overwrite, delete, or clean an existing project.

Dependency installation is a separate, explicit action after generation. It
can need network access and private-feed credentials; creating source files
does not imply permission to do either.

### 6.5 Local application host

Serve a static, dependency-light wizard on loopback only. The Node host owns
catalog loading, directory validation, planning, and writing. The browser owns
form state and presentation.

Because a local HTTP endpoint with filesystem authority is security-sensitive:

- bind only to `127.0.0.1`;
- mint an unguessable per-run token and require it on every mutation;
- validate the request origin;
- expose no general file-read or command-execution API;
- permit a single reviewed generation plan, then shut down; and
- keep filesystem checks in the host even when the UI already performed them.

Use plain HTML, CSS, and browser JavaScript for the wizard unless its behavior
actually outgrows that. Requiring React to choose whether a generated project
needs React would be an avoidable bootstrap dependency.

### 6.6 Compatibility CLI

Keep this working:

```bash
npm run create:game -- ../my-game "My Game"
```

It becomes a preset over the shared resolver and generator, selecting the
current Vite + TypeScript + co-op recipe. Add a non-interactive form for
automation:

```bash
npm run create:game -- --name "My Game" --out ../my-game --features arcade.input,arcade.skins,genre.runnjump
```

With no arguments, launch the wizard. `--plan` prints the resolved plan and
writes nothing. There must never be a second generator hidden behind the UI.

---

## 7. The generated demo contract

Every selectable feature owns a demo recipe. A feature is not ready for the
catalog until its demo meets all of these rules.

### Runnable

- Imports the installed package's public entry point, never a repository path
  or unpublished source file.
- Starts from the project's ordinary `npm run dev` command.
- Has an obvious success state and a useful visible failure state.
- Does not depend on another demo's state or code, apart from shared navigation
  and visual chrome under `demos/_shared`.
- Works under a virtual directory; no root-absolute asset or socket URLs.

### Teachable

- Keeps the feature-specific source in one short file where practical.
- Comments explain decisions, contracts, failure modes, and extension points;
  they do not narrate punctuation.
- The page includes **What it does**, **Run it**, **How it works**, **Caveats**,
  **Use it in your game**, and **Read next** sections.
- The page links to or displays its actual source. Code snippets are extracted
  from tagged regions of that source so copied prose cannot drift from the
  runnable example.
- Any generated placeholder that the author must replace is named visibly and
  fails loudly until it is configured.

### Honest

- The co-op demo uses two complete clients and the selected relay, not a fake
  multiplayer animation. Its automated test uses `@ccllc/coop-testkit`.
- Studio demos consume built package output and the host's React, matching a
  real consumer.
- SFX proves the worker path when the worker is selected; a silent main-thread
  fallback does not count as success.
- Genre demos use the headless simulation and keep drawing outside `step()`.
- Telemetry shows exactly what would be sent and remains off until an endpoint
  is configured.

### Candidate source migrations

| Demo recipe | Starting source |
|---|---|
| co-op and rollback | `templates/game`, `examples/air-hockey`, and `site/demo/coop-pong.js` |
| shmup playground | `site/assets/playground.js` |
| 2DRunNJump | `site/assets/runnjump-demo.js` |
| skins | `site/assets/skin-demo.js` |
| sprite and animation editors | `site/demo/studio-demo.jsx` |
| bullet-pattern designer | `site/demo/pattern-demo.jsx` |
| sound runtime and designer | `site/demo/sfx-demo.jsx` and `site/sfx.html` |

The migration is an extraction, not a file copy. Site navigation, repository
paths, and build-only assumptions stay in the site.

---

## 8. User experience

### Screen 1 — Project

- Name and computed slug/namespace.
- Exact destination folder with an existence and emptiness check, plus a
  native Browse button that can select or create the folder.
- “Inspect only” path which permits browsing the catalog without a destination.

### Screen 2 — Features

- Package cards explain the installable artifacts.
- Capability checkboxes live inside those cards.
- Selecting a capability updates a sticky consequence panel immediately.
- The build profile is derived from the complete selection and its reason is
  shown beside the dependencies and tools it adds.
- Crossing the toolchain boundary displays a polite toast: one message when a
  feature makes Vite necessary and another when the remaining features can run
  as plain browser modules again. Initial resolution and same-profile changes
  stay quiet.
- Required selections appear checked and locked with “required by …”.
- All choices remain visible; bundler-only choices switch the project to the
  compatible build instead of being disabled by an earlier shell question.

### Screen 3 — Review

- Direct choices versus automatic prerequisites.
- npm runtime dependencies, dev dependencies, NuGet packages, React/styles,
  generated host processes, and required local tools.
- Every caveat, grouped by required, important, and informational.
- The exact generated tree and commands.
- A downloadable JSON plan for bug reports and repeatable generation.
  (**2026-12-12:** not built. The review has no download; `--plan` on the
  command line prints the plan as JSON.)

### Screen 4 — Result

- The created absolute path.
- Copyable commands, one per block for PowerShell compatibility.
- Authentication guidance only if restore needs it.
- Links to the local demo index once the development server is running.
- A “what was generated and why” file in the project.
- A root `AGENTS.md` that emphasizes selected capabilities first, then lists
  the complete catalog and public API surface exercised by each demo recipe.
- Visible close and “Back to settings” controls that dismiss the result without
  clearing the completed selection.

Accessibility is part of each slice: full keyboard operation, labeled controls,
visible focus, build-boundary and caveat updates announced through polite live
regions, and no meaning carried by color alone.

---

## 9. Delivery plan

Each slice ends in a usable state and has its own verification gate.

### Slice A — Catalog and evidence

**Status: complete, 2026-08-27.** The implementation lives under
`scripts/project-builder`, with its contract tests in
`tests/project-builder-catalog.test.mjs` and
`tests/project-builder-resolver.test.mjs`.

1. Inventory every package, public subpath, current live demo, and documented
   caveat.
2. Choose the first coarse feature IDs and package groups.
3. Implement the catalog loader and validator.
4. Add a generated text report showing all selectable features and consequences.

**Gate:** every catalog package resolves to a real manifest or project; every
feature has evidence, a recipe placeholder, a demo placeholder, and an acyclic
dependency graph. The site and consumption-doc count mismatch becomes a test
fixture proving that display copy never supplies package identity again.

### Slice B — One generator behind both entry points

**Status: complete, 2026-08-27.** `generator.mjs` plans before it writes,
validates exclusive file ownership, stages into a sibling directory, verifies
the result, and renames it into place. The positional command is unchanged in
meaning; `--out`, `--name`, `--features`, and `--plan` use the same core.
`--shell` is retained only as an explicit automation override.

1. Extract naming, version discovery, planning, substitution, and safe writing
   from `scripts/create-game.mjs`.
2. Decompose `templates/game` into a neutral Vite/TypeScript base plus co-op,
   relay, and testkit recipes.
3. Preserve the current positional command as a compatibility preset.
4. Add `--plan` and feature-list arguments.

**Gate:** the current scaffold tests still pass unchanged in meaning. The old
command produces an equivalent project, and an arcade-only choice contains no
NuGet config, .NET host, coop dependency, or match test.

### Slice C — Local wizard

**Status: complete, 2026-08-27.** The dependency-light browser application is
served only on `127.0.0.1`. A random per-run token, exact-origin checks, a
strict static allowlist, and one-use reviewed plans protect the sole write
endpoint. Selection consequences update live and the final review shows the
absolute destination and complete file list.

1. Add the loopback host and static wizard.
2. Build project, feature, review, and result screens.
3. Render live prerequisites, conflicts, caveats, and the generation preview
   from the resolver output.
4. Add the one-shot token and origin protections before enabling writes.

**Gate:** keyboard-only completion works; changing selection order produces the
same plan; no request can write without the reviewed plan token; cancelling
writes nothing.

### Slice D — Demo framework and four proof recipes

**Status: complete, 2026-08-27.** The shared page/guide framework and all four
proof shapes build. Co-op output carries the deeply documented simulation,
snapshot and input files plus both generated test suites.

Build the shared demo index and four deliberately different recipes first:

1. loop + input — the browser foundation;
2. skins — plain runtime with document validation;
3. 2DRunNJump — a headless genre plus a drawing layer; and
4. co-op + rollback — npm, NuGet, .NET host, deterministic simulation, and a
   dev-only test package.

These four exercise the composition architecture better than four neighboring
core helpers would.

**Gate:** each page runs, teaches, imports only public package paths, and builds
from a generated directory outside this repository. The co-op output passes
both its simulation and bad-link tests.

### Slice E — Runtime and genre catalog

**Status: complete, 2026-08-27.** Every runtime, genre, and multiplayer choice
has a focused behavioral recipe importing a public package entry point.

Add settings/storage, documents/libraries, runtime SFX, sprites/render,
telemetry, shmup, recording/replay, and spectating. Extract the relevant site
demos and add missing focused examples where no honest one exists.

**Gate:** each direct selection has exactly one demo; every automatic
prerequisite is explained; representative multi-feature projects share
dependencies and chrome without sharing feature logic accidentally.

### Slice F — Studio catalog

**Status: complete, 2026-08-27.** All six Studio editors render as controlled
React components, load the public stylesheet once, and demonstrate host-owned
state and persistence callbacks.

Add React shell composition and the sprite, animation, tileset, pattern, SFX,
and field-panel authoring recipes. Import the stylesheet once, keep React a host
dependency, and show the host-persistence contract on every editor guide.

**Gate:** generated Studio demos build against the package's built output,
contain one React instance, and save edited copies back through host callbacks.
Selecting the runtime SFX feature alone does not add React or Studio.

### Slice G — Plain-ESM shell

**Status: complete, 2026-08-27.** Eleven compatible runtime features use an
import map, `@ccllc/arcade/deploy`'s `runtimeOnly` staging filter, and a tiny
loopback static server. Unsupported Studio, co-op, and TypeScript-only choices
stay visible with actionable conflicts.

Add import-map and staging composition from `@ccllc/arcade/deploy`. Mark every
feature explicitly supported or unsupported for this shell; do not assume that
an ESM file is deployable merely because it can be imported inside the repo.

**Gate:** generate outside the repository, install, stage, serve, and open each
enabled demo without a bundler. Studio choices are visible but blocked with an
actionable explanation.

**2026-12-12:** superseded in part by section 5. A Studio, co-op or other
bundler-only choice no longer conflicts with this shell: it switches the
inferred build to Vite + TypeScript. Only an explicit `--shell plain-esm`
with such a choice is still refused with the conflict.

### Slice H — Distribution and documentation

**Status: complete for the repository-owned product, 2026-08-27.** The builder
remains part of this repository and is documented here, in the root README,
Quickstart, and consuming guide. A separately published creator package and a
hosted read-only catalog were deliberately left out: neither improves the
local folder-writing workflow yet. The existing package build/pack gate and
the all-features generated production build exercise public package output;
future distribution work can promote the builder without changing its core.

1. Decide whether the builder remains repository-owned or also ships as an
   `@ccllc/create-game` package.
2. Document the command in the root README, Quickstart, and consuming guide.
3. Add a read-only hosted catalog preview if useful; keep folder generation in
   the local application.
4. Add release checks which generate against packed artifacts rather than
   workspace source.

**Gate:** a person following only the generated README can restore and run from
a clean directory, and the release candidate is exercised the way a real
consumer receives it.

**2026-12-12:** item 4 is still open. No check installs a generated project
from packed artifacts or from the feed;
`tests/project-builder-demos.test.mjs` typechecks every demo against this
checkout's packages, linked the way a `--local` project links them.

---

## 10. Verification strategy

### Fast repository suite

- Catalog schema, evidence paths, graph cycles, stable IDs, and recipe ownership.
- Resolver tests for every feature alone and every declared dependency or
  incompatibility edge.
- Snapshot the generation plan, not entire generated files.
- Generate every recipe into a temporary directory outside this checkout.
- Assert no placeholder, credential, repository-relative import, or undeclared
  file survives.
- Assert package and NuGet ranges float within the repository major and co-op
  halves agree.
- Assert the target is untouched after every planned failure.

### Build matrix

Building every power-set combination is neither useful nor affordable. Use:

- each feature alone with its prerequisites;
- each project shell's minimal project;
- the four proof combinations from Slice D;
- pairwise coverage of recipes that contribute to the same shared file;
- one “everything compatible” project; and
- explicit regression combinations for every conflict previously found.

Pack the workspace packages and relay locally, then install generated projects
from those artifacts. A workspace import can let a demo pass against files no
published consumer receives.

Also install one minimal generated project from the real feed using the
dependency range the builder writes. A locally packed current version proves
the next package; a feed-resolved install proves the generator is not already
calling an API unavailable to today's consumer. When a recipe needs a newer
API, raise its declared minimum instead of relying on the repository checkout.

### Runtime checks

- Build every generated project.
- Open every demo page in a real browser and fail on console errors, missing
  assets, or an absent success signal.
- Exercise keyboard navigation and visible caveat announcements in the wizard.
- Run the generated deterministic simulation test before the network test.
- Run two co-op clients over the simulated bad link and the real relay smoke
  path separately.
- Verify SFX worker use, Studio stylesheet loading, and virtual-directory URLs.

Full product tests are appropriate here: a generator that emits code nobody
runs is a documentation site with extra steps.

---

## 11. Risks and controls

| Risk | Control |
|---|---|
| Catalog facts drift from packages | derive identity and versions from manifests; validate evidence and recipes in CI |
| Feature combinations grow exponentially | capability prerequisites, exclusive file ownership, pairwise build coverage, and only two inferred build profiles until demand proves another |
| Generated examples drift from real packages | import public entry points and test both locally packed candidates and a freshly feed-resolved generated project |
| Site demos become a second implementation | extract reusable feature logic or retire the duplicate once the generated recipe can feed the site |
| A failed write leaves half a project | plan first, stage in a temporary sibling, verify, then rename |
| The local web host becomes a filesystem API | loopback binding, one-run token, origin checks, no arbitrary read/exec endpoints |
| Private-feed setup is mistaken for credentials | generate routing config only; keep login diagnostic and installation explicit |
| Comments become enormous but unhelpful | require comments about contracts and traps, visible guides about workflow, and keep syntax narration out |
| The wizard becomes a framework showcase | dependency-light UI and pure core modules; generated output receives complexity only when the selection requires it |

---

## 12. Decisions to hold unless evidence changes them

- **Local browser application, Node-backed.** It combines a real filesystem
  writer with a UI suited to comparison and live caveats.
- **Features are selected; packages are explained.** Package-first navigation
  is useful, package-first thinking is not required of a new game author.
- **One declarative catalog and one generator.** UI, CLI, tests, and generated
  docs cannot each carry their own dependency logic.
- **Build follows features.** Use plain browser modules when every selected
  capability supports them; switch automatically to Vite + TypeScript when a
  selected capability requires the broader build. Always display the reason.
- **No automatic install by default.** Network access and credentials are a
  separate consent boundary.
- **No writes into non-empty projects.** This is a creator, not a migration or
  code-mod tool.
- **One demo per directly selected capability.** Prerequisites are listed on the
  demo index but do not create surprise pages unless the user selected them.
- **Demo code is consumer code.** No repository-relative imports, hidden site
  globals, private source paths, or API newer than the dependency range the
  generated manifest promises.
- **Current CLI remains.** Existing scripts and agents do not lose the fast,
  non-interactive path when the wizard arrives.

That order proved useful: the catalog and resolver became executable before the
UI, and the CLI, wizard, generated selection record, and tests now all report
the same consequences from that one source.
