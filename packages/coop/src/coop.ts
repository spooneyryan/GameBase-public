/**
 * Lockstep co-op, as a black box.
 *
 * This module knows nothing about GateRunner. It owns the socket, the lobby
 * handshake, the input buffers, the tick clock, and the restart handshake;
 * the game supplies four callbacks and gets a session back. That boundary is
 * the point: everything inside here is netcode the two games can share, and
 * everything outside is the game itself.
 *
 * THE BET. Both clients run the same deterministic simulation and exchange
 * nothing but inputs. The server never simulates and never needs to
 * understand the game; it forwards opaque frames.
 *
 * WHAT THE GAME PROVIDES (CoopHooks):
 *   localInput(t) — this player's input for one tick, small and serializable
 *   start(ctx)    — build a fresh run from (payload, seed, seat)
 *   step(inputs)  — advance the simulation exactly one tick
 *   isFinished()  — has the run ended? (a finished run is not stepped, and
 *                   pausing it is private rather than sent to the peer)
 *
 * ...and optionally snapshot/restore/fingerprint, which buy ROLLBACK.
 *
 * WITHOUT THEM the session runs delay-based lockstep: a tick advances only
 * once every seat's input for it is in hand, so the two runs cannot drift —
 * not "should not", cannot — but your own input waits out half the round
 * trip before you see it, and a hiccup on their end is a hitch on yours.
 *
 * WITH THEM your input applies on the very next tick. The peer's is
 * PREDICTED — repeat what they last did, which is right the overwhelming
 * majority of the time, because a hand on a pointer is a continuous thing.
 * When their real input arrives for a tick already simulated and disagrees
 * with the guess, the session winds the game back to that tick and replays
 * everything since with the truth in place. The correction lands inside a
 * single frame, so nobody sees it; what they see is a game that answers
 * immediately. The trade is arithmetic: a handful of extra ticks per
 * correction, each about a tenth of a millisecond.
 *
 * The two modes are the same game — a rollback client and a delay client
 * compute identical states — because prediction only ever affects WHEN work
 * is done, never what the answer is. What changes is that the newest ticks
 * are provisional until the wire catches up.
 *
 * fingerprint is the alarm. Fingerprints of settled ticks are exchanged
 * periodically, so a divergence — which is supposed to be impossible —
 * surfaces in the second it happens instead of whenever somebody notices
 * that the two games disagree.
 */

// The session mints a seed for every rematch, and games need one for the first
// match. It used to be a private function here and an inlined `Math.random()`
// expression in every consumer; it is now one exported function that both use.
import { mintSeed } from './determinism.js'
import {
  DESYNC_REPORT_FORMAT,
  MATCH_RECORDING_FORMAT,
  RECORDING_VERSION,
  type DesyncReport,
  type MatchRecording,
  type RecordedInput,
} from './replay.js'

/**
 * Bumped when the wire format changes in a way older clients cannot read.
 *
 * 1 → 2: `list` carries the pairing token and the relay answers only matching
 * lobbies, `host` can ask for a private one and gets a join code back, `join`
 * accepts a code, and `cancel` exists. A version-1 client on a version-2 relay
 * would list nothing (it sends no token) and could not join by code; a
 * version-2 client on a version-1 relay would see every game on the box and
 * believe a private lobby was public. The second is why this is a refusal to
 * pair rather than a graceful degradation.
 *
 * NOT bumped for `bye`, the goodbye a session sends as it leaves on purpose,
 * because nothing on either side misreads it. A relay from before it drops it
 * unread, as it drops every message it does not know, and holds the seat for
 * its window as it always did. A client from before it never sends one, and
 * a relay that knows it treats that client's close as the drop it always
 * treated it as; the player left behind is sent `peer-gone`, which every
 * client already understands. Each pairing degrades to the old behaviour, so
 * bumping this would refuse pairs that work.
 */
export const PROTOCOL_VERSION = 2

export interface CoopLobby {
  id: string
  name: string
  levelName: string
  /**
   * The host's pairing token, and whether it matches ours.
   *
   * The relay has always sent this and this client always dropped it, which
   * left the lobby list unable to tell a game it can join from one it cannot.
   * Every lobby on the relay is listed — other games included, since one relay
   * is meant to serve all of them — so the player got a row of buttons of
   * which an unknown number were duds, and found out which by clicking one and
   * being refused.
   *
   * `joinable` is the answer to the only question a lobby UI actually has.
   * Filter on it, or grey the row and say why; either is better than the
   * click-and-see the list used to offer.
   */
  token: string
  joinable: boolean
}

export interface CoopStart {
  /** Whatever the host sent to describe the match — a level, a config. */
  payload: unknown
  seed: number
  /** This client's index: the host is 0, the joiner 1. */
  seat: number
  /**
   * How many seats this match has. Two, today.
   *
   * It is passed rather than assumed on purpose: a game that reads this
   * instead of hard-coding a pair needs no change on the day it is not two,
   * and that is the entire cost of not slamming the door. The decision to
   * stay at two — and where the two actually lives, which is mostly the
   * prediction state — is written up in docs/future.md, 2026-08-22.
   */
  players: number
}

export interface CoopHooks<TInput> {
  /**
   * This player's input for `tick`. A game reading a live pointer can ignore
   * the argument, but it is passed because scheduling sometimes commits
   * several ticks at once — a hidden tab pre-commits a second of them — and a
   * hook that cannot tell which tick it is answering for cannot be exact.
   */
  localInput(tick: number): TInput
  start(ctx: CoopStart): void
  step(inputs: TInput[]): void
  isFinished(): boolean
  /**
   * Optional; the seam for rollback and desync detection (see header).
   *
   * `snapshot` may be handed a buffer this session has finished with, to
   * refill instead of allocating. Ignoring it is correct but allocates a
   * snapshot every tick; honouring it makes steady-state rollback free of
   * garbage. Whatever is returned is what gets restored, so returning a
   * fresh object is always safe.
   */
  snapshot?(reuse?: unknown): unknown
  restore?(snap: unknown): void
  /**
   * A cheap value that changes when the simulated state changes. Exchanged
   * with the peer to catch a divergence in the second it happens rather than
   * whenever somebody notices the two games disagree.
   */
  fingerprint?(): string | number
  /**
   * Guess what the other player is doing `ahead` ticks past the last input we
   * actually have. `recent` is their last few real inputs, oldest first.
   *
   * Optional, and the default is to repeat their last input — which is right
   * for anything discrete, where a held button stays held and a guess between
   * two states is meaningless. For a CONTINUOUS input it is the crudest
   * guess there is: a hand sliding left is still sliding left, and assuming
   * it stopped is wrong in a specific, correctable direction. A game that
   * knows its input is continuous can say so here.
   *
   * This never affects correctness — every guess is checked against the truth
   * and re-simulated if it was wrong. What it buys is that the other player's
   * avatar moves smoothly instead of freezing and jumping, and that a guess
   * landing exactly right costs no rewind at all.
   */
  predictInput?(recent: TInput[], ahead: number): TInput
}

export interface CoopEvents {
  /** Human-readable state for the lobby UI. */
  status?(text: string, kind: 'info' | 'error' | 'mismatch'): void
  lobbies?(list: CoopLobby[]): void
  started?(ctx: CoopStart): void
  /** The session is over: the peer left, or the socket never opened. */
  ended?(reason: 'peer-gone' | 'no-connection' | 'left'): void
  /**
   * The two runs are no longer the same game.
   *
   * Either a correction arrived for a tick older than the rollback window and
   * could not be applied, or the peer's fingerprint for a settled tick did
   * not match ours. Both are meant to be impossible; silence would mean two
   * players quietly playing different games, which is the one failure
   * lockstep exists to rule out.
   *
   * `report` is the flight recorder: the inputs, the fingerprints and which
   * ticks were predicted, for the last few hundred ticks around the
   * divergence. It is a third argument rather than a replacement so existing
   * handlers keep working, and it is always populated — it comes out of
   * buffers the session already keeps. Send it to yourself; `replayMatch` and
   * `firstDivergence` in `@ccllc/coop/replay` turn it back into the tick the
   * two runs actually parted company at, which is generally well before this
   * one.
   */
  desync?(tick: number, detail: 'too-late' | 'fingerprint', report: DesyncReport): void
  /** Pause travelled from the other player. */
  paused?(paused: boolean): void
  /**
   * The match is interrupted, or is not any more.
   *
   * Fires with `true` when a socket drops — this one or the peer’s — and the
   * seat is being held open, and with `false` when play resumes. `ms` is how
   * long the relay will wait.
   *
   * Show something. A game that silently freezes is indistinguishable from a
   * game that broke, which is the same argument `ended` already carries — and
   * the whole value of holding the seat is lost if the player has already
   * given up and closed the tab.
   */
  interrupted?(interrupted: boolean, ms: number): void
}

/** The bits of a WebSocket this module uses; fakes implement it in tests. */
export interface CoopSocket {
  send(data: string): void
  close(): void
  addEventListener(type: 'open' | 'message' | 'close', cb: (ev: unknown) => void): void
}

