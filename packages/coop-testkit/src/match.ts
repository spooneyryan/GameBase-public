/**
 * Two sessions, one relay, one simulated link, one manual clock.
 *
 * This is the test docs/INTEGRATION.md calls step 10 and the only one that
 * catches the failure that matters — and until now every consumer assembled it
 * by hand from a printed snippet.
 *
 * The two things it gets right that a hand-assembled one usually does not:
 *
 * **It drains before comparing.** A rollback client's newest ticks are
 * PROVISIONAL by design; they were stepped against a predicted peer input that
 * has not arrived. Comparing mid-flight makes correct netcode look broken, and
 * is the first thing in the Tests section of TROUBLESHOOTING.
 *
 * **It arms the alarm before trusting it.** `desync` never firing proves
 * nothing about a session that never predicted anything. `expectHealthy` fails
 * a run where no rollback occurred or no fingerprint was compared, which is how
 * a green test that exercised nothing is told from a green test that exercised
 * the rewind path.
 */

import { createCoop, type CoopHooks, type CoopSession, type CoopSocket } from '@ccllc/coop'
import {
  createSpectator,
  type Spectator,
  type SpectatorEvents,
  type SpectatorHooks,
} from '@ccllc/coop/spectate'
import { createDirectConnect, type DirectConnect, type DirectState } from '@ccllc/coop/direct'
import { Link, type LinkConditions } from './link.js'
import { createFakePeerNetwork, type FakePeerNetwork, type FakePeerOptions } from './peer.js'
import { createFakeRelay, type FakeRelay } from './relay.js'

/**
 * Play the match over `@ccllc/coop/direct` as well as the relay. The direct
 * path is a second route on the same link, with its own conditions.
 */
export interface MatchDirectOptions {
  /** The direct route's latency, jitter, loss and ordering. Default: 10 ms, ordered. */
  route?: LinkConditions
  /** How ICE behaves: see FakePeerOptions. */
  ice?: FakePeerOptions['ice']
  slowMs?: number
  /** Whether each player consents. Default: both. */
  consent?: readonly [boolean, boolean]
  /** Which seats use the direct transport at all. Default: both. */
  seats?: readonly [boolean, boolean]
  /** Run the relay as one from before `sig` existed. */
  legacyRelay?: boolean
}

export interface MatchOptions<TInput> {
  /** Builds the hooks for one seat. Called once per seat, with 0 then 1. */
  hooks(seat: number): CoopHooks<TInput>
  token?: string
  tps?: number
  seed?: number
  payload?: unknown
  link?: LinkConditions
  /** Fixed prediction window, if the test needs one. Omit to auto-size. */
  maxPredict?: number
  /** Tape every input, so match.host.recording() returns a replayable document. */
  record?: boolean
  /** How long the relay holds a dropped seat. Zero restores the old behaviour. */
  resumeWindowMs?: number
  /** Turn the client-side reconnect off, for testing that a session opts out. */
  resume?: boolean
  on?: (seat: number, event: MatchEvent) => void
  /** Add a direct link between the two players: see MatchDirectOptions. */
  direct?: MatchDirectOptions
}

export type MatchEvent =
  | { kind: 'desync'; tick: number; detail: 'too-late' | 'fingerprint' }
  | { kind: 'ended'; reason: 'peer-gone' | 'no-connection' | 'left' }
  | { kind: 'status'; text: string; level: 'info' | 'error' | 'mismatch' }
  | { kind: 'interrupted'; interrupted: boolean; ms: number }

/**
 * How often each seat is pumped, for `advance`. A browser throttles a hidden
 * tab's timers to about once a second, and a session pumped that seldom
 * banks a burst of ticks at every wake — a different life from its peer's,
 * which pumps every frame. `pumpEveryMs: [16, 1000]` is a host watching and
 * a joiner who has switched tabs.
 */
export interface MatchPace {
  pumpEveryMs?: readonly [number, number]
}

