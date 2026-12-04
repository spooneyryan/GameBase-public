# The GameBase site

The hand-written pages in this directory are an overview, a page each for
GameMaker, the game systems and two-player multiplayer, and the example
pages, each of which runs a piece of the library live: one per genre pack,
and the designers, the skin system and the rollback lab. The repository's
guides are rendered from Markdown into `docs/` beside them. Hand-written HTML, one stylesheet, two
small shared scripts and one module per live page, no build step and no
dependencies — the same constraint `packages/arcade` lives under, for the same
reason. **One stated exception**, below.

The pages introduce the library and show it running; they are not a
reference. The complete feature map is
[docs/FEATURES.md](../docs/FEATURES.md), published with the other guides as
`docs/FEATURES.html`, and the per-module detail is in the package READMEs
under `packages/`, which are published there too.

```bash
npm run site
```

That serves <http://localhost:8177/site/> — `PORT` overrides it. Opening
`index.html` off the disk works too: every page stays readable, and what is
lost is whatever needs a module import or a generated file — the skin picker,
the live demos, and the guides under `docs/`.

The pages:

| File | |
|---|---|
| `index.html` | the overview — what GameBase is for, the three steps from an idea to a running project, and cards for the genre examples, the sprite studio and the rollback lab |
| `gamemaker.html` | GameMaker, the folder generator — what it writes, the wizard, the CLI, and what it refuses to do |
| `arcade.html` | "Game systems": what `@ccllc/arcade` gives a game — the essentials, the genre foundations, and how to start. An introduction, not a module-by-module reference |
| `coop.html` | two-player multiplayer: `@ccllc/coop` and `CCLLC.Coop.Relay` on one page, because they are one component in two languages — which games fit, how it works, testing on a bad connection |
| `runnjump.html` | the 2DRunNJump platformer, live — a playable level over the real engine |
| `playground.html` | the shmup generator, live — settings panel in, real simulation out |
| `cannon.html` | the cannon siege genre, live — a playable round over the rigid-body engine |
| `maze.html` | the maze bomber genre, live — a playable arena with no randomness anywhere in it |
| `topdown.html` | the top-down genre, live — a dungeon, a generated crawl and a horde arena on one engine |
| `wheels.html` | the side-scrolling vehicle genre, live — a sprung moon rover and a trials bike on one engine |
| `racing.html` | the top-down racing genre, live — an RC truck on a walled stadium and a toy car on a breakfast table, on one engine |
| `studio.html` | `@ccllc/studio`'s sprite editors and animation designer, with the live editor demo |
| `shell.html` | the construction-set shell, live — the launcher, and the smallest complete set wearing the shell |
| `patterns.html` | the bullet-hell pattern designer, live |
| `sfx.html` | the sound-effect designer, live |
| `burst.html` | the explosion designer, live — one document drawn as smooth vector and as palette-snapped pixel art at the same time, baked to a sprite sheet or exported as SVG |
| `hud.html` | the HUD designer, live — five presets, readouts you add and place, the style tokens, a CSS box over the published hooks, and a small game feeding it |
| `rollback.html` | two complete co-op clients on one page, live, over a link you can ruin |
| `skins.html` | the skin system, live — the roster, the hue slider, both halves of the contract on one cabinet, and a hostile skin file taken apart |

What they load:

