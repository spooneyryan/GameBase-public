/**
 * What "being the relay" means, as a list of scenarios both implementations
 * are held to.
 *
 * This is the answer to the objection that a test double is a second
 * implementation of the thing under test. It is — and the only defence against
 * the two drifting is that one description of the behaviour exists and both are
 * measured against it. The fake runs these in this package's own tests; the
 * real C# relay runs them over a real socket in `tests/relay.test.mjs`.
 *
 * A scenario is deliberately transport-agnostic: it gets a `connect()` that
 * hands back something it can send objects on and read an inbox from, and a
 * `settle()` that means "let everything in flight arrive". A WebSocket adapter
 * fills that in with a real socket and a sleep; the fake fills it in with a
 * simulated link and a flush.
 *
 * It can also let time pass, with `advanceMs()`, because part of the protocol
 * is a deadline: a dropped seat is held for `resumeWindowMs` and no longer.
 * `settle()` cannot stand in for that. Against a socket it is a 400ms sleep,
 * and against the fake it moves the simulated clock only as far as the newest
 * queued frame — about 5ms — so for as long as it was the only clock a
 * scenario had, nothing here could watch a window shut, and nothing did.
 *
 * Every scenario here corresponds to a bug that was actually shipped, or to a
 * property something else in the system depends on. None of them are here for
 * coverage.
 */

export interface ConformanceClient {
  send(message: Record<string, unknown>): void
  readonly inbox: Array<Record<string, unknown>>
  close(): void
}

export interface ConformanceHarness {
  connect(): Promise<ConformanceClient> | ConformanceClient
  settle(): Promise<void> | void
  /** Protocol version the implementation under test declares. */
  version: number
  /**
   * How long the implementation under test holds a dropped seat, in
   * milliseconds. Declared, exactly as `version` is: the runner says what it
   * configured, and a scenario that crosses the window checks the relay's own
   * `peer-dropped` against it before waiting on it.
   */
  resumeWindowMs: number
  /**
   * Let this much time pass, with the relay acting on it. A sleep against a
   * real socket; the simulated clock against the fake. Frames the relay sends
   * as a result may still be in flight afterwards, so follow it with
   * `settle()` before reading an inbox.
   */
  advanceMs(ms: number): Promise<void> | void
}

export interface Scenario {
  name: string
  /** Why this exists. Printed by a failing runner, so the reason survives. */
  because: string
  run(harness: ConformanceHarness, assert: ConformanceAssert): Promise<void>
}

/**
 * The slice of an assertion library a scenario may use.
 *
 * Deliberately four functions and no more. A scenario that needed something
 * exotic would be a scenario only one of the two runners could execute, and the
 * whole value of this file is that both run all of it.
 */
export interface ConformanceAssert {
  equal(actual: unknown, expected: unknown, message?: string): void
  notEqual(actual: unknown, expected: unknown, message?: string): void
  deepEqual(actual: unknown, expected: unknown, message?: string): void
  ok(value: unknown, message?: string): void
}

const types = (client: ConformanceClient) => client.inbox.map((m) => m.t)

async function open(harness: ConformanceHarness): Promise<ConformanceClient> {
  return await harness.connect()
}

/**
 * Host a lobby and join it, handing back both with cleared inboxes, and the
 * resume token each was started with.
 */
async function pair(
  harness: ConformanceHarness,
  token = 'tok',
): Promise<{
  host: ConformanceClient
  guest: ConformanceClient
  id: string
  hostToken: string
  guestToken: string
}> {
  const host = await open(harness)
  const guest = await open(harness)
  host.send({ t: 'host', name: 'h', levelName: 'L', seed: 7, mp: token, v: harness.version })
  await harness.settle()
  const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
  guest.send({ t: 'join', id, mp: token, v: harness.version })
  await harness.settle()
  const hostToken = String(host.inbox.find((m) => m.t === 'start')?.resume ?? '')
  const guestToken = String(guest.inbox.find((m) => m.t === 'start')?.resume ?? '')
  host.inbox.length = 0
  guest.inbox.length = 0
  return { host, guest, id, hostToken, guestToken }
}

/** A fresh socket taking a held seat back with its token, as a returning player does. */
async function comeBack(
  harness: ConformanceHarness,
  token: string,
  mp = 'tok',
): Promise<ConformanceClient> {
  const back = await open(harness)
  back.send({ t: 'resume', token, mp, since: 0, v: harness.version })
  await harness.settle()
  return back
}

/**
 * A match whose joiner has dropped and whose host is waiting on the seat held
 * for them, with the host's inbox cleared and the token that takes the seat
 * back. The state every "waiting on a held seat" scenario starts from.
 */
async function hostLeftWaiting(
  harness: ConformanceHarness,
  assert: ConformanceAssert,
  mp = 'tok',
): Promise<{ host: ConformanceClient; guestToken: string }> {
  const { host, guest, guestToken } = await pair(harness, mp)
  guest.close()
  await harness.settle()
  // The precondition, checked. Against a relay that holds no seats this host
  // is simply free, and what follows would fail for a reason that is not the
  // one the scenario names.
  assert.deepEqual(types(host), ['peer-dropped'], 'the seat should be held while the host waits')
  host.inbox.length = 0
  return { host, guestToken }
}

/**
 * The dropped player comes back and the two play on. What each refusal is
 * protecting, and the check that a relay did not refuse by tearing down the
 * seat the player was waiting on.
 */
async function playOn(
  harness: ConformanceHarness,
  assert: ConformanceAssert,
  host: ConformanceClient,
  guestToken: string,
  mp = 'tok',
): Promise<ConformanceClient> {
  host.inbox.length = 0
  const back = await comeBack(harness, guestToken, mp)
  assert.deepEqual(types(back), ['resumed'], 'the dropped player should still get the seat back')
  assert.deepEqual(types(host), ['peer-resumed'], 'and the player who waited should be told')
  host.inbox.length = 0
  back.inbox.length = 0
  host.send({ t: 'in', tick: 1, aims: [1] })
  back.send({ t: 'in', tick: 1, aims: [2] })
  await harness.settle()
  assert.deepEqual(types(back), ['in'], 'the player who waited should reach the one who came back')
  assert.deepEqual(types(host), ['in'], 'and be reached by them, and by nobody else')
  return back
}

/**
 * A match with somebody watching it, and all three inboxes cleared. The state
 * every "a watcher cannot" scenario starts from.
 */
async function watchedMatch(
  harness: ConformanceHarness,
  assert: ConformanceAssert,
  mp = 'tok',
): Promise<{ host: ConformanceClient; guest: ConformanceClient; id: string; watcher: ConformanceClient }> {
  const { host, guest, id } = await pair(harness, mp)
  const watcher = await open(harness)
  watcher.send({ t: 'spectate', id, mp, v: harness.version })
  await harness.settle()
  assert.deepEqual(types(watcher), ['start'], 'the watcher should be let in to begin with')
  watcher.inbox.length = 0
  host.inbox.length = 0
  guest.inbox.length = 0
  return { host, guest, id, watcher }
}