export interface Match {
  readonly host: CoopSession
  readonly join: CoopSession
  readonly sessions: readonly [CoopSession, CoopSession]
  readonly relay: FakeRelay
  readonly link: Link
  /** Desyncs reported by either side, in order. Should stay empty. */
  readonly desyncs: Array<{ seat: number; tick: number; detail: string }>
  /** True once both sides have had `started` fire. */
  readonly running: boolean
  /**
   * Advance the simulated clock, pumping both sessions. `ms` is game time, so
   * a minute of play costs a millisecond of test.
   */
  advance(ms: number, stepMs?: number, pace?: MatchPace): void
  /**
   * Let everything in flight land WITHOUT advancing the clock, so the two runs
   * become comparable. Returns true when both sides settled.
   */
  drain(attempts?: number): boolean
  /**
   * Cut one seat’s socket, the way a tunnel does.
   *
   * Not the same as `leave()`, which says goodbye first: nothing here is
   * deliberate, so the session treats it as a drop and tries to take its
   * seat back. The relay holds the
   * seat for its window, the survivor is told, and the returning client asks
   * the peer to re-serve what it missed.
   */
  drop(seat: number): void
  /**
   * Attach a watcher to this match.
   *
   * A real spectator over the same simulated link, pumped by `advance` along
   * with the players — so a test can assert the thing that actually matters,
   * which is that what a watcher computes matches what the players compute.
   */
  watch(hooks: SpectatorHooks<unknown>, on?: SpectatorEvents): Spectator
  /** Change the link mid-match. */
  reshape(conditions: LinkConditions): void
  /** Each seat's direct transport state, or null for a seat without one. */
  readonly direct: readonly [DirectState | null, DirectState | null]
  /** The fake peer network, when `direct` was given. */
  readonly peers: FakePeerNetwork | null
  dispose(): void
}

/**
 * Build a match and pair it. Synchronous throughout: nothing here touches a
 * real socket, a real clock or a real timer.
 */
