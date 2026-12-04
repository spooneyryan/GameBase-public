// THE SIMULATION. Everything that decides what happens lives here, and
// nothing else does.
//
// The rule that settles most questions, from AGENTS.md:
//
//   Does this affect what happens, or only what it looks like?
//
// What happens is simulation and belongs in `step`. What it looks like —
// particles, sound, screen shake, interpolation, the camera — is presentation,
// stays out, and may differ between the two players. A rollback re-runs `step`
// for ticks already played, so a sound played from in here plays again on a
// corrected frame.
//
// WHAT MAKES THIS DETERMINISTIC, which is the whole contract:
//
//   - no `Date.now`, no `performance.now`, nothing that reads a clock;
//   - no `Math.random` — the generator's state lives in `State` and is
//     snapshotted and rewound with everything else;
//   - no `Math.sin`, `cos` or `atan2` — the specification declines to say what
//     they return, and engines genuinely differ in the last bits;
//   - `+ - * /` and `Math.sqrt` only, which ARE exactly specified.
//
// If you need trigonometry, `@ccllc/arcade/core/trig` supplies replacements
// built only from arithmetic that is specified.

import {
  FINGERPRINT_SEED,
  mixFloat,
  mixInt,
  nextInt,
  nextRandom,
  type RandomState,
} from '@ccllc/coop/determinism'

export const VIEW = { width: 480, height: 270 }
export const TPS = 60

/** One player's input for one tick. See src/input.ts. */
export type Input = number

export interface Ship {
  x: number
  y: number
  cooldown: number
  alive: boolean
  score: number
}

export interface Rock {
  x: number
  y: number
  vy: number
  size: number
}

/**
 * Everything the outcome depends on, and nothing else.
 *
 * `rngState` is in here rather than in a module variable for the reason the
 * determinism guide gives: a generator hidden outside the state survives a
 * rollback untouched, and the re-simulated ticks then draw different numbers
 * than they drew the first time. That is a desync that only appears under a bad
 * connection, which is the worst kind to go looking for.
 */
export interface State extends RandomState {
  tick: number
  rngState: number
  ships: Ship[]
  rocks: Rock[]
  over: boolean
}

export function createSim(seed: number, players = 2): State {
  return {
    tick: 0,
    rngState: seed | 0,
    over: false,
    ships: Array.from({ length: players }, (_, seat) => ({
      x: VIEW.width * (seat === 0 ? 0.33 : 0.67),
      y: VIEW.height - 30,
      cooldown: 0,
      alive: true,
      score: 0,
    })),
    rocks: [],
  }
}

const SPEED = 2.6
const ROCK_EVERY = 24

export function step(state: State, inputs: Input[]): void {
  state.tick += 1

  for (let seat = 0; seat < state.ships.length; seat += 1) {
    const ship = state.ships[seat]!
    if (!ship.alive) continue
    const input = inputs[seat] ?? 0
    // Bit 0 left, bit 1 right — see src/input.ts, which owns the layout.
    const dx = ((input & 2) !== 0 ? 1 : 0) - ((input & 1) !== 0 ? 1 : 0)
    ship.x = Math.max(12, Math.min(VIEW.width - 12, ship.x + dx * SPEED))
    if (ship.cooldown > 0) ship.cooldown -= 1
  }

  // Spawns come from the seeded generator, so both machines spawn the same rock
  // in the same place on the same tick.
  if (state.tick % ROCK_EVERY === 0) {
    state.rocks.push({
      x: 16 + nextInt(state, VIEW.width - 32),
      y: -16,
      vy: 1 + nextRandom(state) * 1.6,
      size: 6 + nextInt(state, 7),
    })
  }

  for (let i = state.rocks.length - 1; i >= 0; i -= 1) {
    const rock = state.rocks[i]!
    rock.y += rock.vy
    if (rock.y > VIEW.height + 20) {
      state.rocks.splice(i, 1)
      continue
    }
    for (const ship of state.ships) {
      if (!ship.alive) continue
      const dx = rock.x - ship.x
      const dy = rock.y - ship.y
      // sqrt IS exactly specified, unlike the trigonometry, so distance is
      // safe. Compared squared anyway, because it is cheaper and identical.
      if (dx * dx + dy * dy < (rock.size + 9) * (rock.size + 9)) {
        ship.alive = false
        state.rocks.splice(i, 1)
        break
      }
    }
  }

  for (const ship of state.ships) if (ship.alive) ship.score += 1
  state.over = state.ships.every((ship) => !ship.alive)
}

export function isFinished(state: State): boolean {
  return state.over
}

/**
 * A snapshot, for rollback.
 *
 * Two traps, both of which have bitten real games:
 *
 *   - **Every field, including `rngState`.** A snapshot missing one field
 *     produces a game that is fine until something rewinds, and then is not.
 *   - **Deep, not shallow.** `snap.rocks = state.rocks` would hand back a
 *     reference to the live array, so restoring would restore whatever the
 *     array had become. Copy the contents.
 *
 * `reuse` is a buffer the session has finished with. Refilling it rather than
 * allocating makes steady-state rollback free of garbage; ignoring it is
 * correct and allocates a snapshot every tick.
 */
export function snapshot(state: State, reuse?: State): State {
  const snap: State = reuse ?? createSim(0, state.ships.length)
  snap.tick = state.tick
  snap.rngState = state.rngState
  snap.over = state.over

  snap.ships.length = state.ships.length
  for (let i = 0; i < state.ships.length; i += 1) {
    const from = state.ships[i]!
    snap.ships[i] = { x: from.x, y: from.y, cooldown: from.cooldown, alive: from.alive, score: from.score }
  }

  snap.rocks.length = state.rocks.length
  for (let i = 0; i < state.rocks.length; i += 1) {
    const from = state.rocks[i]!
    snap.rocks[i] = { x: from.x, y: from.y, vy: from.vy, size: from.size }
  }
  return snap
}

export function restore(state: State, snap: State): void {
  state.tick = snap.tick
  state.rngState = snap.rngState
  state.over = snap.over

  state.ships.length = snap.ships.length
  for (let i = 0; i < snap.ships.length; i += 1) {
    const from = snap.ships[i]!
    state.ships[i] = { x: from.x, y: from.y, cooldown: from.cooldown, alive: from.alive, score: from.score }
  }

  state.rocks.length = snap.rocks.length
  for (let i = 0; i < snap.rocks.length; i += 1) {
    const from = snap.rocks[i]!
    state.rocks[i] = { x: from.x, y: from.y, vy: from.vy, size: from.size }
  }
}

/**
 * The desync alarm: a cheap number that changes when the state changes.
 *
 * Floats are rounded before mixing, and that is doing real work — these are
 * compared across a JSON round trip, so two machines that genuinely agree can
 * still hold values differing in the last bit. An alarm that fires on healthy
 * games gets switched off, and then it is not there for the real one.
 */
export function fingerprint(state: State): number {
  let h = FINGERPRINT_SEED
  h = mixInt(h, state.tick)
  h = mixInt(h, state.rngState)
  h = mixInt(h, state.rocks.length)
  for (const ship of state.ships) {
    h = mixFloat(h, ship.x)
    h = mixInt(h, ship.score)
    h = mixInt(h, ship.alive ? 1 : 0)
  }
  for (const rock of state.rocks) {
    h = mixFloat(h, rock.x)
    h = mixFloat(h, rock.y)
  }
  return h >>> 0
}
