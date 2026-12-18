/**
 * A link between a client and the relay, with the properties a real one has.
 *
 * The whole reason this package exists. Before it, the only network simulation
 * anywhere in this repository was `session.lagMs` — a fixed delay, on outgoing
 * frames only, implemented with `setTimeout`. That is enough to make prediction
 * happen, and not enough to test anything about it: a real link also jitters,
 * loses frames, reorders them, and is not symmetric. And because it is
 * `setTimeout`, a test using it runs in wall-clock time, so exercising sixty
 * seconds of play costs sixty seconds.
 *
 * Everything here runs on a MANUAL clock the test advances, so a minute of play
 * is a millisecond of test, and on a SEEDED generator, so a failure reproduces
 * from its seed. Both matter more than they sound: a flaky netcode test is
 * indistinguishable from a netcode bug, and a suite people distrust is a suite
 * people skip.
 */

import { nextRandom, seedRandom, type RandomState } from '@ccllc/coop/determinism'

export interface LinkConditions {
  /** One-way delay, in milliseconds, before jitter. */
  latencyMs?: number
  /**
   * Uniform +/- variation added to each frame's delay.
   *
   * On its own this also produces REORDERING, because a frame delayed less than
   * the one before it arrives first — which is what a real link does and what
   * `lagMs` could never produce. Set `ordered` to suppress it.
   */
  jitterMs?: number
  /** Fraction of frames dropped outright, 0 to 1. */
  lossRate?: number
  /**
   * Hold frames back so none can overtake an earlier one, even under jitter.
   * A link over TCP behaves this way; the WebSocket the relay uses is TCP, so
   * this defaults to true and jitter shows up as bunching rather than swaps.
   */
  ordered?: boolean
  /** Overrides `latencyMs` for client-to-relay frames. */
  upLatencyMs?: number
  /** Overrides `latencyMs` for relay-to-client frames. */
  downLatencyMs?: number
  /** Seed for the jitter and loss draws. Same seed, same link, every run. */
  seed?: number
}

interface Pending {
  at: number
  seq: number
  payload: string
  deliver(payload: string): void
  /** A timer rather than a frame: `settle` neither waits for it nor jumps to it. */
  timer?: boolean
}

/** A second path on the same clock, such as a direct link beside the relay. */
interface Route {
  conditions: Required<Omit<LinkConditions, 'upLatencyMs' | 'downLatencyMs'>>
  rng: RandomState
  dropped: number
  delivered: number
}

/**
 * The shared simulated clock and delivery queue.
 *
 * One per match rather than one per socket, so that "advance 16ms" means the
 * same thing to every participant — two queues advanced separately would drift
 * and produce orderings no real network can.
 */
export class Link {
  private queue: Pending[] = []
  private rng: RandomState
  private seq = 0
  /**
   * The ordering floor, per connection AND per direction.
   *
   * It was one pair of numbers shared by everything, and that was wrong twice
   * over. TCP orders a single connection; it says nothing about two. A shared
   * floor meant one client's slow frame held up the other client's — which no
   * real network does — and, worse, that a link whose latency DROPPED could
   * never take effect, because every later frame was still clamped behind the
   * floor the slow period had left behind. A test that degraded a link and
   * then restored it was therefore measuring a link that never recovered.
   */
  private floors = new Map<string, number>()
  private conditions: Required<Omit<LinkConditions, 'upLatencyMs' | 'downLatencyMs'>> & {
    upLatencyMs: number
    downLatencyMs: number
  }

  /** Frames dropped so far, so a test can assert the loss actually happened. */
  dropped = 0
  /** Frames delivered so far. */
  delivered = 0
  /** The simulated clock, in milliseconds since the match began. */
  now = 0
  /**
   * Other paths between the same parties, on this clock. A direct link
   * between two players is one: it must not get a Link of its own, because
   * two clocks advanced separately produce orderings no real network can.
   */
  private routes = new Map<string, Route>()

  constructor(conditions: LinkConditions = {}) {
    const latency = conditions.latencyMs ?? 0
    this.conditions = {
      latencyMs: latency,
      jitterMs: conditions.jitterMs ?? 0,
      lossRate: conditions.lossRate ?? 0,
      ordered: conditions.ordered ?? true,
      seed: conditions.seed ?? 1,
      upLatencyMs: conditions.upLatencyMs ?? latency,
      downLatencyMs: conditions.downLatencyMs ?? latency,
    }
    this.rng = seedRandom(this.conditions.seed)
  }

  /** Change the link mid-match — a phone changing masts, a queue filling. */
  reshape(conditions: LinkConditions): void {
    const latency = conditions.latencyMs ?? this.conditions.latencyMs
    this.conditions = {
      ...this.conditions,
      ...conditions,
      latencyMs: latency,
      upLatencyMs: conditions.upLatencyMs ?? conditions.latencyMs ?? this.conditions.upLatencyMs,
      downLatencyMs: conditions.downLatencyMs ?? conditions.latencyMs ?? this.conditions.downLatencyMs,
    }
  }