export interface CoopOptions<TInput> {
  /** Absolute ws:// or wss:// URL of the relay. */
  url: string
  /**
   * Compatibility token. Two clients pair only if theirs match exactly, so
   * put everything behaviour-defining in it — engine hash, rules version.
   */
  token: string
  hooks: CoopHooks<TInput>
  on?: CoopEvents
  /** Ticks per second the simulation runs at. */
  tps?: number
  /**
   * How to open a socket. Defaults to the browser's WebSocket; a test can
   * substitute a pair of fakes with latency, which is the only way to
   * exercise rollback without two machines and a bad connection.
   */
  connect?: (url: string) => CoopSocket
  /**
   * Ticks of prediction to allow before refusing to run further ahead of the
   * peer. Rollback cost grows with this, and so does the correction when a
   * guess was wrong. Omit it and the session sizes it from the measured round
   * trip, which is almost always the better answer — a fixed limit is either
   * too tight for a phone on a train or too loose for a desk.
   */
  maxPredict?: number
  /**
   * Where the session reads the time, for everything that is not `pump`.
   *
   * Defaults to `performance.now`. It is injectable for the same reason
   * `createHistory` takes a `now` and `createLoop` takes a `requestFrame`: a
   * module that reaches for a global cannot be driven.
   *
   * The failure that produced this option is worth recording, because it looked
   * like a netcode bug for an hour. A test harness with a SIMULATED link — one
   * that delivers a frame 150ms of game time later, on a clock the test
   * advances — could not affect `performance.now`, so the round trip measured
   * here came back at a fraction of a millisecond. The session then sized its
   * prediction window for a LAN, ran into the cap on every tick over a
   * transatlantic link, and the two runs diverged. Nothing was wrong with the
   * netcode; the session had simply been told, by the only clock it could read,
   * that the wire was instant.
   *
   * A game passes nothing here. Anything driving the session on a clock of its
   * own — a test, a replay, a headless simulation — passes the same clock it
   * pumps with, and everything downstream (`rtt`, the window, `inputDelay`,
   * `stalledMs`, the rematch debounce) then agrees with the link it is on.
   */
  now?: () => number
  /**
   * Keep every input of the match, so `recording()` can hand back a document
   * that replays it.
   *
   * Off by default because it grows without bound — a pair of numbers per
   * tick, so roughly seven thousand entries a minute at 60fps. Small in
   * absolute terms, unbounded in principle, and a session is meant to be able
   * to run all afternoon.
   *
   * The DESYNC REPORT does not need this and is always available: it is
   * harvested from buffers the session already keeps for other reasons, so it
   * costs nothing until something goes wrong.
   */
  record?: boolean
  /**
   * Try to take the seat back when the socket drops, instead of ending.
   *
   * On by default, because the alternative — which is what this component did
   * until now — is that any transport blip ends the match outright. The
   * consumers are browsers and phones; a cellular radio waking from idle is
   * already why the round-trip sampler exists.
   *
   * What it costs is a bounded buffer of this seat’s own recent inputs, so
   * the returning player can be re-served what they missed. About ten seconds
   * of them.
   */
  resume?: boolean
}

interface Wire {
  t: string
  [k: string]: unknown
}

/** Seconds of simulation one pump may run, so a stall cannot become a sprint. */
const MAX_PUMP_TICKS = 180
/**
 * Ticks of waiting time a client may make up once the wire delivers.
 *
 * Time spent stalled is not simply owed to the simulation — banking all of it
 * makes a run sprint through hundreds of ticks the moment input lands, and
 * the two players end up watching the same game seconds apart. But keeping
 * only a tick or two is the opposite mistake: every wait then costs real
 * time permanently, so a peer that delivers in bursts — a phone at 40fps, a
 * tab the browser has throttled — drags its partner's whole game into slow
 * motion, which is a strange punishment for something happening on somebody
 * else's machine. Half a second is enough to absorb any jitter worth
 * absorbing and short enough that catching up reads as smooth.
 */
const MAX_BANKED_TICKS = 30
/** Prediction window bounds, in ticks. 24 is four tenths of a second. */
const PREDICT_MIN = 8
const PREDICT_MAX = 24
/** Ticks between round-trip samples once a run is under way. */
const PING_EVERY = 120
/** …and while the window is still wider than the link seems to need. */
const PING_FAST = 15
/**
 * Ticks of input delay to carry even with rollback available.
 *
 * Rollback CAN run with none, applying your input to the very next tick, and
 * that is the wrong trade at both ends of a link. Committing input two ticks
 * out means the peer receives it two ticks before they need it, so on a fast
 * connection they never predict at all: no rewinds, no jitter on your avatar,
 * no re-simulation. On a slow one it shortens their prediction window by the
 * same two ticks. What it costs you is 33ms of input delay — which is what
 * the old delay-lockstep charged on its BEST day, its floor being the same
 * two ticks, so this is never worse than what co-op did before and is a great
 * deal better as soon as the link is worse than a LAN.
 *
 * Two rather than three because a third of a frame at 60Hz is around the
 * point where a hand starts to notice, and rollback is there to cover
 * anything past that.
 */
const INPUT_DELAY = 2
/**
 * How far input delay may be pushed to buy back CPU, and the frame budget
 * that decides it.
 *
 * Re-simulation costs one tick of the game per tick of prediction, every
 * frame a guess turns out wrong — cheap for a game whose tick is 150µs and
 * ruinous for one whose tick is 3ms. Rather than let a heavy simulation drop
 * frames, the session buys the window back down by committing input further
 * ahead: each tick of delay is a tick the peer no longer has to predict.
 * Latency you can feel is better than a frame rate you can see, but only up
 * to a point, hence the ceiling.
 */
const INPUT_DELAY_MAX = 8
const RESIM_BUDGET_MS = 4
/**
 * Ticks of lead to allow beyond what the link actually requires.
 *
 * Two clients never tick at exactly the same rate — different machines,
 * different clocks, a browser throttling one of them — and the faster one
 * pulls ahead until it is pinned against the prediction cap, re-simulating
 * the whole window every frame and watching a game half a second ahead of
 * its partner's. Giving up the occasional tick holds the lead at roughly
 * what the wire imposes, which is the cheapest and closest-matched place to
 * sit. The slack keeps it from correcting on jitter alone.
 */
const LEAD_SLACK = 3
/**
 * Ticks between giving one back, which caps the correction at about 3%.
 *
 * Rate-limited because the two things that make a lead grow need opposite
 * answers. DRIFT — one clock a fraction of a percent faster than the other —
 * is small, endless, and worth correcting, and 3% swamps it. A peer that has
 * genuinely fallen behind is the other case, and matching it would mean
 * halving our own game to keep company with a machine having a bad second;
 * it is also the contagion this module was just fixed for. So the lead is
 * trimmed, never chased.
 */
const GIVE_EVERY = 30
/**
 * A peer silent this long between input frames is not keeping time.
 *
 * A peer sends input on every frame that steps — every 17ms at 60fps, every
 * 50 at 20 — and a jittery link rarely stretches a gap past a hundred. A tab
 * the browser has throttled sends once a second; a machine in a long pause
 * sends nothing at all.
 */
const QUIET_GAP_MS = 250
/** How long after such a gap the peer still counts as not keeping time. */
const QUIET_HOLD_MS = 1000

/** How far ahead a HIDDEN tab pre-commits its input, in ticks. */
const HIDDEN_LEAD = 75
/** Ignore a rematch request that arrives this soon after the last one. */
const REMATCH_DEBOUNCE_MS = 1200
/**
 * Ticks of settled fingerprints to keep. Sized to outlast any link worth
 * playing on: the peer's fingerprint arrives about a latency late, and one
 * for a tick we have already forgotten cannot be checked.
 */
const FP_HISTORY = 240

/**
 * The handle a game holds onto. Not generic in the input type: nothing on this
 * surface accepts or returns one — inputs go in through a hook and come out
 * through another — so a parameter here would be a phantom that TypeScript
 * could never check. (Air Hockey found this one, which is the sort of thing a
 * second consumer is for.)
 */
