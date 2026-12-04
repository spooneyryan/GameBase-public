/**
 * The four things every game on this component writes by hand, and the URL
 * that catches everybody once.
 *
 * All of this was previously a set of snippets in docs/DETERMINISM.md and
 * docs/INTEGRATION.md with "copy this" above them, re-typed into every
 * consumer — which is how the sample ended up carrying its own mulberry32,
 * its own FNV-1a, its own quantizer and its own base-URI dance, none of them
 * shared with anything and each one a place to make the same mistake again.
 *
 * It is a SEPARATE ENTRY POINT (`@ccllc/coop/determinism`) rather than part of
 * the session, and that is the point rather than tidiness: steps 1 to 3 of the
 * procedure — find the simulation, make it deterministic, prove it — are most
 * of the work in an existing game and none of them mention networking. A game
 * doing that work should not have to import a netcode session to get a
 * generator it can snapshot. Nothing in this file imports anything.
 *
 * Every function here is built only from arithmetic ECMAScript actually
 * specifies: `+ - * /` and `Math.imul` on integers, comparisons, and `sqrt`.
 * No transcendentals, no clock, no `Math.random` — see core/trig.js in
 * @ccllc/arcade for the same argument applied to the trigonometry.
 */

// ---------------------------------------------------------------------------
// The generator
// ---------------------------------------------------------------------------

/**
 * Anything carrying a generator's position.
 *
 * Declared as an interface over a named field rather than an opaque handle
 * because of the one rule that matters here: **the generator's state must live
 * inside the game state**, so that it is snapshotted with everything else and
 * wound back with everything else. A generator hiding in a module-level
 * variable — or in a closure this package handed you — survives a rollback
 * untouched, and then the re-simulated ticks draw different numbers than they
 * drew the first time. That is a desync that only appears under a bad
 * connection, which is the worst kind to go looking for.
 *
 * So: put `rngState` on your state object, snapshot it with the rest, and pass
 * that object to the functions below.
 */
export interface RandomState {
  rngState: number
}

/**
 * Seed a generator state. The seed is truncated to a signed 32-bit integer,
 * which is what both machines must agree on and what the relay carries.
 */
export function seedRandom(seed: number): RandomState {
  return { rngState: seed | 0 }
}

/**
 * mulberry32: the next value in [0, 1), advancing `s.rngState` in place.
 *
 * Pure integer arithmetic, so it is identical on every engine. `Math.imul` is
 * exactly specified — it is the 32-bit multiply, not an approximation — which
 * is why hashing and generation here are built on it and not on `*`.
 */