| File | |
|---|---|
| `assets/site.css` | every colour is a skin token; see below |
| `assets/site.js` | syntax colour, heading anchors, copy buttons, sidebar position. Classic script, works off the disk |
| `assets/skins.js` | the skin picker. ES module, needs a server |
| `assets/logo.svg` | the mark |
| `assets/logo-lockup.svg` | mark plus wordmark |
| `assets/playground.js` | the playground. ES module, needs a server, no build — it imports the package directly, like `skins.js` |
| `assets/runnjump-demo.js`, `cannon-demo.js`, `maze-demo.js`, `topdown-demo.js`, `wheels-demo.js`, `racing-demo.js` | the playable demos on the genre pages. Same shape as `playground.js`: each imports its genre module out of `packages/arcade` and owns only input, drawing and answering events |
| `assets/burst-demo.js` | the explosion designer on `burst.html`: the sliders, the two canvases and the export buttons over `packages/arcade/burst`. Imports the package directly and needs a server |
| `assets/hud-demo.js` | the HUD designer on `hud.html`. Same shape as `burst-demo.js`: it imports the package directly and needs a server |
| `assets/skin-demo.js` | the skin lab on `skins.html`. Same shape as `playground.js`, and not to be confused with `assets/skins.js` — that one is the picker in the top bar, this one is the demo |
| `demo/studio-demo.jsx` | source of the live demo on `studio.html`; see the exception below |
| `demo/pattern-demo.jsx` | source of the pattern-designer demo; built, like the studio demo |
| `demo/sfx-demo.jsx` | source of the sound-designer demo; built, like the studio demo |
| `demo/shell-demo.jsx` | source of the demo on `shell.html` — the launcher and the Stack Construction Set; built, like the studio demo |
| `demo/coop-demo.js` | source of the rollback lab. Not React, and built anyway: it imports `@ccllc/coop-testkit`, a bare specifier no browser resolves |
| `demo/coop-pong.js` | the rollback lab's simulation, on its own so `packages/coop-testkit/tests/site-demo.test.mjs` can play it without a browser |
| `staticwebapp.config.json` | headers, cache rules and MIME types for the Static Web App. No `navigationFallback`, on purpose: this is a multi-page site, and a missing file should be a 404 rather than the home page |
| `docs/` | generated and gitignored — see [the documentation pages](#the-documentation-pages) |

## The built things

The live demos on `studio.html`, `patterns.html`, `sfx.html` and `shell.html`
are React — the package they demonstrate is React — and React needs a
bundler. The rollback lab on `rollback.html` is not React, but it imports
`@ccllc/coop-testkit`, which is a bare specifier a browser cannot resolve.
Those five bundles are the only built artifacts on an otherwise no-build
site, along with the sound synth's render worker, which is emitted beside
them as `assets/worker.js` because `createSfxRenderer` starts it by a URL
relative to the bundle. `scripts/build-studio-demo.mjs` bundles each entry
under `demo/` to `assets/<name>.js`, with a `.css` beside each React one
(all gitignored); both `npm run site` and `npm run build:site` run it first,
and CI builds the workspaces before the site, so nobody runs it by hand. On
a fresh clone, run `npm run build:npm` once before either: the bundles read
the packages' compiled `dist/`, which `npm ci` does not produce, and the
script builds only a missing `packages/studio/dist` for itself. The blast
radius is those five pages: every other page still opens straight off the
disk, and Ryan asked for live demos knowing the cost (2026-08-17). Nothing
else on the site may quietly grow a dependency on the bundle step.

## Adding a page

The top bar and the footer of every page are the same two menus, and they
are written once, in `scripts/site-nav.mjs`. Each page still carries its own
copy — that is what lets it open off the disk — so the script rewrites them:

```bash
node scripts/site-nav.mjs
```

To add a page: write the HTML (copying an existing page is the usual start),
add one line for it to `EXAMPLES` in `scripts/site-nav.mjs`, and run the
command above. It rewrites the two `<nav>` elements on every page in `site/`
and touches nothing else. `npm run test:site`, which is part of `npm test`,
fails when a page's menu differs from the script's or when a page is on no
menu at all. The rendered guides take their menus from the same functions,
so they follow without a second step.

Three more things a new page meets:

- If its module imports `packages/arcade` by relative path, add the file to
  `REPOINTS` in `scripts/build-site.mjs`, or the deployed copy imports a path
  that does not exist there. Once it is listed, the build fails when the
  number of imports it finds differs from the entry's count.
- A version number goes inside an element marked `data-gb-version` or
  `data-gb-base`, never typed into the prose, and a count of tests does not
  go on a page at all. `build-site.mjs` refuses both.
- Give it a row in the table above, and a card in the examples section of
  `index.html` if it belongs on the overview. That section is hand-written
  and shows only some of the examples; the menu is what lists them all.

## The site is skinned by the library

`site.css` invents no colours. Every one is a `--game-*` custom property from
the skin contract in `packages/arcade/skin` — the same variables `applySkin`
writes — with the `workshop` built-in (`defaultSkin`) as the values in `:root`.

`assets/skins.js` imports `builtInSkins` and `useSkin` **from the package
itself** and calls them, so the picker in the top bar is not a demonstration of
the skin system, it is a use of it. That is why `npm run site` serves the
repository root: the import is `../../packages/arcade/skin/index.js`, and a
server rooted at `site/` puts it outside the served tree.

Opened as a file, the import fails, the `catch` swallows it, and the page keeps
the palette already in the stylesheet — which is the skin the picker would have
started on anyway.

Consequence worth knowing: **nothing in `site.css` may hard-code a colour.** A
literal hex survives the picker unchanged and turns unreadable the moment
someone selects `paper`, which is the light skin and is on the list for exactly
this reason. Tints are `color-mix` against a token.

## The logo

Two triangles pointing at each other — one per seat, each running the whole
simulation — and their overlap is a single bright diamond, which is the state
both machines agree on. Underneath, five cells: two settled ticks, the current
one, and two the peer has not confirmed yet. That is the component, drawn.

`logo.svg` is fixed-colour and self-contained, so it works as a favicon and
anywhere else something needs a file. It does not follow the skin, which is
normal for a mark.

## Building the deployable copy

```bash
npm run build:site
```

That writes `site-dist/`, which is what deploys. It does two things copying the
directory would not:

- **Stages `packages/arcade` into `site-dist/shared/arcade/`** and repoints
  the package imports at it — the one in `assets/skins.js` and those in every
  demo module that imports the package directly, as listed in `REPOINTS` —
  because a deployed site has no `packages/` above it. The copy is filtered by
  `runtimeOnly` from the package's own `deploy.mjs` — the same function the
  games repository stages with, so the two cannot disagree about what "the
  library" is. It fails the build if an import string has moved, since a silent
  miss ships a site whose skin picker or demo is simply absent, and absent is
  exactly how it looks when everything is fine but unserved.
- **Stamps the version** into every element marked `data-gb-version` (the hero
  chip, the footers) and `data-gb-base` (the release-channel table, where
  the full version would read `1.3.2-dev.417-dev.<build>`). It reads the number
  from `packages/coop/package.json`, which is what `resolve-version.mjs --apply`
  stamps — so a CI drop says `1.3.2-dev.417` and nothing here is hand-maintained.

Not `ARCADE_PUBLIC_PATH`, note. That constant is `/shared/arcade/`, absolute from
the served root, and right for the games because they *are* the root. One of
this site's two homes is `/GameBase/` on the arcade, where an absolute path
would resolve to the arcade's own copy of the library at the domain root — a
different version, updated by a different pipeline, and nothing would look
wrong until the day the two disagreed.

### Checking it under the sub-path

A site that works at the root and breaks one level down is the classic way to
find out on the day. Point `SITE_ROOT` at a directory containing the drop as
`GameBase/` and ask for `/GameBase/`:

```bash
SITE_ROOT=/path/to/dir/containing/GameBase npm run site
```

## Where it deploys

Two places are deployed to, and each deploy builds its own `site-dist/` from
this repository. A third, older copy still answers on the custom domain. This
is how it stood on 2026-12-03.

**At the root of its own Azure Static Web App**, named `gamebase`:
<https://happy-coast-0d7687a0f.2.azurestaticapps.net>. The deploy is this
repository's [`azure-pipelines-site.yml`](../azure-pipelines-site.yml), a
template that a stub pipeline called GameBase-Site extends from the Morrison
Hotel organisation (project Main). **Nothing triggers it on a push.** A push
to this repository is invisible to a pipeline in another organisation, so the
site changes when somebody runs GameBase-Site and not before. Its first
successful run was on 2026-12-03 and deployed 2.0.46. The header comment of
the pipeline file is the reference, and
[docs/STATIC-WEB-APP.md](../docs/STATIC-WEB-APP.md) has the rest.

**The custom domain does not point there yet.** `gamebase.max12charact.com`
still resolves to the older App Service, the host this site had before the
Static Web App, and that copy serves 2.0.40 until the domain's DNS record is
moved. [docs/APP-SERVICE.md](../docs/APP-SERVICE.md) is that host.

**Under `/GameBase/` on the arcade**, and **not from this repository's
pipeline.** The games are an Azure Static Web App deployed from `main-RELEASE` of
*Chris and Ryan Shared Games* with `app_location: 'site'` — and a Static Web App
deploy replaces the whole site. A second pipeline pointed at the same app would
take the games down every time it ran. The site's own Static Web App is a
second *host*, not a second pipeline aimed at the arcade's, so that objection
does not apply to it: neither deploy can see the other's files. The copy under
`/GameBase/` is refreshed only when the games repository deploys.

So the games pipeline builds this site itself. It clones this repository at
`main` into its temp directory, runs `scripts/build-site.mjs` — which needs no
install, because that script imports its own package by relative path and uses
nothing but `node:` builtins — and its `stage-site.mjs` stages the result into
`site/GameBase/` beside the games.

**A clone and not a second `checkout:`.** Two checkout steps move every source
path to `$(Agent.BuildDirectory)/s/<repo>/`, and that pipeline's two game
directory variables would both quietly stop resolving — a working deploy broken
to add a documentation page.

**But this repository still has to be *declared* over there.** With "Protect
access to repositories in YAML pipelines" on — the default — `System.AccessToken`
can only read repositories the YAML references, so a hand-rolled clone gets a 401.
The first deploy shipped without the page for exactly that reason. The fix is a
`resources.repositories` entry naming `Games/GameBase` and **no** matching
`checkout:` step: declaring it is what counts as referencing it, and a declared
resource that is never checked out leaves the source layout alone. If the page
ever vanishes from a deploy, that setting and the Games build service's Read
permission are the first two things to look at, and the step's own warning says
so in the log.

**Every failure over there is a warning, not an error.** A clone that fails, a
`main` with no `site/`, a `build-site.mjs` that throws: each logs a warning and
leaves `/GameBase/` out of that deploy. The three games are the point of that
pipeline, and a red build would strand the whole arcade on its previous version
over a page about netcode.

What that repository carries for this, all four of them applied:

- The clone-and-build step, and `GAMEBASE_SITE` on its staging step.
- The optional GameBase stage in `scripts/stage-site.mjs`, using the same
  `optional` flag Pinball and Starline already use, so a local `npm run stage`
  with the variable unset simply says it skipped.
- **`/GameBase/*` in `navigationFallback.exclude`** in
  `site/staticwebapp.config.json`. Not optional: that config rewrites anything
  which is not a file to `/index.html` and excluded only `/games/*`, so without
  it `/GameBase/` served the arcade landing page.
- `site/GameBase/` in its `.gitignore`, like `site/games/` and `site/shared/`.

`gamebaseRef` is a variable there, set to `main`. The pages document the code, so
they should not lag a release behind it — but a tag goes in that variable if that
ever stops being true.

### The `site` artifact

This repository's package pipeline, `azure-pipelines.yml`, also publishes
`site-dist/` as a pipeline artifact named `site`, on every run including pull
requests. That is **not** a deploy path — `azure-pipelines-site.yml` builds the
copy it deploys, and the games pipeline builds its own from a clone, with no
cross-pipeline dependency and nothing to wait for. The artifact is there to be
downloaded and looked at: a site that only breaks on the deploy branch breaks on
the day you wanted to ship.

## The documentation pages

`site/docs/` (local, gitignored) and `site-dist/docs/` are **generated** from
the repository's own Markdown by `scripts/render-docs.mjs` — the `.md` files
are the only source, and there is no second copy of the docs to drift. Never
edit the HTML; edit the `.md` and re-run. `npm run site` regenerates them
before serving, and `build-site.mjs` renders them into the drop, so the games
pipeline's install-free clone gets them too (the renderer is `node:` builtins
only for exactly that reason).

Which documents publish, and in what order, is the `PAGES` list at the top of
`render-docs.mjs`: the guides in `docs/`, `AGENTS.md`, the package READMEs and
`examples/README.md`. `JOURNAL.md`, `future.md` and the genre and product
plans are deliberately not on it; links to anything unpublished resolve to
the public copy of the repository on GitHub (`REPOSITORY` in `scripts/site-nav.mjs`),
so no rendered link is ever dead and none asks a visitor to sign in;
`npm run test:site` renders the guides and fails a link that names nothing in
the repository. Docs pages are exempt from the version-stamp
check on purpose — they quote version numbers as prose examples — and are
rendered after it runs. Their top bar and footer come from
`scripts/site-nav.mjs`, the same menus the hand-written pages carry.

## Linking to documents

Site pages may link into `docs/` — those pages are generated into the served
tree by both `npm run site` and the build, so the links hold when deployed and
when served locally. What a page must **not** do is link to a `.md` file by
repository path: that path exists in a checkout and nowhere else. The one
place links are absent by design is a page opened straight off the disk
without ever running `npm run site`; that mode keeps every page readable and
loses the docs directory along with the skin picker.
