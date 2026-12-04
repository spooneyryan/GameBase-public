// Step 10, and the only test that catches the failure that matters: two
// clients over a laggy link, compared against each other.
//
// @ccllc/coop-testkit runs both on a simulated clock, so twenty seconds of play
// costs about a millisecond and the same seed gives the same link every run.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, expectHealthy } from '@ccllc/coop-testkit'
import { createSim, step, snapshot, restore, fingerprint } from '../dist/sim.js'

const inputFor = (seat, tick) => ((tick * 7 + seat * 3) % 5) === 0 ? 2 : ((tick + seat) % 3 === 0 ? 1 : 0)

/** One seat, recording what it held at the end of each tick. */
function seatUnder(seed) {
  let sim = createSim(seed)
  const settled = new Map()
  return {
    get sim() { return sim },
    settled,
    hooks: {
      localInput: (tick) => inputFor(seed, tick),
      start: (ctx) => { sim = createSim(ctx.seed); settled.clear() },
      step: (inputs) => {
        step(sim, inputs)
        settled.set(sim.tick - 1, fingerprint(sim))
      },
      // `false` on purpose: a finished run stops being stepped, and a test that
      // ended early would compare two very short histories.
      isFinished: () => false,
      snapshot: (reuse) => snapshot(sim, reuse),
      restore: (snap) => restore(sim, snap),
      fingerprint: () => fingerprint(sim),
    },
  }
}

for (const [label, link] of [
  ['a desk', {}],
  ['80ms', { latencyMs: 80 }],
  ['150ms with jitter', { latencyMs: 150, jitterMs: 40 }],
]) {
  test(`two clients agree over ${label}`, () => {
    const seats = [seatUnder(0), seatUnder(1)]
    const match = createMatch({
      seed: 4242,
      link: { seed: 1, ...link },
      hooks: (seat) => seats[seat].hooks,
    })

    match.advance(15_000)
    // THE DRAIN. A rollback client's newest ticks are provisional by design and
    // are SUPPOSED to differ mid-flight; comparing without this is the
    // documented way to make correct netcode look broken.
    assert.ok(match.drain(), `${label}: the link never settled`)

    // Rollback only runs when something is predicted, which needs a link.
    expectHealthy(match, { rollback: Object.keys(link).length > 0 })

    let compared = 0
    for (const [tick, print] of seats[0].settled) {
      if (!seats[1].settled.has(tick)) continue
      assert.equal(print, seats[1].settled.get(tick), `${label}: differ at tick ${tick}`)
      compared += 1
    }
    assert.ok(compared > 300, `${label}: too little shared history (${compared})`)
    match.dispose()
  })
}

test('a deliberately broken seat is caught', () => {
  // Watch it fail before trusting it green. A desync test nobody has seen fail
  // proves nothing -- which is the house rule, and it applies to your game too.
  const seats = [seatUnder(0), seatUnder(1)]
  const match = createMatch({
    seed: 4242,
    link: { latencyMs: 80, seed: 2 },
    hooks: (seat) => (seat === 0 ? seats[0].hooks : {
      ...seats[1].hooks,
      step: (inputs) => seats[1].hooks.step([inputs[0], (inputs[1] ?? 0) ^ 1]),
    }),
  })
  match.advance(10_000)
  match.drain()
  assert.ok(match.desyncs.length > 0, 'a divergence must be reported')
  match.dispose()
})