export function nextRandom(s: RandomState): number {
  s.rngState = (s.rngState + 0x6d2b79f5) | 0
  let t = s.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * An integer in [0, bound). Returns 0 for a bound of zero or less, rather than
 * NaN — a spawn table that briefly has nothing in it should produce a boring
 * answer, not poison the state and desync at the next fingerprint.
 */
export function nextInt(s: RandomState, bound: number): number {
  const n = Math.floor(bound)
  if (!(n > 0)) return 0
  return Math.floor(nextRandom(s) * n)
}

/** A value in [min, max). Order-tolerant: a reversed pair is swapped, not NaN. */
export function nextRange(s: RandomState, min: number, max: number): number {
  const lo = Math.min(min, max)
  const hi = Math.max(min, max)
  return lo + nextRandom(s) * (hi - lo)
}

/** One element of `items`, or undefined when there are none. */
export function nextPick<T>(s: RandomState, items: readonly T[]): T | undefined {
  return items.length === 0 ? undefined : items[nextInt(s, items.length)]
}

/**
 * A fresh match seed, drawn from the clock.
 *
 * Deliberately NOT deterministic — it is the one number in a match that must
 * not be reproducible, since it is what makes two matches differ. It exists
 * here because every consumer was writing `(Math.random() * 2 ** 31) | 0`,
 * which is fine right up until somebody copies it into a simulation.
 *
 * The session mints one of these for a rematch already; this is the same
 * function, exported, for the first match.
 */
export function mintSeed(): number {
  const t = Date.now() ^ Math.floor(performance.now() * 1000)
  return (Math.imul(t, 2654435761) ^ (t >>> 15)) | 0
}

// ---------------------------------------------------------------------------
// The fingerprint
// ---------------------------------------------------------------------------

/** The FNV-1a 32-bit offset basis: where a fingerprint fold starts. */
export const FINGERPRINT_SEED = 0x811c9dc5

/**
 * Fold one integer into a running fingerprint. Returns the new hash; the input
 * is not mutated, so this composes as a reduce.
 *
 *     let h = FINGERPRINT_SEED
 *     h = mixInt(h, state.tick)
 *     for (const e of state.entities) h = mixInt(h, e.hp)
 *
 * Allocation-free by construction, which is why the fold is exposed and not
 * only the convenience below: a game with thousands of pooled entities
 * fingerprints every settled tick, and an array per tick is a real cost.
 */
export function mixInt(hash: number, value: number): number {
  return Math.imul((hash ^ (value | 0)) >>> 0, 0x01000193) >>> 0
}

/**
 * Fold a float by rounding it to a fixed number of decimal places first.
 *
 * Rounding is not sloppiness, it is the whole point. Fingerprints are compared
 * ACROSS A JSON ROUND TRIP, and two machines that genuinely agree can still
 * hold values differing in the last bit after serialisation. Mixing raw floats
 * produces an alarm that fires on healthy games, and an alarm that cries wolf
 * gets switched off — which costs you the real desync it was there to find.
 *
 * `places` is decimal places, defaulting to six: enough that a divergence
 * worth caring about shows up, coarse enough that representation noise does
 * not.
 */
export function mixFloat(hash: number, value: number, places = 6): number {
  const scale = 10 ** places
  return mixInt(hash, Math.round(value * scale))
}

/**
 * The simple case: fold a list of numbers and return the fingerprint.
 *
 * Floats are rounded exactly as `mixFloat` describes. Use the fold above when
 * the values come from a loop over entities.
 */
export function fingerprintOf(values: Iterable<number>, places = 6): number {
  let hash = FINGERPRINT_SEED
  for (const value of values) {
    hash = Number.isInteger(value) ? mixInt(hash, value) : mixFloat(hash, value, places)
  }
  return hash >>> 0
}

// ---------------------------------------------------------------------------
// The input
// ---------------------------------------------------------------------------

/**
 * Pack booleans into one integer, least-significant bit first.
 *
 * The input crosses the wire every tick, so it wants to be small; and it is
 * compared for equality by the prediction check, so it wants to be a primitive
 * rather than an object. One integer is both.
 *
 * Caps at 31 flags: bit 32 would make the result negative under `|`, and a
 * sign bit appearing in what looks like a set of flags is a bug that reads as
 * a physics problem.
 */
export function packBits(flags: readonly boolean[]): number {
  let out = 0
  const n = Math.min(flags.length, 31)
  for (let i = 0; i < n; i++) if (flags[i]) out |= 1 << i
  return out
}

/** Read one flag back out of a packed integer. */
export function bitAt(packed: number, index: number): boolean {
  return index >= 0 && index < 31 && (packed & (1 << index)) !== 0
}

/**
 * Quantize a continuous value to `bits` of resolution over [min, max].
 *
 * Analog input — an aim direction, a throttle — must be quantized before it
 * enters the simulation, and quantized on BOTH machines by the same function.
 * The trap this avoids is subtle and has bitten real games: send the raw float
 * and each side rounds it slightly differently somewhere downstream, so the
 * two simulations diverge over a value the players would call identical.
 * Quantize once, at the edge, and the number on the wire is the number the
 * simulation sees.
 *
 * Clamped, so an out-of-range reading is pinned rather than wrapping.
 */
export function quantize(value: number, min: number, max: number, bits: number): number {
  const steps = (1 << Math.max(1, Math.min(30, bits | 0))) - 1
  if (!(max > min)) return 0
  const t = (value - min) / (max - min)
  return Math.round(Math.max(0, Math.min(1, t)) * steps)
}

/** The inverse of `quantize`, over the same range and bit count. */
export function dequantize(q: number, min: number, max: number, bits: number): number {
  const steps = (1 << Math.max(1, Math.min(30, bits | 0))) - 1
  if (!(max > min)) return min
  return min + (Math.max(0, Math.min(steps, q | 0)) / steps) * (max - min)
}

// ---------------------------------------------------------------------------
// The URL
// ---------------------------------------------------------------------------

/**
 * Build the relay's WebSocket URL relative to the page.
 *
 * This is the first entry in TROUBLESHOOTING for a reason: a root-absolute
 * `/ws/mp` written by hand resolves to `wss://host/ws/mp` from a page served
 * at `/MyGame/` — outside the application entirely — and **nothing appears in
 * the server log, because the request never reached the server.** There is no
 * error to search for. The game simply never pairs.
 *
 * Resolving against `document.baseURI` is the fix, and it is three lines that
 * everybody writes and nobody enjoys, so here they are once. `https` maps to
 * `wss` and `http` to `ws`; anything else is left alone.
 *
 * @param path Appended to the page's base path. Relative by design — a leading
 *   slash is stripped, because accepting one would quietly reintroduce exactly
 *   the bug this function exists to prevent.
 * @param base The document base to resolve against. Defaults to
 *   `document.baseURI`, and must be supplied off a browser (tests, node hosts).
 */
export function coopUrl(path = 'ws/mp', base?: string | URL): string {
  const from =
    base ?? (typeof document !== 'undefined' ? document.baseURI : undefined)
  if (from === undefined) {
    throw new Error(
      'coopUrl needs a base URL off a browser: pass one, e.g. coopUrl("ws/mp", "http://localhost:5000/")',
    )
  }
  const url = new URL('.', from)
  const scheme = url.protocol === 'https:' ? 'wss:' : url.protocol === 'http:' ? 'ws:' : url.protocol
  return `${scheme}//${url.host}${url.pathname}${String(path).replace(/^\/+/, '')}`
}
