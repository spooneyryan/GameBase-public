# __GAME_NAME__

A two-player co-op game on `@ccllc/coop`. Two machines run the same
deterministic simulation over the same inputs and must agree bit for bit,
forever; nothing but inputs crosses the wire.

```bash
npm install
```

`@ccllc/coop`, `@ccllc/arcade` and `CCLLC.Coop.Relay` come from a private
Azure Artifacts feed, not from npmjs.org or nuget.org. The `.npmrc` and
`nuget.config` beside this file point at it, and neither contains a
credential — that part is per machine, once:

```bash
npx vsts-npm-auth -config .npmrc
```

.NET picks its credentials up from the Azure Artifacts Credential Provider,
so `npm run serve` normally needs nothing extra. If `npm install` fails with
**E401** or `dotnet` with **NU1301**, it is this step and not the code.

```bash
npm run test:sim
```

```bash
npm test
```

```bash
npm run build
```

```bash
npm run serve
```

Then open <http://localhost:5123> in two windows and host from one.

## What is where

| | |
|---|---|
| `src/sim.ts` | **the simulation.** Everything that decides what happens. No clock, no `Math.random`, no trigonometry. |
| `src/input.ts` | one integer per player per tick, packed at the edge |
| `src/main.ts` | the session, the lobby and the drawing — everything that is *not* the simulation |
| `tests/sim.test.mjs` | determinism, and snapshot exactness. **Run these before touching the network.** |
| `tests/match.test.mjs` | two clients over a laggy link, which is the test that catches the failure that matters |
| `host/` | static files and the relay: eight lines, and the same eight whatever the game is |

## The rule that settles most questions

> Does this affect what happens, or only what it looks like?

Anything affecting **what happens** is simulation: positions, health, spawns,
scoring, cooldowns, RNG. It must be identical on both machines and it goes
inside `step`.

Anything affecting **only appearance** is presentation: particles, screen shake,
sound, damage numbers, interpolation, camera. It stays outside, and it must
never feed back into the simulation. Presentation may be sloppy, may use the
wall clock, may use `Math.random`, and may differ between the two players.

A rollback re-runs `step` for ticks already played. Spawn a particle or play a
sound inside `step` and a corrected frame plays it again.

## Three things that will bite

**Bump `TOKEN` in `src/main.ts` whenever the simulation changes.** Two clients
pair only if it matches exactly. Two versions that pair happily and then
disagree is a worse failure than two that refuse to pair — and the component's
own protocol version cannot help here, because it knows nothing about your
physics constants and cannot.

**Put every field in the snapshot, `rngState` included.** A snapshot missing one
field produces a game that is fine until something rewinds, and then quietly is
not. `tests/sim.test.mjs` has the test that catches it; watch it fail by
deleting a line from `snapshot` before you trust it.

**A tick is not a frame.** A client drawing at 30fps still owes the simulation
sixty ticks a second. `coop.pump(now)` handles that; a hand-rolled loop that
steps once per frame does not.

## When it goes wrong

`docs/TROUBLESHOOTING.md` in GameBase is symptoms first, and every entry in it
has actually happened. The two you are most likely to meet:

- **It never pairs.** Usually the pairing token, which is the token doing its
  job — one of you is on an older build.
- **The page is blank under a virtual directory.** Assets 404 from one segment
  too shallow. `vite.config.ts` here already sets `base: './'`; the other half
  is the trailing-slash redirect, which `host/Program.cs` already has.
