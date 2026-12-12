# A co-op relay for the npm world

The plan for `@ccllc/coop-relay` — the second production relay, in JavaScript,
so a game can host two-player co-op without bringing an ASP.NET application
along. Ryan asked for it on 2026-08-27 and again on 2026-09-10: *a non-.NET way
to have a netplay server, one that would be easy to use for anyone.*

Checked against the code the way [MAZE.md](MAZE.md), [CANNON.md](CANNON.md) and
[WHEELS.md](WHEELS.md) were: every claim below names the file it came from, and
the load-bearing ones were read while writing this. Four designs were written
independently and scored by four judges on separate axes; three adversarial
critics then tried to break the winner and found two fatal defects, both
verified by hand and both fixed here. What survived that is what follows.

> **Status, 2026-09-10.** Nothing is built. The idea has sat in
> future.md since 2026-08-27 with its implementation questions
> deliberately unanswered; this answers them. **Six of the ten slices are the
> package; the last four are the proof.** Four questions genuinely belong to
> Ryan and are in §7 — one of them, the npx-versus-private-feed question,
> decides whether the headline promise is deliverable at all.
>
> **2026-12-03.** The package is still unbuilt, but three pieces of this plan
> landed early, as fixes to the two relays that exist. **The harness can move
> time**: `resumeWindowMs` and `advanceMs` are on `ConformanceHarness`, the
> fake has `advance`, and the sample host reads `Relay:ResumeWindowMs` — one
> of R6's four tunables, and the real-socket run declares three seconds.
> **Both shared bugs in §2 are fixed in both relays**, each with its
> scenarios: a seat is given up when the player waiting on it leaves, so a
> resume no longer pairs with a corpse; and a resume puts the returning
> socket back in its match, in the seat it left, so a watcher goes on
> receiving both streams. That is R8, done ahead of the core. **Divergence 1
> is half settled**: both cut a name at 24; the fake still coerces a
> wrong-typed name where the C# reads it as absent. A window expiring is now
> asserted once, for who is told when it shuts, which is not yet R7's two
> enforcements; and divergence 6 holds only for a caller who never calls
> `advance`. **A third shared bug, one §2 does not list, went the same
> way**: a player waiting on a held seat is not paired, so nothing stopped
> them entering a second game that the returning player's resume then took
> away; both relays now refuse it on all four ways in. **And a fourth**: a
> socket that entered a game with a lobby of its own still open kept it
> listed, and could join it itself; the lobby now goes when the socket is
> paired or seated, and a socket's own lobby is `gone` to it. **And a
> fifth**: a watcher was let into a game by every way but a second
> `spectate`; watching now counts as being in a match on all of them. The
> suite is at 51, so the counts below — 34, 40, 43, 45, forty-seven —
> predate this.
>
> **2026-12-12.** The package is still unbuilt. One more change went into
> both relays the same way: a client leaving on purpose says `bye`, and both
> end the match at once instead of holding the seat (`e5a6443`), with three
> scenarios. The suite is at 54. `Relay.Log` has fifteen event names now,
> `player-left` the new one, where §2 counts fourteen. One thing §2 says was
> never so: the 400-per-second window is not tested anywhere; only the
> 1 MiB cap is, against the C# alone. The line numbers cited below
> no longer match the files. [COOP-DIRECT.md](COOP-DIRECT.md), designed
> today, puts a list of partner-bound types beside `PROTOCOL_VERSION` in
> R0's `protocol.ts`, and does R0's first half itself if R0 has not landed.

---

## 1. What is being built, and what "done" means

| | |
|---|---|
| **`@ccllc/coop/relay-core`** | the protocol as one pure state machine — every message, every reply, every counter — with no sockets, no timers, no clock and no I/O. A fifth subpath of the package the client already ships in. |
| **`@ccllc/coop-relay`** | the Node shell: an RFC 6455 codec over the http upgrade event, a server, and a command. Zero runtime dependencies beyond its sibling. |
| **the testkit's fake** | keeps its name and its signature, loses its body, and becomes the second shell over that same core. |

**Done is two browser windows playing the air-hockey sample to a goal**, served
by one command, from a package installed out of the feed into a scratch project
outside this repository — with `/health/relay` afterwards reporting one match
and the frames it forwarded, and the same forty-seven conformance scenarios
passing against the C# relay, the Node relay and the fake.

The relay stays what it is in C#: it holds no game state and steps no
simulation. Nothing in this plan changes the wire.

## 2. The decisions, and who made them

Eleven decisions change the shape of the work. The evidence settles ten of
them; §7 has the four it does not.

