# The GameBase app: one address that opens on a choice of construction set

Ryan, 2026-10-08:

> I want to work toward GameBase actually being an app that will allow the
> user to choose from a construction set, etc.

and on 2026-10-17, to "write the plan for the host app": "Sounds good,
proceed!"

**A plan, not a runbook.** Nothing in it was built when it was written;
*Where it stands*, at the end of §4, says what is now. It is step 3 of
[SHELL.md](SHELL.md) §5, written now because step 2 is done: all four sets
wear the shell's keys, help and preferences, and two wear its whole frame.
It was checked against four read-only surveys of the sets as they stood on
2026-10-17 — each set's entry point, build, page-wide state, teardown,
storage, links and export — and the findings are cited where they decide
something. Every number quoted below was read off the code, not estimated.

## 1. What it is

One address. It opens on the launcher; you pick a set and it opens in the
same app, with a way home in its bar. Your text size and the played
picture's filter follow you from set to set. One relay serves every set
that races online. Each set keeps what is its own: its document shelf, its
one-file player, its repository, its journal and its release schedule.

## 2. What the survey found

| | Racer | Platformer | Starline Foundry | Pinball |
|---|---|---|---|---|
| Build | Vite, React 19, TypeScript | Vite, React 19, TypeScript | vinext (Next's app router on Vite), React 19 | Plain ES modules; no bundler for the editor |
| Source | 10,400 lines | 5,500 lines | 6,400 lines; the editor is one 3,040-line component | 11,900 lines of JavaScript, and 885 lines of the editor's markup in its HTML page |
| Frame | The whole shell | The whole shell | The shell's keys, help and preferences; its own chrome | The same as Starline |
| On import | Opens IndexedDB and builds its settings store | The same | Opens two IndexedDB databases and builds two document sessions | Looks up 255 elements by id and starts its loop |
| Page-wide CSS | `*`, `html, body`, bare buttons and inputs, `:root` tokens | The same, in `index.html` | Tailwind's preflight reset, `html, body`, generic class names | 24 generic `:root` tokens, `html, body`, 53 `body[data-…]` selectors |
| Keys | On `window` | On `window` | On `window` | On `window` |
| Share link | `#doc=`, and `#cup=` for cups | `#doc=` | `#doc=` | `#table=` |
| Its player export fetches | `./player.html`, relative | `/play.html`, absolute | `/player-runtime/`, absolute | The page itself, by its path, and thirty module files |
| Teardown | Clean, except the AudioContext and IndexedDB | Clean, except skin tokens left on `:root` | Music keeps playing after unmount | None |
| Online | The relay | The relay | None | None |
| As a package | A private app; React is a dependency, not a peer | The same | The same, plus a vendored `@electricblazor/react` tarball | A static site |

What decides the plan, in order of weight:

1. **No set is a library, and every set assumes it owns the page.** Each
   restyles `html`, `body` and bare elements; each listens for keys on
   `window`; three open storage the moment they are imported. Two sets in
   one document is work in every set, and for Pinball it is a rewrite of how
   its editor finds its own markup.
2. **Every set is already static files plus, for two, a relay.** Starline
   and Pinball deploy static output; the Racer and the Platformer deploy
   `dist/` behind a .NET host whose only other job is `/ws/mp`. All four
   pipelines already publish their built bytes as a pipeline artifact, and
   all four run in the Morrison Hotel organisation.
3. **Same origin is most of the win.** Preferences, shelves and the relay
   are facts about an origin. One address gives one relay and makes shared
   preferences possible without any set changing how it renders.
4. **One relay is already safe.** Two clients pair only when their tokens
   match exactly, and each token names its game:
   `racer-construction-set-race-v1-arcade-<version>` and
   `pcs-runnjump-input-v2-arcade-<version>`.
5. **What stands between a set and a sub-path is a short list of absolute
   URLs.** The Platformer's `/play.html` and `/assets/`; Starline's
   `/player-runtime/` and its `assetPrefix` default of `/games/starline`;
   Pinball's `/shared/arcade/` import map and the fetches in its
   `standalone.js`. The Racer builds with `base: "./"` already.

**Found on the way.** The Platformer's shell commit deleted the one module
that imported its editor stylesheet, so its live editor ran from 2026-10-13
without the stage's fill, the minimap's placement or its dialogs' styles.
Fixed on its branch the same day; its deploying push is Ryan's.
(**2026-12-12:** deployed with slices 1 and 3 on 2026-10-20.)

## 3. The shape: rooms first, one frame later

**Stage 1 — one address, four rooms.** A host serves the launcher at `/`
and each set's own built output under `/racer/`, `/platformer/`,
`/starline/` and `/pinball/`, with the relay beside them. Each set is still
its own page in its own frame, and moving between sets is a navigation.
What the person sees change: one address, the launcher as the front door, a
way home in every set's bar, shared preferences, and nothing else. What
changes in a set: it builds for a sub-path and gains a link home. Nothing in
its editor moves.

**Stage 2 — one frame.** A set graduates into the host's own React tree
when it exports its editor as a component. That needs, in the set: nothing
done on import, its CSS under its own root class, a props surface (where it
is served, how to go home, its share parameter, where its player lives), and
a teardown that leaves nothing running. The Racer and the Platformer are the
candidates, in that order: whole shell, clean teardown, React. Starline
becomes one after it moves into the shell's frame. Pinball stays a room
unless its editor is rebuilt around a container, which this plan does not
propose.

**Recommendation: build Stage 1, then decide Stage 2 set by set** — on
evidence that the navigation between rooms is something people notice,
rather than on the architecture's own appetite.

## 4. Decisions for Ryan

| # | Question | Recommendation | Why |
|---|---|---|---|
| 1 | What a set hands the host | **Its built site, as the pipeline artifact it already publishes** | No library build, no props API and no second copy of React; each set keeps its own release schedule, and the host takes each one's latest green build |
| 2 | Where the host lives | **Its own repository, `GameBaseApp`, in Morrison Hotel, generated by GameMaker** | A pipeline can trigger on, and download from, pipelines in other projects of the same organisation; in this repository it would depend on its own consumers |
| 3 | Hosting | **An App Service carrying the relay**, the Platformer's pattern | Two sets need the WebSocket, and one relay replaces the two those sets would otherwise run |
| 4 | Its address | **Yours to choose**: a new hostname beside `gamebase.max12charact.com` is the simple one | The project site is mid-move to a Static Web App, which cannot carry the relay |
| 5 | The four addresses that exist | **Keep them until the host has served a release, then redirect each to its room** | Links people have sent point at them; a redirect that keeps the hash keeps `#doc=` working |
| 6 | Shared preferences | **Share the standard ones except the rail widths; keep the rails and each set's own fields per set** | Text size, the filter, sound and the rates are about the person; rail limits differ by set |
| 7 | Starline into the shell's frame | **Yes, as its own slice, independent of Stage 1** | It is the one React set still drawing its own frame; the survey mapped each piece onto `Shell`, `Workspace`, `RailSection`, `SettingsSheet` and `useShellKeymap` |
| 8 | Pinball | **A room for good, unless its editor is rebuilt** | Its editor is 255 lookups into page markup, wired at import, with no teardown; mounting it buys nothing a room does not already give |

**Decided, 2026-10-17 (Ryan): "Please proceed with all your recommendations."**
All eight stand as recommended. For decision 4 the host starts on its App
Service's own address, `gamebase-app.azurewebsites.net`; a custom hostname
needs DNS records only Ryan can add, and binding one later changes nothing
else.

**Where it stands, 2026-10-17.** Built: G1 to G4 (released in 2.0.44 and
2.0.45), slice 1 in all four sets, slice 2 as the `GameBaseApp` repository in
Morrison Hotel with its App Service `gamebase-app` and its pipeline, slice 3
in all four sets, and decision 7 — Starline in the shell's frame, which needed
`useShellSettings`'s `prerendered` (2.0.46). Proven locally: one host serving
the launcher and the four sets' current builds as rooms, every room's scripts
answering, a race over `/racer/ws/mp`, a text size set on the launcher
arriving in every room, and the way home in each. Waiting on Ryan: the
deploying pushes that land slices 1 and 3 on each set's deploying branch, the
service connections for the Racer and the app, and the app project's job
authorization scope, without which its pipeline cannot download the sets'
builds. Slice 4 waits until the app has served a release.

**2026-12-12**, from the journal's last word on it, 2026-10-27: Ryan landed
slices 1 and 3 in all four sets on 2026-10-20, and the Platformer, Starline
and Pinball deployed and are live with them. The Racer's `main` and the
app's pipeline were run and stopped at validation, because neither project
has a service connection, and both App Services still answer with Azure's
placeholder. So the app has not served a release. Still Ryan's: the service
connections for the Racer and the app, and the app project's job
authorization scope. Slice 4 still waits on the first release.

## 5. What GameBase gains first

- **G1. A shared half for `defineShellSettings`.** An option that keeps the
  standard fields, except the rail widths, under the shared `gamebase.shell`
  namespace and the set's own fields and rails under its own. On first read,
  an empty shared store takes the set's existing values, so nobody's text
  size resets. The four sets use four namespaces today:
  `racer-construction-set`, `platformer-construction-set`, `starline-editor`
  and `pinball-construction-lab`.
- **G2. `readShareFromLocation` clears only its own parameter.** It replaces
  the address with path and query, which drops the whole hash
  (`core/document.js`, the `replaceState` in `readShareFromLocation`).
  Harmless at four addresses; wrong once a page has other hash state, and
  right regardless.
- **G3. A way home in `Shell`.** A `home` prop, a link left of the title,
  so every set's bar goes home the same way. Starline and Pinball add the
  same link to their own bars until they wear the frame.
- **G4. `studio.shell` in GameMaker**, so a new construction set starts on
  the shell and the host itself is generated with the launcher in it.
  **Done 2026-10-17**, beside this plan: the *Construction-set shell*
  feature, whose recipe is a whole small set on the shell.

## 6. The plan

Each slice ends with something served and checked, like the Racer's phases.

### Slice 0 — GameBase: G1 to G3

The shared preferences half, the share-link fix and the home link, with
their tests, released as the next version beside G4, which is built. **Done
when** a page with two stores on one origin shares a text size and keeps two
different palette widths.

### Slice 1 — Each set builds for a sub-path

Four small changes, each in its own repository and released on its own:
the Platformer's `/play.html` and asset base made relative; Starline's
`/player-runtime/` fetch made relative and its prefix set from the build;
Pinball's import map and `standalone.js` fetches made relative; the Racer
checked as it is. Each set's existing deploy keeps working, because a
relative build also works at a root. **Done when** each set's build, served
locally under `/<set>/`, opens, saves, exports its player, and — for the two
that race — pairs over a local relay.

### Slice 2 — The host

`GameBaseApp`, generated by GameMaker as a Vite project with the shell
feature: the launcher at `/` listing the four rooms, and a .NET host that
serves `/`, the four rooms and the relay. The relay must answer wherever a
room's page asks for it: the coop client resolves `ws/mp` against the page's
own directory, so a room at `/racer/` asks for `/racer/ws/mp`. Its pipeline
declares the four sets' pipelines as resources, downloads each one's latest
green artifact, and deploys on any of them. A session can create the App
Service, as it did the Racer's; the service connections are Ryan's to grant.
**Done
when** one address serves all four, a track races online through `/racer/`,
a table saves under `/pinball/`, and a text size set in one room shows in
another.

### Slice 3 — Every room links home and shares preferences

G1 and G3 adopted in all four sets, each in its own repository.

### Slice 4 — The old addresses redirect

Each set's existing host answers with a redirect to its room, hash kept.
Ryan decides when the Racer's and the Platformer's own App Services retire.

### After Stage 1

Starline's move into the shell's frame (decision 7) can run any time. Stage
2 is written as its own plan, per set, when Stage 1 has shipped and the
evidence asks for it.

## 7. Risks

- **One deploy, four sources.** A set's broken build must not take the host
  down. The host deploys each set's last green artifact, and a set whose
  pipeline fails is simply not updated.
- **Sub-path bugs hide in a root deploy.** A set that still uses an absolute
  URL works at its own address and breaks in its room. Slice 1's check
  serves every build under a sub-path, so the room is what gets tested.
- **The relay under a sub-path.** If mapping `/<set>/ws/mp` proves awkward,
  the set can pass an explicit base to `coopUrl`; the race over the deployed
  host in slice 2 is the proof either way.
- **Grants.** Sharing a service connection, deploying to an App Service and
  pushing a deploying branch were each refused to a session on 2026-10-13,
  even with Ryan's permission in chat; creating resources was not. Those
  three are Ryan's steps, written as one command each.
- **Two App Services kept running.** Until slice 4, the Racer and the
  Platformer each keep a host as well; the cost is a decision, not an
  accident.

## 8. Rules carried over

- **Each set takes GameBase from the feed, never by path**, and the host
  takes each set from its pipeline, never from a checkout.
- **A change in a set is that set's commit**, recorded in that set's journal
  under its own agreement.
- **Deploying is Ryan's**: every push that deploys and every resource that
  costs money is left as one command for him.
