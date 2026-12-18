# @ccllc/coop

Deterministic lockstep with rollback, for two-player games. The client half;
the relay ships as `CCLLC.Coop.Relay` and the two share one version.

**If you are an agent,** this README is the reference for one package, and
the guide to read first is GameBase's [AGENTS.md](../../AGENTS.md): what
each package is for, which piece to reach for when, and the rules that
decide most questions. Its
[section 4](../../AGENTS.md#4-adding-co-op-to-a-game) is the procedure for
adding co-op to a game, and it is read whole before any code is written.
Those links resolve in the repository. From an installed package the same
guide is at
<https://github.com/spooneyryan/GameBase-public/blob/main/AGENTS.md>,
and a project GameMaker generated has its own `AGENTS.md` beside its
`package.json`.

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

    // Optional; these three buy rollback.
    snapshot: (reuse) => save(state, reuse),
    restore: (snap) => load(state, snap),
    fingerprint: () => hash(state),
    predictInput: (recent, ahead) => guess(recent, ahead),
  },
})
```

Your game must be **deterministic**: same seed and same inputs on both
machines, forever, bit for bit. No `Date.now`, no `Math.random`, and beware
`Math.sin` — it is not specified to the last bit and engines differ.

## Sounds and effects: `createSettledEvents`

A tick can be stepped more than once under rollback, so a sound played from
`step` is heard twice, or heard when the correction says it never happened.
`createSettledEvents` keeps what each tick reported until the session's
`settled` passes it, then hands it over once, oldest first:

```ts
import { createSettledEvents } from '@ccllc/coop'

const heard = createSettledEvents<GameEvent>({ tps: 60 })
// step:    heard.file(sim.tick - 1, sim.drainEvents())
// restore: heard.undo(sim.tick)
// start:   heard.clear()
// a frame: session.pump(now); heard.drain(session.settled, (events) => events.forEach(play), now)
```

A frame that comes more than `backlogGapMs` (250) after the last one means a
tab was in the background while the session kept stepping: only the last
`backlogSeconds` (0.5) of what settled meanwhile is played. Leave `now` out
of `drain` for no such rule. It never looks inside an event, and nothing in
it reaches the simulation. [The integration guide](../../docs/INTEGRATION.md#sounds-and-effects-wait-for-settled)
has the reasoning.

## `@ccllc/coop/determinism`

A second entry point holding the parts every consumer used to copy out of the
docs. **It imports no netcode**, deliberately: making a game deterministic is
most of the work and happens long before the network, so it should not need a
session.

```ts
import {
  seedRandom, nextRandom, nextInt, nextRange, nextPick, mintSeed,
  FINGERPRINT_SEED, mixInt, mixFloat, fingerprintOf,
  packBits, bitAt, quantize, dequantize,
  coopUrl,
} from '@ccllc/coop/determinism'
```

| | |
|---|---|
| `seedRandom` / `nextRandom` / `nextInt` / `nextRange` / `nextPick` | mulberry32 over a plain `{ rngState }` you keep **in your own state**, so it snapshots and rewinds with everything else |
| `mintSeed` | a match seed — the one number that must *not* reproduce |
| `mixInt` / `mixFloat` / `fingerprintOf` | FNV-1a for the desync alarm; `mixFloat` rounds, because you are comparing across a JSON round-trip |
| `packBits` / `bitAt` / `quantize` / `dequantize` | one integer on the wire, and the same number on both machines |
| `coopUrl` | the WebSocket URL resolved against the page — the fix for the most common integration failure there is |

Without `snapshot`/`restore` you get delay-based lockstep: correct, but the
world only advances when both players' inputs are in hand. With them, your
input applies on the next tick and the peer's is predicted, then re-simulated
when the truth disagrees. Measured over ten seconds at 60fps, one-way:

| latency | rollback | waiting for every input |
|---|---|---|
| 100ms | 100% of real time | 43% |
| 234ms | 100% | 20% |

See the repository README for the full contract and the traps.

## `@ccllc/coop/replay`

A match **is** a seed, a payload and two input streams — determinism gives the
rest away. Two documents come out of that, for two different jobs.

**The flight recorder is always on.** `on.desync` is handed a `DesyncReport`
as its third argument: the inputs, the fingerprints and which ticks were
predicted, for the last few hundred ticks around the divergence. It costs
nothing until something goes wrong, because it is harvested from buffers the
session already keeps.

```ts
import { replayMatch, firstDivergence } from '@ccllc/coop/replay'

on: {
  desync: (tick, detail, report) => {
    postToMyself(report)      // plain JSON. This is the bug report.
  },
}

