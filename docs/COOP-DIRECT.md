# Co-op over a direct link

A design for a peer-to-peer transport in `@ccllc/coop`. It is a plan and not a
runbook. Once the relay has paired two players, their frames would travel
straight between the two browsers over a WebRTC data channel. The relay would
keep the lobby, the pairing and the signalling, and it would be the path a
match falls back to when no direct link can be made.

It was asked for on 2026-12-12. Burrow Brawl, an artillery game built that day
on GameBase's lockstep with rollback, was asked to have "online P2P play". It
is peer-to-peer already in the GGPO sense: each browser runs the whole
simulation and only inputs cross the wire. But every frame still passes
through the relay. A direct path would make it peer-to-peer at the network
level too, and take one hop off every input's journey.

Every claim about the code below names the file it came from, and was read
while this was written.

> **Status, 2026-12-14. Built, except the test on two networks.** Ryan took
> every recommended answer below ("proceed with your recommendations"), and
> version one is `@ccllc/coop/direct`:
>
> | Slice | State |
> |---|---|
> | P0 | `PEER_BOUND` and `SIGNAL` in `packages/coop/src/protocol.ts`; `check-protocol.mjs` holds `Relay.cs`'s list to it and requires its `sig` branch. `PROTOCOL_VERSION` stayed in `coop.ts`: COOP-RELAY's R0 has not landed, and moving it was not needed for this |
> | P1 | `sig` in both relays, partner only; three conformance scenarios (partner unchanged, never a watcher, nowhere unpaired). The rate-limit scenario was not written: no conformance scenario sends at rate for any type yet |
> | P2 | `createDirectConnect`, race, as §3. `state` also counts which path delivered the frames (`delivered`), which P4 needs |
> | P3 | `createFakePeerNetwork`, `Link.route`, `createMatch({ direct })`, sixteen scenarios in `packages/coop-testkit/tests/direct.test.mjs` |
> | P4 | the sample's `?direct=on\|off\|fail`, played in two browsing contexts on one machine. **Two networks: not yet** |
> | P5 | the coop, testkit and relay READMEs, INTEGRATION §6 and §8, TROUBLESHOOTING, FEATURES. No GameMaker feature |
>
> **One correction to §3.4**, found by scenario 3: a sender seen for the first
> time is adopted at its first *relay* frame, never a channel frame. With
> loss on the channel, adopting a channel frame made the relay copies of the
> frames before it look like duplicates, and the hole was a desync.
>
> The rest of this document is the design as written before it was built.

---

## The decisions, first

| # | Decision | Options | Recommended |
|---|---|---|---|
| **D1** | Once the direct link is up, does the relay still carry a copy of every frame? | **race**: send every frame on both paths and use whichever arrives first · **switch**: direct only, with the relay as a fallback | **race first, switch later.** Race gets all of the latency saving, makes failover a non-event and leaves watchers untouched. Switch is what was literally asked for ("the relay only for lobby, pairing and signalling"), and it saves relay bandwidth that is already small. §3.4 designs both; slice P6 turns race into switch |
| **D2** | Who decides that a match goes direct? It shows each player's IP address to the other (§3.7) | **off**: the game must opt in · **private**: on by default only in code-joined lobbies · **always** | **off in the package; private in the docs and the GameMaker template**, with a per-player setting. Both players must consent before any address leaves either machine |
| **D3** | Which STUN server is the default? | **none**: the game names its own, as it names its relay URL · **Cloudflare** (`stun.cloudflare.com`) · **Google** (`stun.l.google.com`) | **none in the package; Cloudflare in the docs and the template.** A library that contacts a third party by default makes that choice for every game that imports it |
| **D4** | Should GameBase host or mint TURN? | **none** · **managed** (for example Cloudflare, metered) · **self-hosted** coturn on a VM | **none.** The relay already is the fallback. TURN would be the same hop again, plus a secret and a bill (§3.6) |
| **D5** | Does `PROTOCOL_VERSION` go from 2 to 3? | **stay**: the change is additive · **bump** | **stay at 2.** Nothing an old relay or an old client reads changes meaning. Each ignores the new message, and the match stays on the relay (§3.8). A bump would make every game sharing a relay upgrade at once for a feature that degrades on its own |
| **D6** | Should there be an unordered, unreliable channel for inputs? | **not now** · **plan it now** | **not now.** Inputs are *not* sent redundantly today (§2), so this is a change to the session, not a channel setting. Measure first (P4), then decide |
| **D7** | Does a match outlive its relay socket while the direct link holds? | **no**: the relay socket stays the lifeline · **yes** | **no, for version one.** The seat hold, `peer-gone` and the watchers all live in the relay. Keeping a match alive behind its back needs the relay to understand it (§3.5) |

