# The documentation, in one page

Two audiences. Find your row, read that one.

**In a hurry?** [QUICKSTART.md](QUICKSTART.md) is both everyday jobs —
shipping a change and consuming the packages — on one page, with links into
everything below.

**An agent, or new to the repository?** [../AGENTS.md](../AGENTS.md) is the
map written for one: what GameBase includes, which piece to use when, and the
working agreement.

## I want to put co-op in a game

Start at **[AGENTS.md § 4](../AGENTS.md#4-adding-co-op-to-a-game)** — the
ordered procedure, and the only one you must read start to finish. The rest
are reference.

| | |
|---|---|
| [INTEGRATION.md](INTEGRATION.md) | every hook, the server, the lobby, and the two-client test |
| [DETERMINISM.md](DETERMINISM.md) | the hard part, and most of the work |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | it pairs and then desyncs, and other real symptoms |
| [WORKING-TOGETHER.md](WORKING-TOGETHER.md) | changing this without breaking each other's games |
| [../examples/README.md](../examples/README.md) | the samples: a complete two-player game in one file, and the host that serves it |

## I want to use the packages

| | |
|---|---|
| [FEATURES.md](FEATURES.md) | the complete feature map — every piece GameBase ships, on one page: what it is, the name you import, where it runs on the site, and the document that explains it |
| [CONSUMING.md](CONSUMING.md) | auth, config, secrets, and what each package needs from a game. **`npm run doctor`** answers most of it for you |
| [GAMEMAKER.md](GAMEMAKER.md) | practical guide to the GameBase folder generator, with every feature it can generate, from the feed or from a clone alone; **`npm start`** opens it |
| [PROJECT-BUILDER.md](PROJECT-BUILDER.md) | the product decisions and full generation contract behind GameMaker |

## I work on this repository

| | |
|---|---|
| [SETUP.md](SETUP.md) | the feed, permissions, the PAT, registering the pipeline — and what every code change needs |
| [PACKAGING.md](PACKAGING.md) | how packages are shaped, and adding one |
| [PLATFORMER.md](PLATFORMER.md) | a plan, not a runbook: the 2D platformer generator and the construction set over it |
| [CANNON.md](CANNON.md) | the plan for `@ccllc/arcade/cannon`, the artillery genre pack over the rigid-body engine, and how it went |
| [MAZE.md](MAZE.md) | the plan for `@ccllc/arcade/maze`, the grid genre — bombs, soft walls, the last one standing — built to be the co-op flagship |
| [TOPDOWN.md](TOPDOWN.md) | the plan for `@ccllc/arcade/topdown`: dungeons, crawls and horde arenas, one module and three proof games |
| [WHEELS.md](WHEELS.md) | the wheels genre, a rover and a trials bike on one module: what was built, why, and what it deliberately cannot do |
| [RACING.md](RACING.md) | the racing genre, an RC truck and a toy car on one route: what was built, why, and what it deliberately cannot do |
| [RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md) | a plan, not a runbook: the feature list and development plan for the Racer Construction Set |
| [EDITOR-UX.md](EDITOR-UX.md) | the usability review of every editor built on the library, and the one document-chrome standard that came out of it |
| [GAMEBASE-APP.md](GAMEBASE-APP.md) | the plan for the GameBase app: one address that opens on the launcher, with each set as a room under it first and in one frame later; what a survey of the four sets found, the decisions it needs, and the slices |
| [SHELL.md](SHELL.md) | the construction-set shell: one frame, one key table and one preferences store for every set, the road to one GameBase app that opens on a launcher, and the adoption slice per set |
| [COOP-RELAY.md](COOP-RELAY.md) | a plan, not a runbook: the Node co-op relay, one protocol core and two shells |
| [GAMEMAKER.md](GAMEMAKER.md) | using and maintaining the GameBase folder generator |
| [PROJECT-BUILDER.md](PROJECT-BUILDER.md) | the design record and detailed verification contract for GameMaker |
| [MAINTENANCE.md](MAINTENANCE.md) | what expires, what breaks, what cannot be undone |
| [STATIC-WEB-APP.md](STATIC-WEB-APP.md) | the hosting side: standing up an Azure Static Web App for a game site. This site's own host is one, named `gamebase`, deployed by `azure-pipelines-site.yml` when somebody runs the GameBase-Site pipeline |
| [APP-SERVICE.md](APP-SERVICE.md) | the site's earlier host, the GameBase App Service. The custom domain still points at it until its DNS record is moved |
| [../site/README.md](../site/README.md) | the site itself: its pages, how to add one, how it is built, and where it deploys |
| [../JOURNAL.md](../JOURNAL.md) | decisions, lessons, verified open items, and the session log |
| [future.md](future.md) | ideas somebody voiced, none of them checked or committed to |

The working agreement — branches, commit cadence, how a session ends — is at
the foot of [../AGENTS.md](../AGENTS.md).

---

## Which one, when

**Something is broken.** Two different troubleshooting tables, and they are not
interchangeable: [TROUBLESHOOTING.md](TROUBLESHOOTING.md) is about a *game*
misbehaving — desyncs, stalls, a lobby that never pairs. The tables in
[CONSUMING.md](CONSUMING.md) and [SETUP.md](SETUP.md) are about *packages* —
401s, 403s, a restore that finds nothing.

**Publishing vs consuming.** [SETUP.md](SETUP.md) is the producing side,
[CONSUMING.md](CONSUMING.md) the using side. They share a feed and nothing else,
and the feed is described in SETUP alone so the two cannot drift apart.

**One journal, with two tracks.** [../JOURNAL.md](../JOURNAL.md) keeps the
curated decisions and lessons first, then the session log of what happened,
what is left and where it stands. The first track gains an entry when something
was learned; the second gains one every time work happens, including sessions
that went nowhere. **Open** in the same file holds verified loose ends.

**Before changing a script**, read the [JOURNAL](../JOURNAL.md). Several of
these files exist because something looked obviously right and was not.

## The old wiki pages

There were once packaging and feed guides in the Azure DevOps wiki — "How to
get `@ccllc/coop` into a game", the ElectricBlazor-era NuGet feed and project
guides. **These files superseded them.** The wiki copies predate `doctor`,
`setup:game`, `setup:pipeline` and `npm run release`, and disagree with what
is now true in specifics that matter (which build identities need granting,
where `vsts-npm-auth` runs from). Anything they knew that was worth keeping
has been folded in here; the wiki pages should be pointers to this directory
and nothing more.

## Two things that are true of all of them

**Every command is one per block.** PowerShell 5.1 has no `&&`; chaining is a
parse error that runs nothing and reports a character position.

**A check you have not seen fail proves nothing.** It is the thread running
through the whole journal, and it is why `tests/relay.test.mjs` and
`tests/coop.test.mjs` were each confirmed failing against the code they
describe before anyone relied on them.