**The core lives at `@ccllc/coop/relay-core`, a subpath of the client package,
not a sixth workspace.** The testkit already declares `@ccllc/coop` twice, as a
peer and as a dev dependency, both at the unbounded star — so it reaches the
core through an edge that exists today and no game's dependency tree grows at
all. The alternative that looks tidier, a workspace holding only the core, buys
a version, a tsconfig, a README, a lockfile node and a publish target, and
leaves two protocol constants for a regex to compare. This leaves one.

**`PROTOCOL_VERSION` moves to `packages/coop/src/protocol.ts` and is imported
by the client, the core and the fake.** There are three declarations today —
[coop.ts:73](../packages/coop/src/coop.ts), [Relay.cs:46](../packages/relay/Relay.cs)
and [relay.ts:33](../packages/coop-testkit/src/relay.ts) — and the third is held
to the other two by a comment saying it must match. After this there are two,
one per language, and the JavaScript side is incapable of disagreeing rather
than merely checked for it.

**The transport is hand-rolled RFC 6455, and the estimate is measured rather
than asserted.** Three of the four designs settled this with adjectives: *days
of work*, *the whole first week*. One built it instead, and the spike is on
this machine at 122 non-blank lines with the SHA-1 handshake, mandatory
client-mask enforcement, all three length forms, continuation assembly with the
cap checked before the chunk is appended, control-frame rules, RSV rejection
and close codes. It answers a plain GET with 400 and round-trips 700,000 bytes.
A judge checked the file independently and the line count is exact. Zero runtime
dependencies is also the only shape that ships the way
deploy/appservice already ships: a zip of
files where nothing installs at boot, so nothing can fail to.

**The core may close a connection.** `close` is an effect it emits. This is
what promotes the 1 MiB cap and the 400-per-second window out of the quarantined
test at [relay.test.mjs:166](../tests/relay.test.mjs) — where they are verified
in exactly one implementation, forever — and into the conformance suite, where
all three runners execute them. `ConformanceClient` gains exactly one member,
`readonly closed`. `ConformanceAssert` stays at its deliberate four functions.

**The harness learns to move time.** `settle()` means two incompatible things
today: a 400ms sleep against a socket, and against the fake a call that advances
the simulated clock only as far as the newest queued frame, about 5ms. No
scenario can currently cross a window of any length. `ConformanceHarness` gains
`resumeWindowMs` — what the implementation under test declares, exactly as its
`version` field is — **and `advanceMs`**, without which the first is decorative.
All three critics found this independently; it is the reason §6 puts it in R6
rather than R7.

**The port fixes two bugs both relays share, in both relays, in one commit.**
A successful resume never writes the `InMatch` entry
([Relay.cs:547](../packages/relay/Relay.cs)), so a watcher stops seeing a
returning player's stream — which in an inputs-only architecture is a
deterministic, convincing replay of a different game. And teardown drops no
vacancy whose waiting socket has since closed, so a resume inside the window
pairs with a corpse. Reproducing them behind a comment keeps the two relays in
agreement, which is the whole argument for a port; the answer is that the
scenario is written first, watched failing against all three, and the fix lands
in the core and in `Relay.cs` in the same commit. Nothing is fixed in one
implementation only.

**Where the code and the prose disagree, the code wins.** The relay's README
says a `list` with no pairing token gets nothing; the code defaults the token to
the empty string and matches lobbies whose host also sent none. Two
implementations already agree with the code. The prose is what changes — and
the same rule settles `ReapExpired`, which the comment says runs on host and
list while the code also calls it from join.

**The command serves the game's files; the library never does.** `coopUrl`
builds the socket URL from the directory of the page's own `baseURI` and cannot
be pointed elsewhere, so one process, one port, one origin is the only
configuration-free arrangement there is. But path traversal, MIME types and the
404 policy are decisions this repository's two existing hosts answer in
*opposite* directions on purpose, so they live behind the command, where a
person chose to run something, and not in a package a game imports.

**The command talks and the library does not.** `Relay.Log` is null until a host
wires it, which is right for a library and broken for a command: a process that
prints nothing looks hung, and *is anyone playing?* has no answer. The bin
installs a sink for the fourteen event names; `--quiet` returns it to the
library default.

**The core is instantiable, not process-global.** The C# statics are a .NET
artifact rather than a behaviour, nothing on the wire can observe the
difference, and the testkit's conformance runner already builds a fresh relay
per scenario.

**The gate policies fewer files after this, not more.** `check-protocol.mjs`
grows an implementations table with two declaring rows and three use sites —
and never a row for the testkit's fake, because the slice that makes it a shell
deletes that declaration. A regex written for a gate two slices away has a
negative lifetime.

