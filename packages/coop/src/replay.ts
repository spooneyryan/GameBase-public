/**
 * A match is a seed, a payload and two input streams. That is the whole thing.
 *
 * Determinism gives this away for free and nothing here was collecting it. A
 * `desync` event was a tick number and a shrug — the sample prints "desync at
 * tick 412 — restart" and there is nothing else anyone could have printed,
 * because the inputs that produced the divergence were discarded as they were
 * consumed. WORKING-TOGETHER has called a shared replay format "the best bug
 * report anyone can send you" since before there was anything to send.
 *
 * Two documents, for two different jobs:
 *
 *   MatchRecording — every input of a whole match, opt-in, for replays and
 *     regression fixtures.
 *   DesyncReport   — the last few hundred ticks around a divergence, always
 *     available, harvested from buffers the session already keeps. This costs
 *     nothing until something goes wrong, which is the only reason it can be
 *     on by default.
 *
 * Both are plain JSON. Neither knows what the inputs mean — the same reason the
 * relay does not.
 */

export const MATCH_RECORDING_FORMAT = 'arcade-coop-match'
export const DESYNC_REPORT_FORMAT = 'arcade-coop-desync'
export const RECORDING_VERSION = 1

/** One seat's input at one tick. A tuple, because there will be thousands. */
export type RecordedInput = [tick: number, input: unknown]

export interface MatchRecording {
  format: typeof MATCH_RECORDING_FORMAT
  version: typeof RECORDING_VERSION
  /** The pairing token the match ran under. A replay on a different one is meaningless. */
  token: string
  seed: number
  payload: unknown
  tps: number
  /**
   * Which seat recorded this. Both seats produce equivalent recordings — the
   * two streams are the same two streams — but which is "local" differs, and a
   * replay has to put them back in seat order.
   */
  seat: number
  /** Restart generation. A rematch starts a new one; a recording covers one. */
  generation: number
  local: RecordedInput[]
  peer: RecordedInput[]
  /** Ticks actually completed when the recording was taken. */
  ticks: number
}

export interface DesyncReport {
  format: typeof DESYNC_REPORT_FORMAT
  version: typeof RECORDING_VERSION
  /** The tick the divergence was noticed at, which is not where it began. */
  tick: number
  detail: 'too-late' | 'fingerprint'
  seat: number
  token: string
  seed: number
  payload: unknown
  tps: number
  generation: number
  /** The span of ticks this report covers. */
  from: number
  to: number
  local: RecordedInput[]
  peer: RecordedInput[]
  /**
   * Our fingerprint at each settled tick in the window, and the peer's where we
   * have it. THE FIRST ROW WHERE THEY DIFFER IS THE ANSWER — the tick the two
   * simulations actually parted company, which is generally well before the
   * tick the alarm fired at, because fingerprints are only exchanged
   * periodically.
   */
  fingerprints: Array<[tick: number, ours: string | number, theirs: string | number | null]>
  /** Which ticks were stepped against a guessed peer input rather than a real one. */
  predicted: number[]
  stats: {
    rollbacks: number
    resimulated: number
    ahead: number
    checked: number
    inputDelay: number
    stepMs: number
    rtt: number
    window: number
  }
}

/**
 * Put the two streams back in seat order.
 *
 * The one piece of reasoning that is easy to get wrong and impossible to notice
 * afterwards: a recording's `local` is seat 0's stream if the recorder was the
 * host, and seat 1's if it was not. Replaying a joiner's recording with the
 * streams the way they are stored plays the match with the players swapped,
 * which is deterministic, reproducible, and a different game.
 */
export function seatStreams(recording: {
  seat: number
  local: RecordedInput[]
  peer: RecordedInput[]
}): [Map<number, unknown>, Map<number, unknown>] {
  const local = new Map(recording.local)
  const peer = new Map(recording.peer)
  return recording.seat === 0 ? [local, peer] : [peer, local]
}

export interface ReplayHooks {
  start(ctx: { payload: unknown; seed: number; seat: number; players: number }): void
  step(inputs: unknown[]): void
  isFinished?(): boolean
  fingerprint?(): string | number
}

export interface ReplayResult {
  /** Ticks actually replayed. Short of the recording means it ran out of input. */
  ticks: number
  /** Present when the hooks supply a fingerprint. Keyed by tick. */
  fingerprints: Map<number, string | number>
  /** The first tick with no input for some seat, or null if it ran to the end. */
  ranOutAt: number | null
  /** True if `isFinished` ended it early. */
  finished: boolean
}

/**
 * Re-run a recorded match against a game's own hooks.
 *
 * No session, no socket, no clock: this is the simulation and the inputs, which
 * is all a deterministic game ever needed. It is therefore also the fastest
 * possible regression fixture — a recording of a match that once desynced,
 * replayed in a unit test, with no network involved at all.
 *
 * @param seat Which seat's point of view to replay as. Only reaches `start`;
 *   the inputs are seat-ordered either way.
 */
export function replayMatch(
  recording: MatchRecording | DesyncReport,
  hooks: ReplayHooks,
  { seat = 0, maxTicks = 1_000_000 }: { seat?: number; maxTicks?: number } = {},
): ReplayResult {
  const [seatZero, seatOne] = seatStreams(recording)
  const fingerprints = new Map<number, string | number>()

  hooks.start({ payload: recording.payload, seed: recording.seed, seat, players: 2 })

  const from = 'from' in recording ? recording.from : 0
  let ticks = 0
  let ranOutAt: number | null = null
  let finished = false

  for (let tick = from; tick < from + maxTicks; tick++) {
    const a = seatZero.get(tick)
    const b = seatOne.get(tick)
    if (a === undefined || b === undefined) {
      // Not an error. A desync report covers a window, and a match recording
      // ends where the match did; both run out, and running out is how a
      // caller knows it reached the end rather than that something broke.
      ranOutAt = tick
      break
    }
    hooks.step([a, b])
    ticks += 1
    if (hooks.fingerprint) fingerprints.set(tick, hooks.fingerprint())
    if (hooks.isFinished?.()) {
      finished = true
      break
    }
  }

  return { ticks, fingerprints, ranOutAt, finished }
}

/**
 * The tick two runs first disagreed at, given a report and a replay of it.
 *
 * The question a desync report exists to answer. The alarm fires at whatever
 * tick a mismatched fingerprint happened to be compared at, which is up to
 * thirty ticks after the divergence and tells you almost nothing; this walks
 * the window and finds where the two actually parted.
 *
 * @returns the earliest disagreeing tick, or null if everything compared agrees
 *   — which is itself informative, and means the divergence is older than the
 *   window the report covers.
 */
export function firstDivergence(
  report: DesyncReport,
  replayed?: Map<number, string | number>,
): number | null {
  for (const [tick, ours, theirs] of report.fingerprints) {
    if (theirs !== null && theirs !== undefined && ours !== theirs) return tick
    const mine = replayed?.get(tick)
    if (mine !== undefined && mine !== ours) return tick
  }
  return null
}