One fact changes how the request reads. The request assumed that inputs are
sent redundantly, so that an unordered or lossy channel would cost nothing. **They
are not.** `schedule()` sends each tick's input exactly once, and the session
needs reliable, ordered delivery. The journal recorded this on 2026-08-22:
"Loss and reordering are not survivable and do not need to be." The
consequences are in §2 and §3.3.

---

## 1. What is being built, and what "done" means

| Piece | What it is |
|---|---|
| **`@ccllc/coop/direct`** | a new subpath with one factory, `createDirectConnect`. It returns the function that `CoopOptions.connect` already accepts. The session is not changed |
| **the relay** | one new message type, `sig`, passed through to the partner only. Added to `Relay.cs` and to the testkit's fake in the same commit, with conformance scenarios |
| **`@ccllc/coop-testkit`** | a fake peer-connection pair on the simulated link, a `direct` option on `createMatch`, and the scenarios in §4.1 |

What a game writes:

```ts
import { createCoop } from '@ccllc/coop'
import { coopUrl } from '@ccllc/coop/determinism'
import { createDirectConnect } from '@ccllc/coop/direct'

const direct = createDirectConnect({
  iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
  consent: () => playerAllowsDirectLink,
})

const coop = createCoop({ url: coopUrl(), token, hooks, connect: direct })
// direct.state.path is 'relay' or 'direct', for a HUD or a settings screen.
```

**Done means two stages.** First, two browser tabs play the air-hockey sample
over a direct link. `chrome://webrtc-internals` shows the selected candidate
pair, and the same match forced onto the relay (`?direct=fail`) still plays to
a goal. Second, **two machines on different networks** do the same, and the
round trip they measure is lower than the relayed one. Every fallback in §4.1
is green in the testkit, and the conformance suite passes against both relays.

## 2. What exists, precisely

**The seam is already there.** `CoopSocket` has three members: `send`,
`close` and `addEventListener` for `open`, `message` and `close`
([coop.ts:215](../packages/coop/src/coop.ts)). `CoopOptions.connect` builds one
from a URL ([coop.ts:238](../packages/coop/src/coop.ts)). The session opens
every socket through it. That covers `host`, `list` and `joinByCode` through
`connect()` ([coop.ts:1702](../packages/coop/src/coop.ts)), and the fresh
socket that takes a seat back after a drop
([`reclaimSeat`, coop.ts:1771](../packages/coop/src/coop.ts)). A transport
that answers to those three members sees every socket the session will ever
use.

**The session's messages split cleanly by who they are for.**

| Goes to | Messages | Source |
|---|---|---|
| the relay | `host` `list` `join` `cancel` `resume` `spectate` `ping` `bye` | coop.ts, spectate.ts |
| the partner | `in` `fp` `pause` `resume-play` `again` `restart` | the relay's pass-through list, [Relay.cs:783](../packages/relay/Relay.cs) and [relay.ts:54](../packages/coop-testkit/src/relay.ts) |
| from the relay | `pong` `hosted` `cancelled` `lobbies` `mismatch` `gone` `start` `watchers` `resumed` `peer-dropped` `peer-resumed` `peer-gone` | [coop.ts:1355–1566](../packages/coop/src/coop.ts) |

The relay's list of partner-bound types is closed. An unknown type is
dropped, and the client's `switch` has no `default`, so an unknown type is
ignored there too. Those two facts make an additive change interoperate (§3.8).

