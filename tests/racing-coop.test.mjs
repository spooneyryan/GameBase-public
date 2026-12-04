// The racing pack over @ccllc/coop — AGENTS.md step 10, for the genre whose
// computer field lives inside the step.
//
// The race under test is the **stadium with its whole field**, deliberately.
// The three computer trucks are driven by `racingDriverInput`, asked from
// state at the top of every step, and they fire missiles, drop bombs and
// collect pickups on their own. So a rollback that restored anything short of
// the whole race — a pickup's timer, a bomb's fuse, a car's `stuck` count that
// the driver reads — would not just leave one number wrong: the field would
// make a different decision on the next tick, and the two machines would be
// watching different races within a second. A field of nobody would never
// notice. This does.
//
// Health means more than "no desync fired": `expectHealthy` also demands that
// rollback actually ran and that fingerprints were actually compared. And the
// two clients are checked against a REFEREE — one plain `createRace` on one
// machine holding both scripted inputs — because two clients agreeing with
// each other is necessary and not sufficient.
//
// docs/RACING.md, "Co-op"; filed as the first follow-up in docs/future.md.

import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, expectHealthy } from "@ccllc/coop-testkit";
import { createRace, neutralRacingInput, sampleStadiumCircuit } from "@ccllc/arcade/racing";

const DT = 1 / 60;

/** The stadium, both seats and the whole field, with ammunition from the
 *  start so the weapons are in the match from its first seconds. */
function matchRace() {
  return createRace(sampleStadiumCircuit(), {
    players: 2,
    rules: { countdown: 1, ammo: { missile: 3, bomb: 3 } },
  });
}

// The input crosses the wire as JSON, so it travels as one small integer —
// a steering level, a pedal level and three bits — the way a real game would
// send it. The levels are exact in binary so both ends decode the same double.
const STEER = [-1, -0.5, 0, 0.5, 1];
const PEDAL = [-1, 0, 0.5, 1];
const packInput = (steer, pedal, fire, drop, handbrake) =>
  steer | (pedal << 3) | (fire ? 32 : 0) | (drop ? 64 : 0) | (handbrake ? 128 : 0);

function unpackInput(code) {
  const value = code | 0;
  const input = neutralRacingInput();
  input.steer.x = STEER[value & 7] ?? 0;
  input.drive.x = PEDAL[(value >> 3) & 3] ?? 0;
  input.fire = (value & 32) !== 0;
  input.drop = (value & 64) !== 0;
  input.handbrake = (value & 128) !== 0;
  return input;
}

/**
 * A pure function of (seat, tick), so the referee replays it exactly. The
 * legs are out of phase per seat and short enough that prediction is wrong
 * at every boundary — a constant input would never roll back, and the test
 * would pass without touching the path it is about. Mostly throttle, so the
 * seats get round among the field and into its weapons.
 */
function scriptedInput(seat, tick) {
  const legs = seat === 0 ? [2, 3, 2, 1, 2, 4] : [2, 1, 2, 3, 2, 0];
  const steer = legs[Math.floor(tick / 29) % legs.length];
  const pedal = tick % 150 < 130 ? 3 : 0;
  const fire = tick % 83 === (seat === 0 ? 5 : 45);
  const drop = tick % 127 === (seat === 0 ? 60 : 10);
  const handbrake = tick % 211 > 200;
  return packInput(steer, pedal, fire, drop, handbrake);
}

/** A cheap value that moves when the state does — the field included, which
 *  is the whole point of racing the stadium. */
function fingerprintRace(race) {
  const state = race.state;
  let hash = (state.tick * 31 + state.phase.length * 7 + state.finishers) | 0;
  const fold = (value) => { hash = (Math.imul(hash, 31) + (value | 0)) | 0; };
  for (const car of state.cars) {
    fold(car.x * 8);
    fold(car.y * 8);
    fold(car.heading * 1000);
    fold(car.w * 1000);
    fold(car.z * 8);
    fold(car.distance);
    fold(car.lap);
    fold(car.ammo.missile * 16 + car.ammo.bomb);
    fold(car.spinTicks + car.falling * 1000 + car.stuck * 100000);
    fold(car.score);
  }
  for (const pickup of state.pickups) fold(pickup.active ? 1 : 0);
  fold(state.shots.length);
  fold(state.mines.length);
  return hash;
}

