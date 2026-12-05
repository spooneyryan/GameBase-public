# Using GameBase in a new game

You are starting a game and you want to build on what is already here rather
than write it again. This page takes you from nothing to a game that imports
GameBase and runs.

It is longer than it needs to be for the happy path, because most of the
confusion is not in the commands — it is in knowing which of them apply to
*your* game. Two questions decide almost everything, and they are the first two
sections.

> **One command per block, all the way down.** This is a PowerShell machine and
> PowerShell 5.1 has no `&&`. Chaining with it is a parse error, so nothing runs
> at all and the message points at a character position rather than the problem.
> If you want to chain: `cmd1; if ($?) { cmd2 }`.

## The guided path for a new project

From this repository, run:

```bash
npm run create:game
```

The local browser wizard shows the available capabilities instead of making
you infer them from package names. As choices change it explains bundler,
React, private-feed, .NET relay, determinism, persistence, and other costs;
automatic prerequisites are visible before confirmation. You can type or
browse for the destination. The selected modules determine the simplest
compatible build automatically, so choosing a Studio feature adds Vite/React
without a separate up-front build question. It then creates a standalone
folder with only the required dependencies and one runnable, documented page
under `demos/` for every feature you chose directly. It also writes an
`AGENTS.md` tailored to the selection, with the architectural rules, commands,
direct demo links, and a complete map of every builder feature and the public
API exercised by its runnable recipe.

Generation is deliberately separate from authentication and installation. The
builder writes feed addresses but no credentials, never runs package restore,
and refuses to merge into a non-empty folder. Follow the generated README, or
use the manual sections below when adding GameBase to an existing project.

### Without access to the feed

Everything below this section is about the package feed, and you may not need
any of it. A clone of this repository is enough to make a game and run it.

In the wizard, step 02 asks where GameBase comes from. Choose **This clone**.
It is already chosen on a machine that has never signed in to the feed. From
the command line, add `--local`:

```bash
npm run create:game -- --local --name "My Game" --out ../MyGame --features arcade.input,genre.runnjump
```