**Inputs go out once, in order, and the session depends on both.**
`schedule()` sends ticks from `scheduled` up to the horizon, then moves
`scheduled` past them ([coop.ts:962–980](../packages/coop/src/coop.ts)). No
tick is sent twice except in the re-serve after a resume. On arrival,
`confirmed` jumps to the highest tick in the frame
([coop.ts:1507](../packages/coop/src/coop.ts)). The proof that a tick stepped
on real input is settled begins "Peer inputs arrive in order"
([coop.ts:1068](../packages/coop/src/coop.ts)). If one `in` frame is lost, the
next moves `confirmed` past the hole. The guesses for the missing ticks are
never corrected, and the fingerprint raises a desync. The testkit's link
can lose and reorder frames ([link.ts:39](../packages/coop-testkit/src/link.ts)),
and those tests assert only that the divergence is *detected*.

**The round trip is measured to the relay, not to the partner.** The relay
answers `ping` itself ([Relay.cs:814](../packages/relay/Relay.cs)), and the
session takes the one-way flight as half of that
([coop.ts:850](../packages/coop/src/coop.ts)). On a relayed path the real
one-way time to the partner is about half of A's round trip plus half of B's.
When the two players are about as far from the relay, that is roughly twice
the estimate. The prediction window widens a tick at a time on stalls
([coop.ts:1308](../packages/coop/src/coop.ts)), which covers the
difference. Over a direct path, the thing measured and the thing needed are
the same.

**Watchers see only what the relay sees.** The relay copies each forwarded
frame to the match's watchers and tags it with the seat
([Relay.cs:792–812](../packages/relay/Relay.cs)). If a frame never reaches the
relay, no watcher gets it.

**The seat hold is the relay's.** It keeps a seat for thirty seconds
([Relay.cs:98](../packages/relay/Relay.cs)). It answers a `resume` with
`resumed` to the returning player and `peer-resumed` to the one who stayed
([Relay.cs:669–674](../packages/relay/Relay.cs)). Each side then re-serves its
own inputs from a ten-second buffer, starting sixty ticks early
([coop.ts:1756](../packages/coop/src/coop.ts)).

**Nothing in the repository speaks WebRTC, and Node cannot.** No source
file mentions `RTCPeerConnection`. Node 22.23 has `WebSocket` but
`typeof RTCPeerConnection` is `undefined` (checked on this machine). So no
test in `npm test` can open a real data channel.

## 3. Design

### 3.1 It is a socket, not a change to the session

`createDirectConnect(options)` returns a `connect` function. Each call opens
the relay socket through `options.open`, which defaults to the browser's
WebSocket; the testkit passes its fake relay socket. The call returns a
`CoopSocket` that wraps two paths: the relay socket, and a data channel that
exists once negotiated. The session talks to one socket, as it always has.

- **Outgoing.** Relay-bound types go on the relay socket. Partner-bound types
  go by the rule in §3.4. Which type is which comes from one list exported
  beside `PROTOCOL_VERSION`, so the router, the fake relay and the client
  cannot disagree about it. [COOP-RELAY.md](COOP-RELAY.md) R0 already moves
  `PROTOCOL_VERSION` into `packages/coop/src/protocol.ts`. `PEER_BOUND` goes
  next to it, and `check-protocol.mjs` holds `Relay.cs`'s list to it, the way
  it holds the version.
- **Incoming.** Relay messages pass straight through. Partner frames from
  either path are delivered once, in order (§3.4). `sig` is consumed by the
  transport and never reaches the session.
- **Events.** `open` and `close` are the relay socket's. The data channel
  coming and going raises no event, because the session needs to know
  nothing about it (D7).

The alternative was to build this into `createCoop`, and it was rejected for
three reasons. The session is 1,968 lines, and its correctness argument
assumes one reliable, ordered stream; the wrapper keeps that assumption true
instead of re-arguing it. A game that never imports `./direct` bundles none of
it, since `sideEffects: false` is already set. And `connect` is the seam the
session documents for exactly this.

### 3.2 Signalling over the relay

One new message type carries the whole handshake:
`{ t: 'sig', link, kind, … }`. `link` is a random id for one negotiation.

| `kind` | Carries | Sent when |
|---|---|---|
| `hello` | `ok`: has this player consented? | on `start`, on our own `resumed`, and on the partner's `peer-resumed` |
| `offer` / `answer` | `sdp` | seat 0 offers and seat 1 answers |
| `ice` | `cand`, trickled | as candidates are gathered |
| `bye` | nothing | the transport gives up on the direct path for this match |

The sequence:

1. **Play starts on the relay at `start`, as it does today, and never waits
   for ICE.** The direct path joins whenever it opens.
2. Each side sends `hello`. A player who has not consented sends
   `ok: false`. That carries no address, and it lets the other side report
   *why* the match is relayed.
3. **Seat 0 always offers**, so the two sides can never both offer at once.
   It creates the peer connection only after **both** hellos say `ok: true`,
   because gathering candidates is what reveals addresses (§3.7). The data
   channel is pre-negotiated (`negotiated: true, id: 0`), so both sides create
   it the same way and neither waits for `ondatachannel`.
4. Seat 1 answers. Candidates trickle both ways through the relay.
5. When the channel opens, `state.path` becomes `'direct'`. If nothing opens
   within ten seconds of the hellos, the attempt counts as failed. The peer
   connection is closed and play stays on the relay.

**On the relay, `sig` is passed to the partner and to nobody else.** Watchers
never get it, because it carries addresses. A socket that is not paired
drops it. It counts against the same rate limit and size cap as any frame,
and an SDP is a few kilobytes against a 1 MiB cap. That is the whole relay
change: one type added to the pass-through list, without the watcher copy.

### 3.3 The data channel

**One channel, reliable and ordered: the browser defaults.** The session
needs exactly what TCP gave it. With D1 = race, a stall on the channel is
covered by the relay's copy. Under switch, it is the price of the direct
path, and P4 measures it.

**Why not unordered or unreliable (D6).** That is the usual choice for game
input, and it is right *when inputs are sent redundantly*, as in GGPO: each
packet carries every input the partner has not acknowledged, so losing one
costs nothing. This session sends each tick once (§2). Making the channel
lossy would turn every lost packet into a desync. Doing it properly changes
the session:

- `in` gains `ack`, the receiver's highest contiguous tick.
- The sender sends from its partner's `ack + 1` up to the horizon, capped at
  about thirty ticks.
- `confirmed` advances only over contiguous ticks, which changes the argument
  at [coop.ts:1068](../packages/coop/src/coop.ts).
- The control messages (`fp`, `pause`, `resume-play`, `again`, `restart`)
  move to a second, reliable channel.

It is the most valuable kind of change to get right and the riskiest kind to
get wrong. It needs evidence that head-of-line stalls matter on real links,
and its own design pass. It is not part of version one.

### 3.4 Framing, de-duplication, and the two modes

Each partner-bound frame gains two fields before it leaves: `k`, the sending
transport's id, and `q`, a sequence number within it. The relay forwards
them untouched; it deep-clones whatever it forwards. An old client reads
named fields only and never looks at them, and neither does a watcher
([spectate.ts:147](../packages/coop/src/spectate.ts)). A frame without `k`
comes from a client that predates this, and it is delivered as it always was.

**The receiver delivers each `(k, q)` once, in order.** If `q` is the next
expected number, the frame is delivered. A number already delivered is a
duplicate and is dropped. A number further ahead is held until the gap
fills. A new `k` (the partner reconnected) starts a new count. The session
therefore still sees one reliable, ordered stream, whichever path each frame
took.

**Race (D1, recommended first).** Every partner-bound frame goes out on both
paths, and the first copy to arrive wins. A gap can only open if the channel
drops a frame, and the channel only drops frames when it dies. Even then the
relay's copy of the same frame is already on its way. **There is no failover
moment to get wrong.** Watchers keep receiving everything, and so does the
relay's frame counter. Each client uploads about twice as much, roughly 8 KB/s
instead of 4, before packet overhead. On a relayed link, every frame still
arrives no later than it does today.

**Switch (D1, slice P6).** While the channel is open and nobody is watching,
frames go on the channel only. Each side acknowledges with `a`, the highest
contiguous `q` it has received. The ack rides on its own outgoing frames, or
goes on a 250 ms timer when play is paused. The sender keeps the frames not
yet acknowledged, which is about one round trip's worth. When the channel
closes or ICE fails, it re-sends those over the relay in order and carries on
there. The receiver's de-duplication absorbs any overlap. When a `watchers`
message reports a count above zero, the transport goes back to race for as
long as anybody watches. A watcher already has to join before play starts
(see future.md, 2026-08-22), so the only frames that matter are
the ones sent after the count arrives.