  /**
   * Hand a frame to the link. It arrives later, or not at all.
   *
   * @param direction `up` is client to relay, `down` is relay to client. They
   *   are separate because real links are asymmetric — a domestic connection
   *   has far less upstream than downstream, and a game that only tested the
   *   symmetric case has not tested the common one.
   * @param channel Which connection this frame belongs to. Ordering is
   *   guaranteed within one and not between two, so this must be the socket's
   *   identity rather than anything coarser.
   * @param reliable Never lost, whatever `lossRate` says. For the close of a
   *   connection, which TCP delivers behind every byte sent before it: a lost
   *   one would leave the far end holding a socket that never closes.
   */
  send(
    direction: 'up' | 'down',
    channel: number,
    payload: string,
    deliver: (payload: string) => void,
    reliable = false,
  ): void {
    if (!reliable && this.conditions.lossRate > 0 && nextRandom(this.rng) < this.conditions.lossRate) {
      this.dropped += 1
      return
    }
    const base = direction === 'up' ? this.conditions.upLatencyMs : this.conditions.downLatencyMs
    const jitter = this.conditions.jitterMs
      ? (nextRandom(this.rng) * 2 - 1) * this.conditions.jitterMs
      : 0
    let at = this.now + Math.max(0, base + jitter)
    if (this.conditions.ordered) {
      // Never before the previous frame on the same connection in the same
      // direction. Without this, jitter alone reorders — which some links do
      // and TCP does not, and the relay speaks WebSocket over TCP.
      const key = `${direction}:${channel}`
      at = Math.max(at, this.floors.get(key) ?? 0)
      this.floors.set(key, at)
    }
    this.queue.push({ at, seq: this.seq++, payload, deliver })
  }

  /**
   * Add a route, or change one: its own latency, jitter, loss and ordering,
   * and its own seeded draws, so adding a route changes nothing on the main
   * link's.
   */
  route(name: string, conditions: LinkConditions = {}): void {
    const old = this.routes.get(name)
    const merged = { ...(old?.conditions ?? {}), ...conditions }
    this.routes.set(name, {
      conditions: {
        latencyMs: merged.latencyMs ?? 0,
        jitterMs: merged.jitterMs ?? 0,
        lossRate: merged.lossRate ?? 0,
        ordered: merged.ordered ?? true,
        seed: merged.seed ?? 7,
      },
      rng: old?.rng ?? seedRandom(merged.seed ?? 7),
      dropped: old?.dropped ?? 0,
      delivered: old?.delivered ?? 0,
    })
  }

  /** Frames delivered and dropped on a route, so a test can say which path carried what. */
  routeStats(name: string): { delivered: number; dropped: number } {
    const route = this.routes.get(name)
    return { delivered: route?.delivered ?? 0, dropped: route?.dropped ?? 0 }
  }

  /** Hand a frame to a route rather than to the relay link. Same clock, same queue. */
  sendOn(name: string, channel: number, payload: string, deliver: (payload: string) => void): void {
    const route = this.routes.get(name)
    if (!route) throw new Error(`no route called ${name}: call link.route() first`)
    const c = route.conditions
    if (c.lossRate > 0 && nextRandom(route.rng) < c.lossRate) {
      route.dropped += 1
      return
    }
    const jitter = c.jitterMs ? (nextRandom(route.rng) * 2 - 1) * c.jitterMs : 0
    let at = this.now + Math.max(0, c.latencyMs + jitter)
    if (c.ordered) {
      const key = `route:${name}:${channel}`
      at = Math.max(at, this.floors.get(key) ?? 0)
      this.floors.set(key, at)
    }
    this.queue.push({
      at,
      seq: this.seq++,
      payload,
      deliver: (raw) => {
        route.delivered += 1
        deliver(raw)
      },
    })
  }

  /**
   * Run something after `ms` of link time: how a fake stands in for a
   * browser's own timers, such as ICE giving up. A timer is not a frame in
   * flight. `settle` does not wait for one or move the clock to it, so a
   * drain stays a drain; only `advance` reaches it.
   */
  after(ms: number, run: () => void): void {
    this.queue.push({ at: this.now + Math.max(0, ms), seq: this.seq++, payload: '', deliver: run, timer: true })
  }

  /** Deliver everything due at or before the new time. */
  advance(ms: number): void {
    this.now += ms
    this.flush()
  }

  /**
   * Run the link forward until nothing is in flight.
   *
   * This DOES move the link's clock — it has to. A frame delivered at t causes
   * a reply scheduled at t + latency, so "deliver everything outstanding"
   * without advancing would stop after one hop and leave the reply queued. The
   * first version did exactly that, and every conformance scenario failed with
   * an empty inbox: the request had reached the relay and the answer was still
   * on the wire.
   *
   * The game clock is a different clock, and the caller keeps it still. That is
   * what a drain models: real time passing while the simulation does not
   * advance.
   */
  settle(maxRounds = 1000): void {
    for (let round = 0; round < maxRounds; round++) {
      const frames = this.queue.filter((entry) => !entry.timer)
      if (frames.length === 0) return
      this.now = Math.max(this.now, ...frames.map((entry) => entry.at))
      this.flush()
    }
    throw new Error('the link never went quiet: every delivered frame is producing another')
  }

  /** Frames still in flight. Zero means the link is quiet. */
  get inFlight(): number {
    return this.queue.filter((entry) => !entry.timer).length
  }

  private flush(): void {
    // Re-checked each pass rather than sliced once: delivering a frame makes
    // the receiver send more, and those may themselves be due at this instant
    // on a zero-latency link. A single pass would leave them for the next
    // advance and turn an instant exchange into a per-tick one.
    for (let guard = 0; guard < 10_000; guard++) {
      const due = this.queue.filter((entry) => entry.at <= this.now)
      if (due.length === 0) return
      due.sort((a, b) => a.at - b.at || a.seq - b.seq)
      this.queue = this.queue.filter((entry) => entry.at > this.now)
      for (const entry of due) {
        if (!entry.timer) this.delivered += 1
        entry.deliver(entry.payload)
      }
    }
    throw new Error('the link never went quiet: a frame is being generated for every one delivered')
  }
}
