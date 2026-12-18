# CCLLC.Coop.Relay

The server half of `@ccllc/coop`: a lobby and a relay for deterministic
two-player lockstep. It holds no game state and steps no simulation — it pairs
two clients and forwards their opaque input frames, which is why one relay
serves any game built on the client half.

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

```csharp
using CCLLC.Coop;

app.UseWebSockets();

app.Map("/ws/mp", async ctx =>
{
    if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
    using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
    await Relay.Run(socket);
});
```

That is the whole integration. Games are kept apart by the pairing token their
clients send, so several games can share one relay endpoint and their players
will never be matched to each other.

## Running it for real

Four seams, all optional, none of which existed before protocol 2 — the relay
had no logging of any kind, no counters, no lobby expiry and no rate limit, so
the only way to answer "is anyone playing?" was to attach a debugger.

```csharp
// Where it says what it is doing. A delegate rather than an ILogger, so this
// package carries no dependency beyond the framework reference; this line is
// the bridge, and it is the whole cost.
Relay.Log = (evt, data) => logger.LogInformation("relay {Event} {Data}", evt, data);

// Counters: open sockets, listed lobbies, active pairs, and totals since the
// process started.
app.MapGet("/health/relay", () => Relay.Stats());

Relay.LobbyLifetime = TimeSpan.FromMinutes(20);   // abandoned lobbies expire
Relay.MaxMessagesPerSecond = 400;                 // ~60fps of frames, plus headroom
```

There is deliberately no background timer. Expired lobbies are reaped on the
next `host`, `list` or `join`, which is often enough on a busy relay and
harmless on an idle one — a timer inside a library is a thing the host cannot
see, cannot stop and did not ask for.

Zero turns either limit off: a `LobbyLifetime` of `TimeSpan.Zero` never
expires a lobby, and `MaxMessagesPerSecond = 0` does not limit. A socket that
goes over the rate is disconnected, not throttled, and so is one that sends a
single message larger than 1 MiB. That cap is not a setting; it is as large
as it is because `host` carries a whole level. Both are counted in
`MessagesRejected`.

`Relay.Stats()` returns a `RelayStats`. `OpenSockets`, `ListedLobbies` (every
open lobby, private ones included), `ActivePairs` and `Watchers` are as they
stand; `TotalConnections`, `TotalMatches`, `FramesForwarded` and
`MessagesRejected` count from the start of the process.

`Relay.Log` is called with an event name and, for some, one string of detail —
a lobby id, a count, an exception's type name. The events are `socket-open`,
`socket-closed`, `socket-error`, `send-failed`, `lobby-opened`,
`lobby-cancelled`, `lobbies-reaped`, `match-started`, `watcher-joined`,
`seat-vacant`, `seat-resumed`, `seat-expired`, `player-left`,
`oversized-message` and `rate-limited`. A log sink that throws is ignored rather than allowed to take
the relay down.

## A dropped player can come back

```csharp
Relay.ResumeWindow = TimeSpan.FromSeconds(30);    // the default
```

`ResumeWindow` is how long a dropped player has to come back before the match
is over. When a paired socket closes, the relay holds that seat instead of
ending the match: the player still connected is sent `peer-dropped` with the
window in milliseconds, and a client that reconnects inside it and sends
`resume` with the token its `start` carried, under the same pairing token, is
paired again. It is answered `resumed` with a fresh token — each one is good
once — and its partner is sent `peer-resumed`. If nobody comes back, the
partner is sent `peer-gone` when the window closes.

A seat is held for the partner. If the partner's socket closes during the wait
as well, the seat is given up with it: nobody is left to play with, and a
`resume` for it is answered `gone`.

The partner is still in that game while they wait. They are not paired, since
the pair came apart with the socket, but `host`, `join`, `spectate` and
`resume` from their socket are answered `gone` exactly as a paired socket's
are, until the seat is taken back or the relay has sent `peer-gone` for it. A
second game entered during the wait would be taken away again by the
returning player's `resume`, and whoever was on the other end of it would
never be told. A player who would rather not wait says `bye` or closes the
socket; `@ccllc/coop` does both when a game calls `leave`.

A player who leaves on purpose is not held for. `@ccllc/coop` sends `bye`
before it closes the socket when a game calls `leave` or `dispose`, and the
relay ends the pairing as that arrives: the partner is sent `peer-gone` at
once, nothing is held, and a `resume` with the leaver's token is answered
`gone`. Without it a closed socket was all the relay saw, which is what a
tunnel looks like too, so the player left behind watched "waiting for them"
for the whole window of a match that was already over. A `bye` from a
partner waiting on a held seat gives that seat up, as their closing does.

`TimeSpan.Zero` restores the old behaviour, where any drop is final and the
partner is sent `peer-gone` at once. The relay holds no game state while it
waits: a token and two socket handles, one of which is already dead. The wait
itself is a delay that belongs to that one seat, not a sweeper, so the rule
above about background timers stands. A token is 128 bits from the
cryptographic generator, because it is the right to take over a seat.

`@ccllc/coop` does the reconnecting. A game sends none of this itself; it is
told through the session's `interrupted` callback when the interruption
starts and when it ends.

## Watching a match

