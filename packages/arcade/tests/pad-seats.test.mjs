// Pang's eight tests for its sticky seats, which this module is, plus the
// seam into `createInput` that every game using it relies on.
import assert from "node:assert/strict";
import test from "node:test";

import { createInput } from "../platform/input.js";
import { createPadSeats } from "../platform/pad-seats.js";
import { fakeEventTarget } from "./helpers.mjs";

/** A gamepad as the browser reports one: a slot number and a name. */
const pad = (index, id = "Logitech Dual Action (STANDARD GAMEPAD)", buttons = []) => ({
  index,
  id,
  connected: true,
  mapping: "standard",
  axes: [0, 0, 0, 0],
  buttons: buttons.map((pressed) => ({ pressed, value: pressed ? 1 : 0 })),
});

/** Pads live at their slot number, exactly as `getGamepads()` returns them. */
const slots = (...pads) => {
  const array = [];
  for (const entry of pads) array[entry.index] = entry;
  for (let i = 0; i < array.length; i += 1) if (!array[i]) array[i] = null;
  return array;
};

const seatsOver = (initial, seatCount = 2) => {
  let current = initial;
  const seats = createPadSeats(seatCount, () => current);
  return {
    seats,
    set: (next) => { current = next; },
    held: () => [seats.forSeat(0)()[0], seats.forSeat(1)()[0]].map((p) => (p ? `${p.id}#${p.index}` : null)),
  };
};

test("a lone controller in slot 1 belongs to player one", () => {
  // The reported bug: nothing in slot 0, so indexing the raw array gave
  // player one an empty slot and handed the only pad to player two.
  const { held } = seatsOver(slots(pad(1)));
  assert.deepEqual(held(), ["Logitech Dual Action (STANDARD GAMEPAD)#1", null]);
});

test("a second controller fills the second seat", () => {
  const { held } = seatsOver(slots(pad(1, "first"), pad(3, "second")));
  assert.deepEqual(held(), ["first#1", "second#3"]);
});

test("unplugging player one leaves player two where they were", () => {
  const rig = seatsOver(slots(pad(0, "first"), pad(1, "second")));
  assert.deepEqual(rig.held(), ["first#0", "second#1"]);
  rig.set(slots(pad(1, "second")));
  assert.deepEqual(rig.held(), [null, "second#1"], "player two is not promoted mid-game");
});

test("a controller that comes back gets its own player again, new slot and all", () => {
  const rig = seatsOver(slots(pad(0, "first"), pad(1, "second")));
  rig.held();
  rig.set(slots(pad(1, "second")));                  // player one's pad sleeps
  assert.deepEqual(rig.held(), [null, "second#1"]);
  rig.set(slots(pad(1, "second"), pad(4, "first"))); // and wakes in another slot
  assert.deepEqual(rig.held(), ["first#4", "second#1"]);
});

test("a brand new controller takes the seat nobody is holding", () => {
  const rig = seatsOver(slots(pad(0, "first")));
  assert.deepEqual(rig.held(), ["first#0", null]);
  rig.set(slots(pad(0, "first"), pad(2, "newcomer")));
  assert.deepEqual(rig.held(), ["first#0", "newcomer#2"]);
});

test("two controllers of the same model keep their own seats", () => {
  const same = "Logitech Dual Action (STANDARD GAMEPAD)";
  const rig = seatsOver(slots(pad(0, same), pad(1, same)));
  assert.deepEqual(rig.held(), [`${same}#0`, `${same}#1`]);
  rig.set(slots(pad(1, same)));
  assert.deepEqual(rig.held(), [null, `${same}#1`], "the survivor does not swap seats");
});

test("a disconnected pad is not a pad", () => {
  const asleep = { ...pad(0), connected: false };
  const { held } = seatsOver([asleep, pad(1, "awake")]);
  assert.deepEqual(held(), ["awake#1", null]);
});

test("no controllers at all is simply nobody holding one", () => {
  const { held } = seatsOver([]);
  assert.deepEqual(held(), [null, null]);
});

test("names and pads report every seat, empty-handed ones included", () => {
  const { seats } = seatsOver(slots(pad(2, "only")), 3);
  assert.equal(seats.seatCount, 3);
  assert.deepEqual(seats.names(), ["only", "", ""]);
  assert.deepEqual(seats.pads().map((p) => p?.index ?? null), [2, null, null]);
});

test("forSeat drives createInput: each player's input reads only their own pad", () => {
  // Player one's pad sits in slot 1, player two's in slot 0 after a replug:
  // claims were made when player one's was the only one there.
  let current = slots(pad(1, "one"));
  const seats = createPadSeats(2, () => current);
  const actions = { fire: { pad: { buttons: [0] } } };
  const one = createInput({ target: fakeEventTarget(), actions, getGamepads: seats.forSeat(0) });
  const two = createInput({ target: fakeEventTarget(), actions, getGamepads: seats.forSeat(1) });

  one.poll();
  two.poll();
  assert.equal(one.connected, true);
  assert.equal(two.connected, false, "an empty seat is no pad, not slot 0");

  current = slots(pad(0, "two", [true]), pad(1, "one"));
  one.poll();
  two.poll();
  assert.equal(two.gamepadName, "two");
  assert.equal(two.isDown("fire"), true, "player two's A fires for player two");
  assert.equal(one.isDown("fire"), false, "and not for player one");
});

test("the default reader is safe where there is no navigator.getGamepads", () => {
  const seats = createPadSeats(2);
  assert.deepEqual(seats.names(), ["", ""]);
});