export interface CoopSession {
  readonly running: boolean
  readonly seat: number
  readonly seed: number
  /**
   * The last tick that will never be simulated again: stepped, and with the
   * peer's real input rather than a guess. -1 before the first. Exact
   * whenever it is read — between pumps too, when a peer's input has arrived
   * for a guessed tick that has not yet been checked against it.
   *
   * What a game plays sounds and effects up to. A crash heard on a predicted
   * tick can be rolled back and heard again when the tick is re-simulated,
   * or heard at all when the correction says it never happened; one heard at
   * or before `settled` cannot. Without rollback every stepped tick is
   * settled, and this is simply the last one.
   */
  readonly settled: number
  /** Milliseconds spent unable to step for want of the peer's input. */
  readonly stalledMs: number
  /**
   * The lobby this session is hosting, or null.
   *
   * The relay answers `host` with the new lobby's id and always has; this
   * client used to throw it away, so a host had no handle on its own lobby —
   * it could not name it, could not tell its own row in the list from anyone
   * else's, and could not take it down.
   *
   * Still set once somebody joins: the lobby became the match, and this id
   * is the one a watcher asks for. Null again if this session went and
   * joined somebody else's lobby instead, because the relay takes its own
   * down as it does.
   */
  readonly hostedLobbyId: string | null
  /**
   * The join code for the lobby this session is hosting, or null.
   *
   * Only set when `host` was called with `private: true`. Four characters
   * from an alphabet with no vowels and no O/0 or I/1 — so a code is never a
   * word in front of anybody, and never one of the pairs people mistype when
   * reading it out. Null again, with `hostedLobbyId`, if this session joined
   * somebody else's lobby instead.
   */
  readonly hostedCode: string | null
  /**
   * How many people are watching this match.
   *
   * Small, and the feature is half-imaginary without it: nobody plays to an
   * audience they cannot see.
   */
  readonly watchers: number
  /**
   * The match so far, as a document that replays it — or null unless
   *  was set.
   *
   * A match IS a seed, a payload and two input streams; determinism gives the
   * rest away. Hand one to  in  and the run
   * comes back, with no session, no socket and no clock involved.
   */
  recording(): MatchRecording | null
  /**
   * The flight recorder for a tick, without waiting for a desync.
   *
   * The same document  is handed. Useful when a player reports that
   * something looked wrong and no alarm fired.
   */
  report(tick?: number): DesyncReport
  host(match: {
    name: string
    levelName: string
    payload: unknown
    seed: number
    /**
     * Keep the lobby out of the public list and mint a join code instead.
     *
     * For playing with somebody you already know, which is most co-op. The
     * code arrives on `hostedCode`; the other player passes it to
     * `joinByCode`.
     */
    private?: boolean
  }): void
  /**
   * Ask for the lobby list.
   *
   * Scoped by the relay to lobbies whose pairing token matches this
   * session’s, so a shared relay stops offering one game’s rooms to another
   * game’s players. Private lobbies are never listed.
   */
  list(): void
  join(id: string): void
  /**
   * Join a private lobby by its four-letter code. Case-insensitive.
   */
  joinByCode(code: string): void
  /**
   * Take down the lobby this session is hosting, without closing the socket.
   *
   * There was no way to do this: a host who changed their mind had to
   * disconnect, which also threw away the connection and every round-trip
   * measurement taken on it, so the next lobby started blind.
   */
  cancel(): void
  /** Play the same match again: one new seed, both sides rebuild. */
  rematch(): void
  /**
   * Leave the match, or the lobby, and close the socket.
   *
   * Says `bye` to the relay first, so the other player is sent `peer-gone`
   * at once instead of being held for the relay's reconnect window as if this
   * were a dropped connection. `dispose` says it too. A relay from before
   * 2.0.52 ignores the goodbye and holds the seat for its window, as it did.
   */
  leave(): void
  /** Drive the simulation. Call every frame; the session paces itself. */
  pump(now: number): void
  /**
   * Fraction of the next tick already accumulated, in [0, 1]: the
   * interpolation factor for drawing between the last simulated tick's poses
   * and this one's, read right after `pump`. It is the same number a
   * fixed-step `render(dt, alpha)` loop computes for itself, provided here
   * because during a session this clock is the session's, not the game's.
   * Pegged at 1 while the session is stalled waiting on input — hold the
   * current pose — and 0 while no run is live. Presentation only: nothing in
   * the netcode reads it.
   */
  readonly alpha: number
  /** Local pause. Travels to the peer unless the run has already finished. */
  setPaused(paused: boolean): void
  readonly paused: boolean
  /** Is this session predicting and correcting, or waiting for every input? */
  readonly rollback: boolean
  /**
   * Hold outgoing input frames back by this many milliseconds.
   *
   * A diagnostic, and the only way to meet your own netcode: on one machine,
   * or two on the same desk, the wire is faster than a tick and prediction is
   * never wrong, so the rewind path never runs and a bug in it waits to be
   * found by somebody on a train. Set it from a console — `coop.lagMs = 150`
   * — to play against a link that behaves like one.
   */
  lagMs: number
  /**
   * How the netcode is actually doing. Cheap to read every frame.
   *
   * `checked` counts the peer's fingerprints that were compared against our
   * own. A silent alarm and an alarm nobody armed look identical from the
   * outside, and this is how they are told apart. With a `fingerprint` hook
   * on both sides it rises by one for every thirty ticks both have settled,
   * twice a second at 60 ticks a second, however those ticks settled: with
   * the peer's input in hand, or on a guess the input later confirmed. A
   * count that stops rising while the match plays is an alarm that has
   * stopped listening. Against a peer on a release before 2.0.52 it rises
   * only for ticks both sides happened to settle with real input.
   */
  readonly stats: {
    rollbacks: number
    resimulated: number
    ahead: number
    checked: number
    /** Ticks of input delay currently carried; rises with the cost of a tick. */
    inputDelay: number
    /** What one tick of the game measures, in milliseconds. */
    stepMs: number
    /** Best recent round trip to the relay and back, in milliseconds. */
    rtt: number
    /** Ticks of prediction currently allowed before the session waits. */
    window: number
  }
  dispose(): void
}

