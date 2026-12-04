// The two tests to write BEFORE going near the network, in the order
// AGENTS.md puts them.
//
// Both are about the simulation alone: no session, no socket, no relay. If
// either fails, no amount of netcode will help — a game that is not
// deterministic cannot be made to agree with itself, let alone with another
// machine.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createSim, step, snapshot, restore, fingerprint } from '../dist/sim.js'

/** A deterministic input stream: not constant, so it exercises real branches. */
const inputFor = (seat, tick) => ((tick * 7 + seat * 3) % 5) === 0 ? 2 : ((tick + seat) % 3 === 0 ? 1 : 0)

const play = (state, ticks) => {
  for (let tick = 0; tick < ticks; tick += 1) {
    step(state, [inputFor(0, tick), inputFor(1, tick)])
  }
  return state
}

test('the same seed and inputs give the same game, twice', () => {
  // Step 3 of the procedure: prove it before going near the network.
  const a = play(createSim(4242), 1200)
  const b = play(createSim(4242), 1200)
  assert.equal(fingerprint(a), fingerprint(b))
  assert.notEqual(fingerprint(a), fingerprint(play(createSim(4243), 1200)))
})

test('a snapshot restores EXACTLY, so a rewind is invisible', () => {
  // The test that catches a snapshot missing a field -- which produces a game
  // that is fine until something rewinds, and is then quietly wrong. Play to N,
  // snapshot, play on to M, restore, replay: the result must be identical to
  // never having rewound.
  const control = play(createSim(99), 600)
  const controlPrint = fingerprint(control)

  const subject = play(createSim(99), 300)
  const snap = snapshot(subject)
  // Play on with DIFFERENT inputs, so the state genuinely moves away.
  for (let tick = 300; tick < 450; tick += 1) step(subject, [3, 3])
  restore(subject, snap)
  for (let tick = 300; tick < 600; tick += 1) {
    step(subject, [inputFor(0, tick), inputFor(1, tick)])
  }

  assert.equal(fingerprint(subject), controlPrint, 'a rewind must leave no trace')
})

test('the generator rewinds with everything else', () => {
  // The specific field people forget. Without rngState in the snapshot this
  // still passes the first test and fails the second one intermittently, which
  // is the worst possible way to find out.
  const state = play(createSim(7), 200)
  const snap = snapshot(state)
  const before = state.rngState
  play(state, 100)
  assert.notEqual(state.rngState, before, 'the generator should have advanced')
  restore(state, snap)
  assert.equal(state.rngState, before, 'and come back')
})

test('a snapshot is deep, not a set of references', () => {
  const state = play(createSim(3), 200)
  const snap = snapshot(state)
  const rocksBefore = snap.rocks.length
  play(state, 200)
  assert.equal(snap.rocks.length, rocksBefore, 'the snapshot must not follow the live state')
})