export function createMatch<TInput>(options: MatchOptions<TInput>): Match {
  const link = new Link(options.link ?? {})
  const relay = createFakeRelay(link, options.resumeWindowMs ?? 30_000, {
    legacy: options.direct?.legacyRelay ?? false,
  })
  const direct = options.direct
  if (direct) link.route('direct', { latencyMs: 10, ...direct.route })
  const peers = direct
    ? createFakePeerNetwork(link, 'direct', { ice: direct.ice ?? 'ok', slowMs: direct.slowMs })
    : null
  const token = options.token ?? 'testkit'
  const desyncs: Array<{ seat: number; tick: number; detail: string }> = []
  const started = [false, false]
  let lobbyId: string | null = null
  // Separate from link.now on purpose -- see drain(). Frames keep flying while
  // the simulation stands still.
  let gameClock = 0
  /** The game time each seat was last pumped at, for a paced `advance`. */
  const lastPumped: [number, number] = [0, 0]

  /** Every socket a seat has opened, newest last, so a test can cut one. */
  const socketsBySeat: Array<Array<{ drop(): void }>> = [[], [], []]
  /** Watchers attached with `watch`, pumped by `advance` with the players. */
  const watchers: Spectator[] = []

  const connectFor = (seat: number): ((url: string) => CoopSocket) => (_url: string) => {
    let onOpen: (() => void) | null = null
    let onMessage: ((ev: unknown) => void) | null = null
    let onClose: (() => void) | null = null

    const socket = relay.connect({
      deliver: (message) => onMessage?.({ data: JSON.stringify(message) }),
      closed: () => onClose?.(),
    })
    socketsBySeat[seat]?.push(socket)

    return {
      send: (data: string) => socket.send(JSON.parse(data)),
      close: () => socket.close(),
      addEventListener(type, cb) {
        if (type === 'open') {
          onOpen = () => cb({})
          // The session sends its first frame from the open handler, so this
          // has to happen before it returns rather than on a timer -- there is
          // no timer here to fire.
          onOpen()
        } else if (type === 'message') onMessage = cb
        else onClose = () => cb({})
      },
    }
  }

  const transports: [DirectConnect | null, DirectConnect | null] = [null, null]
  if (direct && peers) {
    for (const seat of [0, 1] as const) {
      if (!(direct.seats?.[seat] ?? true)) continue
      transports[seat] = createDirectConnect({
        iceServers: [],
        consent: () => direct.consent?.[seat] ?? true,
        open: connectFor(seat),
        peerConnection: peers.peerConnection,
        now: () => link.now,
      })
    }
  }

  const make = (seat: number): CoopSession =>
    createCoop<TInput>({
      url: `ws://testkit/seat-${seat}`,
      token,
      tps: options.tps ?? 60,
      maxPredict: options.maxPredict,
      record: options.record,
      resume: options.resume,
      // THE CLOCK, and it is the whole reason this harness measures anything
      // truthfully. Left to read performance.now, the session sees a round trip
      // of a fraction of a millisecond -- because the link runs on a simulated
      // clock that a global cannot observe -- and sizes its prediction window
      // for a LAN. Over a simulated transatlantic link it then hits the cap on
      // every tick and the two runs diverge, which reads as a netcode bug and
      // is not one.
      now: () => link.now,
      connect: transports[seat] ?? connectFor(seat),
      hooks: options.hooks(seat),
      on: {
        started: () => { started[seat] = true },
        desync: (tick, detail) => {
          desyncs.push({ seat, tick, detail })
          options.on?.(seat, { kind: 'desync', tick, detail })
        },
        ended: (reason) => options.on?.(seat, { kind: 'ended', reason }),
        status: (text, level) => options.on?.(seat, { kind: 'status', text, level }),
        interrupted: (interrupted, ms) =>
          options.on?.(seat, { kind: 'interrupted', interrupted, ms }),
        lobbies: (list) => {
          // Only ever our own game's, which is the filtering every consumer
          // should be doing and the harness should demonstrate.
          lobbyId = list.find((lobby) => lobby.joinable)?.id ?? null
        },
      },
    })

  const host = make(0)
  const join = make(1)

  // Retried, because a lossy link drops handshake frames too and a harness
  // that could only pair over a perfect wire could not test the lossy case at
  // all. This is what a person does: the lobby list comes back empty, so they
  // press the button again. Ten attempts is far more than any survivable loss
  // rate needs and still fails fast on a genuinely broken relay.
  const HANDSHAKE_ATTEMPTS = 10
  for (let attempt = 0; attempt < HANDSHAKE_ATTEMPTS && !lobbyId; attempt++) {
    if (attempt === 0 || !host.hostedLobbyId) {
      host.host({
        name: 'host',
        levelName: 'testkit',
        payload: options.payload ?? {},
        seed: options.seed ?? 12345,
      })
      link.settle()
    }
    join.list()
    link.settle()
  }
  if (!lobbyId) throw new Error('the joiner never saw the hosted lobby')

  for (let attempt = 0; attempt < HANDSHAKE_ATTEMPTS && !(started[0] && started[1]); attempt++) {
    join.join(lobbyId)
    link.settle()
  }
  if (!started[0] || !started[1]) {
    throw new Error(`both sides should have started; got ${JSON.stringify(started)}`)
  }

  return {
    host,
    join,
    sessions: [host, join],
    relay,
    link,
    desyncs,
    get running() {
      return Boolean(started[0] && started[1])
    },
    advance(ms, stepMs = 1000 / (options.tps ?? 60), pace = {}) {
      const every = pace.pumpEveryMs ?? [0, 0]
      // Stepped rather than jumped. `pump` caps a single delta at 1.2 seconds
      // and banks no more than 30 ticks, so one big jump is not the same thing
      // as playing for that long -- it is a tab coming back from the
      // background, which is a different test.
      let remaining = ms
      while (remaining > 0) {
        const slice = Math.min(stepMs, remaining)
        // Through the relay rather than straight to the link: the same clock,
        // and then the relay retires the seats whose window shut in the
        // slice. A real relay wakes itself for that; this one has to be told
        // that time passed, or a survivor who sends nothing is never told.
        relay.advance(slice)
        gameClock += slice
        if (gameClock - lastPumped[0] >= every[0]) {
          host.pump(gameClock)
          lastPumped[0] = gameClock
        }
        if (gameClock - lastPumped[1] >= every[1]) {
          join.pump(gameClock)
          lastPumped[1] = gameClock
        }
        for (const watcher of watchers) watcher.pump(gameClock)
        remaining -= slice
      }
    },
    drain(attempts = 200) {
      // THE GAME CLOCK DOES NOT MOVE. That is what makes this a drain rather
      // than more play: `pump` adds `now - last` to its accumulator, so
      // repeated calls with the same argument step nothing new while still
      // running `reconcile` -- which is where a late peer input rewinds and
      // re-simulates. The tick each side has REACHED stops moving; the tick
      // each side has CONFIRMED climbs to meet it.
      //
      // The link's own clock does keep moving, and must: the frames in flight
      // have to arrive. Real time passing while the simulation does not advance
      // is exactly the situation being modelled.
      for (let i = 0; i < attempts; i++) {
        link.settle()
        host.pump(gameClock)
        join.pump(gameClock)
        for (const watcher of watchers) watcher.pump(gameClock)
        if (link.inFlight === 0 && host.stats.ahead === 0 && join.stats.ahead === 0) return true
      }
      return false
    },
    drop(seat) {
      // The NEWEST socket for that seat: a session that has already resumed
      // once has an older, dead one behind it, and closing that would do
      // nothing at all while looking like it had.
      const sockets = socketsBySeat[seat]
      const live = sockets?.[sockets.length - 1]
      if (!live) throw new Error(`seat ${seat} has no socket to drop`)
      live.drop()
      link.settle()
    },
    watch(hooks, on) {
      const id = host.hostedLobbyId ?? lobbyId
      if (!id) throw new Error('there is no match id to watch')
      const spectator = createSpectator({
        url: `ws://testkit/watcher-${watchers.length}`,
        token,
        matchId: id,
        tps: options.tps ?? 60,
        hooks,
        on,
        connect: connectFor(2),
      })
      watchers.push(spectator)
      link.settle()
      return spectator
    },
    reshape(conditions) {
      link.reshape(conditions)
    },
    get direct() {
      return [transports[0]?.state ?? null, transports[1]?.state ?? null] as const
    },
    peers,
    dispose() {
      for (const watcher of watchers) watcher.dispose()
      host.dispose()
      join.dispose()
    },
  }
}

