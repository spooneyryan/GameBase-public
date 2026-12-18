# Adding co-op to an existing game

Read [AGENTS.md](../AGENTS.md) first for the order of work and the rule that
decides most questions. This is the detail.

Examples are TypeScript with a canvas game in mind, because that is what the
client half is. The relay is C#; if your server is something else, see
[the server](#6-the-server).

---

## 1. Find the simulation

Most hobby games have no separation between "what happens" and "what it looks
like" — a `update(dt)` that moves enemies, spawns particles, plays a sound and
draws, all in one pass, driven by `requestAnimationFrame` deltas.

You are looking to end up with one function:

```ts
function step(state: State, inputs: Inputs): void
```

with these properties:

- It takes **no time argument.** A tick is a fixed slice — 1/60s is the usual
  choice — and the number is a constant inside the simulation. Variable `dt` is
  the single most common reason two machines disagree, because the two machines
  will never see the same deltas.
- It reads **nothing** outside `state`, `inputs` and immutable level data. No
  clock, no DOM, no canvas size, no `window`, no globals that a menu can change.
- It writes **nothing** outside `state`. No drawing, no audio, no DOM.
- Everything that decides an outcome lives in `state`, and `state` is plain
  data you could serialize.

Practical way in, for a game shaped as one big `update(dt)`:

1. Split `update` into `step()` (movement, collision, damage, spawns, scoring)
   and `draw()` (everything else). Move particles, sounds and screen shake to
   the draw side, driven by reading state — "this enemy is dead this tick" —
   rather than by being spawned inside the simulation.
2. Replace the rAF delta with an accumulator:

```ts
const DT = 1 / 60
let acc = 0
let last = performance.now()

function frame(now: number): void {
  acc += Math.min(0.25, (now - last) / 1000)  // cap so a tab switch is not a sprint
  last = now
  while (acc >= DT) {
    step(state, currentInputs())
    acc -= DT
  }
  draw(state)
  requestAnimationFrame(frame)
}
```

3. Move every mutable thing the game reads during a tick into `state`.

That accumulator loop is what the session replaces later. Getting it right
first is worth it: it makes the game frame-rate independent on its own, which
is a fix worth having even if the co-op never ships.

---

## 2. The input

`TInput` is whatever one player does in one tick. It is sent every tick, so it
should be small, and it must be **exactly comparable** — the session decides
whether a prediction was right with `===`.

Rules:

- **Quantize before the simulation sees it.** Not after. If the raw input is a
  pointer position, round it to a fixed grid and let the simulation consume the
  rounded value, so the value that was played is exactly the value that goes on
  the wire.
- **A number or a string.** Objects work but are compared by reference, so
  every tick counts as a misprediction and rollback re-simulates constantly.
  Pack a struct into an integer.
- **Buttons are bits.** `up | (down << 1) | (fire << 2)` and so on.

```ts
import { packBits, bitAt, quantize, dequantize } from '@ccllc/coop/determinism'

// A side-scroller: 8-way stick + two buttons, one integer.
export type Input = number

const LEFT = 0, RIGHT = 1, UP = 2, DOWN = 3, FIRE = 4, JUMP = 5

const packInput = (l: boolean, r: boolean, u: boolean, d: boolean, fire: boolean, jump: boolean): Input =>
  packBits([l, r, u, d, fire, jump])

const held = (v: Input, bit: number) => bitAt(v, bit)
```

An analog aim is the other common shape, and `quantize` is not optional there:

```ts
const aim = quantize(stickX, -1, 1, 12)       // 12 bits, on the wire
const world = dequantize(aim, -1, 1, 12)      // the same number on both machines
```

**Quantize at the edge, before the value enters the simulation.** Sending the
raw float and letting each side round it somewhere downstream is a divergence
over a number the players would call identical — and one that only shows up
once something rewinds.

---

## 3. Two players

The simulation needs a second player, and this is a game design change, not a
networking one. Decide and implement:

- **Where the second player is.** An array `players[]` rather than a single
  `player`, with `step()` taking one input per seat.
- **Whose bullets are whose**, if that matters for scoring.
- **What the second player does to difficulty.** Two players clear a wave twice
  as fast; a game tuned for one is trivial for two. GateRunner solves this with
  a damage penalty in co-op. Ask the human what they want rather than guessing.
- **What happens when one dies.** Wait for both? Respawn? Ends the run?

`step()` then takes an array indexed by **seat**, where seat 0 is the host:

```ts
export function step(s: State, inputs: Input[]): void {
  for (let i = 0; i < s.players.length; i++) {
    applyInput(s.players[i]!, inputs[i]!)
  }
  // ...the rest of the tick
}
```

Seat order must be identical on both machines. The session guarantees the array
is seat-indexed on both sides; do not re-order it "so mine is first".

---

## 4. The session

Now the easy part.

```ts
import { createCoop, type CoopSession } from '@ccllc/coop'

let sim: State = createSim(0)
let seat = 0
let coop: CoopSession

// Resolved against the page, NEVER written as a root-absolute "/ws/mp" —
// see the virtual-directory trap in TROUBLESHOOTING.md. coopUrl is that
// resolution, and it strips a leading slash rather than honouring one,
// because honouring it is the bug.
import { coopUrl } from '@ccllc/coop/determinism'

coop = createCoop<Input>({
  url: coopUrl('ws/mp'),

  // PAIRING TOKEN. Two clients play together only if these match exactly, so
  // it must carry everything that defines behaviour. Bump it whenever the
  // simulation changes, or an old cached page will pair with a new build and
  // the two will quietly disagree. A build hash is ideal; a hand-bumped
  // string is fine if you actually bump it.
  token: 'my-shooter-v1',

  tps: 60,

  hooks: {
    // This player's input for `tick`. Reading a live gamepad? Ignore the
    // argument. Replaying a recording? Use it — scheduling sometimes commits
    // several ticks at once and a hook that cannot tell which tick it is
    // answering for cannot be exact.
    localInput: () => packInput(...readControls()),

    // Build a fresh run. Both machines call this with the SAME seed and the
    // same payload, and must produce identical state.
    start: ({ payload, seed, seat: mySeat }) => {
      seat = mySeat
      sim = createSim(seed, payload as LevelData)
    },

    // Advance exactly one tick. inputs[0] is the host's, inputs[1] the
    // joiner's, on both machines.
    step: (inputs) => step(sim, inputs),

    // A finished run is not stepped, and pausing it stays private rather
    // than travelling to the peer.
    isFinished: () => sim.over,
  },

  on: {
    status: (text, kind) => showLobbyMessage(text, kind),
    lobbies: (list) => showLobbyList(list.filter((l) => l.joinable)),  // see §7
    started: () => hideLobby(),
    ended: (reason) => showLobbyMessage(reason === 'peer-gone' ? 'the other player left' : 'not connected'),
    paused: (p) => { paused = p },
    desync: (tick, detail) => showLobbyMessage(`desync at tick ${tick} (${detail})`),
  },
})
```

Then hand the frame loop over. **Replace your accumulator with `pump`** — the
session owns the clock now, because it also advances ticks from a background
heartbeat your loop never sees:

```ts
function frame(now: number): void {
  if (coop.running) {
    acc = 0          // do not let the solo accumulator bank co-op seconds
    coop.pump(now)   // steps whatever ticks are due, including re-simulation
  } else {
    while (acc >= DT) { step(sim, [localInput()]); acc -= DT }
  }
  draw(sim)
  requestAnimationFrame(frame)
}
```

If your renderer interpolates between ticks — remembering last tick's poses
and drawing `alpha` of the way toward this one, so a 60 Hz simulation moves
at a 120 Hz display's own rate — read **`coop.alpha`** right after `pump`: the
fraction of the next tick the session's clock has accumulated, saturating at
1 while the session is stalled waiting on input (hold the newest pose, never
extrapolate past it) and 0 when no run is live. It is the same number your
solo accumulator gives you as `acc / DT`. Capture poses inside the `step`
hook; rollback re-runs that hook for corrected ticks, which is exactly what
leaves the pose buffer holding the corrected poses.

Starting a match:

```ts
hostButton.onclick = () => coop.host({
  name: playerName,          // shown in the other player's lobby list
  levelName: level.title,    // also shown; a label, nothing more
  payload: level,            // anything JSON — the joiner receives it in start()
  seed: (Math.random() * 2 ** 31) | 0,   // fine HERE: it is minted once, outside the sim
})

joinButton.onclick = () => coop.list()   // answers via on.lobbies
// then, from your list UI:  coop.join(lobby.id)
```

`coop.rematch()` plays again with a fresh seed — wire it to whatever "play
again" control you have, and to the restart key, so restarting mid-session
means "again, together" rather than walking out on somebody.
`coop.leave()` ends the session, and says goodbye to the relay as it goes,
so the other player is told the match is over at once rather than waiting out
the relay's thirty seconds for a reconnect. `coop.setPaused(true)` travels to
the peer.

At this point you have working co-op — delay-based lockstep. It is correct, but
a tick advances only when both players' inputs are in hand, so at 150ms
one-way the world runs at about 30% of real time. That is what the next step
fixes.

---

## 5. Rollback

Three more hooks. With them, local input applies on the next tick, the peer's
is predicted, and when the truth disagrees the session winds the simulation
back and replays. Measured at 60fps over ten seconds:

| one-way latency | with rollback | without |
|---|---|---|
| 33ms | 100% of real time | 100% |
| 100ms | 100% | 43% |
| 150ms | 100% | 30% |
| 334ms | 100% | 14% |

```ts
  snapshot: (reuse) => takeSnapshot(sim, reuse as Snap | undefined),
  restore: (snap) => restoreSnapshot(sim, snap as Snap),
  fingerprint: () => fingerprint(sim),
```

### snapshot / restore

Save and reload the **entire** simulation state. Anything you miss is a
divergence that appears only under packet loss and only sometimes.

```ts
export function takeSnapshot(s: State, into?: Snap): Snap {
  const snap = into ?? emptySnap()
  snap.tick = s.tick
  snap.rngState = s.rngState        // ← the one people forget
  snap.score = s.score
  // ...every field, including flags like `over`, `wonAt`, cooldowns
  return snap
}
```

Three things that bite:

- **The RNG state is state.** Restore it or the replayed run rolls different
  numbers.
- **Pooled entities need their high-water mark restored, and the tail
  deactivated.** If the abandoned future spawned enemy #40 and you restore only
  the first 30, slot 40 is still marked alive and the replayed run inherits an
  enemy nobody spawned.
- **Reuse the buffer.** The session hands back a snapshot it has finished with;
  refill it. Ignoring `reuse` is correct but allocates one snapshot per tick.

It must be **cheap**, because it happens every tick. Copy fields; do not
`structuredClone` or `JSON.parse(JSON.stringify(...))`. Air Hockey's is 20
lines and ~0.05µs; GateRunner's scans pools to their high-water marks and is
~7µs against a ~110µs tick.

### fingerprint

Any cheap number that changes when the state changes. It is exchanged with the
peer for settled ticks, so a divergence announces itself in half a second
instead of when somebody notices the games differ.

```ts
import { FINGERPRINT_SEED, mixInt, mixFloat } from '@ccllc/coop/determinism'

export function fingerprint(s: State): number {
  let h = FINGERPRINT_SEED
  h = mixInt(h, s.tick)
  h = mixInt(h, s.rngState)
  h = mixInt(h, s.score)
  for (const p of s.players) { h = mixFloat(h, p.x); h = mixFloat(h, p.y) }
  return h >>> 0
}
```

The fold is allocation-free on purpose: a game with thousands of pooled
entities runs this every settled tick. For a handful of values,
`fingerprintOf([s.tick, s.rngState, s.score])` says the same thing in one line.

`mixFloat` rounds before mixing, and that is doing real work — **you are
comparing across a JSON round-trip**, so two machines that genuinely agree can
still hold values differing in the last bit. An alarm that fires on healthy
games gets switched off, and then it is not there for the real one.

### predictInput (optional, and worth it)

The default guess is "they are still doing what they were doing", which is
right for buttons and wrong for anything continuous. If your input is a
position or an axis, extrapolate:

```ts
  predictInput: (recent, ahead) => {
    const n = recent.length
    if (n < 3) return recent[n - 1] ?? 0
    const v = (recent[n - 1]! - recent[n - 3]!) / 2      // 3 samples: 2 is mostly quantizer noise
    return quantize(recent[n - 1]! + v * Math.min(ahead, 6))  // cap: past ~6 ticks a line is a projectile
  },
```

This never affects correctness — every guess is checked and re-simulated if
wrong. What it buys is the other player's avatar gliding instead of freezing
and lurching. Measured at 150ms: 7.3% of the screen out with repeat-last, 1.3%
with extrapolation.

### Sounds and effects wait for `settled`

Under rollback a tick can be stepped more than once — on a guess, then again
when the truth disagrees — and a sound fired from `step` fires on every run of
it: a crash heard twice, or heard when the correction says it never happened.
Keep what `step` produces by tick, let a rewind take back what it undoes, and
play only up to `session.settled`, the last tick that will never be simulated
again. It is exact whenever it is read, between pumps too.
`createSettledEvents`, on `@ccllc/coop`'s main entry point, is that ledger:

```ts
import { createSettledEvents } from '@ccllc/coop'

const heard = createSettledEvents<GameEvent>({ tps: TPS })

  start: (ctx) => {
    sim = newMatch(ctx)
    heard.clear()
  },
  step: (inputs) => {
    stepSim(sim, inputs)
    heard.file(sim.tick - 1, sim.drainEvents())      // the tick just stepped
  },
  restore: (snap) => {
    restoreSnapshot(sim, snap as Snap)
    heard.undo(sim.tick)                             // about to be simulated again
  },

// each frame, after session.pump(now):
heard.drain(session.settled, (events) => events.forEach(play), now)
```

File under the tick just stepped and undo from the restored state's tick:
the two must count the same way. A tick filed again replaces what it had,
with nothing when the truth reported nothing. What a match reports before its
first tick goes under -1, and plays on the first frame.

The wait is a round trip, which on most links is a few frames nobody hears.
A tab back from the background is the exception: its match went on a second
at a time while it was away, and it comes back to all of it settled at once.
Given the frame's `now`, `drain` notices the gap (250 ms by default) and
plays the last half second, dropping the rest, so read facts (scores, whose
turn, who won) from the state and never from events. Burrow Brawl and Carnage
each copied the snippet this used to be and added that rule, and the racer
construction set wrote its own; `tests/coop-settled.test.mjs` holds the
ledger to what one machine with both inputs hears, over a laggy link, and
`tests/racing-coop.test.mjs` holds `settled` itself with one tab hidden.

---

## 6. The server

The relay pairs two clients and forwards opaque frames. It holds no game state
and never looks inside a frame, which is why one relay serves any game.

```csharp
using CCLLC.Coop;

var app = builder.Build();
app.UseWebSockets();

app.Map("/ws/mp", async ctx =>
{
    if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
    using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
    await Relay.Run(socket);
});
```

That is the entire server-side integration. Several games can share one
endpoint; the pairing token keeps their players from being matched.

**Not on .NET?** The protocol is small JSON over one WebSocket and a relay is
a few hundred lines: lobby registry, pair two sockets, forward the frames
meant for the partner verbatim and drop any type it does not know. Read
`packages/relay/Relay.cs` and port it. Keep the message names identical, and
add nothing that inspects a frame.

**A direct link between the players** is optional, and the relay is still
needed for it: `@ccllc/coop/direct` negotiates a WebRTC data channel through
the relay's `sig` message and races every frame over both paths. A relay
from before 2.0.56 drops `sig`, and matches simply stay on the relay. It
shows each player's address to the other, so read the privacy notes in
[the coop README](../packages/coop/README.md#ccllccoopdirect) before turning
it on. Hosting needs nothing new: STUN is somebody else's server and there
is no TURN.

---

## 7. The lobby

Minimum viable UI, and it is genuinely this small:

- **Host** → `coop.host({...})`, then show whatever `on.status` reports
  ("waiting for a player…"). `coop.hostedLobbyId` names the lobby you opened,
  and goes back to null if the player joins somebody else's instead: the
  relay takes a lobby down when its host starts a game elsewhere.
- **Join** → `coop.list()`, render `on.lobbies` as buttons, each calling
  `coop.join(id)` — **filtering on `joinable` first.** One relay serves every
  game built on this. It answers a list with only the lobbies under your own
  pairing token, and `joinable` is the session comparing each lobby's token
  against yours again, for a relay from before that: there the list holds
  other games' lobbies and older builds of yours, and skipping the filter
  gives the player a row of buttons of which an unknown number are duds,
  discoverable only by clicking.
- **Play with someone you know** → `coop.host({ …, private: true })`. The lobby
  stays out of the public list and `coop.hostedCode` is a four-letter code to
  read out; the other player types it into `coop.joinByCode(code)`. The
  alphabet has no vowels and no O/0 or I/1, so a code is never a word in front
  of anybody and never one of the pairs people mistype. Case does not matter.
- **Cancel a lobby** → `coop.cancel()`, which takes it down and keeps the
  socket. `coop.leave()` still ends the whole session and closes its socket,
  and the next lobby after it opens a new one.
- **Play again**, shown when the run ends → `coop.rematch()`.
- A line for `on.status` and `on.desync`.

Two details that matter more than they look:

- **`on.ended('peer-gone')` must be visible.** A game that silently stops is
  indistinguishable from a game that broke.
- If the game has a restart key, route it to `rematch()` while a session is
  running. Restarting out from under someone standing next to you is a
  surprising thing for a keystroke to do.

---

## 8. Verify

Do this before believing any of it. You need neither two machines nor a
network: **`@ccllc/coop-testkit`** runs two complete clients over a simulated
link, in-process, on a clock the test advances — so twenty seconds of play
costs about a millisecond, and the same seed gives the same link every run.

```bash
npm install --save-dev @ccllc/coop-testkit
```

This used to be forty-five lines of fake relay printed here under the words
"copy this harness", which meant every game maintained its own second
implementation of the pairing protocol with nothing checking it. The one in the
package is held to a conformance suite that **the real C# relay is held to as
well**, so the two cannot quietly drift apart.

```ts
import { createMatch, expectHealthy } from '@ccllc/coop-testkit'

it('two clients over a laggy link compute the same game', () => {
  const sims = [createSim(0), createSim(0)]
  const settled = [new Map<number, number>(), new Map<number, number>()]

  const match = createMatch<Input>({
    seed: 4242,
    link: { latencyMs: 120, jitterMs: 30 },   // also lossRate, ordered, up/down
    hooks: (seat) => ({
      localInput: (t) => inputFor(seat, t),   // deterministic, and NOT constant
      start: (ctx) => { sims[seat] = createSim(ctx.seed) },
      step: (ins) => {
        step(sims[seat], ins)
        settled[seat].set(sims[seat].tick - 1, fingerprint(sims[seat]))
      },
      isFinished: () => false,
      snapshot: (reuse) => takeSnapshot(sims[seat], reuse as Snap),
      restore: (s) => restoreSnapshot(sims[seat], s as Snap),
      fingerprint: () => fingerprint(sims[seat]),
    }),
  })

  match.advance(20_000)      // twenty seconds of game time
  match.drain()              // let the wire catch up — see below

  expectHealthy(match)       // no desync, AND rollback and the alarm both ran
  for (const [tick, value] of settled[0]) {
    if (settled[1].has(tick)) expect(settled[1].get(tick)).toBe(value)
  }
})
```

**The drain is not optional, and this trips everyone.** A rollback client’s
newest ticks are *provisional*: they were simulated against a guess, so
mid-flight they are SUPPOSED to differ from what one machine would compute.
Correctness is a claim about where a client lands once the truth arrives.
Compare without draining and correct netcode looks broken. `drain()` pumps both
sessions **without moving the game clock**, which is what makes it a drain
rather than more play.

**`expectHealthy` is the other half.** An empty desync list proves nothing about
a session that never predicted anything, so it also fails a run where
`rollbacks` or `checked` is zero — the "a test passes that should not" entry in
[TROUBLESHOOTING](TROUBLESHOOTING.md#tests), enforced rather than remembered.

**Record state per tick, not at the end.** Each session is at whatever tick its
own pump reached, so comparing final state measures which one pumped last. The
map above is keyed by tick; a rollback overwrites an entry with its correction,
which is what leaves the settled value behind.

Worth adding, in rough order of value:

1. **Determinism** — same seed, same inputs, twice, same fingerprint.
2. **Snapshot exactness** — play to tick N, snapshot, play to M, restore,
   replay: the same fingerprint as never having rewound.
3. **The match above, over several links.** A second link condition is one
   line, so there is no reason to test only one.
4. **A deliberately broken seat** — change one constant on one side and watch
   the suite go red. A desync test nobody has seen fail proves nothing.
5. **Real time at 30fps** — pump at 30fps for 300 frames and assert the tick
   count is near 600. A client drawing at 30fps still owes 60 ticks a second.

**What the transport has to provide.** The session sends each tick’s input
exactly once, re-sending only when a dropped seat is taken back, so it
requires **reliable, ordered** delivery — which is exactly what a WebSocket
over TCP is. The testkit’s `lossRate` and `ordered: false` therefore model a
wire this component does not have. They are there for anyone building one,
and what they demonstrate is that a violation surfaces as a `desync` rather
than as two people quietly playing different games.
Then play it in two browser windows against the real relay before calling it
done.

---

**A game that uses `./direct`** passes `direct: {}` to `createMatch`: the
direct path becomes a second route on the same simulated link, with its own
latency and loss, and a fake peer connection stands in for the browser's.
`direct: { ice: 'fail' }`, `consent: [true, false]` and `peers.drop()` are
how to see it fall back. `match.direct` holds each seat's `state`.

## What healthy looks like

`coop.stats` is cheap to read every frame; put it on screen while developing:

| field | healthy |
|---|---|
| `rtt` | your actual ping; doubling mid-game means the network, not you |
| `ahead` | roughly the one-way latency in ticks; 0 on a LAN |
| `rollbacks` | 0 on a LAN, hundreds over a real link — both are fine |
| `resimulated` | `rollbacks` × `ahead`, give or take |
| `checked` | climbing, about twice a second, under lag as on a LAN. **If it is 0, the desync alarm is not armed** |
| `stepMs` | your tick cost; multiply by `ahead` for what a correction costs |
| `inputDelay` | 2 normally; rises on its own if your tick is expensive |
| `stalledMs` | ~0. Persistently high means the peer is not delivering. It is `coop.stalledMs`, beside `stats` rather than in it |

`coop.lagMs = 150` from a console delays outgoing frames, which is the only way
to meet your own netcode on one desk. On localhost the wire beats a tick and
the rewind path never runs, so a bug in it waits for somebody on a train.
