/**
 * The relay, in TypeScript, for tests.
 *
 * docs/INTEGRATION.md used to print about forty-five lines of this and say
 * "Copy this harness". Every consumer therefore maintained a second
 * implementation of the pairing protocol — and this repository's own rules name
 * that exact shape as how the previous architecture went wrong: "a second copy
 * of the relay is how a concurrency bug once lived for a week in one copy while
 * every test exercised the other."
 *
 * A test double is not the same object as the relay and cannot be. What it can
 * be is a double that FAILS THE SAME CONFORMANCE SUITE the real one passes, so
 * a divergence is caught here rather than in somebody's game. That suite is
 * `conformance.ts` beside this file, and `tests/relay.test.mjs` at the
 * repository root runs it against the real C# relay over a real socket.
 *
 * Deliberately mirrors Relay.cs decision for decision, including the ones that
 * look like details:
 *
 *   - the lobby is DELISTED the instant it pairs, so a mid-game join is
 *     impossible rather than merely discouraged;
 *   - an already-paired socket that hosts or joins gets `gone`, not an
 *     overwritten pairing (the bug that left a player in a stalled game);
 *   - and so does a socket waiting on a held seat, on every way into a game,
 *     because it is not paired and is in a game all the same;
 *   - a socket that enters a game with a lobby of its own still open, by
 *     joining somebody else or by taking a seat back, has that lobby taken
 *     down, and a socket cannot join its own lobby at all;
 *   - a watcher is in its match and nowhere else: it is refused on every way
 *     into a game as a player is, and a socket that starts watching gives up
 *     its own lobby as one that starts playing does;
 *   - the version gate is on `host`, `join`, `spectate` and `resume` and on
 *     nothing else, and a missing `v` reads as 0 and is refused;
 *   - the forwarding whitelist is closed, so an unknown frame is dropped
 *     rather than relayed;
 *   - a seat is held for the player still connected, so it is given up when
 *     that player leaves too, and a seat that expires ends the match for the
 *     people watching it as well as for the one waiting;
 *   - a resume puts the returning socket back in the match as well as the
 *     pair, in the seat it left, so its watchers go on hearing both streams;
 *   - `bye` is the teardown a close does, done when it arrives and with no
 *     seat held, and it is answered by nothing and forwarded to nobody;
 *   - `sig` goes to the partner only, never to a watcher, and nowhere when
 *     the socket is not paired;
 *   - a lobby name is cut at 24 characters.
 */

import { PEER_BOUND, SIGNAL } from '@ccllc/coop'
import type { Link } from './link.js'

/** Must equal PROTOCOL_VERSION in @ccllc/coop and ProtocolVersion in Relay.cs. */
export const TESTKIT_PROTOCOL_VERSION = 2

/** Frames the relay forwards without looking inside them. */
// `resume-play` rather than `resume`: taking a seat back after a drop owns
// that name now, and it is a relay message rather than a forwarded one.
// The list itself lives in @ccllc/coop's protocol.ts, which Relay.cs is held
// to by scripts/check-protocol.mjs.
const PASS_THROUGH = new Set<string>(PEER_BOUND)

export interface FakeRelayOptions {
  /**
   * Behave as a relay from before direct links: drop `sig` like any unknown
   * type. For testing that a direct transport on an old relay plays on.
   */
  legacy?: boolean
}

// No vowels, and no O/0 or I/1 -- the same alphabet Relay.cs mints from, for
// the same two reasons: a code is never a word, and never one of the pairs
// people mistype reading it out.
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXYZ23456789'

export interface FakeClient {
  /** Frames this client has received, oldest first. */
  readonly inbox: unknown[]
  send(message: unknown): void
  close(): void
}

interface Connection {
  id: number
  /** The relay's end: in its tables, and sent to. */
  open: boolean
  /**
   * The client's end has been closed: nothing more is delivered to it, and
   * nothing more leaves it. A browser's WebSocket dispatches no message once
   * `close()` is called, so a frame the relay sends after that is never seen.
   */
  closing: boolean
  deliver(message: unknown): void
  closed(): void
}

interface Lobby {
  id: string
  code: string | null
  name: string
  levelName: string
  level: unknown
  seed: number
  mp: string
  host: Connection
}

