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

/** Host a lobby and join it, handing back both with cleared inboxes. */
async function pair(
  harness: ConformanceHarness,
  token = 'tok',
): Promise<{ host: ConformanceClient; guest: ConformanceClient; id: string }> {
  const host = await open(harness)
  const guest = await open(harness)
  host.send({ t: 'host', name: 'h', levelName: 'L', seed: 7, mp: token, v: harness.version })
  await harness.settle()
  const id = String(host.inbox.find((m) => m.t === 'hosted')?.id ?? '')
  guest.send({ t: 'join', id, mp: token, v: harness.version })
  await harness.settle()
  host.inbox.length = 0
  guest.inbox.length = 0
  return { host, guest, id }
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
