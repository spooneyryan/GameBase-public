// Events that wait for `settled`: the sounds-and-effects half of rollback.
//
// Under rollback a tick can be stepped more than once -- on a guess of the
// other player's input, then again when the truth disagrees -- so anything a
// game plays straight out of `step` plays on every run of it: a crash heard
// twice, or heard when the correction says it never happened. The answer is
// the one docs/INTEGRATION.md gives: file what each tick reports under that
// tick, let a rewind take back what it undoes, and play only up to
// `session.settled`, the last tick that will never be simulated again.
//
// That was a snippet in the guide, and Burrow Brawl and Carnage each copied it
// into their session and then each added the same rule on top: after a long
// gap between frames (a tab in the background, where the session kept
// stepping on its heartbeat with nobody watching) play only the last half
// second of what settled meanwhile, not a minute of explosions in one frame.
// Same numbers in both. Two copies of one rule is this file.
//
// It holds the game's own events as they are and never looks inside one, so
// it takes any event type. It is presentation plumbing: nothing here feeds
// back into the simulation, and it is safe to drop -- which is why the
// backlog rule may. A game reads facts (scores, whose turn, who won) from the
// state, never from events.

export interface SettledEventsOptions {
  /** Ticks a second, to size the backlog in time. Default 60. */
  tps?: number
  /**
   * A frame this many milliseconds after the last one means nobody was
   * watching: only the last `backlogSeconds` of what settled meanwhile is
   * played. Default 250. `Infinity` turns the rule off.
   */
  backlogGapMs?: number
  /** How much of a backlog is still worth playing, in seconds. Default 0.5. */
  backlogSeconds?: number
}

export interface SettledEvents<TEvent> {
  /**
   * File what a tick reported, from `step` (`tick` is the tick just stepped)
   * or before the first tick (-1, which settles on the first frame). A tick
   * filed again replaces what it had: that is a re-simulation.
   */
  file(tick: number, events: readonly TEvent[]): void
  /**
   * Forget every tick from `fromTick` on, from `restore`: they are about to be
   * simulated again and may not happen the same way. Pass the restored state's
   * tick, which is the next tick to be stepped when `file` is given the tick
   * just stepped. (A re-simulated tick's `file` replaces its entry anyway;
   * this is what keeps a tick the rewind does not re-run from being played.)
   */
  undo(fromTick: number): void
  /**
   * Hand `play` every filed tick up to and including `settled`, oldest first,
   * once; each is forgotten as it goes. Once a frame, after `session.pump`.
   * `now` (the frame's timestamp, in ms) drives the backlog rule; leave it out
   * and there is none. Returns the number of ticks played.
   */
  drain(settled: number, play: (events: readonly TEvent[], tick: number) => void, now?: number): number
  /** Forget everything: a new match, or the session ended. */
  clear(): void
  /** Ticks filed and not yet played. */
  readonly pending: number
}

export function createSettledEvents<TEvent>(options: SettledEventsOptions = {}): SettledEvents<TEvent> {
  const tps = options.tps !== undefined && options.tps > 0 ? options.tps : 60
  const gapMs = options.backlogGapMs ?? 250
  const backlogTicks = Math.max(0, Math.round(tps * (options.backlogSeconds ?? 0.5)))

  const heard = new Map<number, readonly TEvent[]>()
  // Reused every drain, so a frame allocates nothing.
  const due: number[] = []
  let lastFrame = Number.NaN

  return {
    file(tick, events) {
      if (events.length > 0) heard.set(tick, events)
      else heard.delete(tick)
    },

    undo(fromTick) {
      for (const tick of heard.keys()) if (tick >= fromTick) heard.delete(tick)
    },

    drain(settled, play, now) {
      let backlog = false
      if (now !== undefined) {
        backlog = now - lastFrame > gapMs
        lastFrame = now
      }
      if (heard.size === 0) return 0
      due.length = 0
      for (const tick of heard.keys()) if (tick <= settled) due.push(tick)
      if (due.length === 0) return 0
      due.sort((a, b) => a - b)
      const oldest = backlog ? settled - backlogTicks : -Infinity
      let played = 0
      for (const tick of due) {
        const events = heard.get(tick)
        heard.delete(tick)
        if (!events || tick < oldest) continue
        play(events, tick)
        played += 1
      }
      return played
    },

    clear() {
      heard.clear()
      lastFrame = Number.NaN
    },

    get pending() {
      return heard.size
    },
  }
}
