# Samples

Three directories: `air-hockey`, a complete co-op game; `host`, the server
that serves it; and `raylib-pacing`, a native probe that has nothing to do
with either.

## Air hockey

A complete two-player game in **one file**: [`air-hockey/game.ts`](air-hockey/game.ts).

```bash
npm run sample        # from the repository root
```

Then open <http://localhost:5123> in **two windows**, host in one and join in
the other. It is a real match — first to seven, with rollback, over the real
relay.

### Why it is worth reading before writing your own

It is the smallest game worth playing, so nothing in it is incidental. Read it
top to bottom and you have seen every part of using this component once:

| Part of the file | What it demonstrates |
|---|---|
| 1. The simulation | fixed timestep, seeded PRNG, no clock, no trigonometry |
| 2. Snapshots | save/restore, buffer reuse, what *not* to restore |
| 3. The session | all four required hooks, the three that buy rollback, and `predictInput` |
| 4. Input | packing a 2D position into one exactly-comparable integer |
| 5. Rendering | reading state without ever writing it |

The netcode section is shorter than the physics. That ratio is the honest one:
this component is small, and the work in adding co-op to an existing game is
almost entirely in parts 1 and 2 — see [../docs/DETERMINISM.md](../docs/DETERMINISM.md).

### It is also a smoke test

`@ccllc/coop` here resolves to the source in `packages/`, not to a published
package, so the sample always exercises the code sitting beside it. If a change
to the component breaks a real game, it breaks this first, and `npm run sample`
is a faster way to find out than deploying.

### What it is not

- Not a starting point to copy wholesale. Copy the *shape*, not the air hockey.
- Not tuned. The puck speed and table size are the first numbers that felt
  right, and no more thought went into them.
- No spectators, no reconnect, no matchmaking beyond "pick a name from a list".

## The host

[`host/Program.cs`](host/Program.cs) is the smallest server that can run a
co-op game: static files and the relay, in one ASP.NET file. `npm run sample`
builds the air hockey client and then runs this project, which is what answers
on port 5123.

It is the whole server-side integration, and it is the same whatever the game
is, because the relay never looks inside a frame:

| In the file | What it is for |
|---|---|
| `app.Map("/ws/mp", …)` with `Relay.Run(socket)` | the relay: accept a WebSocket and hand it over |
| `Relay.Log = …` | the relay says nothing until it is given somewhere to say it; this prints its events to the console |
| `Relay:ResumeWindowMs` from configuration | how long a dropped seat is held, when the thirty-second default is not wanted: `--Relay:ResumeWindowMs=3000` on the command line, or `Relay__ResumeWindowMs` in the environment. The relay's own tests start it with three seconds |
| `app.MapGet("/health/relay", …)` | `Relay.Stats()` as an endpoint: open sockets, listed lobbies, active pairs, totals since start |
| the trailing-slash redirect | so the game still works under a virtual directory; see [../docs/TROUBLESHOOTING.md](../docs/TROUBLESHOOTING.md) |
| `UseDefaultFiles`, `UseStaticFiles`, the fallback | serving the built client |
| `UseRouting` after the static files | so `/editor/` serves `/editor/index.html` rather than falling back to the home page; WebApplication routes first unless told |

It references the relay by project (`packages/relay`), where a real game would
write a `PackageReference` to `CCLLC.Coop.Relay`; the code is the same either
way. It is in `GameBase.sln`, so `npm run build` compiles it and it cannot
quietly rot, and it is marked `IsPackable=false`, so it is never published.

**It is also the test server.** `npm run test:relay` and `npm run test:coop`
both build this project and start it on a port of their own, then drive the
real relay over real sockets. That is why neither suite is part of `npm test`.

## The native pacing probe

[`raylib-pacing/`](raylib-pacing/) is not a co-op sample and not a browser
one. It is a native window, in C# over Raylib-cs, drawing the same scene as
`pacing-demo.html` at the repository root, with the same fixed-step
accumulator and clamps as arcade's loop and C# ports of its motion
interpolator and pacing monitor — raw poses on the left, interpolated on the
right. It exists to measure two things about a native shell: how small the
executable is, and how steady the frame pacing is with no browser compositor
in the way.

```bash
dotnet run -c Release
```

Run that from `examples/raylib-pacing`. `--seconds 10` runs it unattended and
prints the summary to stdout. Its own [README](raylib-pacing/README.md) has
the keys, the measurements, and how to publish it with NativeAOT.

It is deliberately **not** in `GameBase.sln` and not packable, so
`npm run build` does not compile it and nothing publishes it.

## The full games

Bigger and messier, in the way real things are:

- **Air Hockey** — this sample, grown up: its own repo, tests, IIS deployment.
- **GateRunner** — a lane shooter, thousands of pooled entities, a ~110µs tick,
  a snapshot that has to be careful about buffers and high-water marks.

Between them they are the reason this component can be trusted to be
game-agnostic: they have almost nothing in common except determinism.