/**
 * Both players send a frame and the watcher receives exactly those two. What
 * a refusal must leave standing, and the check that the watcher was not put
 * anywhere else by the asking.
 */
async function stillWatching(
  harness: ConformanceHarness,
  assert: ConformanceAssert,
  match: { host: ConformanceClient; guest: ConformanceClient; watcher: ConformanceClient },
): Promise<void> {
  match.watcher.inbox.length = 0
  match.host.send({ t: 'in', tick: 1, aims: [11] })
  match.guest.send({ t: 'in', tick: 1, aims: [22] })
  await harness.settle()
  assert.deepEqual(types(match.watcher), ['in', 'in'], 'the watcher should go on receiving the match, and nothing else')
  assert.ok(
    match.watcher.inbox.some((m) => m.seat === 0) && match.watcher.inbox.some((m) => m.seat === 1),
    'from both seats',
  )
}

export const SCENARIOS: Scenario[] = [
  {
    name: 'a client on the wrong protocol version is refused',
    because:
      'This constant was declared on both sides, checked at build time, and read by nobody at runtime for weeks. Bumping it did nothing and a v1 client paired happily with a v2 one.',
    async run(harness, assert) {
      const client = await open(harness)
      client.send({ t: 'host', name: 'x', v: 999, mp: 'tok' })
      await harness.settle()
      assert.deepEqual(types(client), ['mismatch'])
      client.close()
    },
  },
  {
    name: 'a client that sends no version at all is refused',
    because:
      'An absent field must read as a wrong version, not as a waiver. Otherwise the oldest possible client is the one the gate lets through.',
    async run(harness, assert) {
      const client = await open(harness)
      client.send({ t: 'host', name: 'x', mp: 'tok' })
      await harness.settle()
      assert.deepEqual(types(client), ['mismatch'])
      client.close()
    },
  },
  {
    name: 'a hosted lobby is answered with its id',
    because:
      'The host needs a handle on the lobby it opened — to identify its own row, and to take it down.',
    async run(harness, assert) {
      const client = await open(harness)
      client.send({ t: 'host', name: 'x', v: harness.version, mp: 'tok' })
      await harness.settle()
      assert.deepEqual(types(client), ['hosted'])
      assert.ok(client.inbox[0]?.id, 'hosted should carry the lobby id')
      client.close()
    },
  },
  {
    name: 'a field of the wrong type does not drop the connection',
    because:
      'A cast straight off a JSON node throws when the value is the wrong KIND. `{"name":123}` is valid JSON that parses cleanly and then closes the socket with nothing said and nothing logged.',
    async run(harness, assert) {
      const client = await open(harness)
      client.send({ t: 'host', name: 12345, levelName: true, seed: 'not-a-number', v: harness.version, mp: 'tok' })
      await harness.settle()
      assert.deepEqual(types(client), ['hosted'])
      client.send({ t: 'list' })
      await harness.settle()
      assert.ok(types(client).includes('lobbies'), 'the connection should still be usable')
      client.close()
    },
  },
  {
    name: 'the lobby list carries each lobby pairing token',
    because:
      'One relay serves every game, so a list holds other games\' lobbies. Without the token the client cannot tell a joinable row from a dud, and the player finds out by clicking.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'x', levelName: 'L', v: harness.version, mp: 'token-A' })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      const looker = await open(harness)
      looker.send({ t: 'list', mp: 'token-A' })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      const mine = listing?.lobbies.find((l) => l.id === id)
      assert.ok(mine, 'the hosted lobby should be listed')
      // Still sent, and still worth asserting, even though the relay now scopes
      // the list itself: the client compares it to decide `joinable`, and a
      // client on a v1 relay -- which scopes nothing -- has only this to go on.
      assert.equal(mine?.mp, 'token-A', 'the listing should carry the pairing token')
      host.close()
      looker.close()
    },
  },
  {
    name: 'a joiner whose pairing token differs is refused',
    because:
      'Two clients that pair and then disagree is a worse failure than two that refuse to pair.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', v: harness.version, mp: 'token-A' })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, v: harness.version, mp: 'token-B' })
      await harness.settle()
      assert.deepEqual(types(guest), ['mismatch'])
      assert.deepEqual(types(host), ['hosted'], 'the host should hear nothing and keep its lobby')
      host.close()
      guest.close()
    },
  },
  {
    name: 'pairing starts both sides with opposite seats and one seed',
    because:
      'Seat order must be identical on both machines, and both must build the run from the same seed, or the two simulations differ from tick zero.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 4242, mp: 'tok', v: harness.version, level: { a: 1 } })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const hostStart = host.inbox.find((m) => m.t === 'start')
      const guestStart = guest.inbox.find((m) => m.t === 'start')
      assert.ok(hostStart && guestStart, 'both sides should be started')
      assert.equal(hostStart?.you, 0, 'the host is seat 0')
      assert.equal(guestStart?.you, 1, 'the joiner is seat 1')
      assert.equal(hostStart?.seed, 4242)
      assert.equal(guestStart?.seed, 4242)
      assert.deepEqual(hostStart?.level, { a: 1 }, 'the payload reaches both')
      assert.deepEqual(guestStart?.level, { a: 1 })
      host.close()
      guest.close()
    },
  },
  {
    name: 'a paired lobby is no longer listed',
    because:
      'Delisting at the moment of pairing is what makes a mid-game join impossible by construction rather than by a check somebody could forget.',
    async run(harness, assert) {
      const { host, guest, id } = await pair(harness)
      const looker = await open(harness)
      looker.send({ t: 'list' })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      assert.equal(
        listing?.lobbies.some((l) => l.id === id),
        false,
        'a paired lobby must not appear in the list',
      )
      host.close()
      guest.close()
      looker.close()
    },
  },
  {
    name: 'a second join does not orphan the first peer',
    because:
      'Without this a second join overwrote the pairing and left the previous partner pointing at a socket that no longer pointed back. That player was never sent peer-gone: they sat in a stalled game, with no error and nothing to click. Two clicks on a lobby list still on screen reached it.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness, 'tok')

      const otherHost = await open(harness)
      otherHost.send({ t: 'host', name: 'h2', v: harness.version, mp: 'tok' })
      await harness.settle()
      const otherId = String(otherHost.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      guest.send({ t: 'join', id: otherId, v: harness.version, mp: 'tok' })
      await harness.settle()
      assert.deepEqual(types(guest), ['gone'], 'an already-paired client must not join again')
      assert.deepEqual(types(otherHost), ['hosted'], 'the second host must not be dragged in')

      guest.inbox.length = 0
      host.inbox.length = 0
      guest.send({ t: 'in', tick: 0, aims: [1] })
      await harness.settle()
      assert.deepEqual(types(host), ['in'], 'the original pairing must survive')

      host.close()
      guest.close()
      otherHost.close()
    },
  },
  {
    name: 'a host already in a game cannot open a lobby',
    because:
      'It leaves an entry in the pairing table that nothing later cleans up, pinning both sockets.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness)
      host.send({ t: 'host', name: 'again', v: harness.version, mp: 'tok' })
      await harness.settle()
      assert.deepEqual(types(host), ['gone'])
      host.close()
      guest.close()
    },
  },
  {
    name: 'a host who joins another game takes their own lobby down',
    because:
      'A join delisted the lobby joined and not the joiner’s own, so a player who hosted and then joined somebody else was in a game with a lobby still on the list. Whoever joined that was paired with them: the first partner’s frames went on arriving, none came back, and nobody was told. The client reaches it with a lobby list left on screen beside a Host button, because `join` goes out on whatever socket the session holds.',
    async run(harness, assert) {
      // A token of its own, so that the list below is this scenario's and
      // nobody else's on a relay every scenario shares.
      const mp = 'tok-host-joins'
      const mine = await open(harness)
      const theirs = await open(harness)
      mine.send({ t: 'host', name: 'mine', levelName: 'L', mp, v: harness.version })
      theirs.send({ t: 'host', name: 'theirs', levelName: 'L', mp, v: harness.version })
      await harness.settle()
      const mineId = String(mine.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      const theirsId = String(theirs.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      mine.inbox.length = 0
      theirs.inbox.length = 0

      mine.send({ t: 'join', id: theirsId, mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(mine), ['start'], 'a host may change their mind and join somebody else')
      assert.equal(mine.inbox[0]?.you, 1, 'as the joiner')
      assert.deepEqual(types(theirs), ['start'])

      const looker = await open(harness)
      looker.send({ t: 'list', mp })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      assert.equal(listing?.lobbies.length, 0, 'the lobby they left behind must not still be listed')

      const stranger = await open(harness)
      stranger.send({ t: 'join', id: mineId, mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(stranger), ['gone'], 'and must not be there to join')

      mine.inbox.length = 0
      theirs.inbox.length = 0
      mine.send({ t: 'in', tick: 1, aims: [1] })
      theirs.send({ t: 'in', tick: 1, aims: [2] })
      await harness.settle()
      assert.deepEqual(types(theirs), ['in'], 'the pair they joined must go on reaching each other')
      assert.deepEqual(types(mine), ['in'])
      mine.close()
      theirs.close()
      looker.close()
      stranger.close()
    },
  },
  {
    name: 'a host cannot join their own lobby',
    because:
      'A lobby’s host asking to join it was paired with itself: started twice on one socket, as seat 0 and as seat 1, with every frame it sent coming straight back. And the lobby had left the list as it “paired”, so nobody else could take the seat either.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      host.inbox.length = 0

      host.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(host), ['gone'], 'a lobby is not a game its own host can join')

      // And nothing happened: the lobby is still there for somebody else. A
      // relay that refused by taking the lobby down would fail here.
      host.inbox.length = 0
      const guest = await open(harness)
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(host), ['start'], 'the lobby should still be there for a second player')
      assert.equal(host.inbox[0]?.you, 0)
      assert.deepEqual(types(guest), ['start'])
      assert.equal(guest.inbox[0]?.you, 1)
      host.close()
      guest.close()
    },
  },
  {
    name: 'every pass-through frame reaches the peer unchanged',
    because:
      'After pairing this is the relay\'s entire job. `fp` is the one the desync alarm is built on, and if it ever falls out of the whitelist every game loses desync detection SILENTLY — checked stays 0, desync never fires, and that looks identical to a game that never diverges.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness)
      const frames = [
        { t: 'in', tick: 7, aims: [3, 4], gen: 2, lead: 1 },
        { t: 'pause' },
        { t: 'resume-play' },
        { t: 'again' },
        { t: 'restart', seed: 99 },
        { t: 'fp', tick: 30, h: -809247627, gen: 0 },
      ]
      for (const frame of frames) host.send(frame)
      await harness.settle()
      assert.deepEqual(guest.inbox, frames, 'each frame arrives unchanged and in order')
      host.close()
      guest.close()
    },
  },
  {
    name: 'a frame outside the pass-through set is not forwarded',
    because:
      '"Do not send game state over the wire" is architecture, and it is only true while nothing can. A whitelist that quietly forwarded anything would let a game grow a side channel without anyone deciding to.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness)
      host.send({ t: 'state', x: 1, entities: [] })
      host.send({ t: 'in', tick: 1 })
      await harness.settle()
      assert.deepEqual(types(guest), ['in'], 'the unknown frame is dropped, the known one is not')
      host.close()
      guest.close()
    },
  },
  {
    name: 'a signal reaches the partner unchanged',
    because:
      'A direct link between the two players is negotiated through the relay with `sig` (docs/COOP-DIRECT.md). A relay that drops or rewrites it leaves every match on the relay with no error anywhere, which looks exactly like two players behind NATs that cannot meet.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness)
      const frames = [
        { t: 'sig', kind: 'hello', ok: true },
        { t: 'sig', kind: 'offer', link: 'l1', sdp: { type: 'offer', sdp: 'v=0' } },
        { t: 'sig', kind: 'ice', link: 'l1', cand: { candidate: 'candidate:1 1 udp 1 203.0.113.7 5000 typ srflx', sdpMid: '0' } },
      ]
      for (const frame of frames) host.send(frame)
      guest.send({ t: 'sig', kind: 'answer', link: 'l1', sdp: { type: 'answer', sdp: 'v=0' } })
      await harness.settle()
      assert.deepEqual(guest.inbox, frames, 'each signal arrives unchanged and in order')
      assert.deepEqual(types(host), ['sig'], 'and the answer comes back the other way')
      host.close()
      guest.close()
    },
  },
  {
    name: 'a signal never reaches a watcher',
    because:
      'A signal carries the players’ addresses, and anybody can watch a public match. Every frame in the pass-through set is copied to watchers; this one must not be, or watching a match would be a way to learn where both players live.',
    async run(harness, assert) {
      const match = await watchedMatch(harness, assert)
      match.host.send({ t: 'sig', kind: 'ice', link: 'l1', cand: { candidate: 'candidate:1 1 udp 1 203.0.113.7 5000 typ srflx' } })
      match.guest.send({ t: 'sig', kind: 'hello', ok: true })
      await harness.settle()
      assert.deepEqual(types(match.guest), ['sig'], 'the partner gets it')
      assert.deepEqual(types(match.watcher), [], 'the watcher gets nothing')
      await stillWatching(harness, assert, match)
      match.host.close()
      match.guest.close()
      match.watcher.close()
    },
  },
  {
    name: 'a signal from an unpaired socket goes nowhere',
    because:
      'Only a partner has any business with a signal. A lobby host waiting for a player, or a socket that never joined anything, has nobody to send one to, and a relay that delivered it anywhere would be handing an address to a stranger.',
    async run(harness, assert) {
      const lonely = await open(harness)
      const other = await open(harness)
      lonely.send({ t: 'host', name: 'h', levelName: 'L', seed: 7, mp: 'tok', v: harness.version })
      await harness.settle()
      lonely.inbox.length = 0
      lonely.send({ t: 'sig', kind: 'hello', ok: true })
      other.send({ t: 'sig', kind: 'hello', ok: true })
      await harness.settle()
      assert.deepEqual(types(lonely), [], 'the host waiting in a lobby hears nothing back')
      assert.deepEqual(types(other), [], 'and neither does a socket in no game')
      lonely.close()
      other.close()
    },
  },
  {
    name: 'ping is answered with the stamp it carried',
    because:
      'That round trip is what sizes the prediction window and the input delay. A pong that lost its stamp leaves every session sizing itself against garbage.',
    async run(harness, assert) {
      const client = await open(harness)
      client.send({ t: 'ping', at: 1234567 })
      await harness.settle()
      assert.deepEqual(client.inbox, [{ t: 'pong', at: 1234567 }])
      client.close()
    },
  },
  {
    name: 'a leaving client tells its peer, one way or the other',
    because:
      'The alternative is the stalled game with no error, and this is the assertion that fails first against a relay whose cleanup is wrong. It used to demand `peer-gone` specifically; a relay holding the seat open answers `peer-dropped` instead, and both are the survivor being told something — which is the property that actually matters here.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness)
      guest.close()
      await harness.settle()
      const heard = types(host)[0]
      assert.ok(
        heard === 'peer-gone' || heard === 'peer-dropped',
        `the survivor must be told something; heard ${JSON.stringify(types(host))}`,
      )
      host.close()
    },
  },

  // -- protocol 2 -----------------------------------------------------------

  {
    name: 'the lobby list is scoped to the caller’s own game',
    because:
      'One relay is meant to serve every game, and it used to answer `list` with every lobby on the box. A player browsing one game saw another game’s rooms as joinable buttons. The client filters too, but a shared relay should not be shipping one game’s room names to another game’s players at all.',
    async run(harness, assert) {
      const mine = await open(harness)
      const other = await open(harness)
      mine.send({ t: 'host', name: 'mine', levelName: 'L', mp: 'game-A', v: harness.version })
      other.send({ t: 'host', name: 'other', levelName: 'L', mp: 'game-B', v: harness.version })
      await harness.settle()
      const mineId = String(mine.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      const otherId = String(other.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      const looker = await open(harness)
      looker.send({ t: 'list', mp: 'game-A' })
      await harness.settle()
      const listed = (looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined)?.lobbies ?? []

      assert.equal(listed.some((l) => l.id === mineId), true, 'our own lobby should be listed')
      assert.equal(listed.some((l) => l.id === otherId), false, "another game's lobby must not be")
      mine.close()
      other.close()
      looker.close()
    },
  },
  {
    name: 'a list with no pairing token returns nothing, not everything',
    because:
      'The permissive reading of a missing field is exactly how the unscoped behaviour comes back. An absent token is a caller who has not said which game they are, and the safe answer to that is silence.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'x', levelName: 'L', mp: 'game-A', v: harness.version })
      await harness.settle()

      const looker = await open(harness)
      looker.send({ t: 'list' })
      await harness.settle()
      const listed = (looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: unknown[] }
        | undefined)?.lobbies
      assert.deepEqual(listed, [], 'a tokenless list should be empty')
      host.close()
      looker.close()
    },
  },
  {
    name: 'a lobby name is cut at 24 characters, and not before',
    because:
      'A lobby name is whatever a player typed, shown in somebody else’s list, so the relay caps it. The cap was 12 until “Untitled Game” listed as “Untitled Gam” and the real relay moved to 24; the fake had been written the day before and stayed at 12, so a lobby screen tested against it was laid out for names half as long as the ones the real relay sends.',
    async run(harness, assert) {
      const short = await open(harness)
      const long = await open(harness)
      short.send({ t: 'host', name: 'Untitled Game', levelName: 'L', mp: 'tok-names', v: harness.version })
      long.send({ t: 'host', name: 'abcdefghijklmnopqrstuvwxyz0123', levelName: 'L', mp: 'tok-names', v: harness.version })
      await harness.settle()
      const shortId = String(short.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      const longId = String(long.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      const looker = await open(harness)
      looker.send({ t: 'list', mp: 'tok-names' })
      await harness.settle()
      const listed = (looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined)?.lobbies ?? []

      assert.equal(
        listed.find((l) => l.id === shortId)?.name,
        'Untitled Game',
        'thirteen characters should be listed whole',
      )
      assert.equal(
        listed.find((l) => l.id === longId)?.name,
        'abcdefghijklmnopqrstuvwx',
        'thirty should be cut to the first twenty-four',
      )
      short.close()
      long.close()
      looker.close()
    },
  },
  {
    name: 'a private lobby is not listed and joins by code',
    because:
      'Playing with somebody you already know is most co-op, and the public list is the wrong shape for it. A code that appeared in the list would be worse than no code at all.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', private: true, v: harness.version })
      await harness.settle()
      const hosted = host.inbox.find((m) => m.t === 'hosted')
      const code = String(hosted?.code ?? '')
      assert.ok(code.length >= 4, `a private lobby should get a code; got ${JSON.stringify(hosted?.code)}`)

      const looker = await open(harness)
      looker.send({ t: 'list', mp: 'tok' })
      await harness.settle()
      const listed = (looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined)?.lobbies ?? []
      assert.equal(listed.some((l) => l.id === hosted?.id), false, 'a private lobby must not be listed')

      const guest = await open(harness)
      guest.send({ t: 'join', code, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(guest), ['start'], 'the code should pair them')
      assert.ok(host.inbox.some((m) => m.t === 'start'), 'and start the host too')
      host.close()
      guest.close()
      looker.close()
    },
  },
  {
    name: 'a join code is case-insensitive',
    because:
      'A code is read aloud by one person and typed by another. Case is not information anybody transmitted.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', private: true, v: harness.version })
      await harness.settle()
      const code = String(host.inbox.find((m) => m.t === 'hosted')?.code ?? '')

      const guest = await open(harness)
      guest.send({ t: 'join', code: code.toLowerCase(), mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(guest), ['start'])
      host.close()
      guest.close()
    },
  },
  {
    name: 'a public lobby is not joinable by a guessed code',
    because:
      'Only lobbies that asked to be private are in the code index. Otherwise every public lobby would have an invisible second address.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      assert.equal(host.inbox.find((m) => m.t === 'hosted')?.code ?? null, null)

      const guest = await open(harness)
      guest.send({ t: 'join', code: 'BCDF', mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(guest), ['gone'])
      host.close()
      guest.close()
    },
  },
  {
    name: 'a host can cancel its own lobby without closing the socket',
    because:
      'There was no way to do this. A host who changed their mind had to disconnect, which threw away the connection and every round-trip measurement taken on it, so the next lobby started blind.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      host.send({ t: 'cancel' })
      await harness.settle()
      assert.ok(host.inbox.some((m) => m.t === 'cancelled'), 'the host should be told')

      const guest = await open(harness)
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(guest), ['gone'], 'a cancelled lobby must not be joinable')

      // And the socket is still usable, which is the whole point.
      host.send({ t: 'host', name: 'h2', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      assert.ok(host.inbox.filter((m) => m.t === 'hosted').length === 2, 'and can host again')
      host.close()
      guest.close()
    },
  },
  {
    name: 'a cancelled private lobby releases its code',
    because:
      'A lobby is indexed in three places now, and dropping it from two leaves a join code that resolves to a room nobody is in — the kind of bug that only appears once somebody uses the feature.',
    async run(harness, assert) {
      const host = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', private: true, v: harness.version })
      await harness.settle()
      const code = String(host.inbox.find((m) => m.t === 'hosted')?.code ?? '')
      host.send({ t: 'cancel' })
      await harness.settle()

      const guest = await open(harness)
      guest.send({ t: 'join', code, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(guest), ['gone'])
      host.close()
      guest.close()
    },
  },

  // -- resume ---------------------------------------------------------------

  {
    name: 'pairing hands each side a resume token',
    because:
      'It is the key to that seat. Without one, a socket blip ends the match outright — which is what any transport hiccup used to do, even though the surviving player’s own state was perfectly intact.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const hostToken = host.inbox.find((m) => m.t === 'start')?.resume
      const guestToken = guest.inbox.find((m) => m.t === 'start')?.resume
      assert.ok(hostToken, 'the host should get a resume token')
      assert.ok(guestToken, 'and so should the joiner')
      assert.notEqual(hostToken, guestToken, 'and they must not be the same seat')
      host.close()
      guest.close()
    },
  },
  {
    name: 'a dropped player is held, not written off',
    because:
      'The surviving player used to get peer-gone the instant the other socket went, and the match was unrecoverable. peer-dropped says the seat is being held and for how long, so the game can show something rather than freeze.',
    async run(harness, assert) {
      const { host, guest } = await pair(harness)
      guest.close()
      await harness.settle()
      assert.deepEqual(types(host), ['peer-dropped'], 'the survivor should be told to wait, not that it is over')
      assert.ok(Number(host.inbox[0]?.ms) > 0, 'and told how long')
      host.close()
    },
  },
  {
    name: 'a returning player takes the seat back and asks for what they missed',
    because:
      'The whole point. Their own simulation survived — only the wire went — so all that is missing is the peer’s inputs since the drop, which the peer re-serves. The relay keeps none of it and could not: it does not know what an input is.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      const token = String(guest.inbox.find((m) => m.t === 'start')?.resume ?? '')

      guest.close()
      await harness.settle()
      host.inbox.length = 0

      const back = await open(harness)
      back.send({ t: 'resume', token, mp: 'tok', since: 120, v: harness.version })
      await harness.settle()

      assert.deepEqual(types(back), ['resumed'], 'the seat should be handed back')
      assert.ok(back.inbox[0]?.resume, 'with a fresh token, since the old one is spent')
      assert.notEqual(back.inbox[0]?.resume, token, 'and it must be a different one')
      assert.deepEqual(types(host), ['peer-resumed'], 'and the survivor asked to re-serve')
      assert.equal(host.inbox[0]?.since, 120, 'from the tick they stopped hearing')

      host.inbox.length = 0
      back.inbox.length = 0
      back.send({ t: 'in', tick: 120, aims: [1, 2] })
      await harness.settle()
      assert.deepEqual(types(host), ['in'], 'frames should flow again')
      host.close()
      back.close()
    },
  },
  {
    name: 'a resume token cannot be spent twice',
    because:
      'A token IS the right to take over a seat mid-match. One that still worked after being used would let whoever last held it walk back in at any point.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      const token = String(guest.inbox.find((m) => m.t === 'start')?.resume ?? '')
      guest.close()
      await harness.settle()

      const first = await open(harness)
      first.send({ t: 'resume', token, mp: 'tok', since: 1, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(first), ['resumed'])

      const impostor = await open(harness)
      impostor.send({ t: 'resume', token, mp: 'tok', since: 1, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(impostor), ['gone'], 'a spent token must not work again')
      host.close()
      first.close()
      impostor.close()
    },
  },
  {
    name: 'a resume from another game is refused',
    because:
      'One relay serves every game. A token that worked regardless of pairing token would move a player out of one game and into another’s seat.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'game-A', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'game-A', v: harness.version })
      await harness.settle()
      const token = String(guest.inbox.find((m) => m.t === 'start')?.resume ?? '')
      guest.close()
      await harness.settle()

      const wrong = await open(harness)
      wrong.send({ t: 'resume', token, mp: 'game-B', since: 1, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(wrong), ['gone'])
      host.close()
      wrong.close()
    },
  },
  {
    name: 'a resume on the wrong protocol version is refused',
    because:
      'The version gate has to cover every way into a match, not just the front door. A seat taken by a client that cannot read the wire format is the desync the gate exists to prevent.',
    async run(harness, assert) {
      const client = await open(harness)
      client.send({ t: 'resume', token: 'anything', mp: 'tok', since: 1, v: 999 })
      await harness.settle()
      assert.deepEqual(types(client), ['mismatch'])
      client.close()
    },
  },
  {
    name: 'a held seat is given up when the player waiting on it leaves too',
    because:
      'A seat is held for somebody: the player still connected. When that player left inside the window as well, nothing closed the vacancy, so the one coming back was answered `resumed`, paired with a dead socket and never sent `peer-gone` — reconnected, by every sign it could read, to a match with nobody in it.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      const token = String(guest.inbox.find((m) => m.t === 'start')?.resume ?? '')

      guest.close()
      await harness.settle()
      // Without this the scenario would pass against a relay that holds no
      // seats at all, where every resume is `gone` for a duller reason.
      assert.ok(types(host).includes('peer-dropped'), 'the seat should be held while the host waits')

      host.close()
      await harness.settle()

      const back = await open(harness)
      back.send({ t: 'resume', token, mp: 'tok', since: 1, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(back), ['gone'], 'nobody is left to play with, so there is no seat to take')
      back.close()
    },
  },
  {
    name: 'a player who says goodbye is not waited for',
    because:
      'A closed socket is all a relay sees of a tunnel and of a player who chose to leave alike, so it held the seat of somebody who had left on purpose for the whole window, and the player still there watched “the other player dropped — waiting for them…” for thirty seconds of a match that was already over. `bye` says which it was. It is acted on when it arrives, not when the socket closes, and the seat it gave up cannot be taken back.',
    async run(harness, assert) {
      const { host, guest, guestToken } = await pair(harness)
      guest.send({ t: 'bye' })
      await harness.settle()
      assert.deepEqual(types(host), ['peer-gone'], 'the partner should be told it is over, not to wait')
      assert.deepEqual(types(guest), [], 'and the goodbye is answered by nothing and forwarded to nobody')

      const back = await comeBack(harness, guestToken)
      assert.deepEqual(types(back), ['gone'], 'a seat given up is not held for anybody')
      guest.close()
      host.close()
      back.close()
    },
  },
  {
    name: 'a goodbye ends the match for whoever is watching',
    because:
      'A watcher is sent `peer-gone` when a match ends, and a match a player left on purpose has ended. Without it the watcher would sit in front of a frozen game until the player still there closed their socket too.',
    async run(harness, assert) {
      const match = await watchedMatch(harness, assert)
      match.host.send({ t: 'bye' })
      await harness.settle()
      assert.deepEqual(types(match.watcher), ['peer-gone'], 'the watcher should be told the match is over')
      assert.deepEqual(types(match.guest), ['peer-gone'], 'and so should the player still there')

      const late = await open(harness)
      late.send({ t: 'spectate', id: match.id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(late), ['gone'], 'a match somebody left cannot be watched')
      match.host.close()
      match.guest.close()
      match.watcher.close()
      late.close()
    },
  },
  {
    name: 'a goodbye from a player waiting on a held seat gives the seat up',
    because:
      'The seat is held for the player still connected. One who stops waiting and leaves has left nobody to come back to, so the returning player must be refused at once, as they are when the waiting player’s socket closes, rather than seated opposite somebody who has gone.',
    async run(harness, assert) {
      const { host, guestToken } = await hostLeftWaiting(harness, assert)
      host.send({ t: 'bye' })
      await harness.settle()

      const back = await comeBack(harness, guestToken)
      assert.deepEqual(types(back), ['gone'], 'nobody is left to play with, so there is no seat to take')
      assert.deepEqual(types(host), [], 'and the player who left is told nothing more')
      host.close()
      back.close()
    },
  },
  {
    name: 'a player waiting on a held seat cannot join another game',
    because:
      'A player whose partner dropped is not paired: the pair came apart when the socket did. So the already-paired check let them through, and they could join a lobby while a seat was still held for them. Then the dropped player came back, the resume overwrote that second pairing, and the third player was left in a match with nobody on the other end and never told. Waiting on a seat is being in a game.',
    async run(harness, assert) {
      const { host, guestToken } = await hostLeftWaiting(harness, assert)

      const third = await open(harness)
      third.send({ t: 'host', name: 'h3', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const lobby = String(third.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      host.send({ t: 'join', id: lobby, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(host), ['gone'], 'a player with a seat held for them must not join again')
      assert.deepEqual(types(third), ['hosted'], 'and the third player must not be started against them')

      const back = await playOn(harness, assert, host, guestToken)
      assert.deepEqual(types(third), ['hosted'], 'the third player should have heard none of it')
      host.close()
      back.close()
      third.close()
    },
  },
  {
    name: 'a player waiting on a held seat cannot open a lobby',
    because:
      'The same door from the other side. A lobby opened while waiting is one a stranger can join, and whoever does is paired with a player the next resume takes away again.',
    async run(harness, assert) {
      // A token of its own, so that the list below is this scenario's and
      // nobody else's on a relay every scenario shares.
      const mp = 'tok-waiting-host'
      const { host, guestToken } = await hostLeftWaiting(harness, assert, mp)

      host.send({ t: 'host', name: 'again', levelName: 'L', mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(host), ['gone'], 'a player with a seat held for them must not open a lobby')

      const looker = await open(harness)
      looker.send({ t: 'list', mp })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      assert.equal(listing?.lobbies.length, 0, 'and there must be nothing for a stranger to join')

      const back = await playOn(harness, assert, host, guestToken, mp)
      host.close()
      back.close()
      looker.close()
    },
  },
  {
    name: 'a player waiting on a held seat cannot watch another match',
    because:
      'A paired socket is refused as a watcher, because it would be sent two matches’ frames down one connection with nothing to tell them apart. A socket waiting on a held seat is one resume away from being exactly that, and it was let in.',
    async run(harness, assert) {
      const { host, guestToken } = await hostLeftWaiting(harness, assert)
      const other = await pair(harness)

      host.send({ t: 'spectate', id: other.id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(host), ['gone'], 'a player with a seat held for them must not be let in to watch')
      assert.deepEqual(types(other.host), [], 'and the match they asked for must not count them')
      assert.deepEqual(types(other.guest), [])

      const back = await playOn(harness, assert, host, guestToken)
      host.close()
      back.close()
      other.host.close()
      other.guest.close()
    },
  },
  {
    name: 'a player waiting on a held seat cannot take another seat',
    because:
      'The fourth way into a game, and the one with a token for a key. Somebody who dropped out of one match, started another rather than going back, and is now waiting in that one still holds the first match’s token. Spending it there paired one socket into two matches, and whichever resume landed second cut the other partner loose.',
    async run(harness, assert) {
      const { host, guestToken } = await hostLeftWaiting(harness, assert)
      const other = await hostLeftWaiting(harness, assert)

      host.send({ t: 'resume', token: other.guestToken, mp: 'tok', since: 0, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(host), ['gone'], 'a player with a seat held for them must not take a second')
      assert.deepEqual(types(other.host), [], 'and the player waiting on that seat must not be told somebody came back')

      // The refusal must not have spent the token: the seat is still there
      // for the player it was held for.
      const otherBack = await playOn(harness, assert, other.host, other.guestToken)
      const back = await playOn(harness, assert, host, guestToken)
      host.close()
      back.close()
      other.host.close()
      otherBack.close()
    },
  },
  {
    name: 'a player who takes a seat back takes their own lobby down',
    because:
      'The lobby left behind, by the other way into a game. A player who dropped, opened a lobby on the new socket and then went back to their seat after all was playing in one match and listed for another, and the stranger who joined that lobby took them away from the partner who had waited.',
    async run(harness, assert) {
      const mp = 'tok-host-resumes'
      const { host, guest, guestToken } = await pair(harness, mp)
      guest.close()
      await harness.settle()
      host.inbox.length = 0

      const back = await open(harness)
      back.send({ t: 'host', name: 'back', levelName: 'L', mp, v: harness.version })
      await harness.settle()
      const lobby = String(back.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      back.inbox.length = 0

      back.send({ t: 'resume', token: guestToken, mp, since: 0, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(back), ['resumed'], 'a host may change their mind and go back to their seat')
      assert.deepEqual(types(host), ['peer-resumed'])

      const looker = await open(harness)
      looker.send({ t: 'list', mp })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      assert.equal(listing?.lobbies.length, 0, 'the lobby they left behind must not still be listed')

      const stranger = await open(harness)
      stranger.send({ t: 'join', id: lobby, mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(stranger), ['gone'], 'and must not be there to join')

      host.inbox.length = 0
      back.inbox.length = 0
      host.send({ t: 'in', tick: 1, aims: [1] })
      back.send({ t: 'in', tick: 1, aims: [2] })
      await harness.settle()
      assert.deepEqual(types(back), ['in'], 'the pair must go on reaching each other')
      assert.deepEqual(types(host), ['in'])
      host.close()
      back.close()
      looker.close()
      stranger.close()
    },
  },


  // -- spectating -----------------------------------------------------------

  {
    name: 'a watcher is started on the same payload and seed',
    because:
      'A watcher runs the game’s own simulation. Started on a different seed it would be watching a different game, deterministically and convincingly.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 909, mp: 'tok', v: harness.version, level: { a: 1 } })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const start = watcher.inbox.find((m) => m.t === 'start')
      assert.ok(start, 'a watcher should be started')
      assert.equal(start?.seed, 909)
      assert.deepEqual(start?.level, { a: 1 })
      assert.equal(start?.you, -1, 'a watcher holds no seat: -1 is a seat nobody plays')
      host.close()
      guest.close()
      watcher.close()
    },
  },
  {
    name: 'a watcher receives both streams, each tagged with its seat',
    because:
      'A player knows which frames are theirs because they sent them. A watcher has no other way to tell one stream from the other, and putting the two into the wrong seats is a deterministic replay of a different game.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 1, mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      watcher.inbox.length = 0

      host.send({ t: 'in', tick: 0, aims: [11] })
      guest.send({ t: 'in', tick: 0, aims: [22] })
      await harness.settle()

      const seen = watcher.inbox.filter((m) => m.t === 'in')
      assert.equal(seen.length, 2, 'a watcher should see both streams')
      const fromHost = seen.find((m) => m.seat === 0)
      const fromGuest = seen.find((m) => m.seat === 1)
      assert.ok(fromHost && fromGuest, 'and both seats should be represented')
      assert.deepEqual(fromHost?.aims, [11])
      assert.deepEqual(fromGuest?.aims, [22])
      host.close()
      guest.close()
      watcher.close()
    },
  },
  {
    name: 'the players are told how many are watching',
    because:
      'Nobody plays to an audience they cannot see. Without a count the feature is half-imaginary.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 1, mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()
      host.inbox.length = 0

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.equal(host.inbox.find((m) => m.t === 'watchers')?.n, 1)

      host.inbox.length = 0
      watcher.close()
      await harness.settle()
      assert.equal(host.inbox.find((m) => m.t === 'watchers')?.n, 0, 'and when one leaves')
      host.close()
      guest.close()
    },
  },
  {
    name: 'a watcher on the wrong build is refused',
    because:
      'The same gate as joining, for the same reason. A watcher runs the game’s simulation, so one on a different build watches a divergence rather than a match — and would have no idea.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 1, mp: 'game-A', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'game-A', v: harness.version })
      await harness.settle()

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'game-B', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(watcher), ['mismatch'])
      host.close()
      guest.close()
      watcher.close()
    },
  },
  {
    name: 'a watcher sends nothing that reaches the players',
    because:
      'A spectator is a listener. One whose frames reached the players would be a third input stream into a two-seat simulation, which is a desync with extra steps.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 1, mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      host.inbox.length = 0
      guest.inbox.length = 0

      watcher.send({ t: 'in', tick: 0, aims: [99] })
      await harness.settle()
      assert.deepEqual(types(host), [], 'the host should hear nothing from a watcher')
      assert.deepEqual(types(guest), [], 'and neither should the joiner')
      host.close()
      guest.close()
      watcher.close()
    },
  },
  {
    name: 'a watcher is told when the match ends',
    because:
      'The alternative is a watcher staring at a frozen game with no idea whether it broke.',
    async run(harness, assert) {
      const host = await open(harness)
      const guest = await open(harness)
      host.send({ t: 'host', name: 'h', levelName: 'L', seed: 1, mp: 'tok', v: harness.version })
      await harness.settle()
      const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      guest.send({ t: 'join', id, mp: 'tok', v: harness.version })
      await harness.settle()

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      watcher.inbox.length = 0

      host.close()
      guest.close()
      await harness.settle()
      assert.ok(types(watcher).includes('peer-gone'), 'a watcher should be told the match is over')
      watcher.close()
    },
  },
  {
    name: 'a watcher is told when a held seat expires',
    because:
      'When the window shut on a dropped player the survivor was sent `peer-gone` and the watchers were sent nothing. The match stayed on the books with one player in it, so a watcher sat in front of a frozen game until the survivor happened to close their own socket — which is the frozen game with no explanation that `peer-gone` exists to prevent.',
    async run(harness, assert) {
      const { host, guest, id } = await pair(harness)
      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()

      guest.close()
      await harness.settle()
      const dropped = host.inbox.find((m) => m.t === 'peer-dropped')
      assert.ok(dropped, 'the seat should be held first')
      // Said before waiting on it: a relay holding seats for longer than this
      // harness believes would fail below for a reason nobody could read.
      assert.equal(
        dropped?.ms,
        harness.resumeWindowMs,
        'the relay should be holding seats for the window this harness declares',
      )
      assert.equal(
        types(watcher).includes('peer-gone'),
        false,
        'a held seat is still a match: the watcher stays until the window shuts',
      )

      await harness.advanceMs(harness.resumeWindowMs)
      await harness.settle()
      assert.ok(types(host).includes('peer-gone'), 'the survivor should be told the wait is over')
      assert.ok(types(watcher).includes('peer-gone'), 'and so should whoever was watching')

      // Forgotten as well as told: the match is no longer there to watch, and
      // the watcher is free to go and watch another.
      const late = await open(harness)
      late.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(late), ['gone'], 'an expired match cannot be watched')

      const next = await pair(harness)
      watcher.inbox.length = 0
      watcher.send({ t: 'spectate', id: next.id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(watcher), ['start'], 'and its watcher can watch something else')

      host.close()
      watcher.close()
      late.close()
      next.host.close()
      next.guest.close()
    },
  },
  {
    name: 'a watcher still receives a returning player, under the seat they came back to',
    because:
      'A resume put the returning socket back in the pair and not back in the match, so its frames stopped reaching the watchers. A watcher steps a tick only when it holds both seats’ input for it, so from the first drop anybody came back from, every watcher of that match was frozen for good. And the cheap half of a fix — forward the frames, leave the seats where they were — tags a returning host as the joiner, which is a deterministic replay of a different game.',
    async run(harness, assert) {
      const { host, guest, id, hostToken, guestToken } = await pair(harness)
      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()

      // Both seats, one after the other: the joiner drops and comes back, and
      // then the host does. Only the second catches a seat left unmoved.
      guest.close()
      await harness.settle()
      const guestBack = await comeBack(harness, guestToken)
      assert.deepEqual(types(guestBack), ['resumed'], 'the joiner should have its seat back')

      host.close()
      await harness.settle()
      const hostBack = await comeBack(harness, hostToken)
      assert.deepEqual(types(hostBack), ['resumed'], 'and then the host should')

      watcher.inbox.length = 0
      hostBack.send({ t: 'in', tick: 5, aims: [11] })
      guestBack.send({ t: 'in', tick: 5, aims: [22] })
      await harness.settle()

      const seen = watcher.inbox.filter((m) => m.t === 'in')
      assert.equal(seen.length, 2, 'a watcher should still be sent both streams')
      assert.deepEqual(seen.find((m) => m.seat === 0)?.aims, [11], 'the returning host is still seat 0')
      assert.deepEqual(seen.find((m) => m.seat === 1)?.aims, [22], 'and the returning joiner still seat 1')
      hostBack.close()
      guestBack.close()
      watcher.close()
    },
  },
  {
    name: 'a returning player is still told how many are watching',
    because:
      'The count goes to the two sockets a match is playing on, and after a resume the relay still had the closed one written down. The player who came back was told nothing: an audience arrived and left without them hearing of it, and every such note was a send to a dead socket.',
    async run(harness, assert) {
      const { host, guest, id, guestToken } = await pair(harness)
      guest.close()
      await harness.settle()
      const back = await comeBack(harness, guestToken)
      assert.deepEqual(types(back), ['resumed'])
      host.inbox.length = 0
      back.inbox.length = 0

      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.equal(host.inbox.find((m) => m.t === 'watchers')?.n, 1, 'the player who stayed should be told')
      assert.equal(back.inbox.find((m) => m.t === 'watchers')?.n, 1, 'and so should the one who came back')
      host.close()
      back.close()
      watcher.close()
    },
  },
  {
    name: 'a match a player came back to still ends for its watchers',
    because:
      'A match ends for its watchers when a player leaves for good, and “leaves” was read off a table the returning socket was never written into. Once anybody had come back, that player leaving last ended nothing: the watchers were never sent `peer-gone`, and the match stayed on the relay’s books, watchable and empty, for the life of the process.',
    async run(harness, assert) {
      const { host, guest, id, guestToken } = await pair(harness)
      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()

      guest.close()
      await harness.settle()
      const back = await comeBack(harness, guestToken)
      assert.deepEqual(types(back), ['resumed'])
      watcher.inbox.length = 0

      // The player who never dropped goes first, so the one who came back is
      // the last one out.
      host.close()
      await harness.settle()
      assert.equal(
        types(watcher).includes('peer-gone'),
        false,
        'the first to go leaves a held seat, which is still a match',
      )
      back.close()
      await harness.settle()
      assert.ok(types(watcher).includes('peer-gone'), 'the watcher should be told once both have gone')

      const late = await open(harness)
      late.send({ t: 'spectate', id, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(late), ['gone'], 'and the match should be off the books')
      watcher.close()
      late.close()
    },
  },
  {
    name: 'a watcher cannot open a lobby',
    because:
      'A watcher is in the table of watchers, and the only message that asked about that table was a second `spectate`. So a watcher could open a lobby, and whoever joined it was paired with a socket still being sent another match: two games down one connection, the watched one tagged with a seat and the played one not.',
    async run(harness, assert) {
      // A token of its own, so that the list below is this scenario's and
      // nobody else's on a relay every scenario shares.
      const mp = 'tok-watcher-hosts'
      const match = await watchedMatch(harness, assert, mp)

      match.watcher.send({ t: 'host', name: 'eye', levelName: 'L', mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(match.watcher), ['gone'], 'a watcher must not open a lobby')

      const looker = await open(harness)
      looker.send({ t: 'list', mp })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      assert.equal(listing?.lobbies.length, 0, 'and there must be nothing for a stranger to join')

      await stillWatching(harness, assert, match)

      // And it is the watching that is refused, not the socket. A relay that
      // never let a one-time watcher host again would pass everything above.
      match.host.close()
      match.guest.close()
      await harness.settle()
      match.watcher.inbox.length = 0
      match.watcher.send({ t: 'host', name: 'eye', levelName: 'L', mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(match.watcher), ['hosted'], 'once the match is over the same socket is free')
      match.watcher.close()
      looker.close()
    },
  },
  {
    name: 'a watcher cannot join a game',
    because:
      'The same door from the other side. A watcher that joined a lobby was started as seat 1 of one match while still a watcher of another, and its partner was playing against a socket that had two games arriving on it.',
    async run(harness, assert) {
      const match = await watchedMatch(harness, assert)

      const third = await open(harness)
      third.send({ t: 'host', name: 'h3', levelName: 'L', mp: 'tok', v: harness.version })
      await harness.settle()
      const lobby = String(third.inbox.find((m) => m.t === 'hosted')?.id ?? '')

      match.watcher.send({ t: 'join', id: lobby, mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(match.watcher), ['gone'], 'a watcher must not join a game')
      assert.deepEqual(types(third), ['hosted'], 'and the third player must not be started against them')

      await stillWatching(harness, assert, match)
      match.host.close()
      match.guest.close()
      match.watcher.close()
      third.close()
    },
  },
  {
    name: 'a watcher cannot take a seat',
    because:
      'The third way into a game, and the one with a token for a key. A watcher holding one was seated in that match and went on being sent the one it was watching.',
    async run(harness, assert) {
      const match = await watchedMatch(harness, assert)
      const other = await hostLeftWaiting(harness, assert)

      match.watcher.send({ t: 'resume', token: other.guestToken, mp: 'tok', since: 0, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(match.watcher), ['gone'], 'a watcher must not take a seat')
      assert.deepEqual(types(other.host), [], 'and the player waiting on that seat must not be told somebody came back')

      // The refusal must not have spent the token: the seat is still there
      // for the player it was held for.
      const otherBack = await playOn(harness, assert, other.host, other.guestToken)
      await stillWatching(harness, assert, match)
      match.host.close()
      match.guest.close()
      match.watcher.close()
      other.host.close()
      otherBack.close()
    },
  },
  {
    name: 'a socket that starts watching takes its own lobby down',
    because:
      'The same hole entered in the other order: open a lobby, then go and watch something. The lobby stayed on the list, and the stranger who joined it was paired with a watcher. A socket that joins or takes a seat back already gives its lobby up as it does; this is the third way to be somewhere else.',
    async run(harness, assert) {
      const mp = 'tok-host-watches'
      const { host, guest, id } = await pair(harness, mp)

      const watcher = await open(harness)
      watcher.send({ t: 'host', name: 'eye', levelName: 'L', mp, v: harness.version })
      await harness.settle()
      const lobby = String(watcher.inbox.find((m) => m.t === 'hosted')?.id ?? '')
      watcher.inbox.length = 0

      watcher.send({ t: 'spectate', id, mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(watcher), ['start'], 'a host may change their mind and watch instead')
      assert.equal(watcher.inbox[0]?.you, -1)

      const looker = await open(harness)
      looker.send({ t: 'list', mp })
      await harness.settle()
      const listing = looker.inbox.find((m) => m.t === 'lobbies') as
        | { lobbies: Array<Record<string, unknown>> }
        | undefined
      assert.equal(listing?.lobbies.length, 0, 'the lobby they left behind must not still be listed')

      const stranger = await open(harness)
      stranger.send({ t: 'join', id: lobby, mp, v: harness.version })
      await harness.settle()
      assert.deepEqual(types(stranger), ['gone'], 'and must not be there to join')

      await stillWatching(harness, assert, { host, guest, watcher })
      host.close()
      guest.close()
      watcher.close()
      looker.close()
      stranger.close()
    },
  },
  {
    name: 'a match nobody is playing cannot be watched',
    because:
      'A stale match id that still resolved would start a watcher on a game producing no frames, which looks exactly like a game that has frozen.',
    async run(harness, assert) {
      const watcher = await open(harness)
      watcher.send({ t: 'spectate', id: 'L99999', mp: 'tok', v: harness.version })
      await harness.settle()
      assert.deepEqual(types(watcher), ['gone'])
      watcher.close()
    },
  },

]