**Pings follow the path that matters.** While the channel is open, the
transport sends the session's `ping` over it. The partner's transport answers
with `pong` itself, and that ping never reaches the partner's session. `rtt`
then measures the partner round trip that the prediction window needs (§2).
While the channel is down, `ping` goes to the relay as it does today. If the
direct route is ever the slower one (scenario 4), the window is sized for it:
corrections run deeper than they need to, but the answer is never wrong. Under
switch, the relay socket also carries a ping of the transport's own every
twenty seconds, and its pong is swallowed. That keeps an idle-timing proxy
from cutting the lifeline in the middle of a match. It is the keepalive risk
[COOP-RELAY.md](COOP-RELAY.md) §8 names, met the same way.

### 3.5 Drops, the seat hold, and reconnecting

| What drops | What happens |
|---|---|
| **the data channel**, while the relay socket stays up | The match carries on over the relay. Under race nothing needs doing; under switch the unacknowledged frames are re-sent. `status` says "playing through the server". No `interrupted` event fires, because play never stopped. After three seconds the transport tries once to renegotiate, with a new `link` and a new peer connection. After a second failure it sends `bye` and stays on the relay until the match ends |
| **the relay socket**, while the channel stays up | The relay socket is the lifeline (D7). The transport closes the channel and raises `close`. The session reclaims its seat exactly as it does today ([coop.ts:1771](../packages/coop/src/coop.ts)) |
| both | the same as the relay socket |
| the partner's relay socket | The relay sends `peer-dropped`, and the transport closes its side of the channel. On `peer-resumed` it sends a new `hello` |

**A resume renegotiates from scratch.** `reclaimSeat` calls
`options.connect` again, which creates a new transport with a new `k`. That
transport says `hello` when it sees `resumed`. The partner's transport
already closed its peer connection on `peer-dropped`, and it says `hello` on
`peer-resumed`. Both re-serves (`reserveInputs`) go over the relay, because
the channel is not up yet. That is correct: it is the only path that exists
at that moment. Nothing about the seat hold, the resume token or the window
changes.

**Why the relay socket stays the lifeline (D7).** If a match kept playing
over the channel after the relay socket dropped, the relay would tell the
partner `peer-dropped`, and thirty seconds later `peer-gone`. The partner's
session would end a match that was playing perfectly. Watchers would stop
receiving frames. Fixing that means the relay has to know that a match is
alive without hearing from both sockets. That is a real change to the relay's
model, and it earns a real benefit: a relay restart or redeploy would no
longer end every match on it. That benefit is worth its own design. Version
one gives it up, and in exchange every lifecycle rule keeps the single owner
it has today.

A rematch needs nothing special. `again` and `restart` are partner-bound
frames and take whichever path is up. The peer connection lasts for the
whole match and is reused across rematches, until the match ends.

### 3.6 STUN, TURN, and the fallback

**STUN is required, and it is somebody else's server.** A browser without
STUN gathers only host candidates, which reach the same network and nothing
beyond it. Cloudflare's TURN FAQ says its STUN server at `stun.cloudflare.com`
is free with no stated cap. Google's `stun.l.google.com` is widely used and
promises nothing. Either way **the STUN operator sees every player's
address**, and the game's privacy text has to say so (§3.7).

Hosting STUN ourselves needs UDP, and an App Service accepts only HTTP and
HTTPS. That rules out the GameBase site's earlier host and the
`rustipede.azurewebsites.net` relay alike. Self-hosting means a VM, which
this repository has never run.

**No TURN (D4).** TURN exists to relay a connection that cannot go direct,
and the relay already does exactly that. Here the fallback is the path every
match uses today, and it is known to work. TURN would add a hop no shorter
than the relay's. It would need a server that mints short-lived credentials
from a secret, and it would bring a bill: Cloudflare charges $0.05 per GB past
a monthly free allowance, and a self-hosted coturn means a VM with UDP
ports. `iceServers` is the game's own option, so a game that wants TURN can
add an entry without any change to GameBase. GameBase would simply not host
or mint TURN.