/** A seat somebody may still come back to. See Vacancy in Relay.cs. */
interface Vacancy {
  mp: string
  /** The player still connected: the one the seat is being held for. */
  waiting: Connection
  closed: boolean
  /** The match this seat belongs to, so that it can end when the seat does. */
  matchId: string
}

export interface FakeRelay {
  /**
   * The `kind` of every direct-link signal this relay passed on, in order.
   * How a test proves that a player who declined sent nothing but `hello`.
   */
  readonly signals: readonly string[]
  /** Attach a socket. `deliver` is called with each frame, already parsed. */
  connect(handlers: { deliver(message: unknown): void; closed(): void }): {
    send(message: unknown): void
    /**
     * Close the socket the way `WebSocket.close()` does: what it already sent
     * arrives first, and the relay sees the close behind it. That ordering is
     * what lets a `bye` sent just before closing be read.
     */
    close(): void
    /**
     * Cut the socket the way a tunnel does: the relay sees it go at once, and
     * whatever it had in flight is lost with it.
     */
    drop(): void
  }
  /** Lobbies currently listed. Not part of the wire; for assertions. */
  readonly lobbyCount: number
  /** Pairs currently playing: two paired sockets count once. For assertions. */
  readonly pairCount: number
  /**
   * Let `ms` pass, and retire every held seat whose window shut in it.
   *
   * The real relay wakes itself when a window shuts. This one has no timers
   * and cannot, so left alone it notices an expired seat only when the next
   * message arrives — and a survivor who sends nothing is never told. This
   * is the wake: with a link it advances the link’s clock, delivering what
   * falls due; without one it moves a clock of the relay’s own, which is the
   * only way a held seat expires there at all. Not part of the wire.
   */
  advance(ms: number): void
}

/**
 * @param link Carries every frame in both directions, so latency, jitter and
 *   loss apply to the relay hop as well as the client hop. Omit it and frames
 *   are delivered synchronously, which is the localhost case — useful for
 *   protocol assertions and useless for netcode ones.
 * @param resumeWindowMs How long a dropped seat is held. Zero restores the
 *   old behaviour, where any drop ended the match.
 */
