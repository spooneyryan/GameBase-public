# The documentation, in one page

Two audiences. Find your row, read that one.

**In a hurry?** [QUICKSTART.md](QUICKSTART.md) is the everyday work on one
page, with links into everything below: consuming the packages,

**An agent, or new to the repository?** [../AGENTS.md](../AGENTS.md) is the
map written for one: what GameBase includes and which piece to use when.

## I want to put co-op in a game

Start at **[AGENTS.md § 4](../AGENTS.md#4-adding-co-op-to-a-game)** — the
ordered procedure, and the only one you must read start to finish. The rest
are reference.

| | |
|---|---|
| [INTEGRATION.md](INTEGRATION.md) | every hook, the server, the lobby, and the two-client test |
| [DETERMINISM.md](DETERMINISM.md) | the hard part, and most of the work |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | it pairs and then desyncs, and other real symptoms |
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
| [PLATFORMER.md](PLATFORMER.md) | a plan, not a runbook: the 2D platformer generator and the construction set over it |
| [CANNON.md](CANNON.md) | the plan for `@ccllc/arcade/cannon`, the artillery genre pack over the rigid-body engine, and how it went |
| [MAZE.md](MAZE.md) | the plan for `@ccllc/arcade/maze`, the grid genre — bombs, soft walls, the last one standing — built to be the co-op flagship |
| [TOPDOWN.md](TOPDOWN.md) | the plan for `@ccllc/arcade/topdown`: dungeons, crawls and horde arenas, one module and three proof games |
| [WHEELS.md](WHEELS.md) | the wheels genre, a rover and a trials bike on one module: what was built, why, and what it deliberately cannot do |
| [RACING.md](RACING.md) | the racing genre, an RC truck and a toy car on one route: what was built, why, and what it deliberately cannot do |
| [RACER-CONSTRUCTION-SET.md](RACER-CONSTRUCTION-SET.md) | a plan, not a runbook: the feature list and development plan for the Racer Construction Set |
| [EDITOR-UX.md](EDITOR-UX.md) | the usability review of every editor built on the library, and the one document-chrome standard that came out of it |
| [GAMEBASE-APP.md](GAMEBASE-APP.md) | the plan for the GameBase app: one address that opens on the launcher, with each set as a room under it first and in one frame later; what a survey of the four sets found, the decisions taken on it, and the slices, built as far as the deploys that wait on Azure grants |
| [SHELL.md](SHELL.md) | the construction-set shell: one frame, one key table and one preferences store for every set, the road to one GameBase app that opens on a launcher, and the adoption slice per set |
| [COOP-RELAY.md](COOP-RELAY.md) | a plan, not a runbook: the Node co-op relay, one protocol core and two shells |
| [COOP-DIRECT.md](COOP-DIRECT.md) | a design awaiting approval: co-op frames over a direct WebRTC link, with the relay kept for the lobby, the signalling and the fallback; its seven open decisions come first |
| [GAMEMAKER.md](GAMEMAKER.md) | using and maintaining the GameBase folder generator |
| [PROJECT-BUILDER.md](PROJECT-BUILDER.md) | the design record and detailed verification contract for GameMaker |
| [../site/README.md](../site/README.md) | the site itself: its pages, how to add one, how it is built, and where it deploys |


---

## Which one, when

**Something is broken.** Two different troubleshooting tables, and they are not
interchangeable: [TROUBLESHOOTING.md](TROUBLESHOOTING.md) is about a *game*
misbehaving — desyncs, stalls, a lobby that never pairs. The table in
[CONSUMING.md](CONSUMING.md) is about *packages* — 401s, 403s, a restore that
finds nothing.


## Two things that are true of all of them

**Every command is one per block.** PowerShell 5.1 has no `&&`; chaining is a
parse error that runs nothing and reports a character position.

**A check you have not seen fail proves nothing.** It is the thread running
through the whole journal, and it is why `tests/relay.test.mjs` and
`tests/coop.test.mjs` were each confirmed failing against the code they
describe before anyone relied on them.