/** One seat's game and hooks. `settled` is the seat's confirmed history:
 *  rollback re-runs overwrite their own entries, so after a drain the map is
 *  comparable tick by tick rather than at whichever side pumped last. */
function makeSeat(seat) {
  // `session` is filled in once the match exists; `resteppedSettled` counts
  // steps of a tick the session had already called settled — which must
  // never happen, or a game playing sounds up to `settled` hears one twice.
  // `observed` is the highest `settled` a test has read from outside a pump,
  // which has to hold to the same promise.
  const holder = { race: null, settled: new Map(), session: null, resteppedSettled: 0, highestSettled: -1, observed: -1 };
  holder.hooks = {
    localInput: (tick) => scriptedInput(seat, tick),
    start: () => {
      holder.race = matchRace();
      holder.settled.clear();
      holder.observed = -1;
    },
    step: (inputs) => {
      if (holder.session) {
        if (holder.race.state.tick <= Math.max(holder.session.settled, holder.observed)) holder.resteppedSettled += 1;
        holder.highestSettled = Math.max(holder.highestSettled, holder.session.settled);
      }
      holder.race.step(DT, [unpackInput(inputs[0]), unpackInput(inputs[1])]);
      holder.race.drainEvents();
      holder.settled.set(holder.race.state.tick - 1, fingerprintRace(holder.race));
    },
    isFinished: () => false,
    snapshot: () => holder.race.snapshot(),
    restore: (snap) => holder.race.restore(snap),
    fingerprint: () => fingerprintRace(holder.race),
  };
  return holder;
}

/** The single machine holding both inputs — the answer key. */
function referee(ticks) {
  const race = matchRace();
  const settled = new Map();
  const events = [];
  for (let tick = 0; tick < ticks; tick += 1) {
    race.step(DT, [unpackInput(scriptedInput(0, tick)), unpackInput(scriptedInput(1, tick))]);
    events.push(...race.drainEvents());
    settled.set(tick, fingerprintRace(race));
  }
  return { race, settled, events };
}

const LINKS = [
  { label: "same city, 30ms", link: { latencyMs: 30 } },
  { label: "transatlantic, 150ms", link: { latencyMs: 150 } },
  { label: "jittery cellular, 90ms +/- 40", link: { latencyMs: 90, jitterMs: 40 } },
];

for (const { label, link } of LINKS) {
  test(`two racing clients agree with each other and the referee over ${label}`, () => {
    const seats = [makeSeat(0), makeSeat(1)];
    const match = createMatch({
      hooks: (seat) => seats[seat].hooks,
      link: { seed: 2323, ...link },
    });
    seats[0].session = match.sessions[0];
    seats[1].session = match.sessions[1];
    // Dispose even on a failing assertion: an undisposed match keeps the
    // fake relay's resume window alive and the runner waits on it forever.
    try {
      match.advance(12_000);
      assert.ok(match.drain(), `${label}: the link never settled`);
      expectHealthy(match);

      // `settled` is where sounds may be played up to: it advanced, and no
      // tick at or below it was ever stepped again, rollback or not.
      for (const holder of seats) {
        assert.ok(holder.highestSettled > 500, `${label}: settled reached ${holder.highestSettled}`);
        assert.equal(holder.resteppedSettled, 0, `${label}: a settled tick was simulated again`);
      }

      const common = Math.min(
        Math.max(...seats[0].settled.keys()),
        Math.max(...seats[1].settled.keys()),
      );
      assert.ok(common > 500, `${label}: too little shared history to mean anything (${common})`);

      const truth = referee(common + 1);
      const diverged = [];
      for (let tick = 0; tick <= common; tick += 1) {
        const host = seats[0].settled.get(tick);
        const join = seats[1].settled.get(tick);
        const answer = truth.settled.get(tick);
        if (host !== join || host !== answer) diverged.push({ tick, host, join, answer });
      }
      assert.deepEqual(
        diverged.slice(0, 3),
        [],
        `${label}: ${diverged.length} of ${common + 1} settled ticks differ from each other or the referee`,
      );

      // The match must have been a race: the field drove, weapons flew,
      // things were picked up. A quiet twelve seconds would prove nothing.
      const field = truth.race.state.cars.filter((car) => car.cpu >= 0);
      assert.ok(field.every((car) => car.distance > 1500), "the computer field drove itself round");
      const seen = new Set(truth.events.map((event) => event.type));
      for (const type of ["fire", "pickup", "jump", "bump"]) {
        assert.ok(seen.has(type), `the match had a ${type} in it`);
      }
    } finally {
      match.dispose();
    }
  });
}

