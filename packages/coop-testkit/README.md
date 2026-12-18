# @ccllc/coop-testkit

The two-client test for `@ccllc/coop`, as a package instead of a snippet.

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

```bash
npm install --save-dev @ccllc/coop-testkit
```

A **devDependency, never a dependency** — nothing here should reach a game's
production bundle.

```ts
import { createMatch, expectHealthy } from '@ccllc/coop-testkit'

const match = createMatch<Input>({
  seed: 4242,
  link: { latencyMs: 120, jitterMs: 30 },
  hooks: (seat) => myHooksFor(seat),
})

match.advance(20_000)   // twenty seconds of game time, about a millisecond of test
match.drain()           // let the wire catch up before comparing anything
expectHealthy(match)    // no desync — AND rollback and the alarm actually ran
```

A tab in the background has its timers throttled to about once a second, and
its session wakes to a second of ticks at a time. `advance` can play that:

```ts
match.advance(10_000, undefined, { pumpEveryMs: [0, 1000] })   // the joiner's tab hidden
```

## Why it exists

`docs/INTEGRATION.md` used to print forty-five lines of fake relay under the
words *"copy this harness"*. Every consumer therefore maintained a second
implementation of the pairing protocol, with nothing checking it against the
real one — which is the exact shape this repository's own rules name as how the
previous architecture went wrong:

> a second copy of the relay is how a concurrency bug once lived for a week in
> one copy while every test exercised the other.

So the fake here is held to a **conformance suite** (`SCENARIOS`) that the real
C# relay is held to as well, in `tests/relay.test.mjs` at the repository root.
Fifty-four scenarios, each one a bug that actually shipped or a property something
else depends on, each carrying the reason it exists so a failure explains itself.

## The link

Everything runs on a **manual clock** and a **seeded generator**. A minute of
play is a millisecond of test, and a failure reproduces from its seed — which
matters more than it sounds, because a flaky netcode test is indistinguishable
from a netcode bug.

| | |
|---|---|
| `latencyMs` | one-way delay |
| `jitterMs` | uniform ± variation |
| `upLatencyMs` / `downLatencyMs` | asymmetric links, which is most of them |
| `lossRate` | fraction of frames dropped |
| `ordered` | default true; false lets jitter reorder |
| `seed` | same seed, same link, every run |

`match.reshape({ … })` changes the link mid-match — a phone leaving wifi.

Before this, the only network simulation in the repository was
`session.lagMs`: a fixed delay, outgoing only, on `setTimeout`. Enough to make
prediction happen; not enough to test anything about it.

## The fake relay and the link, without a match

`createMatch` builds one `Link` and one fake relay over it, and hands them
back as `match.link` and `match.relay`. Both are exported for a test about the
pairing protocol with no session on top of it:

```ts
import { Link, createFakeRelay, TESTKIT_PROTOCOL_VERSION } from '@ccllc/coop-testkit'

const link = new Link({ latencyMs: 5 })     // the conditions in the table above
const relay = createFakeRelay(link)         // a second argument is the resume window: 30_000 ms

const inbox: unknown[] = []
const socket = relay.connect({ deliver: (message) => inbox.push(message), closed: () => {} })

socket.send({ t: 'host', v: TESTKIT_PROTOCOL_VERSION, mp: 'my-game', name: 'Ada', level: {}, seed: 7 })
link.settle()                               // inbox now holds { t: 'hosted', id, code: null }
relay.lobbyCount                            // 1
socket.close()
```

`createFakeRelay(link?, resumeWindowMs = 30_000)` speaks the relay's wire
protocol in memory. `connect` attaches one socket: `send` takes a message as
an object and `deliver` is called with each frame already parsed, so nothing
in a test handles JSON. `close` closes the socket as `WebSocket.close()`
does, behind whatever it already sent, so a `bye` sent just before it is
read; `drop` cuts it the way a tunnel does, and the relay sees it go at
once. `lobbyCount` (lobbies listed) and `pairCount` (pairs
playing) are not on the wire; they are for assertions. `resumeWindowMs` is how
long a dropped seat is held, and zero means any drop ends the match. Join
codes and resume tokens are deterministic here where the real relay's are
random, so a run reproduces.

Leave the link out and every frame is delivered synchronously — the localhost
case, useful for protocol assertions and useless for netcode ones.

There are no timers anywhere in this package, so the fake cannot wake itself
when a held seat's window shuts, as the real relay does. It looks when a
message arrives, and when it is told that time has passed:
`relay.advance(ms)` moves the link's clock, delivering whatever falls due, and
then retires every seat whose window shut. The player left waiting is sent
`peer-gone`, and so is anybody watching that match. Without a link, `advance`
moves a clock of the relay's own and is the only way a held seat expires.
`match.advance` goes through it, so a match needs nothing extra.

A `Link` is that clock and one delivery queue, shared by every socket in the
match so that "advance 16 ms" means the same thing to all of them.

