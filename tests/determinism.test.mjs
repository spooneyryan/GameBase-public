/**
 * The determinism kit, against the COMPILED module.
 *
 *   npm run test:determinism
 *
 * Unlike its two neighbours this suite binds no port and boots no server, so
 * it IS part of `npm test`. That is the whole reason the module is worth
 * having in the package rather than in the docs: a snippet everybody copies
 * can only be tested by everybody, separately, and mostly is not.
 *
 * What is being asserted throughout is reproducibility rather than quality.
 * Nothing here checks that the generator is well-distributed or that the
 * fingerprint avoids collisions; it checks that the same inputs give the same
 * outputs, which is the only property two machines have to agree about.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, 'packages/coop/dist/determinism.js')
if (!existsSync(dist)) {
  execFileSync('npm', ['run', 'build', '--workspace', 'packages/coop'], {
    cwd: root,
    stdio: 'ignore',
    shell: process.platform === 'win32',
  })
}
const {
  seedRandom, nextRandom, nextInt, nextRange, nextPick, mintSeed,
  FINGERPRINT_SEED, mixInt, mixFloat, fingerprintOf,
  packBits, bitAt, quantize, dequantize, coopUrl,
} = await import(`file://${dist}`)

// -- the generator ----------------------------------------------------------

test('the same seed produces the same sequence', () => {
  const draw = (seed) => {
    const s = seedRandom(seed)
    return Array.from({ length: 20 }, () => nextRandom(s))
  }
  assert.deepEqual(draw(12345), draw(12345))
  assert.notDeepEqual(draw(12345), draw(12346))
})

test('every value lands in [0, 1)', () => {
  const s = seedRandom(-7)
  for (let i = 0; i < 5000; i++) {
    const v = nextRandom(s)
    assert.ok(v >= 0 && v < 1, `out of range at ${i}: ${v}`)
  }
})

test('the state is the whole generator, so a snapshot rewinds it', () => {
  // THE PROPERTY THE ROLLBACK PATH DEPENDS ON. A generator whose position is
  // hidden in a closure survives a restore untouched, and the re-simulated
  // ticks then draw numbers the first pass never drew.
  const s = seedRandom(99)
  const before = [nextRandom(s), nextRandom(s)]
  const snapshot = s.rngState
  const after = [nextRandom(s), nextRandom(s)]

  s.rngState = snapshot
  assert.deepEqual([nextRandom(s), nextRandom(s)], after, 'a restored state must replay identically')
  assert.notDeepEqual(before, after)
})

test('nextInt stays inside its bound and refuses to poison the state', () => {
  const s = seedRandom(3)
  for (let i = 0; i < 2000; i++) {
    const v = nextInt(s, 7)
    assert.ok(Number.isInteger(v) && v >= 0 && v < 7, `bad draw ${v}`)
  }
  // An empty spawn table is a boring answer, not NaN spreading into the state
  // and desyncing at the next fingerprint.
  assert.equal(nextInt(s, 0), 0)
  assert.equal(nextInt(s, -4), 0)
})

test('nextRange tolerates a reversed pair', () => {
  const s = seedRandom(5)
  for (let i = 0; i < 500; i++) {
    const v = nextRange(s, 10, 2)
    assert.ok(v >= 2 && v < 10, `out of range: ${v}`)
  }
})

test('nextPick returns undefined for an empty list rather than throwing', () => {
  const s = seedRandom(1)
  assert.equal(nextPick(s, []), undefined)
  assert.ok(['a', 'b', 'c'].includes(nextPick(s, ['a', 'b', 'c'])))
})

test('mintSeed is a signed 32-bit integer and is not the generator', () => {
  const seeds = new Set()
  for (let i = 0; i < 50; i++) {
    const seed = mintSeed()
    assert.ok(Number.isInteger(seed) && seed === (seed | 0), `not an int32: ${seed}`)
    seeds.add(seed)
  }
  // It reads the clock on purpose: it is the one number in a match that must
  // NOT reproduce. Asserted loosely -- fifty calls inside one millisecond is
  // possible, fifty identical ones is not.
  assert.ok(seeds.size > 1, 'match seeds should not all be identical')
})

// -- the fingerprint --------------------------------------------------------

test('the fold is order-sensitive and value-sensitive', () => {
  const fold = (values) => values.reduce(mixInt, FINGERPRINT_SEED)
  assert.equal(fold([1, 2, 3]), fold([1, 2, 3]))
  assert.notEqual(fold([1, 2, 3]), fold([3, 2, 1]))
  assert.notEqual(fold([1, 2, 3]), fold([1, 2, 4]))
})

test('the fold stays an unsigned 32-bit integer', () => {
  let hash = FINGERPRINT_SEED
  for (let i = 0; i < 1000; i++) {
    hash = mixInt(hash, i * 2654435761)
    assert.ok(Number.isInteger(hash) && hash >= 0 && hash <= 0xffffffff, `escaped uint32: ${hash}`)
  }
})

test('mixFloat rounds, so a JSON round trip cannot raise a false alarm', () => {
  // The reason the alarm rounds at all. Two machines that genuinely agree can
  // still hold values that differ in the last bit after serialisation, and an
  // alarm that fires on healthy games is an alarm somebody switches off.
  const value = 1 / 3
  const roundTripped = JSON.parse(JSON.stringify(value + Number.EPSILON))
  assert.equal(mixFloat(FINGERPRINT_SEED, value), mixFloat(FINGERPRINT_SEED, roundTripped))
  // Still sensitive to a difference that matters at the stated precision.
  assert.notEqual(mixFloat(FINGERPRINT_SEED, 1.0), mixFloat(FINGERPRINT_SEED, 1.001))
})

test('fingerprintOf agrees with the hand-rolled fold', () => {
  const values = [3, 17, 1024]
  assert.equal(fingerprintOf(values), values.reduce(mixInt, FINGERPRINT_SEED) >>> 0)
  assert.notEqual(fingerprintOf([1, 2]), fingerprintOf([2, 1]))
})

// -- the input --------------------------------------------------------------

test('packed flags survive the round trip', () => {
  const flags = [true, false, true, true, false, false, true]
  const packed = packBits(flags)
  assert.deepEqual(flags.map((_, i) => bitAt(packed, i)), flags)
})

test('packing never produces a negative number', () => {
  // Bit 32 under `|` makes the result negative, and a sign bit showing up in
  // what looks like a set of buttons reads as a physics bug for an afternoon.
  const packed = packBits(Array.from({ length: 40 }, () => true))
  assert.ok(packed > 0, `sign bit escaped: ${packed}`)
  assert.equal(bitAt(packed, 31), false)
})

test('quantize round-trips within one step and clamps outside the range', () => {
  const step = (2 - -2) / ((1 << 12) - 1)
  for (const v of [-2, -1.5, 0, 0.333, 1.9, 2]) {
    const back = dequantize(quantize(v, -2, 2, 12), -2, 2, 12)
    assert.ok(Math.abs(back - v) <= step, `${v} came back as ${back}`)
  }
  assert.equal(quantize(-99, -2, 2, 12), 0)
  assert.equal(quantize(99, -2, 2, 12), (1 << 12) - 1)
})

test('quantizing is what makes an analog input agree on two machines', () => {
  // Two readings a player would call identical, and a simulation must not.
  const a = quantize(0.30000000000000004, -1, 1, 10)
  const b = quantize(0.3, -1, 1, 10)
  assert.equal(a, b)
})

test('a degenerate range answers rather than dividing by zero', () => {
  assert.equal(quantize(5, 3, 3, 8), 0)
  assert.equal(dequantize(5, 3, 3, 8), 3)
})

// -- the URL ----------------------------------------------------------------

test('coopUrl resolves under a virtual directory', () => {
  // The failure this exists to prevent: a hand-written "/ws/mp" from a page at
  // /MyGame/ resolves outside the application, and nothing reaches the server
  // to be logged.
  assert.equal(coopUrl('ws/mp', 'https://host/MyGame/'), 'wss://host/MyGame/ws/mp')
  assert.equal(coopUrl('ws/mp', 'http://localhost:5000/'), 'ws://localhost:5000/ws/mp')
  assert.equal(coopUrl('ws/mp', 'https://host/MyGame/index.html'), 'wss://host/MyGame/ws/mp')
})

test('coopUrl refuses to honour a root-absolute path', () => {
  // Accepting one would reintroduce precisely the bug above, from inside the
  // helper written to prevent it.
  assert.equal(coopUrl('/ws/mp', 'https://host/MyGame/'), 'wss://host/MyGame/ws/mp')
})

test('coopUrl says what is missing when there is no document', () => {
  assert.throws(() => coopUrl('ws/mp'), /needs a base URL/)
})