## 3. What already exists, precisely

- **[`packages/relay/Relay.cs`](../packages/relay/Relay.cs)** — 859 lines, one
  static class, no dependencies beyond the framework reference. It is the port
  target and it stays the independent oracle in the other language.
- **[`conformance.ts`](../packages/coop-testkit/src/conformance.ts)** — 812
  lines, 34 scenarios, each carrying the bug it was written for. Transport
  agnostic already: a scenario gets `connect()` and `settle()` and knows nothing
  about sockets, which is why a third runner costs a harness and not a suite.
- **[`tests/relay.test.mjs`](../tests/relay.test.mjs)** — the real-socket runner
  to mirror decision for decision: refuse to run if something already answers
  the port, a readiness poll where a 400 means up, spawn without a shell so the
  kill reaps the thing holding the port, and an `after` hook that re-polls and
  names the failure.
- **[`link.ts`](../packages/coop-testkit/src/link.ts)** — the simulated wire,
  with `advance(ms)` already on it. The harness simply never exposed it.
- **`deploy/appservice/server.mjs`** — a
  zero-dependency static host already running in production, and the source for
  the traversal check, the ETag, the 302 and the MIME table. Its 404 policy is
  the one decision to invert, and the comment there says why it chose as it did.

**What does not exist anywhere:** a JavaScript relay that owns real sockets, an
RFC 6455 server codec in this repository, a conformance harness that can move
time, and any scenario at all for the resume window expiring. That list is this
plan.

## 4. Seven divergences, found by reading the two implementations against each other

The two relays that exist today already disagree, and the suite that exists to
stop that walks past all seven. This is the evidence that conformance testing
prevents drift only where somebody wrote the scenario — and it is why R1 lands
before any code.

| # | The two disagree about | What the suite does instead |
|---|---|---|
| 1 | A lobby name: the fake coerces `{name: 12345}` to `"12345"` and cuts at 12; the C# reads a wrong type as absent and cuts at 24 | One scenario sends exactly that name and then checks only that `hosted` came back. It certifies survival, not agreement |
| 2 | The version gate, in **both** directions: `v: "2"` passes the fake and is refused by the C#; `v: 2.9` is refused by the fake and accepted by the C# | Nothing reads a non-integer version. A client library that stringified this field would pass every test and be refused on first contact |
| 3 | `{code: '', id: <real>}` — the C# routes on the key's presence and answers `gone`; the fake falls through to the id and joins | No scenario sends both |
| 4 | A `seed` above 2³¹: the fake truncates to int32 | No scenario sends a large seed |
| 5 | Absent optional fields: the C# sends `"level": null` and `"at": null`; the fake omits the keys | Assertions read message types, not shapes |
| 6 | A vacancy in the fake never expires when it runs without a simulated link, because its only expiry path is driven by the link's clock. The C# checks the window on every resume **and** schedules a wake | Nothing has ever asserted a window expiring |
| 7 | Payload aliasing: with no link the fake hands two recipients the same object | Nothing mutates a received payload |

Numbers 1, 2, 3, 5 and 6 were confirmed by hand while writing this plan.

## 5. Architecture

### 5.1 The core

`createRelayCore()` returns an object with five methods — `open`, `receive`,
`wake`, `close`, `stats` — each taking `nowMs` as a parameter, so the core
cannot read a clock even by accident. Each returns an **ordered array of
effects**: `send` (already serialized), `close`, `log`, and `wake`, which is
`ExpireVacancy` as data. The core starts nothing; it says when to be called
back.

Two choices in that sentence are load-bearing. **`send` carries a string**, so
"one JSON document per text message" and the null-versus-omitted question become
properties every shell inherits rather than each shell's private habit — and
divergence 7 stops being expressible. **The effect array is walked
synchronously**, with no `await` between two sends: per-socket ordering becomes
a property of the drain's type rather than a discipline to remember. `SendGates`
in the C# exists only because .NET throws on overlapping sends; a shell that
never suspends mid-drain has nothing to serialize.

A shell may not call back into the core while draining. The core carries a
`draining` flag and throws a named error on re-entry rather than corrupting
state — the teardown-during-message path is exactly where the fake does it
today.

### 5.2 The two shells