| | |
|---|---|
| `advance(ms)` | move the clock and deliver everything now due |
| `settle()` | run the clock forward until nothing is in flight; throws if every delivered frame keeps producing another |
| `reshape(conditions)` | change the conditions from here on |
| `send(direction, channel, payload, deliver, reliable?)` | put one frame on the wire: `'up'` is client to relay, `'down'` is relay to client, and `channel` is the socket's identity; a `reliable` frame is never lost to `lossRate`, which is how a close travels |
| `now` | the simulated clock, in milliseconds |
| `inFlight` | frames still on the wire; zero means the link is quiet |
| `delivered`, `dropped` | counts so far, so a test using `lossRate` can assert the loss happened |

With `ordered` on, a frame never overtakes an earlier one on the same
connection in the same direction. Two connections are not ordered against
each other, which is what TCP promises and no more.

The conformance list runs against anything that can be given five members:

```ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { SCENARIOS, TESTKIT_PROTOCOL_VERSION } from '@ccllc/coop-testkit'

const harness = {
  version: TESTKIT_PROTOCOL_VERSION,
  resumeWindowMs: 30_000,                // how long the relay under test holds a dropped seat
  connect() { /* one client: { inbox, send(message), close() } */ },
  settle() { link.settle() },            // let everything in flight arrive
  advanceMs(ms) { relay.advance(ms) },   // let time pass, with the relay acting on it
}

for (const scenario of SCENARIOS) {
  test(scenario.name, () => scenario.run(harness, assert))   // scenario.because says why it exists
}
```

`connect`, `settle` and `advanceMs` may be asynchronous, which is how the same
list runs against the C# relay over a real socket. There both waits are
sleeps, so that run starts its host with a three-second window and declares
that: one scenario waits a window out to see who is told when it shuts. A
scenario uses four assertions and no others — `equal`, `notEqual`,
`deepEqual`, `ok` — so either runner can run all of them.

## Drops, watchers and recordings

A match can lose a socket, be watched and be taped, each over the same
simulated link:

```ts
const match = createMatch<Input>({ hooks, link: { latencyMs: 60 }, record: true })

match.advance(5_000)
match.drop(1)                          // cut the joiner's socket, the way a tunnel does
match.advance(5_000)                   // the session takes its seat back inside the relay's window

const spectator = match.watch(watcherHooks)   // a real spectator, pumped by advance with the players
const recording = match.host.recording()      // a replayable document, because record is on
```

`drop(seat)` is not `leave()`, which says `bye` to the relay before it
closes, so that the other player is sent `peer-gone` at once: nothing about a
drop is deliberate, so the session treats it as one and resumes. Two options change that. `resumeWindowMs` is
how long the relay holds the seat (30 000 by default; zero ends the match on
any drop), and `resume: false` turns the client-side reconnect off, for
testing a session that opts out. Without `record`, `recording()` is `null`.

## A direct link

For a game that uses `@ccllc/coop/direct`, `direct` adds a second route on the
same link, with its own conditions, and a fake peer connection that opens a
channel over it:

```ts
const match = createMatch<Input>({
  hooks,
  link: { latencyMs: 40 },                       // the relay
  direct: { route: { latencyMs: 15, jitterMs: 12 } },
})
match.advance(5_000)
match.direct              // [state, state]: path, reason, which path delivered what
match.peers.drop()        // the channel dies, both ends; play goes on over the relay
match.relay.signals       // the kind of every sig the relay passed on
```

`ice: 'fail' | 'slow'`, `consent: [true, false]`, `seats: [true, false]` (a
partner without `./direct`) and `legacyRelay: true` (a relay that drops
`sig`) are the ways it falls back. The fake proves the transport's logic and
cannot prove WebRTC itself: real ICE, real NATs. `Link` gains `route`,
`sendOn`, `routeStats` and `after`, a timer that `settle()` neither waits for
nor jumps to.

## What the transport must provide

The session sends each tick's input **exactly once** and never re-sends it, so
it needs **reliable, ordered** delivery — which is what a WebSocket over TCP is.

`lossRate` and `ordered: false` therefore model a wire this component does not
have. They exist for anyone building one, and the tests that use them assert the
property that matters when the assumption is violated anyway: the divergence is
**detected** rather than silently carried.

## `expectHealthy`

Fails a run that never exercised the thing it claims to test:

- any `desync` at all;
- zero rollbacks — a run with no prediction says nothing about prediction;
- zero fingerprint comparisons — the alarm was never armed, so "no desync
  fired" is not evidence.

It throws with the reason rather than returning a boolean. A run that
deliberately has no rollback or no fingerprints says so:
`expectHealthy(match, { rollback: false })` or `{ fingerprints: false }`.

That last pair is the *"a test passes that should not"* entry in
`docs/TROUBLESHOOTING.md`, enforced instead of remembered. This repository's own
two-client test spent months asserting a tautology over a session that had never
once rewound.

## A note on clocks

`createMatch` passes the session a `now` that reads the simulated link's clock.
Without it the session measures its round trip with `performance.now()`, sees a
fraction of a millisecond because the link runs on a clock a global cannot
observe, sizes its prediction window for a LAN, and then diverges over a
simulated transatlantic link. That looked like a netcode bug for an hour and was
not one: the session had been told, by the only clock it could read, that the
wire was instant.