**What fails, and how often.** A direct path cannot form when both players
sit behind symmetric NAT, behind carrier-grade NAT on some mobile networks,
on networks that block UDP, or with a browser or extension that disables
WebRTC. Each of those matches plays on the relay, exactly as it would today.
**How often that happens for these players is unknown**, and measuring it is
part of P4. The transport reports `direct-up`, `direct-failed` and
`direct-lost` through a `report` sink (rule 7 in
[AGENTS.md](../AGENTS.md#21-the-rules-that-decide-most-questions)), so a game
with telemetry can count.

### 3.7 Privacy

**Today the relay hides addresses.** Players and watchers never see each
other's addresses. Only the relay, as the server, sees anyone's address.

**A direct link cannot hide them.** Each player learns the other's public
address, before the connection forms, from the server-reflexive candidates in
the signalling, and afterwards as the connection's remote address. Current
browsers replace LAN addresses in host candidates with random mDNS names, so
a home network's internal addresses stay private. The public address cannot
stay private; seeing it is what "direct" means. Forcing
`iceTransportPolicy: 'relay'` would hide it, but with no TURN server the
attempt simply fails, and with one, the traffic goes through a relay again
under another name.

The concrete risk is a stranger from a public lobby learning a player's home
address. Peer-to-peer games have seen exactly that used to flood a player's
connection. So:

1. **Consent comes before signalling, not before connecting.** No candidate
   is gathered and no `offer` is made until both hellos say `ok: true`. A
   hello carries nothing else. A conformance scenario asserts this (§4.1, 7).
2. **`sig` never goes to a watcher.** The relay never logs a body; it logs
   event names, some with a lobby id, a join code, a count or an error's type
   beside them ([Relay.cs:389](../packages/relay/Relay.cs) and the other
   `Say` calls), and that stays true.
3. **Off unless the game turns it on (D2).** The recommendation is that the
   docs and the template turn it on only for code-joined lobbies (people who
   chose each other) and give each player a setting.
4. **The game says so.** The docs give one sentence a game can put in its
   privacy text: a direct connection shares your IP address with the other
   player, and with the STUN server named.

The relay sees the SDP it forwards. That tells it nothing new, because it
already sees both players' addresses as their server.

### 3.8 Old relays, old clients, and the version

| Relay | This client | Partner | Result |
|---|---|---|---|
| new | new | new, both consent | direct |
| new | new | new, one declines | relay, reason `peer-off` |
| new | new | without `./direct` | relay: the partner never says `hello`. Its session receives `sig` and ignores it ([coop.ts:1355](../packages/coop/src/coop.ts)). Reason `no-answer` after five seconds |
| old | new | new | relay: the old relay drops `sig` ([Relay.cs:783](../packages/relay/Relay.cs)), reason `no-answer` |
| any | old | any | exactly as today |

**The pairing token does not change.** A direct link changes where frames
travel, not what the game does. Two builds that differ only in importing
`./direct` play the same game. The token is for behaviour, and putting this
in it would split players for no reason.

**`PROTOCOL_VERSION` stays at 2 (D5).** Its own comment says it moves "when
the wire format changes in a way older clients cannot read"
([coop.ts:63](../packages/coop/src/coop.ts)). An old relay drops the new type,
an old client ignores it, and the extra `k` and `q` fields are invisible to
both. Nothing old misreads anything new. Bumping the version would refuse
every pair on mismatched versions, and one relay serves every game, so a
feature that falls back on its own would force a simultaneous upgrade. If
Ryan prefers the bump anyway, the only change to this design is that the
old-relay row of the table disappears.

### 3.9 The surface

Kept small, following the product standard of "simple, durable abstractions
over large option surfaces":

```ts
export interface DirectOptions {
  /** STUN (and, if a game wants one, TURN) servers. No default — D3. */
  iceServers: RTCIceServer[]
  /** Asked at every start and resume. False sends hello { ok: false }. Default: () => true. */
  consent?: () => boolean
  /** The relay socket. Default: the browser's WebSocket. The testkit passes its fake. */
  open?: (url: string) => CoopSocket
  /** The peer connection. Default: `new RTCPeerConnection`. The testkit passes its fake. */
  peerConnection?: (config: RTCConfiguration) => PeerConnectionLike
  /** Telemetry, as every module takes it. */
  report?: ReportSink
}

export interface DirectState {
  readonly path: 'relay' | 'direct'
  /** Why the path is 'relay', when it is. */
  readonly reason: 'off' | 'peer-off' | 'no-answer' | 'connecting' | 'failed' | 'lost' | null
}

export function createDirectConnect(
  options: DirectOptions,
): ((url: string) => CoopSocket) & { readonly state: DirectState }
```

`PeerConnectionLike` is the subset of `RTCPeerConnection` the transport
calls, declared by hand, so the fake and the browser both satisfy it.
Race or switch is not an option: it is D1, decided once, for everyone.

## 4. Testing

### 4.1 In the testkit

The simulated link ([link.ts](../packages/coop-testkit/src/link.ts)) runs on
one manual clock, and its own comment explains why that must stay true. So
the direct path does not get a second link. It gets **a second route on the
same link**, with its own `LinkConditions`: latency, jitter, loss and
ordering. A `createFakePeerPair(link)` implements `PeerConnectionLike` over
that route. Its knobs are `ice: 'ok' | 'fail' | 'slow'` and `drop(atMs)`.
`createMatch` gains
`direct?: { route?: LinkConditions; ice?: …; consent?: [boolean, boolean] }`.

Scenarios, each with the failure it guards against, each ending in
`expectHealthy`:

1. The channel opens. Every partner frame after that arrives first on the
   direct route (race), or crosses only the direct route (switch). The route
   counters say which.
2. ICE fails. Path `relay`, reason `failed`, the match healthy.
3. The channel dies at a seeded tick while the direct route loses 10% of
   frames. No desync, and no stall longer than one relay round trip.
4. The direct route is slower than the relay (200 ms against 30). Under race,
   the relay copies win and nothing stalls.
5. The partner has no `./direct`. Relay, reason `no-answer`.
6. The fake relay uses the old pass-through list. Relay, reason
   `no-answer`.
7. **One player declines. No `sig` other than `hello` crosses the relay at
   all.** This is the privacy rule in §3.7 as a test.
8. Seat 1's relay socket is cut while the channel is up. The seat is
   resumed, the link renegotiated, and the match stays healthy with no
   duplicated or missing tick.
9. A watcher's inbox holds both seats' streams in full, under race and under
   switch.
10. `stats.rtt` follows the direct route's round trip while the channel is
    up, and the relay's when it is not.
11. A rematch over the direct path.

The **conformance suite** gains four scenarios. They run against both relays
because the relay changes: `sig` reaches the partner unchanged, never reaches
a watcher, is dropped when unpaired, and counts against the rate limit.

The testkit proves the logic and cannot prove the stack: real ICE, real
SCTP, real NATs. A native WebRTC module in `devDependencies` would let Node
open a real channel. This design does not propose one. It would be the
repository's first native dependency, for a check the browser stage does
better.

### 4.2 In two browser tabs

`npm run sample` serves the air-hockey sample over the real relay on
localhost. The sample gains `?direct=on|off|fail`. `fail` passes
`iceServers: []` with `iceTransportPolicy: 'relay'`, which gathers nothing and
must fall back. Two tabs on one machine connect over host (mDNS) candidates.
That proves the signalling, the channel, the framing, the fallback and the
renegotiation. **It proves nothing about NAT**, and the result should say so
in those words.

What to check:

- `chrome://webrtc-internals` shows the selected pair and bytes on the
  channel.
- The sample host's relay stats: under switch, `FramesForwarded` stops
  climbing during direct play. Under race, it keeps climbing.
- The sample puts its peer connection on `window`, so `.close()` from the
  console kills the direct path mid-match. The match should not notice.

Both windows have to be visible real browser windows. A hidden browser pane
gets no animation frames, and the session's pacing then measures the pane,
not the transport.

### 4.3 On two networks

This is the proof that matters, and it needs Ryan. Two machines on different
networks, for example home broadband and a phone hotspot, play a match to a
goal against a relay reachable from both, which means a deploy. On each
machine, `webrtc-internals` should show a server-reflexive pair. `stats.rtt`
is compared with `?direct=off`. Doing it once with Firefox or Safari on one
end catches the interop failures that browser pairs are known for.

## 5. Cost

**Infrastructure: nothing new.** STUN is free (D3). There is no TURN (D4).
Under race the relay carries what it carries today. Under switch it carries
the signalling and the matches that could not go direct. A match through the
relay today is about sixty frames a second each way, of about seventy bytes:
roughly 17 KB/s in and out together, or around 60 MB per match-hour. That is
small enough that saving it is not a reason to do this. The latency is the
reason.

**Work, roughly:**

| | Lines | Days |
|---|---|---|
| relay change, in two relays, with four scenarios | ~10 each, and ~120 of scenarios | ½ |
| the transport (race) | ~400 | 2 |
| the testkit's fake pair, route and scenarios | ~200 + ~350 | 1½ |
| the sample flag, two tabs, the write-up | ~40 | 1 |
| docs | — | ½ |
| **version one** | | **about 5½** |
| switch (P6) | ~120 | 1½ |
| unreliable inputs (P7, D6) | a session change | 3, and its own design |

Not counted: Ryan's time on two networks, and a deploy of a relay that
forwards `sig`.

## 6. Order of work

| | | Done when |
|---|---|---|
| **P0** | `PEER_BOUND` beside `PROTOCOL_VERSION`, imported by the client and the fake relay. `check-protocol.mjs` compares `Relay.cs`'s list with it. If COOP-RELAY's R0 has not landed, this is its first half | Removing a type from `Relay.cs`'s list fails the gate and names both files |
| **P1** | `sig` in both relays, partner only, with the four conformance scenarios watched failing first | `test:relay` and the testkit runner green with the four new scenarios; reverting either relay's line turns its runner red |
| **P2** | `@ccllc/coop/direct`, race mode: the hellos, seat 0 offering, the trickle, the pre-negotiated channel, `k`/`q` and the delivery rule, pings over the channel, `state`, `report` | It builds, typechecks, appears in `exports`, `files` and the exports test, and a game that does not import it bundles none of it (checked on the sample's bundle) |
| **P3** | The fake pair, the second route, `createMatch({ direct })`, and the eleven scenarios | All eleven green, and scenario 3 fails when the delivery rule is replaced by deliver-everything |
| **P4** | The sample's flag; two tabs; then two networks, with Ryan | Two tabs play to a goal on each of `on`, `off` and `fail`. On two networks a server-reflexive pair is selected and `rtt` is measured against `off`. The numbers go in the journal |
| **P5** | Docs: the coop README, INTEGRATION §6 and §8, TROUBLESHOOTING ("it never goes direct"), FEATURES, the privacy sentence. **No GameMaker feature until P4 has run on two networks** | `test:features` and `test:site` green |
| **P6** | Switch (D1): acks, the unacknowledged buffer, re-sending on loss of the channel, going back to race while watched, the relay keepalive | Scenario 3 still green with the relay route counting no partner frames during direct play. Scenario 9 still green |
| **P7** | Only if P4's numbers show head-of-line stalls matter: unreliable inputs (D6), with its own design first | — |

P1 to P5 make version one. P6 and P7 are separate decisions.

## 7. Risks

- **Two paths double what can go wrong.** A desync report shows the inputs,
  not the path they came by. The transport's `report` events and
  `state.reason` are how a desync on a direct match is told apart from one on
  a relayed match. A game that mails desync reports should attach `state`.
- **Interop between browsers.** Chrome and Firefox have failed to connect
  when only mDNS candidates were offered (Mozilla bug 1507700, since
  fixed). P4 includes a non-Chrome browser for that reason.
- **A reliable channel stalls on loss.** Race covers this and switch does
  not. That is half of why race comes first.
- **A malicious partner's SDP.** It can name any address as a candidate. That
  is the standard WebRTC exposure: the browser's connectivity checks need
  the partner's credentials, and this design adds nothing to it. The
  transport handles a malformed `sig` with a `try`, and falls back.
- **Some players will block WebRTC** with a browser setting or an extension.
  They fall back to the relay, which is the right outcome. It does make the
  direct rate measured in P4 a lower bound.

## 8. Deliberately not in version one

- **No TURN, and no credential minting** (D4).
- **No match that outlives its relay socket** (D7).
- **No direct path for watchers.** They watch through the relay, as now.
- **No more than two seats.** A mesh is a different design.
- **No WebRTC on the server.** The relay forwards `sig` and never parses
  it.
- **No GameMaker feature** until P4 has run on two networks. Offering a
  generated project a transport nobody has proven across a real NAT is the
  shape this repository has been burned by before.
