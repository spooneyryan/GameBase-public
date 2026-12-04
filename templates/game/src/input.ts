// THE INPUT: what one player does in one tick.
//
// Sent every tick, so it should be small — and compared with `===` by the
// prediction check, so it must be a primitive. One integer is both. An object
// works and is compared by reference, which means every tick counts as a
// misprediction and rollback re-simulates constantly.

import { bitAt, packBits } from '@ccllc/coop/determinism'
import type { Input } from './sim.js'

export const LEFT = 0
export const RIGHT = 1
export const FIRE = 2

export const pack = (left: boolean, right: boolean, fire: boolean): Input =>
  packBits([left, right, fire])

export const held = (input: Input, bit: number): boolean => bitAt(input, bit)

/**
 * Read the keyboard into one integer.
 *
 * The keys are read HERE, at the edge, and never inside the simulation. A
 * `step` that read the keyboard would produce a different answer on each
 * machine, which is the failure the whole architecture exists to rule out.
 */
export function readKeys(down: Set<string>): Input {
  return pack(
    down.has('ArrowLeft') || down.has('KeyA'),
    down.has('ArrowRight') || down.has('KeyD'),
    down.has('Space'),
  )
}
