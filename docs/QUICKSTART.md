# Quickstart

Using the packages in a game, on one page. Everything here is explained
properly somewhere else — this is the page to keep open while working, and
each section says where the rest is.

> One command per block, as everywhere in these docs: PowerShell 5.1 has no
> `&&`, and chaining is a parse error that runs nothing.

## The mental model

- This repository publishes `@ccllc/arcade`, `@ccllc/studio`, `@ccllc/coop`
  and `@ccllc/coop-testkit` (npm) and `CCLLC.Coop.Relay` (NuGet) — all on
  **one shared version number**, to **one Azure Artifacts feed** named
  `GameBase`, which answers both protocols.
- **Nobody publishes by hand.** The pipeline publishes; you push. A push to
  `dev` publishes a prerelease (`1.3.2-dev.42`, npm dist-tag `dev`); pushing a
  tag `v1.3.2` publishes the release (`latest`). PRs and `main` build and pack
  but publish nothing.
- Games install normally — their committed `.npmrc` reroutes only `@ccllc/*`
  to the feed, and their `nuget.config` routes only `CCLLC.*`.

---

## Using the packages in a game

**Starting a new project?** Let the builder choose the packages and explain the
tradeoffs before it writes anything:

```bash
npm run create:game
```

It opens a local wizard. Choose or browse to a project folder, then pick
capabilities; the builder derives the simplest compatible build. Review that
choice, automatic prerequisites, caveats, dependencies, and the exact file
list, then confirm.
The result has a home page plus one runnable, heavily documented demo per
direct choice. Its generated `AGENTS.md` gives an implementation agent the
selected-project workflow plus the complete feature/API map. The builder never
installs packages or writes into a non-empty folder.

**No access to the package feed?** None is needed. In step 02 of the wizard
choose **This clone**, or add `--local` to the command, and the project links
this checkout by path, with nothing to sign in to. `npm start` opens the same
wizard. [GAMEMAKER.md](GAMEMAKER.md#use-a-clone-instead-of-the-feed) says what
a linked project needs from the clone.

For automation, or to inspect a plan in CI:

```bash
npm run create:game -- --name "My Game" --out ../MyGame --features arcade.input,arcade.skins,genre.runnjump --plan
```

Remove `--plan` to create it. The original positional form remains the complete
co-op preset. [GAMEMAKER.md](GAMEMAKER.md#the-feature-catalog) lists every
feature ID, and [PROJECT-BUILDER.md](PROJECT-BUILDER.md) has the
generated-project contract.

**Once per machine**, for a project that takes the packages from the feed (not
per project — the token is machine-wide). From this repository, not the
game's:

```bash
vsts-npm-auth -config .npmrc
```

(`npm install -g vsts-npm-auth` first if missing.) If the game has a .NET
server, also sign in to NuGet once:

```bash
npm run doctor -- --login
```

Verify — you want two `ok` lines:

```bash
npm run doctor
```

**Once per project.** From this repository:

```bash
npm run setup:game -- ../MyGame
```

That writes the game's `.npmrc` (and `nuget.config` if needed). **Commit
both** — they hold URLs, never secrets. Then, from *inside* the game's
directory (never `npm --prefix` from a parent — see
PACKAGING.md):

```bash
npm install @ccllc/arcade
```

Add `@ccllc/coop` and `CCLLC.Coop.Relay` only for a two-player game — and
know that co-op's real cost is determinism, not installation
([../AGENTS.md](../AGENTS.md)). `@ccllc/coop-testkit` goes with them as a
devDependency. `@ccllc/studio` is for a game with editors in it, and needs
React and a bundler
([CONSUMING.md](CONSUMING.md#ccllcstudio--the-editors)).

**Then one fork, depending on how the game loads JavaScript:**

- **Bundler** (Vite, Next — Starline's shape): done. The bundler reads
  `node_modules`.
- **No bundler** (plain `<script type="module">` — Pinball's shape): the
  browser cannot see `node_modules`, so the game needs an import map and a
  staging step. Generate both:

```bash
npm run setup:game -- ../MyGame --browser
```

**Taking an update** in an existing game:

```bash
npm install @ccllc/arcade@latest
```

Or try an unreleased build — every push to `dev` publishes one:

```bash
npm install @ccllc/arcade@dev
```

One rule if the game uses co-op: **client and relay stay on the same
version**. They refuse to pair otherwise, by design.

When install breaks: `npm run doctor` first. A 404 naming
`registry.npmjs.org` means the game's `.npmrc` is missing (not a token
problem); a 401 means re-run `vsts-npm-auth` from here. Full table in
[CONSUMING.md](CONSUMING.md#when-something-goes-wrong).