export function createCoop<TInput>(opts: CoopOptions<TInput>): CoopSession {
  const tps = opts.tps ?? 60
  const dt = 1 / tps
  // Every read of the time that is NOT the argument to pump. See CoopOptions.now:
  // a session that reaches for a global clock cannot be driven by a test whose
  // link runs on a simulated one, and will size its prediction window for a
  // wire it is not actually on.
  const clock = opts.now ?? (() => performance.now())
  const recording = opts.record === true
  const resumable = opts.resume !== false
  /**
   * The key to this seat, from `start` and refreshed on every `resumed`.
   * Whoever presents it inside the relay’s window takes the seat back, so it
   * is never listed and never leaves this client except to claim the seat.
   */
  let resumeToken: string | null = null
  /** A reconnect is in flight; the run is paused rather than over. */
  let resuming = false
  /**
   * This seat’s own committed inputs, kept far longer than `mine` is.
   *
   * `mine` is pruned to about twenty-six ticks — everything that could still
   * be rewound to — which is under half a second and nowhere near enough to
   * re-serve a peer who was away for ten. This is the buffer that makes a
   * resume recoverable rather than merely reconnected.
   *
   * Bounded, because a session is meant to be able to run all afternoon.
   */
  const resync = new Map<number, TInput>()
  /**
   * How far BEFORE the asked-for tick a re-serve starts.
   *
   * The two sides stopped hearing each other at slightly different ticks —
   * sending and receiving do not fail at the same instant — so a re-serve
   * that began exactly where this side stopped receiving can still leave the
   * other side short. A second of overlap costs sixty numbers and closes it.
   * Re-sending an input the peer already has is free: it sets the same value
   * at the same tick.
   */
  const RESYNC_SLACK = 60
  /** Ticks of local input kept for a returning peer: ten seconds at 60Hz. */
  const RESYNC_HISTORY = 600

  let ws: CoopSocket | null = null
  /** The lobby this session is hosting, from the relay's `hosted` reply. */
  let hostedId: string | null = null
  /** Its join code, when it was opened private. */
  let hostedCode: string | null = null
  let watchers = 0
  let everOpen = false
  let running = false
  let seat = 0
  let players = 2
  let seed = 0
  /**
   * Which GAME the inputs belong to — the seed doubles as the id, since a
   * restart mints exactly one and both sides adopt it.
   *
   * Normalized to a SIGNED 32-bit int everywhere it is read or written.
   * seedFrom-style hashes are often unsigned, and a client that stored the
   * unsigned value while its peer stored the signed one held different ids
   * for the same game — so each rejected every input the other sent and both
   * waited forever. Coin flip per restart. Normalize at every boundary.
   */
  let gen = 0
  let payload: unknown = null
  let tick = 0
  let scheduled = 0
  let acc = 0
  let last = 0
  let paused = false
  let stalledSince = 0
  let lastRestartAt = 0
  /**
   * Round trip, taken as the MINIMUM of recent samples rather than the latest.
   *
   * Latency spikes are additive — a sample is the true flight time plus
   * whatever queueing, scheduling or radio wake-up happened to land on it —
   * so the smallest of several is much closer to what the link can do than
   * any single reading. That matters most for the FIRST reading, which is
   * taken as the socket opens: on a phone that is a cellular radio coming out
   * of idle, which can be several hundred milliseconds that have nothing to
   * do with the connection you are about to play over. Sizing a prediction
   * window from that one number, and then unwinding it a tick at a time, is a
   * first game that runs deep expensive corrections and a fourth game that
   * feels fine — which is not a network being intermittent, it is this.
   */
  let rtt = 0
  const rttSamples: number[] = []
  const RTT_KEEP = 6
  const mine = new Map<number, TInput>()
  const theirs = new Map<number, TInput>()

  /**
   * ROLLBACK STATE.
   *
   * Enabled only when the game supplies snapshot/restore; without them the
   * session runs the delay-based lockstep it always did, which is the honest
   * fallback rather than a degraded guess.
   *
   * `confirmed` is the last tick whose peer input is KNOWN. Beyond it we
   * predict — repeat their last real input, which is right almost always,
   * because a hand on a pointer is a continuous thing. `guessed` records what
   * we assumed, so an arriving input can be compared against it: equal means
   * the prediction held and there is nothing to redo.
   */
  const rollback = typeof opts.hooks.snapshot === 'function' && typeof opts.hooks.restore === 'function'
  const fixedPredict = opts.maxPredict !== undefined
  let maxPredict = opts.maxPredict ?? PREDICT_MIN
  let lastPingTick = 0
  /** One-way flight time in ticks, from the most recent round-trip sample. */
  let oneWay = 2
  /** The window the measured link says it needs; maxPredict converges to it. */
  let wantPredict = PREDICT_MIN
  /** Ticks of input delay currently carried; raised when the sim is costly. */
  let inputDelay = INPUT_DELAY
  /** Rolling cost of one tick of the game, in milliseconds. */
  let stepMs = 0
  /**
   * How far ahead of its own confirmed input the peer says it is running.
   *
   * The two leads are what reveal drift, and neither one alone does. A link
   * with 200ms in it leaves BOTH sides running a dozen ticks ahead of what
   * they have confirmed, and that lead is inherent — giving it back would
   * just stall. But when one machine's clock, frame rate or throttling makes
   * it produce ticks faster than the other, its lead grows while the other's
   * shrinks, and the DIFFERENCE is the part that is nobody's fault but ours.
   * It costs four bytes on a message already being sent every frame.
   */
  let peerLead = 0
  /** When the peer's last input frame arrived, on `clock()`; 0 before one has. */
  let peerHeardAt = 0
  /** Until when the peer counts as not keeping time — see QUIET_GAP_MS. */
  let peerQuietUntil = 0
  let lastGiveTick = -GIVE_EVERY
  /** Smoothed lead: how deep a correction actually has to go, in ticks. */
  let leadAvg = 0
  const snaps = new Map<number, unknown>()
  const guessed = new Map<number, TInput>()
  let confirmed = -1
  /**
   * The oldest tick whose snapshot, guess, inputs and peer input may still be
   * held; everything before it has been retired. It follows the prediction
   * window but never passes `confirmed`: the window narrows as the link
   * improves, and a guess made under the wider one is still owed its truth.
   */
  let pruneFrom = 0
  let lastRealPeer: TInput | undefined
  /** The peer's last few REAL inputs, oldest first; what predictInput reads. */
  const peerRecent: TInput[] = []
  const PEER_RECENT = 4
  /**
   * Snapshot buffers that have aged out of the window, kept to be refilled.
   * The window is a couple of dozen ticks, so this stays tiny; without it a
   * rollback session would mint a fresh snapshot sixty times a second and
   * hand the collector a steady diet of large short-lived objects.
   */
  const spare: unknown[] = []
  /** Diagnostics, surfaced for the perf strip and for tests. */
  let rollbacks = 0
  let ticksResimulated = 0
  let fpChecked = 0

  /**
   * DESYNC ALARM.
   *
   * Fingerprints of SETTLED ticks only — ticks reached with nothing predicted
   * anywhere behind them. That restriction is what makes the comparison
   * meaningful: a provisional state legitimately differs between the two
   * clients, and comparing those would cry wolf every single tick, whereas
   * two settled states at the same tick must be identical or something is
   * genuinely wrong.
   *
   * A tick settles one of two ways, and for a long time only one of them was
   * fingerprinted. It is stepped with the peer's real input, or it is stepped
   * on a guess that the real input later confirms. The second is most ticks
   * on any link slower than the input delay, and in a turn-based game, where
   * the idle player's guess is nearly always right, it is very nearly all of
   * them. Burrow Brawl showed it: with 150ms of lag switched on mid-match the
   * host's `checked` stood at 40 while 2,500 ticks settled, because each of
   * them was confirmed, dropped and never looked at. See `fpPending`.
   */
  const fpAt = new Map<number, string | number>()
  /**
   * Fingerprints taken on a GUESS, at the ticks that are exchanged, waiting for
   * the guesses behind them to be confirmed.
   *
   * The state a confirmed guess leaves is the state it was stepped into, so
   * the fingerprint can be taken then, while that state is live, and held
   * until it is known to be final. The alternative, fingerprinting the state
   * once the guess is confirmed, means restoring a snapshot to read it and
   * restoring the present to carry on: two restores per tick, which costs
   * more than the step. Re-stepping the tick replaces the entry, with the
   * truth or with a new guess, so a wrong one can never be promoted.
   *
   * Only on the exchanged ticks, one in FP_EVERY, so prediction adds about one
   * fingerprint a second to a session that already takes one for every tick
   * it steps with real input.
   */
  const fpPending = new Map<number, string | number>()
  /**
   * The peer's fingerprints for ticks we have not settled YET.
   *
   * Whoever is running ahead sends fingerprints for the future, and simply
   * dropping those makes the alarm one-directional — the side in front never
   * checks anything, so a divergence is only ever caught by the side behind.
   * Held here and checked on arrival at the tick instead.
   */
  const peerFp = new Map<number, string | number>()
  /**
   * Every input of the match, when the game asked for one.
   *
   * Off by default because it grows without bound -- a number per seat per
   * tick, so about seven thousand entries a minute at 60fps. That is small in
   * absolute terms and unbounded in principle, and a session is meant to be
   * able to run all afternoon.
   */
  const taped: { local: RecordedInput[]; peer: RecordedInput[] } = { local: [], peer: [] }
  /**
   * The ticks whose fingerprints are exchanged: every multiple of this.
   *
   * Fixed ticks rather than each side's own moments. A side used to send a
   * fingerprint at the first tick it happened to settle by stepping with real
   * input once thirty had passed, so where it spoke depended on which of its
   * ticks had been predicted, and the other side could compare only if it had
   * settled that same tick the same way. On a fixed schedule both sides know
   * in advance which ticks will be asked about, and take those fingerprints
   * however the tick settles.
   *
   * A client from before this sends at its own moments still, and both kinds
   * read a fingerprint for a tick they never took as no evidence either way,
   * so a mixed pair compares less and never raises a false alarm.
   */
  const FP_EVERY = 30
  /** Highest tick already fingerprinted; each settles exactly once. */
  let fpHigh = -1

  /** Artificial one-way latency for diagnostics; see `lagMs` on the session. */
  let lagMs = 0
  const say = (msg: Wire): boolean => {
    try {
      const text = JSON.stringify(msg)
      if (lagMs > 0) {
        const sock = ws
        setTimeout(() => {
          // Only if it is still the socket we meant: a session that ended in
          // the meantime must not have its last frames arrive after it.
          try {
            if (sock === ws) sock?.send(text)
          } catch {
            /* the socket went away mid-flight; nothing to salvage */
          }
        }, lagMs)
        return true
      }
      ws?.send(text)
      return true
    } catch {
      return false
    }
  }
  const status = (text: string, kind: 'info' | 'error' | 'mismatch' = 'info') =>
    opts.on?.status?.(text, kind)

  /** Ticks of lead on local input, sized once per session from the RTT. */
  let delay = 2
  const sizeDelay = () => {
    oneWay = Math.ceil((rtt || 80) / 2 / (1000 * dt))
    delay = Math.max(2, Math.min(8, oneWay + 1))
    // Prediction has to cover the flight time or the session stalls waiting
    // for input that is merely in transit — the very thing rollback exists to
    // avoid. Sized to the trip plus headroom for jitter, and capped: at about
    // a fifth of a millisecond per tick a 24-tick correction is still only
    // some 5ms, but a limit past that is predicting most of a second of
    // somebody else's game, which stops being a guess.
    //
    // Given back a tick at a time rather than all at once. A link that just
    // needed a wide window will need it again shortly, and dropping straight
    // back to the measured value means stalling to re-learn what we knew.
    if (fixedPredict) return
    wantPredict = Math.max(PREDICT_MIN, Math.min(PREDICT_MAX, oneWay + 6))
    const want = wantPredict
    // Widening is one tick at a time, because the evidence for it is a single
    // stall and might be a hiccup. Narrowing can afford to be brisk: it is
    // backed by several round trips agreeing, and every tick held past what
    // the link needs is depth that every correction pays for.
    const shrink = Math.max(1, Math.ceil((maxPredict - want) / 3))
    maxPredict = Math.min(PREDICT_MAX, Math.max(want, maxPredict - shrink))
  }

  /**
   * Trade input delay against re-simulation cost.
   *
   * The window a peer must predict is the flight time less the delay we carry,
   * and re-simulating it costs that many ticks of the game per corrected
   * frame. When that bill runs past the budget the delay goes up a tick, and
   * when it is comfortably under, back down — hysteresis rather than a
   * threshold, so a game sitting near the line does not oscillate.
   *
   * Only the peer's bill can be paid this way, since it is their prediction
   * our delay shortens. Both ends run the same arithmetic on the same kind of
   * machine, so both raise together and both benefit; a one-sided rise is
   * still a gift to the player who needed it.
   */
  const sizeInputDelay = (): void => {
    if (!rollback || stepMs <= 0) return
    // The bill is the depth corrections are actually going to, measured,
    // rather than a window inferred from a ping. They agree on a healthy
    // link and the measurement is right on every other kind.
    const window = Math.max(0, leadAvg)
    const bill = window * stepMs
    if (bill > RESIM_BUDGET_MS && inputDelay < INPUT_DELAY_MAX) inputDelay++
    else if (inputDelay > INPUT_DELAY && (window + 2) * stepMs < RESIM_BUDGET_MS * 0.6) {
      inputDelay--
    }
  }

  function resetRun(newSeed: number): void {
    // A rematch is a different match. Carrying the previous one’s inputs
    // forward would produce a recording that replays two games as one.
    taped.local.length = 0
    taped.peer.length = 0
    resync.clear()
    seed = newSeed | 0
    gen = newSeed | 0
    tick = 0
    scheduled = 0
    acc = 0
    last = clock()
    stalledSince = 0
    lastRestartAt = clock()
    lastPingTick = 0
    inputDelay = INPUT_DELAY
    stepMs = 0
    peerLead = 0
    peerHeardAt = 0
    peerQuietUntil = 0
    lastGiveTick = -GIVE_EVERY
    leadAvg = 0
    // rtt and its samples are deliberately NOT cleared: it is the same link
    // as the game before. Each run opens with a burst of fresh sampling, so a
    // stale reading cannot outlive the conditions that produced it for long.
    mine.clear()
    theirs.clear()
    snaps.clear()
    pruneFrom = 0
    spare.length = 0
    guessed.clear()
    fpAt.clear()
    fpPending.clear()
    peerFp.clear()
    fpHigh = -1
    confirmed = -1
    lastRealPeer = undefined
    peerRecent.length = 0
    rollbacks = 0
    ticksResimulated = 0
    fpChecked = 0
    paused = false
    opts.hooks.start({ payload, seed, seat, players })
  }

  /**
   * Mail local input up to the horizon.
   *
   * The horizon is `delay` ticks — except in a HIDDEN tab, where the browser
   * throttles us to about 1Hz: there we pre-commit a full second so the
   * visible peer keeps playing smoothly between our bursts. The pointer
   * cannot move in a hidden tab, so what we pre-commit is exactly what live
   * scheduling would have sent.
   *
   * Under rollback the horizon is whatever this pump is about to step, plus
   * INPUT_DELAY. The batch matters: a machine drawing at 30fps owes the
   * simulation two ticks this frame, and committing only one caps the world
   * at one tick per frame — the game runs at half speed, and because the peer
   * is then fed thirty ticks of input a second it slows down in sympathy.
   * Sampling a batch together costs nothing, since every tick in it is being
   * answered at the same instant, which is all "now" means.
   */
  function schedule(): void {
    if (!running) return
    const hidden = typeof document !== 'undefined' && document.hidden
    const due = Math.min(MAX_PUMP_TICKS, Math.max(0, Math.floor(acc / dt) - 1))
    const upto = tick + (hidden ? HIDDEN_LEAD : rollback ? due + inputDelay : delay)
    if (scheduled > upto) return
    const first = scheduled
    const aims: TInput[] = []
    for (let t = first; t <= upto; t++) {
      const value = opts.hooks.localInput(t)
      mine.set(t, value)
      aims.push(value)
      if (resumable) {
        resync.set(t, value)
        resync.delete(t - RESYNC_HISTORY)
      }
    }
    scheduled = upto + 1
    say({ t: 'in', tick: first, aims, gen, lead: tick - 1 - confirmed })

    // Keep measuring the link. Two bytes every couple of seconds, and it is
    // what keeps the prediction window honest as the connection changes.
    // Four times a second while the window is wider than the link appears to
    // need, once every two seconds when it has settled. Sampling fast is how
    // a bad opening reading gets replaced quickly — and the opening reading
    // is taken as the socket opens, which on a phone is a radio waking up —
    // but keeping that rate up forever would be noise on a wire that
    // otherwise carries two bytes a tick.
    const converging = !fixedPredict && maxPredict > wantPredict + 2
    if (tick - lastPingTick >= (converging ? PING_FAST : PING_EVERY)) {
      lastPingTick = tick
      say({ t: 'ping', at: clock() })
    }
  }

  /**
   * Taped in `advance` rather than where inputs arrive, and that is the whole
   * correctness argument for the recording: this is the point at which a tick
   * is stepped with a PARTICULAR pair of inputs. A re-simulated tick passes
   * through here again with the corrected value, overwriting the guess, so
   * what ends up on the tape is what the settled run actually used -- which
   * is the only stream a replay could reproduce.
   */
  function tape(t: number, localIn: TInput, peerIn: TInput): void {
    if (!recording) return
    taped.local[t] = [t, localIn]
    taped.peer[t] = [t, peerIn]
  }

  /** Advance exactly one tick with the given inputs, recording what we used. */
  function advance(t: number, localIn: TInput, peerIn: TInput, real: boolean): void {
    tape(t, localIn, peerIn)
    if (rollback) {
      if (real) {
        guessed.delete(t)
      } else {
        // Save BEFORE stepping: a correction for tick t must resume from the
        // state t was entered with, not the one it produced. Re-simulating a
        // tick refills that tick's own buffer, which is why this reads the
        // map before it writes it.
        //
        // Only for PREDICTED ticks. A rewind always lands on a tick we
        // guessed at — a tick stepped with the peer's real input cannot turn
        // out to have been wrong, so its state is not a place anyone will
        // ever ask to go back to, and saving it is work with no reader.
        snaps.set(t, opts.hooks.snapshot!(snaps.get(t) ?? spare.pop()))
        guessed.set(t, peerIn)
      }
      // Keep only what could still be rewound to: nothing older than the
      // window, and nothing the peer's real input has already settled — but
      // never a tick still owed its correction. The window NARROWS as the
      // link improves (sizePredict), and a session that predicted out to the
      // old width holds guesses past the new edge. Pruning at the window alone
      // made `in` drop the truth for them on arrival, so the wrong guess
      // stood, `confirmed` moved past it, and the next fingerprint called it a
      // desync. A tab woken in one-second bursts, which widens the window and
      // then narrows it, did this within seconds. Everything below the floor
      // goes, not one key a tick: when the floor jumps, the keys it jumped
      // over would never be visited again. Buffers are retired, not dropped.
      //
      // `theirs` retires on the same floor as its neighbours: nothing reads a
      // peer input older than the oldest tick we could rewind to. Unpruned, it
      // held every input of the run — 36,000 in a ten-minute match.
      const floor = Math.min(t - maxPredict - 2, confirmed)
      for (; pruneFrom <= floor; pruneFrom++) {
        const aged = snaps.get(pruneFrom)
        if (aged !== undefined) {
          snaps.delete(pruneFrom)
          if (spare.length < 4) spare.push(aged)
        }
        guessed.delete(pruneFrom)
        mine.delete(pruneFrom)
        theirs.delete(pruneFrom)
      }
    }

    // The cost of a tick, smoothed. What the input-delay governor spends.
    const t0 = clock()
    opts.hooks.step(seat === 0 ? [localIn, peerIn] : [peerIn, localIn])
    const took = clock() - t0
    stepMs = stepMs === 0 ? took : stepMs * 0.95 + took * 0.05
    tick = t + 1

    // A tick stepped with the peer's REAL input leaves a settled state, and
    // that is the whole condition.
    //
    // It looks too weak, and is not. Peer inputs arrive in order, so `real`
    // means every earlier tick's input had already arrived; each of those was
    // either simulated with it, or simulated with a guess that reconcile has
    // since checked — matching guesses are dropped, and a wrong one rewinds
    // us before we could ever get here. So nothing behind this state is still
    // a guess. (The tempting stricter test, "nothing is predicted anywhere",
    // is never true during play: the tail is always predicted. Written that
    // way this fired for nobody and the alarm was decorative.)
    //
    // `tick > fpHigh` keeps it to once per tick — replays march back over
    // settled ground constantly, and re-deriving a known answer is waste.
    // Every settled tick is recorded, for the desync report, but only the
    // exchanged ones are sent; see FP_EVERY.
    //
    // A tick stepped on a guess is fingerprinted only if it is one of those,
    // and held as PENDING until the guesses behind it are confirmed, which is
    // reconcile's to decide. Stepping it again with the truth settles it here
    // instead, so the pending entry goes.
    if (opts.hooks.fingerprint) {
      if (real) {
        fpPending.delete(tick)
        if (tick > fpHigh) settleFingerprint(tick, opts.hooks.fingerprint())
      } else if (tick % FP_EVERY === 0 && tick > fpHigh) {
        fpPending.set(tick, opts.hooks.fingerprint())
      }
    }
  }

  /**
   * Record a settled tick's fingerprint, check it against the peer's if that
   * arrived first, and send it if it is one of the exchanged ticks.
   *
   * Called in ascending order of tick, which is what lets the history be
   * retired from the front: a session under prediction settles ticks with
   * gaps between them, and dropping one exact key per insert, as this used
   * to, left every key whose successor never came behind for the rest of the
   * match.
   */
  function settleFingerprint(at: number, h: string | number): void {
    fpHigh = at
    fpAt.set(at, h)
    for (const old of fpAt.keys()) {
      if (old > at - FP_HISTORY) break
      fpAt.delete(old)
    }
    // A fingerprint the peer sent before we got here.
    const waiting = peerFp.get(at)
    if (waiting !== undefined) {
      peerFp.delete(at)
      fpChecked++
      if (waiting !== h) raiseDesync(at, 'fingerprint')
    }
    if (at % FP_EVERY === 0) {
      // Anything the peer sent for a tick behind this one is now for a tick
      // we will never fingerprint, and would only crowd out the ones we will.
      for (const old of peerFp.keys()) if (old < at) peerFp.delete(old)
      say({ t: 'fp', tick: at, h, gen })
    }
  }

  /**
   * The last tick that will never be simulated again; see `settled`.
   *
   * Below the first tick still stepped on a guess as well as below the first
   * whose peer input is unknown: input arrives between pumps, so the truth
   * for a guessed tick can be in hand before reconcile has compared it, and
   * until it has, the state that tick produced may be about to be rolled back.
   */
  function settledThrough(): number {
    if (!rollback) return tick - 1
    let first = Math.min(confirmed + 1, tick)
    for (const t of guessed.keys()) if (t < first) first = t
    return first - 1
  }

  /**
   * Settle the pending fingerprints whose ticks are now final, oldest first.
   *
   * A state at tick T is final once every tick before T is: T is at most one
   * past the last settled tick.
   */
  function promoteFingerprints(): void {
    if (fpPending.size === 0) return
    const upto = settledThrough() + 1
    for (;;) {
      let next = -1
      for (const at of fpPending.keys()) if (at <= upto && (next < 0 || at < next)) next = at
      if (next < 0) return
      const h = fpPending.get(next)!
      fpPending.delete(next)
      if (next > fpHigh) settleFingerprint(next, h)
    }
  }

  /**
   * A peer input arrived for a tick already simulated. If it matches what we
   * guessed, nothing happened. If it does not, wind back to that tick and
   * replay everything since with the truth in place.
   *
   * This is the whole trick: the local player never waits for the wire, and
   * the cost of being wrong is re-running a handful of ticks — about a tenth
   * of a millisecond each — rather than a visible correction.
   */
  function reconcile(): void {
    if (!rollback) return
    let earliest = -1
    for (const [t, was] of guessed) {
      if (t >= tick) continue
      const real = theirs.get(t)
      if (real === undefined) continue
      if (real === was) {
        guessed.delete(t)
        continue
      }
      if (earliest < 0 || t < earliest) earliest = t
    }
    // Before any rewind, not after it. Everything before the earliest wrong
    // guess is settled now, and a fingerprint held for it belongs to the
    // ticks the rewind is about to settle past: done afterwards, it would be
    // older than the ones re-simulation had just recorded, and skipped.
    promoteFingerprints()
    if (earliest < 0) return

    const snap = snaps.get(earliest)
    if (snap === undefined) {
      // Older than anything we kept: the correction cannot be applied, so
      // this run has diverged. Say so rather than carry on wrongly.
      guessed.delete(earliest)
      raiseDesync(earliest, 'too-late')
      return
    }
    const resumeAt = tick
    opts.hooks.restore!(snap)
    tick = earliest
    rollbacks++

    for (let t = earliest; t < resumeAt; t++) {
      const localIn = mine.get(t)
      if (localIn === undefined) break
      const real = theirs.get(t)
      const peerIn = real ?? guessed.get(t) ?? lastRealPeer
      if (peerIn === undefined) break
      advance(t, localIn, peerIn, real !== undefined)
      ticksResimulated++
    }
  }

  function pump(now: number): void {
    if (!running) return
    // Floored at zero as well as capped. A negative delta means `now` came
    // from a different clock than the one the run started on, and letting the
    // accumulator go negative buys a dead patch of exactly that size — the
    // session sits there, stepping nothing, until it climbs back to zero.
    acc += Math.max(0, Math.min(1.2, (now - last) / 1000))
    last = now
    schedule()
    reconcile()
    sizeInputDelay()

    // GIVE BACK A TICK when we are running further ahead of the peer than the
    // wire requires. The excess is not free speed — it is depth every
    // correction has to re-simulate, and distance between what the two
    // players are looking at. One tick per pump, so the correction is a
    // sixtieth of a second nobody can see rather than a lurch, and only when
    // the lead is real rather than jitter.
    let give = 0
    if (rollback && lastRealPeer !== undefined) {
      const lead = tick - 1 - confirmed
      leadAvg = leadAvg === 0 ? Math.max(0, lead) : leadAvg * 0.9 + Math.max(0, lead) * 0.1
      // Only against a peer that is running ahead itself, or keeping time.
      // A peer reporting no lead of its own is behind us, and there are two
      // ways to be behind. It may have stalled, or been throttled, or be on a
      // slower machine — and trimming against that is chasing rather than
      // correcting, which is how one player's bad second becomes both
      // players' slow motion. Or it may be stepping as steadily as we are,
      // just further back than its lead can say: a lead is floored at zero,
      // so once we are ahead by more than the wire's flight time the peer
      // reports nothing, however far. That is what a long pause leaves — the
      // side that stopped sprints to catch up and overshoots — and it was
      // never given back: the side in front predicted a third of a second
      // deep for the rest of the match. What arrives tells them apart. A peer
      // keeping time sends input every frame; a stalled or throttled one
      // goes quiet.
      const heard = clock()
      const peerKeepsTime =
        peerHeardAt > 0 && heard - peerHeardAt <= QUIET_GAP_MS && heard >= peerQuietUntil
      if (
        (peerLead > 0 || peerKeepsTime) &&
        lead - peerLead > LEAD_SLACK &&
        acc >= dt &&
        tick - lastGiveTick >= GIVE_EVERY
      ) {
        give = 1
        lastGiveTick = tick
      }
    }

    let budget = MAX_PUMP_TICKS
    while (acc >= dt && budget-- > 0) {
      if (give > 0) {
        give--
        acc -= dt
        continue
      }
      if (paused || opts.hooks.isFinished()) {
        acc -= dt
        stalledSince = 0
        continue
      }
      const localIn = mine.get(tick)
      const real = theirs.get(tick)

      if (localIn === undefined) {
        acc = Math.min(acc, dt * MAX_BANKED_TICKS)
        return
      }

      let peerIn = real
      if (peerIn === undefined) {
        if (!rollback) {
          // Waiting on the peer — and the time spent waiting is NOT owed to
          // the simulation. Banking it makes the run sprint through hundreds
          // of ticks the moment input arrives: still in sync, since lockstep
          // guarantees the sequence, but the two players end up watching the
          // same run seconds apart. In lockstep the clock does not drive the
          // simulation; the inputs do.
          acc = Math.min(acc, dt * MAX_BANKED_TICKS)
          if (stalledSince === 0) stalledSince = now
          return
        }
        // Predict.
        if (lastRealPeer === undefined || tick > confirmed + maxPredict) {
          // Either nothing to predict from yet, or we are already running so
          // far ahead that a correction would be worse than a short wait.
          //
          // Stalling on the CAP rather than on an empty buffer is the window
          // being too narrow for this link, and it is worth widening a tick
          // at a time until it is not — measuring the round trip only tells
          // us what the link was doing when we last asked, whereas this is
          // the game itself reporting that it had to stop.
          if (!fixedPredict && lastRealPeer !== undefined && maxPredict < PREDICT_MAX) {
            maxPredict++
          }
          acc = Math.min(acc, dt * MAX_BANKED_TICKS)
          if (stalledSince === 0) stalledSince = now
          return
        }
        peerIn = opts.hooks.predictInput
          ? opts.hooks.predictInput(peerRecent, tick - confirmed)
          : lastRealPeer
      }

      advance(tick, localIn, peerIn, real !== undefined)
      acc -= dt
      stalledSince = 0
    }
  }

  /** The host's answer to a rematch: one new seed, both sides rebuild on it. */
  function broadcastRestart(newSeed: number): void {
    if (!running) return
    const s = newSeed | 0
    if (!say({ t: 'restart', seed: s })) return
    resetRun(s)

    // Re-sent while the peer shows no sign of having taken it. A rebuilt
    // client cannot step until the peer's inputs for the new game arrive, so
    // a restart the peer misses leaves the presser watching a fresh field
    // that never moves — indistinguishable from a button that did nothing.
    // Idempotent: the seed IS the id, so a peer already on it ignores this.
    let tries = 0
    const nudge = setInterval(() => {
      if (!running || gen !== s || tick > 0 || tries++ >= 4) {
        clearInterval(nudge)
        return
      }
      say({ t: 'restart', seed: s })
    }, 1200)
  }

  function onMessage(raw: string): void {
    let msg: Wire
    try {
      msg = JSON.parse(raw) as Wire
    } catch {
      return
    }
    switch (msg.t) {
      case 'pong':
        rttSamples.push(clock() - Number(msg.at))
        if (rttSamples.length > RTT_KEEP) rttSamples.shift()
        rtt = Math.min(...rttSamples)
        // Re-size on every sample, not just the first. The one taken before
        // the match began described a link nobody was playing on yet, and a
        // phone changing masts changes the answer mid-game.
        if (running) sizeDelay()
        break
      case 'hosted':
        // Kept, rather than dropped as it used to be. Without it a host has no
        // handle on the lobby it just opened, which is why there was no way to
        // take one down again except by closing the socket.
        hostedId = typeof msg.id === 'string' ? msg.id : null
        hostedCode = typeof msg.code === 'string' ? msg.code : null
        status(
          hostedCode
            ? `waiting for a player… give them the code ${hostedCode}`
            : 'waiting for a player…',
        )
        break
      case 'cancelled':
        hostedId = null
        hostedCode = null
        status('lobby closed')
        break
      case 'lobbies': {
        const raw =
          (msg.lobbies as Array<{
            id: string
            name: string
            levelName: string
            mp?: string
          }>) ?? []
        opts.on?.lobbies?.(
          raw.map((l) => {
            const token = typeof l.mp === 'string' ? l.mp : ''
            return {
              id: l.id,
              name: l.name,
              levelName: l.levelName,
              token,
              joinable: token === opts.token,
            }
          }),
        )
        break
      }
      case 'mismatch':
        // The HOST never hears this, by design; the joiner is the one who can
        // act on it.
        status('your game version does not match the host — refresh to update', 'mismatch')
        break
      case 'gone':
        if (resuming) {
          // The seat expired, was taken, or never existed. Either way there is
          // nothing to go back to.
          resuming = false
          status('the match ended while you were away')
          end('peer-gone')
          break
        }
        status('that game just filled or closed — pick another')
        say({ t: 'list', mp: opts.token })
        break
      case 'start': {
        resumeToken = typeof msg.resume === 'string' ? msg.resume : null
        payload = msg.level
        seat = (Number(msg.you) | 0) === 1 ? 1 : 0
        // A JOINER HAS NO LOBBY. `join` goes out on whatever socket this
        // session holds, and a lobby list left on screen beside a Host button
        // makes that the hosting one. The relay takes a socket's own lobby
        // down as it pairs it with somebody else's, and says nothing more
        // about it than this `start` -- so this is where the handle goes.
        // Kept, it named a lobby that was no longer there, and to a game that
        // hands its lobby id to people who want to watch, a match that is not
        // this one. The host's stays on purpose: its lobby became the match.
        if (seat === 1) {
          hostedId = null
          hostedCode = null
        }
        players = 2
        running = true
        sizeDelay()
        resetRun(Number(msg.seed) | 0)
        opts.on?.started?.({ payload, seed, seat, players })
        break
      }
      case 'watchers':
        watchers = Number(msg.n) | 0
        break
      case 'resumed': {
        // Our seat is ours again. The token is spent, so the relay minted a
        // new one; holding the old would leave a key to this seat with
        // whoever last had it.
        resumeToken = typeof msg.resume === 'string' ? msg.resume : null
        resuming = false
        // RE-SERVE OUR OWN INPUTS TOO, which the first version of this did
        // not and which made the whole thing produce desyncs. While the
        // socket was down this side kept scheduling local input and `say`
        // kept quietly failing, so `scheduled` walked forward over ticks the
        // peer never received — and `schedule()` only ever sends from
        // `scheduled` on, so those ticks would never have been sent at all.
        // A resume is symmetrical: each side owes the other everything since
        // the wire went.
        reserveInputs(confirmed + 1)
        status('back in the game')
        opts.on?.interrupted?.(false, 0)
        break
      }
      case 'peer-dropped': {
        // Their socket went, not ours. Keep the run alive and say so; a game
        // that silently freezes is indistinguishable from one that broke.
        const ms = Number(msg.ms) || 0
        status('the other player dropped — waiting for them…')
        opts.on?.interrupted?.(true, ms)
        break
      }
      case 'peer-resumed': {
        // They are back and have asked for what they missed. The relay kept
        // none of it and could not — it does not know what an input is.
        reserveInputs(Number(msg.since) | 0)
        status('the other player is back')
        opts.on?.interrupted?.(false, 0)
        break
      }
      case 'in': {
        if (!running) return
        // Left over from the game before a restart — see `gen`.
        if ((Number(msg.gen) | 0) !== gen) return
        const first = Number(msg.tick)
        const aims = msg.aims as TInput[]
        if (msg.lead !== undefined) peerLead = Number(msg.lead)
        const heard = clock()
        if (peerHeardAt > 0 && heard - peerHeardAt > QUIET_GAP_MS) {
          peerQuietUntil = heard + QUIET_HOLD_MS
        }
        peerHeardAt = heard
        for (let i = 0; i < aims.length; i++) {
          const at = first + i
          // Under rollback a frame for an ALREADY SIMULATED tick is the whole
          // point — it is the truth that may correct a guess — so it is kept
          // rather than dropped. Without rollback there is nothing to do with
          // the past, and resurrecting it would only leak.
          //
          // But not one already retired: below `pruneFrom` every tick is
          // settled, so the frame is a repeat, and storing it would re-insert a
          // key below the floor, which will never come back for it. The floor,
          // not the window: a guess out past a window that has since narrowed
          // is still waiting for exactly this.
          if (rollback ? at >= pruneFrom : at >= tick) theirs.set(at, aims[i]!)
          if (at > confirmed) {
            confirmed = at
            lastRealPeer = aims[i]!
            peerRecent.push(aims[i]!)
            if (peerRecent.length > PEER_RECENT) peerRecent.shift()
          }
        }
        break
      }
      case 'fp': {
        // The peer's fingerprint for a tick it had fully settled. If we have
        // settled the same tick, the two values must be equal — same seed,
        // same inputs, same code. They can only differ if one side simulated
        // something the other did not, which is exactly the failure worth
        // shouting about. A tick we no longer hold is not evidence either
        // way, so it passes in silence.
        if (!running || (Number(msg.gen) | 0) !== gen) return
        const at = Number(msg.tick)
        const ours = fpAt.get(at)
        if (ours === undefined) {
          // Either the future — they are ahead of us — or a tick so old we
          // have forgotten it. The first is worth waiting for; the second is
          // not evidence either way, and the size cap discards it in time.
          if (at > fpHigh) {
            peerFp.set(at, msg.h as string | number)
            if (peerFp.size > 64) peerFp.delete(peerFp.keys().next().value as number)
          }
          break
        }
        fpChecked++
        if (ours !== msg.h) raiseDesync(at, 'fingerprint')
        break
      }
      case 'pause':
      case 'resume-play': {
        if (!running) return
        paused = msg.t === 'pause'
        opts.on?.paused?.(paused)
        break
      }
      case 'again':
        // Only the HOST mints seeds — two sides minting their own is two
        // different games. Debounced on wall clock rather than on how young
        // the run is: a tick floor conflated "duplicate press" with "this run
        // only just started", so a level brutal enough to kill you in two
        // seconds silently ignored the asker.
        if (running && seat === 0 && clock() - lastRestartAt > REMATCH_DEBOUNCE_MS) {
          broadcastRestart(mintSeed())
        }
        break
      case 'restart': {
        const s = Number(msg.seed) | 0
        // Both pressed at once: the second copy is the game we are in already.
        if (running && s !== gen) resetRun(s)
        break
      }
      case 'peer-gone':
        end('peer-gone')
        break
    }
  }

  /** The live counters, shared by `stats` and by the desync report. */
  function currentStats() {
    return {
      rollbacks,
      resimulated: ticksResimulated,
      ahead: Math.max(0, tick - 1 - confirmed),
      checked: fpChecked,
      inputDelay,
      stepMs,
      rtt,
      window: maxPredict,
    }
  }

  /**
   * The last `span` ticks around `at`, as a document somebody can send you.
   *
   * Everything here is already in memory for other reasons: `mine` and
   * `theirs` hold the inputs, `fpAt` holds our fingerprints for the last 240
   * settled ticks, `peerFp` holds the peer’s that arrived early, and
   * `guessed` knows which ticks were stepped against a prediction. Collecting
   * them costs nothing until a desync actually fires.
   *
   * The window reaches BACKWARDS, because the tick the alarm fires at is not
   * the tick the divergence began at — fingerprints are exchanged every 30
   * ticks, so the truth is somewhere behind. `firstDivergence` in ./replay
   * finds it.
   */
  function buildReport(
    at: number,
    detail: 'too-late' | 'fingerprint',
    span = FP_HISTORY,
  ): DesyncReport {
    const from = Math.max(0, at - span)
    const to = Math.max(at, tick)
    const local: RecordedInput[] = []
    const peer: RecordedInput[] = []
    const fingerprints: DesyncReport['fingerprints'] = []
    const predicted: number[] = []
    for (let t = from; t <= to; t++) {
      const a = mine.get(t)
      if (a !== undefined) local.push([t, a])
      const b = theirs.get(t)
      if (b !== undefined) peer.push([t, b])
      const ours = fpAt.get(t)
      if (ours !== undefined) fingerprints.push([t, ours, peerFp.get(t) ?? null])
      if (guessed.has(t)) predicted.push(t)
    }
    return {
      format: DESYNC_REPORT_FORMAT,
      version: RECORDING_VERSION,
      tick: at,
      detail,
      seat,
      token: opts.token,
      seed,
      payload,
      tps,
      generation: gen,
      from,
      to,
      local,
      peer,
      fingerprints,
      predicted,
      stats: currentStats(),
    }
  }

  /** Fire the alarm, with the evidence attached. */
  function raiseDesync(at: number, detail: 'too-late' | 'fingerprint'): void {
    if (!opts.on?.desync) return
    opts.on.desync(at, detail, buildReport(at, detail))
  }

  function end(reason: 'peer-gone' | 'no-connection' | 'left'): void {
    const wasRunning = running
    running = false
    // Let go of the socket BEFORE closing it. Its close handler asks whether
    // it is still this session's socket, and a socket that reports its close
    // at once, as a fake or a polyfill may, was answered yes: the handler
    // took a deliberate leave for a drop and ended the session a second time,
    // as `peer-gone`, from inside the first.
    const sock = ws
    ws = null
    // SAY GOODBYE when the leaving is deliberate. A closed socket is all the
    // relay would otherwise see, and that is what a tunnel looks like too, so
    // it held this seat for a reconnect and the other player sat through its
    // whole window watching "waiting for them" for a match already over.
    // Sent straight to the socket rather than through `say`: under `lagMs`
    // that would wait on a timer, and the socket is closed before it fires.
    // A relay from before `bye` drops it unread and holds the seat as it
    // always did, so it needs no new protocol version.
    if (reason === 'left') {
      try {
        sock?.send(JSON.stringify({ t: 'bye' }))
      } catch {
        // Never opened, or already gone: there is nobody to say it to.
      }
    }
    try {
      sock?.close()
    } catch {
      // Already gone, which is one of the ways we get here.
    }
    // All of it, not just the two cheapest. `snaps` holds whole game states —
    // for a game with thousands of entities it is much the largest thing here
    // — and a session is normally kept alive after it ends so the player can
    // hit rematch, so clearing only mine/theirs left the big one resident for
    // as long as the end-of-run card was on screen. resetRun repopulates from
    // scratch, so there is nothing here worth carrying between runs.
    mine.clear()
    theirs.clear()
    snaps.clear()
    pruneFrom = 0
    guessed.clear()
    fpAt.clear()
    fpPending.clear()
    peerFp.clear()
    spare.length = 0
    peerRecent.length = 0
    // The socket is gone, so the relay has already torn the lobby down in its
    // own cleanup. Holding the id past that point would let `hostedLobbyId`
    // name something that no longer exists.
    hostedId = null
    hostedCode = null
    watchers = 0
    resumeToken = null
    resuming = false
    resync.clear()
    if (wasRunning || reason !== 'left') opts.on?.ended?.(reason)
  }

  function connect(onOpen: () => void): void {
    end('left')
    const open = opts.connect ?? ((u: string) => new WebSocket(u) as unknown as CoopSocket)
    const sock = open(opts.url)
    ws = sock
    everOpen = false
    sock.addEventListener('open', () => {
      everOpen = true
      say({ t: 'ping', at: clock() })
      onOpen()
    })
    sock.addEventListener('message', (e) => onMessage(String((e as { data: unknown }).data)))
    sock.addEventListener('close', () => {
      if (ws !== sock) return
      if (!everOpen) {
        // Never connected. Say where it tried: the two causes — websockets
        // switched off on the host, or the wrong URL under a virtual
        // directory — are both invisible from in here.
        ws = null
        running = false
        status(`could not reach the co-op server at ${opts.url}`, 'error')
        opts.on?.ended?.('no-connection')
        return
      }
      // A DROPPED SOCKET IS NOT THE END OF THE MATCH any more. Our own state
      // survived — the tab is alive, only the wire went — so the seat is worth
      // trying to take back. The relay holds it open for a window and tells us
      // `gone` if it will not.
      if (resumable && running && resumeToken && !resuming) {
        reclaimSeat()
        return
      }
      end('peer-gone')
    })
  }

  /**
   * Open a new socket and claim the seat this session was playing.
   *
   * `since` is the first tick we have no peer input for, which is exactly what
   * the peer has to re-serve. Nothing else has to be recovered: our own
   * simulation is intact, and lockstep means the inputs ARE the state.
   */
  /**
   * Re-send this seat’s own committed inputs from `from` onwards.
   *
   * Reads the resync buffer rather than `mine`, which is pruned to about
   * twenty-six ticks — everything that could still be rewound to — and so
   * holds under half a second, nowhere near a dropout.
   *
   * A hole is fatal and is treated as one: serving from after it would look
   * like success and desync the peer a second later, so the frame stops at
   * the gap and the seat is left to expire honestly.
   */
  function reserveInputs(from: number): void {
    const start = Math.max(0, from - RESYNC_SLACK)
    const aims: TInput[] = []
    let first = start
    for (let t = start; t < scheduled; t++) {
      const value = resync.get(t)
      if (value === undefined) {
        if (aims.length === 0) { first = t + 1; continue }
        break
      }
      aims.push(value)
    }
    if (aims.length > 0) say({ t: 'in', tick: first, aims, gen, lead: tick - 1 - confirmed })
  }

  function reclaimSeat(): void {
    const token = resumeToken
    if (!token) return
    resuming = true
    ws = null
    status('connection lost — reconnecting…')
    opts.on?.interrupted?.(true, 0)

    const open = opts.connect ?? ((u: string) => new WebSocket(u) as unknown as CoopSocket)
    const sock = open(opts.url)
    ws = sock
    let opened = false
    sock.addEventListener('open', () => {
      opened = true
      say({
        t: 'resume',
        token,
        mp: opts.token,
        v: PROTOCOL_VERSION,
        since: confirmed + 1,
      })
    })
    sock.addEventListener('message', (e) => onMessage(String((e as { data: unknown }).data)))
    sock.addEventListener('close', () => {
      if (ws !== sock) return
      // One attempt. A second would need its own backoff and its own window,
      // and the relay is already counting down the only clock that matters —
      // retrying into an expired seat produces `gone` either way.
      resuming = false
      if (!opened) status(`could not reach the co-op server at ${opts.url}`, 'error')
      end('peer-gone')
    })
  }

  // Hidden tabs stop getting animation frames, and a frozen client freezes
  // its partner too. The heartbeat keeps the simulation moving in bursts; the
  // pre-commit above keeps the visible player smooth between them.
  const beat = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden && running) pump(clock())
  }, 50)

  return {
    get running() {
      return running
    },
    get seat() {
      return seat
    },
    get seed() {
      return seed
    },
    get settled() {
      return settledThrough()
    },
    get paused() {
      return paused
    },
    get stalledMs() {
      // Never negative. `stalledSince` is stamped from whatever clock the
      // game pumps with, which need not share an origin with this one.
      return stalledSince === 0 ? 0 : Math.max(0, clock() - stalledSince)
    },
    get hostedLobbyId() {
      return hostedId
    },
    get hostedCode() {
      return hostedCode
    },
    get watchers() {
      return watchers
    },
    recording() {
      if (!recording) return null
      // Compacted here rather than kept dense, because  is indexed BY
      // tick for O(1) overwrite on a rollback -- a re-simulated tick has to
      // replace its own entry, not append a second one -- and a sparse array
      // is not a document.
      const local = taped.local.filter(Boolean)
      const peer = taped.peer.filter(Boolean)
      return {
        format: MATCH_RECORDING_FORMAT,
        version: RECORDING_VERSION,
        token: opts.token,
        seed,
        payload,
        tps,
        seat,
        generation: gen,
        local,
        peer,
        ticks: local.length,
      } as MatchRecording
    },
    report(at) {
      return buildReport(at ?? Math.max(0, tick - 1), 'fingerprint')
    },
    get rollback() {
      return rollback
    },
    get lagMs() {
      return lagMs
    },
    set lagMs(ms: number) {
      lagMs = Math.max(0, ms | 0)
    },
    get stats() {
      return currentStats()
    },
    host(match) {
      connect(() => {
        payload = match.payload
        say({
          t: 'host',
          name: match.name,
          levelName: match.levelName,
          level: match.payload,
          seed: match.seed | 0,
          mp: opts.token,
          private: match.private === true,
          // The relay refuses to pair a client whose `v` is not its own. Two
          // halves that disagree about the wire format must fail to pair, and
          // for a long time they did not: this constant was declared on both
          // sides, checked at build time, and read by nobody at runtime, so
          // bumping it changed nothing and the guard was decorative.
          v: PROTOCOL_VERSION,
        })
      })
      status('contacting the server…')
    },
    list() {
      // The token goes with the request now. The relay answers only lobbies
      // matching it, so one relay serving every game stops shipping one
      // game’s room names to another game’s players.
      connect(() => say({ t: 'list', mp: opts.token }))
      status('looking for hosted games…')
    },
    join(id) {
      say({ t: 'join', id, mp: opts.token, v: PROTOCOL_VERSION })
    },
    joinByCode(code) {
      // Trimmed and upper-cased here rather than trusted to the player: the
      // code is something one person reads aloud and another types, so it
      // arrives with spaces in it about as often as not.
      const cleaned = String(code).trim().toUpperCase()
      if (!cleaned) {
        status('type the code they gave you', 'error')
        return
      }
      connect(() => say({ t: 'join', code: cleaned, mp: opts.token, v: PROTOCOL_VERSION }))
      status('looking for that game…')
    },
    cancel() {
      if (!hostedId) return
      say({ t: 'cancel' })
    },
    rematch() {
      if (!running) return
      if (seat === 0) {
        broadcastRestart(mintSeed())
        return
      }
      // The joiner asks; the host mints the seed and calls it for both.
      say({ t: 'again' })
    },
    leave() {
      end('left')
    },
    pump,
    get alpha() {
      if (!running) return 0
      // `acc` can legitimately exceed one tick — banked time while waiting on
      // input — and interpolation must never extrapolate past the pose it
      // actually has, so the read saturates rather than wraps.
      return Math.min(acc / dt, 1)
    },
    setPaused(next) {
      paused = next
      // A finished run has no clock to stop, so pausing it is private: sending
      // it would throw the other player's screen into a paused state while
      // they were reading the end-of-run card.
      // `resume-play`, not `resume`: taking a seat back after a drop now owns
      // that name, and two unrelated meanings on one message is a bug waiting
      // for the day both are reachable at once.
      if (running && !opts.hooks.isFinished()) say({ t: next ? 'pause' : 'resume-play' })
    },
    dispose() {
      clearInterval(beat)
      end('left')
    },
  }
}

// Re-exported so a game handling  does not need a second import for
// the type of the thing it was just handed. The functions that ACT on these --
// replayMatch, firstDivergence -- stay behind ./replay, because a game that only
// mails the report to somebody should not pull a replay engine into its bundle.
export type { DesyncReport, MatchRecording, RecordedInput } from './replay.js'
export { DESYNC_REPORT_FORMAT, MATCH_RECORDING_FORMAT, RECORDING_VERSION } from './replay.js'

// Events that wait for `settled`: what `step` reports, played once a tick can
// no longer be re-simulated. On the main entry point because it is only ever
// used beside a session.
export type { SettledEvents, SettledEventsOptions } from './settled.js'
export { createSettledEvents } from './settled.js'
export { PEER_BOUND, SIGNAL, type PeerBoundType } from './protocol.js'