The project then links the clone by path: a `file:` dependency for each npm
package and a `Compile Include` of `Relay.cs`, with no `.npmrc`, no
`nuget.config` and no sign-in. It is a link and not a copy, so the clone has
to stay where it is, and a pull there updates the game.
[GAMEMAKER.md](GAMEMAKER.md#use-a-clone-instead-of-the-feed) has what that
means in full, including the one build step co-op and the editors need.

An existing game can take the same form by hand. From the game's folder, with
the clone beside it:

```bash
npm install ../GameBase/packages/arcade
```

npm writes that as a `file:` dependency and installs it as a link. A linked
package brings none of its own dependencies, so link what it needs too:
`@ccllc/studio` needs `@ccllc/arcade`, and `@ccllc/coop-testkit` needs
`@ccllc/coop`. A project that links `@ccllc/studio` also needs
`resolve: { dedupe: ["react", "react-dom"] }` in its Vite configuration, or
the page loads two copies of React.

---

## First: what do you actually want from GameBase?

There are three independent things here: the runtime, two-player netcode, and
the editors. Plenty of games want only the first.

### `@ccllc/arcade` — the game runtime

The parts nearly every browser game ends up writing: a settings store that
persists and validates, a fixed-timestep game loop, a frame-rate sampler that
scales quality, save/level file formats with migration, a skin system that
reaches the canvas, and optional telemetry. The same package carries input
and display, sprites, the sound synth, explosions, the HUD, rigid-body
physics, and the genre simulations: the scrolling shooter, the platformer,
cannon siege, the maze bomber, top-down action, wheels and racing. They are
separate subpaths (`@ccllc/arcade/sfx`, `@ccllc/arcade/runnjump`), so a game
imports what it uses; [AGENTS.md](../AGENTS.md) maps the package layer by
layer.

```bash
npm install @ccllc/arcade
```

Take this if you are writing a browser game of any kind. It has no opinion
about multiplayer.

### `@ccllc/coop` + `CCLLC.Coop.Relay` — two-player netcode

Deterministic lockstep with rollback. The npm package is the client half, the
NuGet package is the server that pairs players and forwards their inputs.

```bash
npm install @ccllc/coop
```

```bash
dotnet add package CCLLC.Coop.Relay
```

Take these only if you want two players in the same match. **They are a pair**
— a client and a relay on different versions will refuse to pair, on purpose.
And be warned that the real work is not the API: your simulation has to be
deterministic first. [AGENTS.md](../AGENTS.md#4-adding-co-op-to-a-game) is the ordered procedure and
[DETERMINISM.md](DETERMINISM.md) is the part that takes the time.

### `@ccllc/coop-testkit` — the two-client test

The test every co-op game needs before it goes near a real network: two
complete clients, a fake relay, and a simulated link with latency, jitter and
loss, all on a manual clock and a seeded generator, so twenty seconds of play
is about a millisecond of test and a failure reproduces from its seed.

```bash
npm install --save-dev @ccllc/coop-testkit
```

**A devDependency, never a dependency** — none of it belongs in a production
bundle. `@ccllc/coop` is its peer, not its dependency, because the harness has
to drive the copy of the client your game ships.

```ts
import { createMatch, expectHealthy } from '@ccllc/coop-testkit'

const match = createMatch<Input>({
  seed: 4242,
  link: { latencyMs: 120, jitterMs: 30 },
  hooks: (seat) => myHooksFor(seat),
})

match.advance(20_000)
match.drain()
expectHealthy(match)
```

`expectHealthy` fails on any desync, and also on a run with no rollbacks or no
fingerprint comparisons, since a match that never predicted anything proves
nothing about prediction. The fake relay is held to the same conformance
scenarios as the real C# one. The package's
[README](../packages/coop-testkit/README.md) has the link options, and
[INTEGRATION.md](INTEGRATION.md#8-verify) is the test in context.

### `@ccllc/studio` — the editors

React authoring surfaces over the document formats `@ccllc/arcade` defines:
the sprite editors (pixel, image, vector and hitbox), the animation and
tileset editors, the bullet-pattern, sound-effect and explosion designers,
panels drawn from a field schema, the document bar, and the construction-set
shell. Take it if your game has an editor in it. A game that only *plays*
what an editor made does not need the UI.

```bash
npm install @ccllc/studio
```

Three things it needs from the host, and they are why it is separate from
arcade:

- **React 19 or later, installed by you.** React is a peer, never a
  dependency: two copies of React in one page is a hard runtime error, so the
  host owns the copy. `@ccllc/arcade` is a peer for the same one-copy reason,
  so install it alongside.
- **A bundler.** This package ships compiled output and is React, so the
  no-bundler shape in the next section cannot consume it. That is accepted,
  not an oversight.
- **Its stylesheet, imported once**, wherever the host loads CSS. The package
  injects nothing at runtime.

```tsx
import { SpriteStudio, type SpriteAsset } from "@ccllc/studio";
import "@ccllc/studio/styles.css";

{editing && (
  <SpriteStudio
    asset={editing}
    onSave={(asset) => { saveIntoDocument(asset); setEditing(null); }}
    onCancel={() => setEditing(null)}
  />
)}
```

The designers share that contract: a document in, the edited copy out through
`onSave` or `onApply`, and the host owns persistence.

`@ccllc/studio/render` is the drawing half with no React in it — the same
routines the editors preview with, for a game to draw saved assets at play
time:

```ts
import { drawSpriteAsset, drawAnimationState } from "@ccllc/studio/render";
```

The package's [README](../packages/studio/README.md) covers each editor, the
theming properties and the shell.

### All of it comes from one place

| Package | Kind | What for |
|---|---|---|
| `@ccllc/arcade` | npm | the browser game runtime |
| `@ccllc/coop` | npm | co-op client |
| `CCLLC.Coop.Relay` | NuGet | co-op server |
| `@ccllc/coop-testkit` | npm, devDependency | the two-client co-op test |
| `@ccllc/studio` | npm | React editors over arcade's documents |

One Azure Artifacts feed called `GameBase` serves all of them. Azure feeds are
multi-protocol, so there is no separate npm server and NuGet server to set up —
one feed answers both, with one set of permissions.

Everything ships on **one version number**. When you see `1.3.0` on every
package, that is the design, not a coincidence.

---

## Second: how does your game load JavaScript?

This is the question that trips people up, so it is worth answering before you
type anything. There are three shapes, and yours is one of them.

| Your game | What you need |
|---|---|
| **Has a bundler** (Vite, webpack, Next, Rollup…) | Just `npm install`. The bundler reads `node_modules` for you and you are done. |
| **Is a browser game with no bundler** — plain `<script type="module">` | `npm install`, **plus** an import map and a step that copies the library into whatever directory you serve. See [step 4](#step-4--if-your-game-has-no-bundler). |
| **Is a .NET server** | `dotnet add package`. Nothing unusual. |

The middle row exists because **a browser cannot read `node_modules`**. It has
no idea that directory exists; it only fetches URLs. So a game with no build
step has to get those files somewhere it actually serves. This is not a
limitation of GameBase — it is how browsers work — but it is the part that
surprises people, so it has its own section.

If you are not sure which you are: do you run a build command before the game
works? If no, you are the middle row.

---

## The short version

If you would rather just run things and read later, this is the whole thing.
From the GameBase repository:

```bash
npm run doctor
```

That checks whether **your machine** can reach the feed, and prints the exact
fix for anything it cannot. Then point it at your game:

```bash
npm run setup:game -- ../MyGame
```

That writes the config files your game needs and tells you what to install. Add
`--check` first if you would rather see what it would do without it writing
anything.

The rest of this page is what those two commands do, why, and what to do when
one of them is unhappy.

---

## Step 1 — Let your machine reach the feed

**Once per machine, not once per project.** The credentials live in your user
profile, so every game on this computer is covered after you do this once. It is
easy to think you need to repeat it per game; you do not.

The feed is private, so both npm and NuGet need to prove who you are — and they
each do it their own way, which is why there are two subsections rather than
one.

### npm

On Windows there is a tool that handles the token for you:

```bash
npm install -g vsts-npm-auth
```

Then — and this next detail matters — run it **from the GameBase repository**,
not from your new game:

```bash
vsts-npm-auth -config .npmrc
```

The `-config` argument names a file that has to already exist and already
contain the feed's address. The tool reads it to work out which feed to get a
token for. Your brand-new game does not have that file yet (creating it is
[step 2](#step-2--point-your-game-at-the-feed)), so running this there fails
with `Config file not found` — which is the single most common way to get stuck
on this page. GameBase always has one, and since the token it writes is
machine-wide, doing it there covers your game too.

<details>
<summary>On macOS or Linux, where <code>vsts-npm-auth</code> does not exist</summary>

Create a personal access token at
<https://dev.azure.com/ccllc/_usersSettings/tokens> with scope
**Packaging → Read**, then put three lines in your **user** `~/.npmrc` — not
your project's:

```ini
//pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/npm/registry/:username=ccllc
//pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/npm/registry/:_password=BASE64_PAT_HERE
//pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/npm/registry/:email=not-used@example.com
```

Only the middle line is a secret, and it must be your token **base64-encoded**,
not the raw token. Pasting the raw one produces a 401 that looks exactly like an
expired token, which is a miserable half hour. Encode it with:

```bash
node -p "Buffer.from('YOUR_PAT_HERE').toString('base64')"
```

The other two lines exist only because npm refuses to use a password without a
username and an email beside it. The service ignores both.

</details>

### NuGet

Only needed if your game has a .NET server. One command, from the GameBase
repository:

```bash
npm run doctor -- --login
```

A browser window opens, you sign in, and it is cached for every project on the
machine from then on.

You may see advice elsewhere to "run a restore with `--interactive`". **That
does not work here**, and it fails in a way that looks like success: the
credential provider only wakes up when a restore genuinely needs a package
*from* the feed. Restore a project that reaches its dependencies some other way
and the command finishes in under a second, prints `Restore complete`, never
prompts, and leaves you signed out. `--login` sidesteps that by generating a
throwaway project that really does need the feed.

If no browser opens, you are probably missing the Azure Artifacts Credential
Provider — Microsoft's installer is at
<https://github.com/microsoft/artifacts-credprovider>, and it also ships with
Visual Studio.

<details>
<summary>No browser at all (a headless box, a CI-like machine)? A PAT works
too.</summary>

Mint one at <https://dev.azure.com/ccllc/_usersSettings/tokens> with scope
**Packaging → Read**, then write it into your **user-level** NuGet config —
never a repository's:

```bash
dotnet nuget add source "https://pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/nuget/v3/index.json" --name GameBase --username ccllc --password YOUR_PAT_HERE --store-password-in-clear-text --configfile "$HOME/.nuget/NuGet/NuGet.Config"
```

On Windows the user config is `%AppData%\NuGet\NuGet.Config`. The source name
must be **`GameBase`** — NuGet matches credentials to sources by name, so the
name is what connects your token to the source the project's `nuget.config`
declares. When the PAT expires, the symptom is `NU1301` again.

</details>

### Check it worked

```bash
npm run doctor
```

You want two `ok` lines. If either fails, the message tells you which of the two
systems above is unhappy and what to run.

---

## Step 2 — Point your game at the feed

Your machine can now reach the feed, but your *game* still has to be told that
`@ccllc/…` comes from somewhere other than npmjs.org. That is two small files.

The easy way, from the GameBase repository:

```bash
npm run setup:game -- ../MyGame
```

It writes whichever of the two your game needs, skips what is already correct,
and refuses to overwrite a config someone else wrote. Here is what it puts there
and why.

**`.npmrc`**, beside your game's `package.json`:

```ini
@ccllc:registry=https://pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/npm/registry/
always-auth=true
```

Only the `@ccllc` scope is redirected. Every other dependency still comes from
npmjs.org as usual, so the feed being unreachable never blocks an ordinary
`npm install`.

**`nuget.config`**, beside your `.sln` or `.csproj` — only if you have a .NET
server:

```xml
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" protocolVersion="3" />
    <add key="GameBase" value="https://pkgs.dev.azure.com/ccllc/Games/_packaging/GameBase/nuget/v3/index.json" />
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
```

Two parts of that are worth understanding rather than copying blindly. The
`<clear />` stops whatever sources happen to be configured on your machine from
silently joining the list — without it, a restore that works for you can fail
for a teammate for reasons nothing in the repository explains. And the source
mapping pins `CCLLC.*` to our feed, so a public package that happens to share a
name can never be restored in its place.

### Commit both files. Never commit a token.

This catches people out, so it is worth being explicit:

| | Holds | Commit it? |
|---|---|---|
| your game's `.npmrc` | a URL | **yes, please** |
| your game's `nuget.config` | a URL | **yes, please** |
| your `~/.npmrc` | **your token** | never — it lives outside any repo for this reason |
| user-level `NuGet.Config` | **your token** | never |

The two project files are *meant* to be committed. Leave them out and the next
person to clone gets a confusing 404 and no hint why. Neither contains a secret.

`npm run setup:game` checks for this every time it runs and fails loudly if it
finds a credential in a project config. If one ever does get committed, **revoke
it** at <https://dev.azure.com/ccllc/_usersSettings/tokens> and issue a new one
— deleting the line is not a fix, because git keeps the history.

---

## Step 3 — Install what you decided you wanted

From inside your game's directory:

```bash
npm install @ccllc/arcade
```

```bash
npm install @ccllc/coop
```

```bash
dotnet add package CCLLC.Coop.Relay
```

And the two optional ones, if you decided on them — the co-op test harness as
a devDependency, and the editors, which expect React 19 or later and
`@ccllc/arcade` to be in the project already:

```bash
npm install --save-dev @ccllc/coop-testkit
```

```bash
npm install @ccllc/studio
```

One warning about a sharp edge: run these **from inside the game's own
directory**. Using `npm --prefix <game> install` from a parent directory makes
npm read the parent's manifest as context and write a self-referencing
`file:../../..` entry into your game's dependencies. It is a strange failure and
a confusing one to debug.

If your game has a bundler, you are done — skip to
[step 5](#step-5--write-the-game).

---

## Step 4 — If your game has no bundler

Only for the middle row of that earlier table: a browser game you can run by
serving a directory, with no build step.

**Both pieces can be generated for you.** Install what you want first, then
from the GameBase repository:

```bash
npm run setup:game -- ../MyGame --browser
```

That writes `gamebase-importmap.html` for you to paste into your `<head>`, and
a working `scripts/stage-gamebase.mjs`, and adds a `stage:gamebase` script to
your `package.json`. It generates both from what you have actually installed,
so a game that took only arcade does not get a coop entry it cannot resolve.

The import map is written to a file rather than injected into your HTML,
because where it belongs depends on your page and a script guessing at that is
a script that eventually mangles your markup.

The rest of this section is what those files contain, and why.

You need two things.

### An import map, so bare specifiers resolve

The browser has to be told what `@ccllc/arcade/core` means, because it cannot go
looking in `node_modules`. In your HTML, before your module scripts:

```html
<script type="importmap">
{
  "imports": {
    "@ccllc/arcade": "/shared/arcade/index.js",
    "@ccllc/arcade/core": "/shared/arcade/core/index.js",
    "@ccllc/arcade/platform": "/shared/arcade/platform/index.js",
    "@ccllc/arcade/skin": "/shared/arcade/skin/index.js",
    "@ccllc/arcade/telemetry": "/shared/arcade/telemetry/index.js",
    "@ccllc/arcade/net": "/shared/arcade/net/index.js",
    "@ccllc/arcade/": "/shared/arcade/"
  }
}
</script>
```

Every sub-path needs its own entry: browsers do not do Node's
directory-to-`index.js` resolution. The trailing-slash entry covers deep imports
of individual modules.

### A step that copies the library to that path

Something has to put real files at `/shared/arcade/`. The package ships a small
module describing exactly what to copy, so your build script and the library
cannot drift apart:

```js
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { cp } from "node:fs/promises";

import { ARCADE_PUBLIC_PATH, runtimeOnly } from "@ccllc/arcade/deploy";

const arcadeRoot = dirname(
  createRequire(import.meta.url).resolve("@ccllc/arcade/deploy"),
);

await cp(arcadeRoot, `dist${ARCADE_PUBLIC_PATH}`, {
  recursive: true,
  filter: runtimeOnly,
});
```

`ARCADE_PUBLIC_PATH` is the served path your import map points at, and
`runtimeOnly` is a filter that skips the type declarations and other bytes no
browser reads.

Note that it resolves the package directory through `./deploy` rather than
`./package.json`. A package's `exports` map lists everything that may be
imported, and the manifest is deliberately not on that list — asking for it
throws `ERR_PACKAGE_PATH_NOT_EXPORTED`. `./deploy` sits at the package root and
is exported, so it gets you to the same place.

For a live example, the Shared Games repository does exactly this in
`scripts/stage-site.mjs` for the deployed site, and its dev server answers that
same path straight out of `node_modules` so nothing has to be copied while you
are working.

---

## Step 5 — Write the game

### Using the runtime

```js
import { defineSettings, createLoop, createPerformanceMonitor } from "@ccllc/arcade/core";
import { createInput, createPresentation } from "@ccllc/arcade/platform";
import { deriveSkinFromHue, useSkin } from "@ccllc/arcade/skin";

const settings = defineSettings({
  namespace: "mygame",
  version: 1,
  fields: {
    ballSpeed: { type: "number", min: 70, max: 250, step: 5, default: 135 },
    soundOn: { type: "boolean", default: true },
  },
});

const loop = createLoop({
  step: (dt) => advance(dt),
  render: () => draw(),
});
```

Nothing here is a singleton and nothing owns global state — every module takes
its DOM targets as arguments, so two games can share a page. The package's own
[README](../packages/arcade/README.md) covers each module in detail.

### Seeing what telemetry reports

`createTelemetry` is off unless you switch it on, and it posts to an endpoint
you supply. Nothing in GameBase hosts one, so for development this repository
carries a receiver. From the GameBase repository:

```bash
npm run telemetry
```

It listens on <http://localhost:8178> (`PORT` overrides it). Point the game at
`/collect`:

```js
import { createTelemetry } from "@ccllc/arcade/telemetry";

const telemetry = createTelemetry({
  app: "my-game",
  enabled: true,
  endpoint: "http://localhost:8178/collect",
});
```

Play for a while, then open the receiver's address in a browser. The page
refreshes every ten seconds and shows, per app, the sessions and versions
seen, the median frame rate, the most frequent events and the timings with
their median and 95th percentile, and then the most recent errors from all of
them; `/summary.json` is the same thing as data. Every accepted payload is
appended as one line of JSON to `artifacts/telemetry.jsonl` (`TELEMETRY_FILE`
overrides the path). A run stops writing after 64 MB and counts what it drops
from then on, so a game left running overnight cannot fill the disk.

> **Never put it on the internet.** It is a development receiver: no auth, no
> quota and no retention policy. A game that ships with telemetry on needs an
> endpoint of its own, and a decision about privacy and retention to go with
> it.

### Adding co-op — the client

```ts
import { createCoop } from '@ccllc/coop'

const coop = createCoop<MyInput>({
  url: wsUrl,
  token: 'my-game-v1',        // two clients pair only if these match exactly
  hooks: {
    localInput: (tick) => readMyInput(),
    start: ({ payload, seed, seat }) => newRun(payload, seed, seat),
    step: (inputs) => advanceOneTick(inputs),
    isFinished: () => run.over,

    // Optional, and what buys you rollback.
    snapshot: (reuse) => save(state, reuse),
    restore: (snap) => load(state, snap),
    fingerprint: () => hash(state),
    predictInput: (recent, ahead) => guess(recent, ahead),
  },
})
```

Choose that `token` carefully: it is what keeps your game's players from being
matched with another game's, and it should change whenever your rules change in
a way that would make two versions disagree.

### Adding co-op — the server

```csharp
using CCLLC.Coop;

app.UseWebSockets();

app.Map("/ws/mp", async ctx =>
{
    if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
    using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
    await Relay.Run(socket);
});
```

That really is the whole server integration. The relay holds no game state and
never simulates anything, which is why one relay can serve every game you write
— it just pairs players and forwards opaque frames.

It targets **net10.0**, so your host needs to be on .NET 10. Symbols are
embedded and SourceLink is set up, so you can step straight into `Relay.Run` and
see the real source.

There is a complete two-player game in one file at
[`examples/air-hockey/game.ts`](../examples/air-hockey/game.ts), and
`npm run sample` in GameBase plays it in two browser windows. It is the fastest
way to see the whole shape.

---

## Versions, and taking a preview build

Every package here ships on the same version number, and `npm install` gives you
the newest stable one. You never get a preview build unless you ask.

If you want to try something before it is released — every push to GameBase's
`dev` branch publishes a preview:

```bash
npm install @ccllc/arcade@dev
```

```xml
<PackageReference Include="CCLLC.Coop.Relay" Version="1.3.1-dev.42" />
```

**If you use co-op, keep the client and the relay on the same version.** They
are two halves of one wire format and they will refuse to pair otherwise. That
refusal is deliberate — two versions that pair and then quietly disagree is a
far worse afternoon.

To see what is currently published:

```bash
npm run doctor
```

---

## Building your game in CI

No tokens. Azure Pipelines authenticates as its own build identity, which needs
**Feed Reader** on the feed — worth granting before the first run, since the
failure otherwise is a 401 on install.

```yaml
- task: npmAuthenticate@0
  inputs:
    workingFile: .npmrc      # your game's, with the @ccllc line
- script: npm ci

- task: NuGetAuthenticate@1
- script: dotnet restore
```

`npmAuthenticate` injects a token into exactly the `.npmrc` you name, for the
duration of the job — so if your repository has several manifests in different
directories, each one needs its own task.

---

## When something goes wrong

Run this first; it identifies most of these for you and prints the fix:

```bash
npm run doctor
```

| What you see | What it means |
|---|---|
| `404 Not Found` and the URL says `registry.npmjs.org` | **Not a token problem.** Your game's `.npmrc` is missing the `@ccllc` line, so npm asked the public registry. The hostname in the error is the giveaway. |
| `npm ERR! 401 Unauthorized` | A token problem. Re-run `vsts-npm-auth -config .npmrc` from the GameBase repository. |
| `vsts-npm-auth: Config file not found` | You ran it somewhere without an `.npmrc`. Run it from GameBase — the token is machine-wide and covers your game anyway. |
| `NU1301: Unable to load the service index` | NuGet credentials, not a missing package. `npm run doctor -- --login`. |
| A `--interactive` restore finished instantly and never prompted | It did not need anything from the feed, so nothing asked you to sign in and you are still signed out. Use `npm run doctor -- --login`. |
| `NU1101: Unable to find package CCLLC.Coop.Relay` | No `nuget.config`, or the feed is missing from it. A `<clear />` in a config further up can also remove it. |
| `NU1202: not compatible with net8.0` | The relay targets net10.0 only. |
| `ERR_PACKAGE_PATH_NOT_EXPORTED` | You asked for a path the package does not export — most likely `@ccllc/arcade/package.json`. Use `@ccllc/arcade/deploy` to find the package directory. |
| Bare specifier errors in the browser, or 404s under `/shared/arcade/` | Your import map or your copy step. See [step 4](#step-4--if-your-game-has-no-bundler). |
| Two players never pair | Their pairing tokens differ, or the client and relay are different versions. |
| `The token '&&' is not a valid statement separator` | PowerShell 5.1. One command per line, or `cmd1; if ($?) { cmd2 }`. |

Still stuck? [MAINTENANCE.md](MAINTENANCE.md) covers the feed itself — what
expires, what breaks — and [SETUP.md](SETUP.md) is the publishing side, if the
problem turns out to be that something never got released.