export function createFakeRelay(link?: Link, resumeWindowMs = 30_000, options: FakeRelayOptions = {}): FakeRelay {
  /** The `kind` of every signal forwarded, in order. */
  const signals: string[] = []
  let sequence = 1
  let codeSeq = 0
  const mintCode = (): string => {
    // Deterministic, unlike the real relay’s. Everything else in this
    // harness reproduces from a seed and a random code would be the one
    // thing that did not -- and what a test needs from a code is that it is
    // unique and shaped right, not that it is unguessable.
    let n = codeSeq++
    let out = ''
    for (let i = 0; i < 4; i++) {
      out = CODE_ALPHABET[n % CODE_ALPHABET.length] + out
      n = Math.floor(n / CODE_ALPHABET.length)
    }
    return out
  }
  const lobbies = new Map<string, Lobby>()
  const byCode = new Map<string, Lobby>()
  /** Seats somebody may still come back to, by token. See Relay.cs. */
  const vacancies = new Map<string, Vacancy>()
  const resumeTokens = new Map<Connection, string>()
  const playingAs = new Map<Connection, string>()
  /** Matches in progress, so somebody can watch one. Mirrors Relay.cs. */
  const matches = new Map<
    string,
    { id: string; mp: string; level: unknown; seed: number; a: Connection; b: Connection; watchers: Connection[] }
  >()
  const inMatch = new Map<Connection, string>()
  const watching = new Map<Connection, string>()
  let resumeSeq = 0
  const vacantSince = new Map<string, number>()
  // Deterministic, unlike the real relay’s crypto token, for the same reason
  // the join codes are: everything in this harness reproduces from a seed.
  const mintResume = () => `R${resumeSeq++}`
  const hosting = new Map<Connection, Lobby>()
  const peers = new Map<Connection, Connection>()
  /** The clock when there is no link to read one from. Only `advance` moves it. */
  let ownClock = 0
  const now = (): number => (link ? link.now : ownClock)

  /**
   * Retire seats nobody came back to.
   *
   * Checked on every message and on `advance`, rather than on a timer,
   * because there are no timers here -- the whole harness runs on a clock the
   * test advances, which is what makes twenty seconds of play cost a
   * millisecond. A real relay uses a scoped Task.Delay; this one cannot and
   * does not need to.
   */
  const expireVacancies = (): void => {
    if (resumeWindowMs <= 0) return
    for (const [token, at] of vacantSince) {
      if (now() - at < resumeWindowMs) continue
      const vacancy = vacancies.get(token)
      vacantSince.delete(token)
      if (!vacancy || vacancy.closed) continue
      vacancies.delete(token)
      vacancy.closed = true
      say(vacancy.waiting, { t: 'peer-gone' })
      // And for whoever was watching. This told the survivor and nobody else,
      // so the match stayed on the books with one player in it and its
      // watchers sat in front of a frozen game until that player’s own
      // socket closed.
      endMatch(vacancy.matchId)
    }
  }

  const say = (to: Connection, message: unknown): void => {
    if (!to.open) return
    if (link) link.send('down', to.id, JSON.stringify(message), (payload) => {
      if (to.open && !to.closing) to.deliver(JSON.parse(payload))
    })
    else if (!to.closing) to.deliver(message)
  }

  /**
   * Is this socket in a match already: paired, waiting on a seat held for
   * it, or watching?
   *
   * One question, because it was three asked in different places and each
   * place forgot one. Every guard below once asked only about `peers`.
   *
   * WAITING was the first one missing. A player whose partner dropped has no
   * entry in `peers` -- the pair came apart with the socket -- so that player
   * could host, join, watch or take another seat while one was still held
   * for them. The dropped player's resume then overwrote whatever pairing
   * that made, and the third player was left with nobody on the other end.
   *
   * WATCHING was the second. Only a second `spectate` asked about it, so a
   * watcher could host, join or take a seat, and was then sent two matches
   * down one connection.
   *
   * Every vacancy in the map is open: one that is resumed, abandoned or
   * expired is deleted as it closes, and `handle` expires the overdue ones
   * before it asks this. A watcher leaves `watching` when its match ends.
   */
  const busy = (connection: Connection): boolean => {
    if (peers.has(connection) || watching.has(connection)) return true
    for (const vacancy of vacancies.values()) {
      if (vacancy.waiting === connection) return true
    }
    return false
  }

  const forget = (lobby: Lobby): void => {
    lobbies.delete(lobby.id)
    hosting.delete(lobby.host)
    if (lobby.code) byCode.delete(lobby.code)
  }

  /**
   * End a match for everybody watching it: off the books, and each watcher
   * told and forgotten, so the same socket can go and watch something else.
   *
   * One function because a match ends two ways -- a player leaves with no
   * seat held, or a held seat runs out -- and the second was written without
   * the watchers in it.
   */
  const endMatch = (id: string): void => {
    const match = matches.get(id)
    if (!match) return
    matches.delete(id)
    for (const watcher of match.watchers) {
      watching.delete(watcher)
      say(watcher, { t: 'peer-gone' })
    }
    match.watchers = []
  }

  /**
   * Take a socket out of everything it is in, and tell whoever that leaves.
   * See `Part` in Relay.cs: a close may be a tunnel, so its seat is held, and
   * a `bye` is not coming back, so it is not. Safe to run twice.
   */
  const teardown = (connection: Connection, deliberate = false): void => {
    /** The seat this socket left behind, if somebody could come back to it. */
    let held: Vacancy | null = null
    const lobby = hosting.get(connection)
    if (lobby) forget(lobby)
    const peer = peers.get(connection)
    if (peer) {
      peers.delete(connection)
      peers.delete(peer)
      const token = resumeTokens.get(connection)
      if (token && resumeWindowMs > 0 && !deliberate) {
        // Hold the seat rather than end the match. Expiry is driven by the
        // harness clock rather than a timer, because there are no timers in
        // here -- see expireVacancies.
        held = { mp: playingAs.get(connection) ?? '', waiting: peer, closed: false, matchId: '' }
        vacancies.set(token, held)
        vacantSince.set(token, now())
        say(peer, { t: 'peer-dropped', ms: resumeWindowMs })
      } else {
        say(peer, { t: 'peer-gone' })
      }
    }
    resumeTokens.delete(connection)
    playingAs.delete(connection)

    // A SEAT IS HELD FOR SOMEBODY: the player still connected. If that was
    // this socket, there is nobody left for the one coming back to play with,
    // and the seat goes with it. Left standing, a `resume` inside the window
    // was answered `resumed` and paired with a socket that had already
    // closed -- so the returning player was never sent `peer-gone` either.
    for (const [token, vacancy] of vacancies) {
      if (vacancy.waiting !== connection) continue
      vacancies.delete(token)
      vacantSince.delete(token)
      vacancy.closed = true
    }

    const watchedId = watching.get(connection)
    if (watchedId) {
      watching.delete(connection)
      const match = matches.get(watchedId)
      if (match) {
        match.watchers = match.watchers.filter((w) => w !== connection)
        say(match.a, { t: 'watchers', n: match.watchers.length })
        say(match.b, { t: 'watchers', n: match.watchers.length })
      }
    }
    const playedId = inMatch.get(connection) ?? ''
    if (playedId) {
      inMatch.delete(connection)
      // The match ends when a player goes FOR GOOD, not when one drops: a
      // held seat is still a match somebody is watching.
      //
      // The condition is "did THIS socket leave a seat behind", not "is any
      // seat held" -- which is what the first version asked, and it meant the
      // second player leaving found the first player’s dead vacancy still
      // standing and kept the match alive with nobody in it. Relay.cs asks the
      // narrower question and was right; this is it agreeing.
      //
      // A seat that IS held remembers which match it belongs to, so that the
      // match can end with it if nobody comes back.
      if (held) held.matchId = playedId
      else endMatch(playedId)
    }
  }

  const handle = (connection: Connection, message: Record<string, unknown>): void => {
    expireVacancies()
    const t = typeof message.t === 'string' ? message.t : ''

    if (t === 'host') {
      if (Number(message.v ?? 0) !== TESTKIT_PROTOCOL_VERSION) {
        say(connection, { t: 'mismatch' })
        return
      }
      // Already in a game: refuse rather than leave an entry in `peers` that
      // nothing later cleans up.
      if (busy(connection)) {
        say(connection, { t: 'gone' })
        return
      }
      const previous = hosting.get(connection)
      if (previous) forget(previous)
      const name = String(message.name ?? 'someone')
      const lobby: Lobby = {
        id: `L${sequence++}`,
        // 24, as Relay.cs has cut it since “Untitled Game” listed as
        // “Untitled Gam”. This said 12 for as long as nothing compared them.
        name: name.length > 24 ? name.slice(0, 24) : name,
        levelName: typeof message.levelName === 'string' ? message.levelName : 'unknown level',
        level: message.level,
        seed: Number(message.seed) | 0,
        mp: typeof message.mp === 'string' ? message.mp : '',
        code: message.private === true ? mintCode() : null,
        host: connection,
      }
      lobbies.set(lobby.id, lobby)
      hosting.set(connection, lobby)
      if (lobby.code) byCode.set(lobby.code, lobby)
      say(connection, { t: 'hosted', id: lobby.id, code: lobby.code })
      return
    }

    if (t === 'list') {
      // Scoped to the caller’s own game, and private lobbies never appear.
      // A caller that sends no token gets nothing rather than everything:
      // reading a missing field permissively is exactly how the unscoped
      // behaviour would come back.
      const mine = typeof message.mp === 'string' ? message.mp : ''
      say(connection, {
        t: 'lobbies',
        lobbies: [...lobbies.values()]
          .filter((lobby) => lobby.mp === mine && !lobby.code)
          .map((lobby) => ({
            id: lobby.id,
            name: lobby.name,
            levelName: lobby.levelName,
            // Sent by the real relay and long ignored by the client. A
            // double that omitted it would let a consumer’s own
            // lobby-filtering tests pass against a list that can never be
            // filtered.
            mp: lobby.mp,
          })),
      })
      return
    }

    if (t === 'cancel') {
      const lobby = hosting.get(connection)
      if (lobby) forget(lobby)
      say(connection, { t: 'cancelled' })
      return
    }

    if (t === 'bye') {
      // Leaving on purpose: the teardown a close does, now, and no seat held.
      // No version gate, as Relay.cs has none: a relay from before this drops
      // it unread, and a client from before it never sends one.
      teardown(connection, true)
      return
    }

    if (t === 'join') {
      if (Number(message.v ?? 0) !== TESTKIT_PROTOCOL_VERSION) {
        say(connection, { t: 'mismatch' })
        return
      }
      if (busy(connection)) {
        say(connection, { t: 'gone' })
        return
      }
      const code = typeof message.code === 'string' ? message.code.toUpperCase() : null
      const lobby = code
        ? byCode.get(code)
        : lobbies.get(String(message.id ?? ''))
      // ITS OWN LOBBY is not a game to join. This paired the socket with
      // itself: started twice, as seat 0 and as seat 1, with every frame it
      // sent coming straight back. Answered like a lobby that is not there,
      // and nothing is changed, so the lobby is still open for somebody else.
      if (!lobby || lobby.host === connection) {
        say(connection, { t: 'gone' })
        return
      }
      if (String(message.mp ?? '') !== lobby.mp) {
        say(connection, { t: 'mismatch' })
        return
      }
      // Delisted at the moment of pairing, which is what makes a mid-game join
      // impossible by construction rather than by a check somebody could
      // forget.
      forget(lobby)
      // AND THE JOINER'S OWN, if it has one. A host who then joined somebody
      // else kept a lobby on the list, and whoever joined that took this
      // socket away from the partner it had just been given. Taken down only
      // here, once the join is certain: a join that is refused changes
      // nothing. A second `host` replaces a first lobby in the same way.
      const left = hosting.get(connection)
      if (left) forget(left)
      peers.set(lobby.host, connection)
      peers.set(connection, lobby.host)
      const hostToken = mintResume()
      const guestToken = mintResume()
      resumeTokens.set(lobby.host, hostToken)
      resumeTokens.set(connection, guestToken)
      playingAs.set(lobby.host, lobby.mp)
      playingAs.set(connection, lobby.mp)
      matches.set(lobby.id, {
        id: lobby.id,
        mp: lobby.mp,
        level: lobby.level,
        seed: lobby.seed,
        a: lobby.host,
        b: connection,
        watchers: [],
      })
      inMatch.set(lobby.host, lobby.id)
      inMatch.set(connection, lobby.id)
      say(lobby.host, { t: 'start', level: lobby.level, seed: lobby.seed, you: 0, resume: hostToken })
      say(connection, { t: 'start', level: lobby.level, seed: lobby.seed, you: 1, resume: guestToken })
      return
    }

    if (t === 'spectate') {
      if (Number(message.v ?? 0) !== TESTKIT_PROTOCOL_VERSION) {
        say(connection, { t: 'mismatch' })
        return
      }
      const match = matches.get(String(message.id ?? ''))
      if (!match || busy(connection)) {
        say(connection, { t: 'gone' })
        return
      }
      if (match.mp !== String(message.mp ?? '')) {
        // Same gate as joining: a watcher runs the game’s own simulation, so
        // one on the wrong build watches a divergence rather than a match.
        say(connection, { t: 'mismatch' })
        return
      }
      // Its own lobby goes, as it does for a socket that joins or takes a
      // seat back. Left listed, it paired the stranger who joined it with a
      // watcher.
      const left = hosting.get(connection)
      if (left) forget(left)
      match.watchers.push(connection)
      watching.set(connection, match.id)
      say(connection, { t: 'start', level: match.level, seed: match.seed, you: -1 })
      say(match.a, { t: 'watchers', n: match.watchers.length })
      say(match.b, { t: 'watchers', n: match.watchers.length })
      return
    }

    if (t === 'resume') {
      if (Number(message.v ?? 0) !== TESTKIT_PROTOCOL_VERSION) {
        say(connection, { t: 'mismatch' })
        return
      }
      const token = String(message.token ?? '')
      const vacancy = vacancies.get(token)
      if (
        busy(connection) ||
        !vacancy ||
        vacancy.closed ||
        vacancy.mp !== String(message.mp ?? '')
      ) {
        say(connection, { t: 'gone' })
        return
      }
      vacancies.delete(token)
      vacancy.closed = true
      // The other way into a game, and the same lobby left behind: a player
      // who dropped, opened a lobby on the new socket and then came back to
      // their seat after all.
      const left = hosting.get(connection)
      if (left) forget(left)
      peers.set(connection, vacancy.waiting)
      peers.set(vacancy.waiting, connection)
      const fresh = mintResume()
      resumeTokens.set(connection, fresh)
      playingAs.set(connection, vacancy.mp)
      // BACK IN THE MATCH, and not only back in the pair. The match is what
      // the watchers hang off: it is where a frame finds them, where the seat
      // on their copy is read from, who is told how many are watching, and
      // what ends when a player leaves for good. This wrote none of it, so a
      // returning player’s frames reached their partner and nobody else --
      // and a watcher, who steps a tick only with both seats’ input in hand,
      // was frozen from the drop onwards.
      //
      // THE SEAT MOVES TOO. It is read off which socket the match has as `a`,
      // so writing the entry alone tags a returning host as seat 1.
      const match = matches.get(vacancy.matchId)
      if (match) {
        inMatch.set(connection, match.id)
        if (match.a === vacancy.waiting) match.b = connection
        else match.a = connection
      }
      say(connection, { t: 'resumed', resume: fresh })
      say(vacancy.waiting, { t: 'peer-resumed', since: Number(message.since) | 0 })
      return
    }

    if (t === 'ping') {
      say(connection, { t: 'pong', at: message.at })
      return
    }

    // The signalling for a direct link: to the partner and to nobody else.
    // Never to a watcher, because it carries addresses, and never copied the
    // way PASS_THROUGH is. Unpaired, it goes nowhere.
    if (t === SIGNAL && !options.legacy) {
      const peer = peers.get(connection)
      if (peer) {
        signals.push(String(message.kind))
        say(peer, message)
      }
      return
    }

    if (PASS_THROUGH.has(t)) {
      const peer = peers.get(connection)
      if (peer) say(peer, message)
      const match = matches.get(inMatch.get(connection) ?? '')
      if (match && match.watchers.length > 0) {
        // Tagged with the seat, and only on the watchers’ copy. A player
        // knows which frames are theirs because they sent them; a watcher has
        // no other way to tell one stream from the other.
        const seat = match.a === connection ? 0 : 1
        for (const watcher of match.watchers) say(watcher, { ...message, seat })
      }
    }
    // Anything else is dropped in silence, exactly as Relay.cs does. The
    // whitelist being closed is architecture: "do not send game state over the
    // wire" is only true while nothing can.
  }

  return {
    signals,
    get lobbyCount() {
      return lobbies.size
    },
    get pairCount() {
      return peers.size / 2
    },
    advance(ms) {
      if (link) link.advance(ms)
      else ownClock += ms
      expireVacancies()
    },
    connect(handlers) {
      const connection: Connection = {
        id: sequence++,
        open: true,
        closing: false,
        deliver: handlers.deliver,
        closed: handlers.closed,
      }
      /** The relay sees the socket go: out of every table, and the client told. */
      const gone = (): void => {
        if (!connection.open) return
        connection.open = false
        teardown(connection)
        connection.closed()
      }
      return {
        send(message: unknown) {
          if (!connection.open || connection.closing) return
          const payload = JSON.stringify(message)
          if (link) {
            link.send('up', connection.id, payload, (raw) => {
              if (!connection.open) return
              const parsed = JSON.parse(raw)
              if (parsed && typeof parsed === 'object') handle(connection, parsed as Record<string, unknown>)
            })
          } else {
            const parsed = JSON.parse(payload)
            if (parsed && typeof parsed === 'object') handle(connection, parsed as Record<string, unknown>)
          }
        },
        close() {
          if (!connection.open || connection.closing) return
          connection.closing = true
          // BEHIND what it already sent. This was instant, which no socket
          // over TCP is: a frame sent just before closing reached a relay
          // that had already torn the socket down, and was dropped. That is
          // how a `bye` would be lost, and how a session that says goodbye
          // would look, to this double, exactly like one that does not.
          if (link) link.send('up', connection.id, '', gone, true)
          else gone()
        },
        drop() {
          if (!connection.open) return
          connection.closing = true
          gone()
        },
      }
    },
  }
}
