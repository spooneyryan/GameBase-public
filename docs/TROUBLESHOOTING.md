# When it goes wrong

Symptoms first, because that is what you have. Every one of these has actually
happened.

## It never pairs

**Both players sit in the lobby.** The pairing tokens differ. That is the token
doing its job — one of you is on an older build. Check `token` matches exactly;
a rebuild that bumps a hash means both players must reload.

**"not connected", or the panel flashes and closes.** The WebSocket never
opened. In order of likelihood:

- The URL is root-absolute. `/ws/mp` from a page at `/MyGame/` resolves to
  `wss://host/ws/mp` — *outside* the application — and **nothing appears in the
  server log because the request never reached the server.** Use
  `coopUrl('ws/mp')` from `@ccllc/coop/determinism`, which resolves against
  `document.baseURI` and strips a leading slash rather than honouring one.
- The server does not have WebSockets enabled (on IIS this is a Windows
  feature that is off by default).
- A proxy in front is not forwarding `Upgrade` headers.

## The page is blank under a virtual directory

Assets 404 from an address one segment too shallow — `/assets/x.js` instead of
`/MyGame/assets/x.js`. The page was served at `/MyGame` **without a trailing
slash**, so the browser resolved every relative URL against the site root.
`/MyGame/` works, `/MyGame` does not.

Fix it in the app rather than in a bookmark: when the request has a path base
and an empty path, redirect to the path base plus a slash.

```csharp
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Path == "" && ctx.Request.PathBase.HasValue)
    {
        ctx.Response.Redirect($"{ctx.Request.PathBase}/{ctx.Request.QueryString}", permanent: false);
        return;
    }
    await next();
});
```

Also make the bundler emit relative asset paths (`base: './'` in Vite).

## It drops, and then

**"connection lost — reconnecting…", and it comes back.** Working as intended.
A dropped socket no longer ends the match: the relay holds the seat for thirty
seconds, the returning client takes it back, and each side re-serves the other
the inputs it missed. `on.interrupted(true, ms)` fires on both sides when it
starts and `on.interrupted(false, 0)` when play resumes — **show something for
it.** A game that silently freezes is indistinguishable from a game that broke,
and if the player has closed the tab, holding the seat bought nothing.

**"the match ended while you were away".** The seat expired, was taken, or the
peer left too. `Relay.ResumeWindow` is how long it is held; zero restores the
old behaviour, where any drop was final.

**It reconnects and then desyncs.** The dropout was longer than the resync
buffer, which holds ten seconds of this seat’s own inputs. A re-serve that
cannot cover the gap stops at the hole rather than serving from after it —
serving past a hole looks like success and desyncs a second later — so what
you should see is the seat expiring, not a divergence. If you see a divergence,
the buffer is being cleared by something: check that `resetRun` is not running
on the resume path.

## It plays, then the two games disagree

**A `desync` event fires with a tick number.** The simulation is not
deterministic, or the snapshot is incomplete. See
[DETERMINISM.md](DETERMINISM.md#finding-a-desync-you-already-have) — and if it
only happens under a bad connection, suspect the snapshot first: a field you
forgot only matters once something rewinds.

**No desync fires but the games clearly differ.** Check `stats.checked`. If it
is 0 the alarm was never armed — either `fingerprint` is not supplied, or the
relay is not forwarding `fp` frames (a hand-written relay with a message
whitelist needs `fp` in it). If it climbed and then stopped once the
connection got worse, either side is on a release before 2.0.52, where a tick
settled by a confirmed guess was never fingerprinted; under lag that is most
of them.

## It works but feels bad

**The whole game runs in slow motion, both ends.** Something is capping ticks.
Check that a frame steps *every tick that has come due*, not one — a client
drawing at 30fps owes the simulation two ticks per frame, and a client that
delivers 30 inputs a second drags its partner down with it. `stalledMs` on
the session will be high on one side.

**Your own input feels delayed.** `coop.rollback` should be `true`; if it is
`false` you have not supplied `snapshot`/`restore` and are running delay-based
lockstep, which waits out half the round trip before showing you your own move.

**The other player's avatar freezes and lurches.** Their input is being
predicted as "unchanged". Supply `predictInput` and extrapolate — see
[INTEGRATION.md](INTEGRATION.md#predictinput-optional-and-worth-it).

**The frame rate drops in co-op only.** Re-simulation costs `ahead × stepMs`
per corrected frame. Read both from `stats`. The session raises `inputDelay`
on its own when that bill gets large, but a very expensive tick may simply
need optimising.

**It was bad for the first game and fine afterwards.** The prediction window is
sized from measured round trips, and an early sample taken as the socket opens
can be wildly unrepresentative — a phone's cellular radio waking from idle
takes hundreds of milliseconds that have nothing to do with the link. This is
handled (minimum-of-recent samples, fast early sampling), but if you see it,
watch `stats.window` and `stats.rtt` over the first few seconds.

## It never goes direct

With `@ccllc/coop/direct`, `state.path` stays `relay`. Read `state.reason`:

- **`off`** or **`peer-off`**: a player's `consent` said no. Working as meant.
- **`no-answer`**: the partner's build has no `./direct`, or the relay is
  older than 2.0.56 and drops `sig`. Redeploy the host with a current
  `CCLLC.Coop.Relay`.
- **`failed`**: the two browsers found no path to each other within ten
  seconds. Both behind symmetric or carrier-grade NAT, UDP blocked on the
  network, WebRTC switched off by a setting or an extension, or no STUN
  server in `iceServers` (then only players on the same network can meet).
  `chrome://webrtc-internals` on either machine shows the candidates
  gathered and the pairs tried. The match plays on the relay, which is the
  right outcome; adding a TURN server to `iceServers` is the only way to do
  better, and it is the game's to host.
- **`lost`**: it was direct and the channel went twice. Something between the
  players is dropping the path; the relay carries on.

## Tests

**Two clients disagree with a single machine holding both inputs.** Did you
drain the link before comparing? A rollback client's newest ticks are
provisional by design and are *supposed* to differ mid-flight. Pump both
sessions without advancing the clock until the outstanding inputs land, then
compare.

**A test passes that should not.** Check the alarm was armed
(`stats.checked > 0`) and that rollback actually ran
(`stats.rollbacks > 0`). A "no desync" assertion over a session that never
predicted anything proves nothing.

## Deployment (IIS)

**`HTTP Error 500.35 — ASP.NET Core does not support multiple apps in the same
app pool.`** In-process hosting allows one app per pool. Adding a second game
to an existing pool takes **both** down. Give each its own pool.

**502.5.** Usually the .NET Hosting Bundle is missing, or was installed before
IIS and needs a repair so the module registers. Turn on stdout logging and read
the reason; check in a `web.config` with `stdoutLogEnabled="true"`, or the SDK
regenerates it with logging off on every publish.

**The site serves the game but nothing works.** IIS is pointed at the built
client folder rather than at the publish output, so there is no application
running — just files. Hitting an API route returns an IIS error page instead of
JSON.
