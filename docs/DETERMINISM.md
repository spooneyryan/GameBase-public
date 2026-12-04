# Making a game deterministic

Two machines run your simulation over the same inputs and must reach the same
state, bit for bit, forever. Not "close enough" — an enemy one pixel out on one
machine kills a player who survives on the other, and from there the two games
are unrelated.

This is the hard part of adding co-op. It is also worth doing on its own: a
deterministic simulation gives you replays, reproducible bug reports and
frame-rate independence for free.

## The banned list

Everything here is fine in rendering. None of it may touch the simulation.

| Banned | Why | Instead |
|---|---|---|
| `Math.random()` | different sequence per machine | a seeded integer PRNG in state |
| `Date.now()`, `performance.now()` | different clocks | the tick counter |
| variable `dt` | the two machines never see the same deltas | a fixed `DT` constant |
| `Math.sin`, `cos`, `tan`, `pow`, `exp`, `log` | **not specified to the last bit**; V8, JSC and SpiderMonkey genuinely differ | lookup tables, or `+ - * / sqrt` |
| `Object.keys` / `for…in` over a map | insertion-order dependent | arrays with a fixed order |
| `Array.prototype.sort` on ties | not stable across engines historically; comparator ties are a real hazard | sort by a unique key |
| device/canvas size, DPI, aspect | one player's window is not the other's | fixed world units |
| `navigator`, feature detection | different browsers | nothing |
| async anything | ordering is not guaranteed | do it before the run starts |
| a physics engine you do not control | usually non-deterministic across versions and platforms | check, or write the parts you need |

`Math.sqrt` **is** exactly specified by IEEE-754 and is safe. `+ - * /` on
doubles are exactly specified and safe. `Math.round`, `floor`, `abs`, `min`,
`max` are safe. `Math.imul` is safe and useful for hashing.

### The seeded PRNG

Don't write one — import it. `@ccllc/coop/determinism` is a **separate entry
point that pulls in no netcode**, precisely so that this step, which happens
long before you go near the network, does not need a session:

```ts
import { seedRandom, nextRandom, nextInt } from '@ccllc/coop/determinism'
```

It is mulberry32: small, fast, and identical everywhere because it is pure
integer arithmetic. The state is a plain `{ rngState }` object, and that shape
is the important part —

> `rngState` lives **in the state**, gets snapshotted, and gets restored on
> rollback. A generator hidden in a module-level variable is a desync waiting
> for its first rewind.

— so put it on your own state object and hand that object in:

```ts
interface State { rngState: number; /* … */ }

const s: State = { rngState: seed | 0, /* … */ }
const roll = nextInt(s, 6) + 1          // advances s.rngState in place
```

`nextRange` and `nextPick` are there too, and `mintSeed()` gives you the match
seed to pass to `host()` — the one number that must *not* reproduce, which is
why it is a separate function and not this generator.

### Angles without trigonometry

If you need "fire in a direction", store the direction as a vector and
normalize with `sqrt` rather than storing an angle and calling `cos`/`sin`. If
you genuinely need trig, build a fixed lookup table at startup from a constant
— then it is data, identical on both machines, rather than a library call.

### Floating point is fine

A common myth says floats cannot be deterministic. They can: IEEE-754 doubles
give identical results for `+ - * / sqrt` given identical inputs and order of
operations, on every platform that matters here. What is *not* specified is the
transcendental library. So float positions are fine; `Math.sin` is not.

The order of operations matters, though — `(a + b) + c` is not always
`a + (b + c)`. Since both machines run the same code, this only bites if the
code itself varies its order, which is why the iteration-order rules above
matter.

## Prove it

Do not proceed on the belief that you have done this correctly. Two cheap
tests, in this order:

```ts
it('is deterministic', () => {
  const a = createSim(1234)
  const b = createSim(1234)
  for (let t = 0; t < 3000; t++) {
    const ins = [inputA(t), inputB(t)]
    step(a, ins)
    step(b, ins)
  }
  expect(fingerprint(a)).toBe(fingerprint(b))
  // ...and that the game actually did something in those 50 seconds:
  expect(a.score + b.score).toBeGreaterThan(0)
})
```

That catches hidden module state. This one catches the clock and the RNG:

```ts
it('does not depend on when it is run', async () => {
  const a = createSim(7)
  for (let t = 0; t < 600; t++) step(a, [inputA(t), inputB(t)])
  const first = fingerprint(a)

  await new Promise((r) => setTimeout(r, 50))   // a different moment in history

  const b = createSim(7)
  for (let t = 0; t < 600; t++) step(b, [inputA(t), inputB(t)])
  expect(fingerprint(b)).toBe(first)
})
```

Make the test's own input streams deterministic too. If you reach for
`Math.sin` to wiggle an input, use a triangle wave built from arithmetic
instead — otherwise a test can fail for a reason the game never would:

```ts
const wave = (u: number): number => {
  const f = u - Math.floor(u)
  return f < 0.5 ? f * 4 - 1 : 3 - f * 4
}
```

## Finding a desync you already have

The session's fingerprint exchange tells you the **tick**. To find the cause:

1. Reproduce it in the two-client harness, not in browsers. It is
   deterministic there, so it happens on the same tick every run.
2. Fingerprint more: temporarily hash each subsystem separately and compare
   per tick. The first one to differ is the culprit.
3. Bisect the tick. Snapshot both sides at tick N−1, step once with identical
   inputs, and diff the states field by field.

In practice it is almost always one of: an unsnapshotted field, a module-level
variable, `Math.random` in a code path that only runs sometimes (a rare enemy,
a critical hit), or `Math.sin` in a spawn pattern.