// ...and on the other end, with no session, no socket and no clock:
const replayed = replayMatch(report, myHooks)
const parted = firstDivergence(report, replayed.fingerprints)
```

`firstDivergence` is the point. Fingerprints are exchanged every thirty ticks,
so the tick the alarm fires at is up to thirty ticks after the truth; this walks
the window and finds where the two runs actually parted company.

**Whole-match recording is opt-in** (`record: true`), because it grows without
bound — a pair of numbers per tick, about seven thousand entries a minute.
`session.recording()` hands back a `MatchRecording` that `replayMatch` runs.
A recording of a match that once desynced, replayed in a unit test with no
network involved, is the cheapest regression fixture this component can produce.

One trap the library handles and a hand-rolled version would not: `local` is
seat 0’s stream in the host’s recording and seat 1’s in the joiner’s. Replaying
without swapping gives a deterministic, reproducible replay of a different game.

## `@ccllc/coop/spectate`

A spectator is a third socket that receives both input streams and sends
none, and the simulation it runs is the same one the players run. Almost no
other netcode architecture gets this cheaply: where the server owns the world,
spectating means a second serialisation of that world and a second thing to
keep correct.

```ts
import { createSpectator } from '@ccllc/coop/spectate'

const watching = createSpectator<Input>({
  url: coopUrl('ws/mp'),
  token: 'my-shooter-v1',   // the same build, or you watch a divergence
  matchId,
  hooks: {
    start: ({ payload, seed }) => { sim = createSim(seed, payload as LevelData) },
    step: (inputs) => step(sim, inputs),
  },
  on: {
    ended: (reason) => showWhy(reason),   // over | too-late | no-match | …
  },
})
// …then watching.pump(now) every frame, exactly like a player’s session.
```

**Deliberately not `createCoop` with a flag.** A player’s session predicts and
rewinds because their own input latency is what is being bought; a watcher’s
is not, so a watcher runs plain lockstep and simply stays a little behind.
That is a few dozen lines with no rollback path to be wrong, and it keeps a
second mode out of the code players depend on. `watching.behind` is how far.

**A watcher has to arrive in time.** It builds the game by stepping from tick
zero, and the relay forwards frames rather than keeping them — so attaching to
a match already well along means the early inputs no longer exist anywhere.
That ends as `'too-late'` rather than a watcher sitting at tick zero forever,
which is indistinguishable from a frozen game. Offer the next match instead.

`session.watchers` tells the players how many people are watching. Nobody
plays to an audience they cannot see.

## `@ccllc/coop/direct`

Once the relay has paired two players, their frames can also travel straight
between the two browsers over a WebRTC data channel. The relay keeps the
lobby, the pairing, the seat hold and the signalling, and it stays the path
a match plays on whenever no direct link forms. The design, and the seven
decisions it rests on, are in [docs/COOP-DIRECT.md](../../docs/COOP-DIRECT.md).

```ts
import { createCoop } from '@ccllc/coop'
import { coopUrl } from '@ccllc/coop/determinism'
import { createDirectConnect } from '@ccllc/coop/direct'

const direct = createDirectConnect({
  iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
  consent: () => settings.allowDirect,   // asked at every start and resume
})

const coop = createCoop({ url: coopUrl('ws/mp'), token, hooks, connect: direct })
// direct.state: { path: 'relay' | 'direct', reason, delivered: { relay, direct } }
```

- **Nothing about the session changes.** `createDirectConnect` returns the
  `connect` function the session already takes. Use one per session.
- **Every frame for the partner goes on both paths**, and the first copy to
  arrive is the one played; each is delivered once and in order. If the
  channel dies, the relay's copies are already on their way, so play never
  stops, and seat 0 tries once more three seconds later. Watchers see every
  frame, as they always have.
- **It shows each player's IP address to the other**, and to the STUN server
  named. That is what "direct" means. Nothing that reveals an address is
  made until both players' `consent` said yes, so turn it on deliberately:
  the docs' suggestion is private (code-joined) lobbies, with a setting for
  each player. Put a sentence in the game's privacy text: *a direct
  connection shares your IP address with the other player and with
  Cloudflare's STUN server.*
- **There is no default STUN server and no TURN.** A library that contacted
  a third party on import would make that choice for every game. When no
  direct path forms (both players behind strict NATs, UDP blocked, WebRTC
  switched off), the match plays on the relay, as every match did before.
- **`state.reason`** says why the path is the relay: `off` (this player said
  no), `peer-off`, `no-answer` (the partner or the relay predates this),
  `connecting`, `failed`, `lost`. `report` takes a telemetry sink for
  `direct-up`, `direct-failed`, `direct-lost`, `direct-declined`,
  `direct-no-answer` and `direct-error`.
- **It needs a relay from 2.0.56 or later**, which passes the new `sig`
  message to the partner. An older relay drops it and every match stays on
  the relay. The protocol version did not change.

Proven in the testkit (`createMatch({ direct })`) and in two browsing
contexts on one machine. **Not yet proven across two real networks**, which
is the test that matters for NATs; until it has run, GameMaker does not
offer it.