`spectate`, with a match's id and the game's pairing token, joins a match in
progress as a watcher. The id is the one its lobby was hosted under. The
watcher is sent `start` with `you: -1`, and from then on a copy of every frame
the two players exchange, each tagged with the `seat` it came from. A player
who drops and comes back keeps the seat they left, so a watcher goes on
receiving both streams across a resume, tagged as before. The players are
sent `watchers` with the count whenever one arrives or leaves, which the
client shows as `session.watchers`; a player returning from a drop is not
sent it on return, and hears at the next change. A watcher on another game's
token is answered `mismatch`, and one asking for a match that is not there,
`gone`. A watcher is sent `peer-gone` when the match ends: when a player
says `bye`, when a player's socket closes and no seat is held for it, or when
a held seat's window closes with nobody back in it. The match is then gone from the relay, and the same
socket can `spectate` another.

Until then a watcher is in that match and nowhere else. `host`, `join` and
`resume` from its socket are answered `gone`, as a second `spectate` is: a
watcher that was let into a game would be sent two matches down one
connection. The client half is `@ccllc/coop/spectate`, which opens a socket
of its own and sends nothing on it but `spectate`.

## Private lobbies, and a list that is scoped

`host` with `private: true` keeps the lobby out of the public list and mints a
four-letter join code. The client exposes it as `hostedCode`; the other player
passes it to `joinByCode`. The alphabet has no vowels and no O/0 or I/1, so a
code is never a word in front of anybody, and never one of the pairs people
mistype when reading it out.

`list` now carries the caller’s pairing token and is answered only with
matching lobbies. It used to return every lobby on the box, so a shared relay
shipped one game’s room names to another game’s players — and a caller that
sends no token now gets nothing rather than everything, because the permissive
reading of a missing field is exactly how the old behaviour comes back.

`cancel` takes a lobby down without closing the socket. There was no way to do
that: a host who changed their mind had to disconnect, throwing away the
connection and every round-trip measurement taken on it, so the next lobby
started blind.

## Every message

A game never writes these — `@ccllc/coop` does — but they are the relay's
whole surface. Each is a JSON object with its type in `t`.

| A client sends | The relay answers |
|---|---|
| `host` with `v`, `mp`, `name`, `levelName`, `level`, `seed` and optionally `private` | `hosted` with the lobby's `id` and its `code`, null for a public one; `gone` if this socket is already in a game |
| `list` with `mp` | `lobbies`: the public lobbies under that token, each an `id`, `name`, `levelName` and `mp` |
| `cancel` | `cancelled`, whether or not there was a lobby |
| `join` with `v`, `mp`, and an `id` or a `code` | `start` to both players, with the host's `level` and `seed`, `you` (0 for the host, 1 for the joiner) and a `resume` token; `gone` if there is no such lobby, if the lobby is this socket's own, or if this socket is already in a game; `mismatch` under another pairing token |
| `spectate` with `v`, `mp` and `id` | `start` with `you: -1`; `gone` if there is no such match or this socket is already in a game; `mismatch` under another pairing token |
| `resume` with `v`, `mp`, `token` and `since` | `resumed` with a fresh `resume` token, and `peer-resumed` with that `since` to the partner; `gone` if the seat is not there to take or this socket is already in a game |
| `bye` | nothing to the sender, which is leaving on purpose: everything its closing would do, done at once and with no seat held. The partner is sent `peer-gone`, and so is everyone watching; a seat held for this socket is given up; its lobby comes down |
| `in`, `pause`, `resume-play`, `again`, `restart`, `fp` | nothing: forwarded to the partner without being read, and to each watcher with `seat` added |
| `ping` with `at` | `pong` with the same `at` |
| `sig` | nothing: passed to the partner unread, and to **nobody else**. It carries a direct link's signalling (docs/COOP-DIRECT.md), which includes the players' addresses, so it is never copied to watchers and goes nowhere from an unpaired socket |

`Relay.ProtocolVersion` is 2. `host`, `join`, `spectate` and `resume` carry
it as `v`, and one that differs, or is missing, is answered `mismatch` instead
of being served. `bye` arrived in 2.0.52 without a new protocol version,
because nothing on either side misreads it: a relay from before it drops it
unread and holds the seat as it always did, and a client from before it
never sends one, so its closing is the drop it always was. `sig` arrived in
2.0.56 the same way: an older relay drops it, and the client then stays on
the relay. A socket is in a game while it is paired, while a seat is
being held for its partner, and while it is watching a match. Anything not
in this table is dropped without an answer, and so is a message that is not
JSON: the forwarding list is closed. A second `host` on one socket replaces its first lobby, a lobby
leaves the list the moment it pairs, and a lobby's `name` is cut to 24
characters.

A socket has a lobby or a game, never both. One that enters a game with a
lobby of its own still open, by a `join` that pairs it, a `resume` that
seats it or a `spectate` that starts it watching, has that lobby taken down
in the same step, as a second `host` would have replaced it. Nothing is
sent for it beyond the `start` or `resumed` the socket was already owed,
and a request that is refused leaves the lobby where it was.

Ships on the same version as `@ccllc/coop`; a relay and a client that do not
share a version are not a supported pair.