The Node shell owns sockets, real timers (`setTimeout().unref()`, one per
vacancy, unref'd so a held seat cannot keep a CLI alive), `randomBytes`, and the
codec. The testkit shell owns a manual clock, a seeded generator, and the Link.
`createFakeRelay`'s signature does not change; it gains one method, `advance`.

### 5.3 The codec, and what it deliberately is not

`frames.ts` is the subset this protocol speaks: the handshake, mandatory
client-mask enforcement, three length forms, continuation assembly, control
frames, close codes. No permessage-deflate — never echoed, the browser falls
back, zero code. No subprotocols, no extensions. **No UTF-8 validation per
§8.1**, which is a stated non-conformance, not an omission: a mangled frame
either fails `JSON.parse` and is dropped with the socket open, which is
specified behaviour, or parses into a field carrying a replacement character
that is then forwarded. The residual case is real and worth naming — a mangled
fingerprint would raise a false desync alarm rather than close the socket.

**The cap has one owner.** The codec reports `oversized`, drops the partial
assembly and stops buffering; it does not close. The core counts, logs and emits
`close`. Where the C# returns silently and the Node shell sends a close frame
first, that is a named permitted divergence and it goes in the codec's header.

## 6. Work plan

Ten slices. R0 through R5 are the package; R6 through R8 are the proof and are
separable if the schedule shrinks; R9 ships it.

| | | Done when |
|---|---|---|
| **R0** | Move `PROTOCOL_VERSION` to its own file; rewrite the gate as an implementations table with per-row declare and use regexes, and derive the summary counts | Editing the C# constant fails the gate naming both files and the number each speaks; commenting out all four client emission sites fails with the declared-but-never-used message |
| **R1** | Turn the seven divergences into scenarios that **read the value back**, before any code exists | `test:relay` green at 40 scenarios against the C# host; the testkit runner **red with six named failures**, and the failure text pasted into the journal entry |
| **R2** | Write the core, ported from `Relay.cs` top to bottom. Gut the fake to a shell. Add the fourth runner — SCENARIOS against the core with no link and no socket | R1's six failures green with no scenario edited; the fake under 100 lines with no message-type strings left in it; `test:npm` green including both genre co-op suites; the rollback lab still plays in the browser |
| **R3** | The fifth workspace, and the codec. Registered as a plain path in the workspaces array — `set-version.mjs` iterates that array literally and a glob-covered package never gets its lockfile version stamped | `npm test` runs the codec tests with no port bound: RFC 6455's published accept vector first, seven-frame assembly, byte-at-a-time delivery, a 700KB round trip, and six hostile inputs each yielding the right close code. Every import resolves to a Node builtin |
| **R4** | Server, `adopt`, the synchronous drain, and the real-socket suite mirroring `tests/relay.test.mjs` | 40 scenarios over real WebSockets against the **built** artifact; a second run against a leftover server fails rather than passing green against stale code; a survivor who sends nothing at all is told `peer-gone` when the window shuts |
| **R5** | Static serving, the flags, the banner, `/health/relay` | Two windows play the air-hockey sample to a goal at one URL; the health body is diffed key-for-key against the .NET template's and matches; the game moved under a sub-path still pairs; traversal 403, non-GET 405, trailing slash **302** |
| **R6** | `closed` on the client, `advanceMs` on the harness, and the two limits promoted into the suite. The C# sample host learns to read all four tunables from the environment | 43 scenarios in all three runners; a scenario sends 401 frames inside one window and sees the socket closed, then 400 after a reset and sees it open; the oversize scenario completes in under 50ms against the fake |
| **R7** | The window nobody has ever proved, enforced twice in the core as the C# enforces it | 45 scenarios in all three runners, in a declared window of ~3s rather than 30. Reverting only the resume-time check turns exactly one of the two red, proving the two enforcements are independent |
| **R8** | The two shared bugs: scenarios committed red against all three, then fixed in the core and in `Relay.cs` in one commit | A watcher's inbox carries both seat tags in the same proportion after a reconnect as before it; `test:relay` run by hand and named in the commit, because `npm test` does not exercise the C# half at all |
| **R9** | Publish through the dev channel, install **from the feed** into a scratch project outside this repository, and write the documents | `npx` in that project serves a built game and two windows play a round; five tarballs at the version the files declare; the package table, INTEGRATION §6, CONSUMING, TROUBLESHOOTING, future.md and the journal all updated |

Four corrections the critics forced, each verified by hand and each of which
would have cost a day:

- **`bin/` is gitignored.** Line 4 of `.gitignore` is a bare `bin/` for .NET
  output and it matches at any depth. `git check-ignore` confirms it. The npx
  entry point would work locally, ship in the tarball, leave `git status` clean,
  and be absent from CI's checkout. It goes in `cli/`.
- **The air-hockey sample has no `dist`.** Its Vite config writes to
  `examples/host/wwwroot`, which is itself gitignored. Every acceptance command
  in R5 and R9 points there.
- **`packages/coop` has no test script**, so a test file added there would never
  run — the silently-green outcome this repository names as its worst. R2 adds
  the pair the testkit already carries.
- **The version is 2.0.33 everywhere**, and the resolver refuses a tag that
  disagrees with the files. No slice types a version; the banner reads the
  manifest and R9 rehearses against whatever the files declare.

## 7. What only Ryan can decide

1. **The npx promise, and the private feed.** `npx @ccllc/coop-relay` works only
   for someone whose `.npmrc` already routes the `@ccllc` scope to Azure
   Artifacts. Everything else here is deliverable; *easy to use for anyone* is
   not, while the scope is wholesale-routed to a feed that needs a token. Three
   options, and only the last two actually deliver the headline: do nothing for
   now, move the relay to a second scope, or stop routing `@ccllc` wholesale.
   **nothing / scope / unroute**
2. **The core rides inside `@ccllc/coop`**, the package every co-op game
   bundles — about 750 lines of server code in the tarball. It is tree-shaken
   out of a game (a separate subpath, and `sideEffects: false` is already set),
   and R2 proves that on a real game bundle rather than on the demo bundle,
   which must grow. Acceptable, or should the core be a sixth workspace?
   **yes / split**
3. **The first publish of a new package takes `latest` whatever tag it is given**,
   because a package must have one. Publish the relay first from a release tag,
   or accept that `npm install` hands people a dev prerelease until a release is
   cut, and say so? **release / accept**
4. **Nothing here has ever deployed a WebSocket workload.** The GameBase App
   Service has Always On off, so it unloads after about twenty minutes idle,
   which competes directly with a thirty-second resume window. This plan proves
   the relay on localhost and in CI and claims no deployment target. Its own
   piece of work afterwards, or part of this? **later / now**

## 8. Risks

- **The keepalive is the most likely thing to be wrong on the first deployment.**
  A client sitting in a lobby sends nothing; the client pings once on open and
  then only while a run is going. ASP.NET's WebSocket middleware carried this
  for free and a hand-rolled codec does not, so an idle-timing proxy hangs up on
  a host waiting for a friend, with a lobby that looks alive and no error
  anywhere. It is about ten lines and it goes in R3 with the codec, tested
  against a fake clock — not deferred to a deployment slice that does not exist.
- **Both JavaScript runners now derive from one core**, so a scenario can
  describe the core rather than the protocol and pass vacuously twice. The C#
  relay is the only remaining independent check, and R8 edits it while `npm test`
  does not exercise the C# half at all. If that relay is ever retired, this
  design has one implementation and no oracle — the moment to say so out loud is
  before it happens, not after.
- **The codec is a subset and the subset is not machine-checked.** Autobahn is
  Python and Docker and this repository has neither, so the frame tests are the
  whole statement of conformance to the wire format.
- **The fake's behaviour changes for its consumers in one commit** — names cut
  at 24, wrong types read as absent, seeds no longer truncated, absent fields
  arriving as null. Nothing in this repository asserts any of them, but a
  consumer's suite might, on a version that carries no signal anything moved.
  Every change makes the fake agree with the server the game will actually ship
  against, and each one goes in the release note with its before and after.
- **The synchronous drain is load-bearing with no type-system guard.** An
  `await` between two sends reintroduces the interleaving the C# lock exists to
  prevent, and the symptom is not a dropped frame but a permanent lockstep
  stall. A future contributor making it async would see nothing fail locally.
- **`"*"` is the sibling range the gate demands**, which is right for workspace
  resolution and loose for a published server package: an installed relay
  resolves whatever client is newest on the feed. Not silent — the core *is* the
  protocol, so it would print its number and refuse a mismatched client — but
  not what the operator chose. Pinning the star to the exact version inside the
  published tarball is the fix if it bites.

## 9. Deliberately not in version one

- **No second copy of the protocol.** The count of implementations goes from
  three to two, and it never goes back up. Anyone writing a third writes another
  *language*, not another JavaScript file.
- **No Cloudflare, Deno or Bun adapters.** The effect-array core makes them
  cheap later, and shipping three unverified runtimes in the change that removes
  one is how the drift above happened. The design keeps the door open and walks
  through none of it.
- **No `ws` dependency, and no static serving in the library.**
- **No deployment target.** Every proof here is localhost or CI, and the plan
  says so rather than implying a host it has not tested.
- **No GameMaker feature yet.** `coop.session` keeps requiring .NET 10 until the
  relay has run somewhere real; offering a generated project a server nobody has
  deployed is the shape this repository has been burned by twice.