/**
 * Assert that a finished match actually exercised what it claims to have.
 *
 * Throws with a specific reason rather than returning a boolean, because the
 * reason IS the value: "0 rollbacks" and "3 desyncs" are different bugs and a
 * caller that only knows the run was unhealthy has to go and find out which.
 */
export function expectHealthy(
  match: Match,
  { rollback = true, fingerprints = true }: { rollback?: boolean; fingerprints?: boolean } = {},
): void {
  if (match.desyncs.length > 0) {
    const first = match.desyncs[0]!
    throw new Error(
      `the two runs diverged: ${match.desyncs.length} desync(s), first at tick ${first.tick} (${first.detail}) on seat ${first.seat}`,
    )
  }
  const [host, join] = match.sessions
  if (rollback && !(host.stats.rollbacks > 0 && join.stats.rollbacks > 0)) {
    throw new Error(
      `the rewind path never ran (${host.stats.rollbacks} and ${join.stats.rollbacks} rollbacks). ` +
        'A run with no rollback says nothing about rollback: add latency to the link, or pass {rollback: false} if that is deliberate.',
    )
  }
  if (fingerprints && !(host.stats.checked > 0 && join.stats.checked > 0)) {
    throw new Error(
      `no fingerprint was ever compared (${host.stats.checked} and ${join.stats.checked} checked). ` +
        'The desync alarm was never armed, so "no desync fired" means nothing: supply a fingerprint hook, play for longer, or pass {fingerprints: false}.',
    )
  }
}