test("a racing match survives one player hiding their tab", () => {
  // A hidden tab's timers run about once a second, so its session wakes to a
  // second of ticks at a time while its peer steps every frame. The peer's
  // prediction window, sized from the round trip, then narrows while this
  // side's guesses are still out beyond it. Every one of those guesses must
  // still be corrected when the truth arrives — or, if it truly cannot be,
  // said to be a desync — never quietly kept.
  const seats = [makeSeat(0), makeSeat(1)];
  const match = createMatch({
    hooks: (seat) => seats[seat].hooks,
    link: { seed: 1, latencyMs: 60 },
  });
  seats[0].session = match.sessions[0];
  seats[1].session = match.sessions[1];
  // Read `settled` after every frame's worth of link, as a page draining its
  // sounds would — on the hidden side too, whose peer's input keeps landing
  // between its wakes, for ticks it stepped on a guess and has not yet
  // checked. Those are not settled until it has.
  const watch = () => {
    for (const holder of seats) holder.observed = Math.max(holder.observed, holder.session.settled);
  };
  try {
    for (let ms = 0; ms < 3_000; ms += 16) { match.advance(16); watch(); }
    for (let ms = 0; ms < 12_000; ms += 16) { match.advance(16, undefined, { pumpEveryMs: [0, 1000] }); watch(); }
    for (let ms = 0; ms < 3_000; ms += 16) { match.advance(16); watch(); }
    // Not drained: a session woken in bursts ends a few ticks ahead of its
    // peer, and a drain does not move the clock. What both have settled is
    // what is compared.
    assert.deepEqual(match.desyncs, [], "no desync, of either kind");

    // Settled by both, by the sessions' own word: what each has STEPPED
    // includes guesses past it, which are allowed to be wrong.
    const common = Math.min(match.sessions[0].settled, match.sessions[1].settled);
    assert.ok(common > 600, `enough shared history: ${common}`);
    const truth = referee(common + 1);
    const diverged = [];
    for (let tick = 0; tick <= common; tick += 1) {
      const host = seats[0].settled.get(tick);
      const join = seats[1].settled.get(tick);
      if (host !== join || host !== truth.settled.get(tick)) diverged.push(tick);
    }
    assert.deepEqual(diverged.slice(0, 3), [], `${diverged.length} settled ticks differ from each other or the referee`);
    for (const holder of seats) assert.equal(holder.resteppedSettled, 0, "and nothing settled was stepped again");
  } finally {
    match.dispose();
  }
});

test("a racing match survives the link degrading mid-race", () => {
  const seats = [makeSeat(0), makeSeat(1)];
  const match = createMatch({
    hooks: (seat) => seats[seat].hooks,
    link: { seed: 17, latencyMs: 30 },
  });
  try {
    match.advance(6_000);
    // A phone walking away from the router — inside the fourfold change the
    // prediction window absorbs (docs/future.md, 2026-08-22).
    match.reshape({ latencyMs: 110 });
    match.advance(6_000);
    assert.ok(match.drain(), "the reshaped link never settled");
    expectHealthy(match);

    const common = Math.min(
      Math.max(...seats[0].settled.keys()),
      Math.max(...seats[1].settled.keys()),
    );
    const truth = referee(common + 1);
    for (let tick = 0; tick <= common; tick += 1) {
      if (seats[0].settled.get(tick) !== truth.settled.get(tick)) {
        assert.fail(`tick ${tick} differs from the referee after the reshape`);
      }
    }
  } finally {
    match.dispose();
  }
});
