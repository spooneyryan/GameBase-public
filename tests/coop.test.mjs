/**
 * Two real clients, one real relay, one deterministic simulation.
 *
 *   npm run test:coop
 *
 * The relay had tests; the client half had none, and nothing anywhere proved
 * the two actually play a game together. Everything below drives the COMPILED
 * client from dist — the same file the package ships — over a real socket to
 * the sample host, so it exercises the wire format end to end rather than a
 * fake in front of it.
 *
 * What it is really asserting: that both sides step the same simulation over
 * the same inputs and arrive at the same state. `desync` firing is the
 * component's own alarm for that being untrue, so a run that reaches a few
 * hundred ticks with no desync and matching state is the property the whole
 * design exists to provide.
 *
 * Not part of `npm test`, for the same reason as the relay tests: it boots a
 * server and binds a port.
 */

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = process.env.COOP_TEST_PORT ?? '5189'
const URL = `ws://localhost:${PORT}/ws/mp`

let server
let createCoop

const reachable = async () => {
  try {
    return (await fetch(`http://localhost:${PORT}/ws/mp`)).status === 400
  } catch {
    return false
  }
}

/**
 * Build one workspace, and say what the compiler said if it will not build.
 *
 * A build that fails has to stop the run. Carrying on would test whatever was
 * built last, which is the fault this replaced.
 */
const buildWorkspace = (workspace) => {
  try {
    execFileSync('npm', ['run', 'build', '--workspace', workspace], {
      cwd: root,
      stdio: 'pipe',
      shell: process.platform === 'win32',
    })
  } catch (error) {
    const said = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim()
    throw new Error(`${workspace} did not build, so there is nothing current to test:\n${said}`)
  }
}

before(async () => {
  if (await reachable()) {
    throw new Error(`something is already serving ${PORT}; stop it or set COOP_TEST_PORT`)
  }

  // BUILT EVERY RUN, not only when `dist` is missing, which is how it was
  // until 2026-12-04. This suite drives the compiled client, so with a `dist`
  // older than `src` it passed or failed for a client that was not the one in
  // front of it: a fix taken out of the source, or a type error put in, left
  // all six green until somebody remembered to build. It costs a couple of
  // seconds, and the sample host below has always been built this way.
  buildWorkspace('packages/coop')
  const dist = resolve(root, 'packages/coop/dist/coop.js')
  ;({ createCoop } = await import(`file://${dist}`))

  execFileSync('dotnet', ['build', 'examples/host', '-c', 'Debug'], { cwd: root, stdio: 'ignore' })
  server = spawn(
    'dotnet',
    [resolve(root, 'examples/host/bin/Debug/net10.0/CoopSample.dll'), '--urls', `http://localhost:${PORT}`],
    { cwd: root, stdio: 'ignore' },
  )
  for (let i = 0; i < 60; i++) {
    if (await reachable()) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`the sample host never came up on ${PORT}`)
})

after(async () => {
  server?.kill()
  for (let i = 0; i < 20; i++) {
    if (!(await reachable())) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`the sample host is still serving ${PORT}; kill it by hand`)
})

/**
 * A simulation small enough to reason about and strictly deterministic:
 * integers, no clock, no randomness. Both seats fold their input into one
 * running value, so any divergence in what was stepped shows up immediately
 * in the fingerprint.
 */
const makeGame = (seat) => {
  const state = { x: 0, ticks: 0 }
  /**
   * What the simulation held at the END of each tick, keyed by tick number.
   *
   * This is what makes the two runs comparable at all. Each session is at
   * whatever tick its own pump reached, so comparing `state.x` between them
   * measures which one pumped last and nothing else. A rollback re-runs ticks
   * that were already played, so a tick's entry is overwritten by its
   * correction — leaving, once the link has drained, the settled value.
   */
  const settled = new Map()
  return {
    state,
    settled,
    hooks: {
      // A repeating pattern rather than a constant: a constant input is
      // predicted correctly every time, so rollback would never be exercised
      // and the test would pass without touching the interesting path.
      localInput: (t) => ((t + seat) % 4) + 1,
      start: () => {
        state.x = 0
        state.ticks = 0
        settled.clear()
      },
      step: (inputs) => {
        state.x = (state.x * 31 + inputs[0] * 7 + inputs[1] * 13) | 0
        state.ticks++
        settled.set(state.ticks - 1, state.x)
      },
      isFinished: () => false,
      snapshot: (reuse) => {
        const s = reuse ?? { x: 0, ticks: 0 }
        s.x = state.x
        s.ticks = state.ticks
        return s
      },
      restore: (s) => {
        state.x = s.x
        state.ticks = s.ticks
      },
      fingerprint: () => state.x,
    },
  }
}

/**
 * One-way delay added to each session's outgoing frames, in milliseconds.
 *
 * Without this the whole suite is a lie of omission. Two clients on one
 * machine talking to a relay on that same machine exchange inputs faster than
 * a tick elapses, so nothing is ever predicted, `reconcile` never corrects
 * anything, and the rewind path — the entire reason this component is not
 * plain lockstep — is never executed. A green run then says only that the
 * easy case works.
 *
 * 60ms each way is a real link and stays well inside the prediction window,
 * which auto-sizes between 8 and 24 ticks.
 */
const LAG_MS = 60

/**
 * Pump both sessions without advancing the clock until the outstanding inputs
 * land, and report whether they actually settled.
 *
 * A rollback client's newest ticks are PROVISIONAL by design: they were
 * stepped against a predicted peer input that has not arrived yet, and they
 * are supposed to differ between the two machines until it does. Comparing
 * mid-flight is the documented way to make correct netcode look broken
 * (docs/INTEGRATION.md, "drain the link before comparing").
 *
 * Freezing `now` is what makes this a drain rather than more play: `pump`
 * adds `now - last` to its accumulator, so a repeated call with the same
 * argument steps nothing new, while still running `reconcile` — which is
 * where a late peer input rewinds and re-simulates. So the tick each side has
 * reached stops moving and the tick each side has CONFIRMED climbs to meet it.
 */
const drain = async (sessions, now) => {
  for (let i = 0; i < 200; i++) {
    for (const s of sessions) s.pump(now)
    if (sessions.every((s) => s.stats.ahead === 0)) return true
    await new Promise((r) => setTimeout(r, 10))
  }
  return false
}

test('two clients play the same game and agree on it', async () => {
  const desyncs = []
  const games = [makeGame(0), makeGame(1)]
  const started = [false, false]

  const mk = (i, extra = {}) =>
    createCoop({
      url: URL,
      token: 'coop-test-v1',
      hooks: games[i].hooks,
      on: {
        started: () => (started[i] = true),
        desync: (tick, detail) => desyncs.push({ who: i, tick, detail }),
        ...extra,
      },
    })

  let lobbyId = null
  const host = mk(0)
  const join = mk(1, { lobbies: (ls) => (lobbyId = ls[0]?.id ?? null) })

  host.host({ name: 'host', levelName: 'test', payload: { level: 1 }, seed: 12345 })
  await new Promise((r) => setTimeout(r, 800))

  join.list()
  await new Promise((r) => setTimeout(r, 800))
  assert.ok(lobbyId, 'the joiner should see the hosted lobby')

  join.join(lobbyId)
  await new Promise((r) => setTimeout(r, 800))
  assert.deepEqual(started, [true, true], 'both sides should have started')

  // Put a link between them. See LAG_MS: on one machine there is no link, and
  // a session that never predicts never rewinds.
  host.lagMs = LAG_MS
  join.lagMs = LAG_MS

  // Drive both simulations for a couple of seconds of game time. The sleep
  // matches the step so game time tracks real time — LAG_MS is a wall-clock
  // delay, and a loop that advances `now` faster than it sleeps would silently
  // double the lag in ticks.
  const t0 = Date.now()
  let now = t0
  for (let i = 0; i < 200; i++) {
    now = t0 + i * 16
    host.pump(now)
    join.pump(now)
    await new Promise((r) => setTimeout(r, 16))
  }

  const drained = await drain([host, join], now)

  assert.deepEqual(desyncs, [], 'no desync should ever fire')
  assert.ok(games[0].state.ticks > 60, `host should have stepped; got ${games[0].state.ticks}`)
  assert.ok(games[1].state.ticks > 60, `joiner should have stepped; got ${games[1].state.ticks}`)

  // ARM THE ALARM BEFORE TRUSTING IT. `desyncs` being empty proves nothing
  // about a session that never predicted anything and never compared a
  // fingerprint — it is the "a test passes that should not" entry in
  // docs/TROUBLESHOOTING.md, and for a long time this suite was exactly it.
  assert.ok(
    host.stats.rollbacks > 0 && join.stats.rollbacks > 0,
    `both should have rewound and re-simulated; got ${host.stats.rollbacks} and ${join.stats.rollbacks}`,
  )
  assert.ok(
    host.stats.checked > 0 && join.stats.checked > 0,
    `both should have compared fingerprints; got ${host.stats.checked} and ${join.stats.checked}`,
  )

  // THE ACTUAL PROPERTY, which until now this comment described and the
  // assertion under it did not: the old check was `ahead >= 0` on a getter
  // already floored at zero, so it could not fail for any behaviour of any
  // implementation.
  //
  // Two runs of the same deterministic simulation over the same inputs must
  // hold the same state at the same tick. Compare every tick both reached,
  // once the link has drained and nothing is provisional any more.
  assert.ok(drained, 'both sessions should settle once the link is drained')
  const common = Math.min(
    Math.max(...games[0].settled.keys()),
    Math.max(...games[1].settled.keys()),
  )
  assert.ok(common > 60, `should share a long settled history; got ${common} ticks`)
  const diverged = []
  for (let t = 0; t <= common; t++) {
    if (games[0].settled.get(t) !== games[1].settled.get(t)) {
      diverged.push({ tick: t, host: games[0].settled.get(t), join: games[1].settled.get(t) })
    }
  }
  assert.deepEqual(
    diverged.slice(0, 5),
    [],
    `the two runs must agree at every settled tick; ${diverged.length} of ${common + 1} differ`,
  )

  host.leave()
  join.leave()
  host.dispose()
  join.dispose()
})

test("the lobby list holds only this game's lobbies", async () => {
  // One relay is meant to serve every game. It used to answer `list` with every
  // lobby on the box, so a player browsing one game saw another game's rooms as
  // buttons and found out by clicking. Protocol 2 scopes the list at the relay,
  // and the client still reports `joinable` on top of that -- belt and braces,
  // and it is also what a client on an older relay has to go on.
  const mine = makeGame(0)
  const other = makeGame(0)
  const seeker = makeGame(1)

  const host = createCoop({ url: URL, token: 'lobby-test-mine', hooks: mine.hooks })
  const stranger = createCoop({ url: URL, token: 'lobby-test-other', hooks: other.hooks })

  let listed = []
  const join = createCoop({
    url: URL,
    token: 'lobby-test-mine',
    hooks: seeker.hooks,
    on: { lobbies: (ls) => (listed = ls), status: () => {} },
  })

  host.host({ name: 'mine', levelName: 'ours', payload: {}, seed: 1 })
  stranger.host({ name: 'other', levelName: 'theirs', payload: {}, seed: 2 })
  await new Promise((r) => setTimeout(r, 900))

  assert.ok(host.hostedLobbyId, 'a host should hold the id of the lobby it opened')
  assert.notEqual(host.hostedLobbyId, stranger.hostedLobbyId, 'and it should be its own')

  join.list()
  await new Promise((r) => setTimeout(r, 900))

  const ours = listed.find((l) => l.id === host.hostedLobbyId)
  const theirs = listed.find((l) => l.id === stranger.hostedLobbyId)
  assert.ok(ours, 'our own lobby should be listed')
  assert.equal(ours.joinable, true)
  assert.equal(theirs, undefined, "another game's lobby must not be listed at all")

  host.dispose()
  stranger.dispose()
  join.dispose()
})

test('a private lobby joins by code and never appears in a list', async () => {
  const a = makeGame(0)
  const b = makeGame(1)
  const started = [false, false]
  let listed = []

  const host = createCoop({
    url: URL,
    token: 'code-test',
    hooks: a.hooks,
    on: { started: () => (started[0] = true), status: () => {} },
  })
  const join = createCoop({
    url: URL,
    token: 'code-test',
    hooks: b.hooks,
    on: {
      started: () => (started[1] = true),
      lobbies: (ls) => (listed = ls),
      status: () => {},
    },
  })

  host.host({ name: 'h', levelName: 't', payload: {}, seed: 77, private: true })
  await new Promise((r) => setTimeout(r, 900))
  assert.ok(host.hostedCode, 'a private lobby should come back with a code')
  assert.match(host.hostedCode, /^[BCDFGHJKLMNPQRSTVWXYZ23456789]{4}$/, 'no vowels, no O/0 or I/1')

  join.list()
  await new Promise((r) => setTimeout(r, 900))
  assert.equal(
    listed.some((l) => l.id === host.hostedLobbyId),
    false,
    'a private lobby must never be listed',
  )

  // Lower-cased on purpose: a code is read aloud by one person and typed by
  // another, and case is not information anybody transmitted.
  join.joinByCode(host.hostedCode.toLowerCase())
  await new Promise((r) => setTimeout(r, 900))
  assert.deepEqual(started, [true, true], 'the code should pair them')

  host.leave()
  join.leave()
  host.dispose()
  join.dispose()
})

test('a host can cancel its lobby and keep the socket', async () => {
  const a = makeGame(0)
  const b = makeGame(1)
  const host = createCoop({ url: URL, token: 'cancel-test', hooks: a.hooks, on: { status: () => {} } })

  host.host({ name: 'h', levelName: 't', payload: {}, seed: 5 })
  await new Promise((r) => setTimeout(r, 800))
  const id = host.hostedLobbyId
  assert.ok(id)

  host.cancel()
  await new Promise((r) => setTimeout(r, 800))

  let started = false
  const join = createCoop({
    url: URL,
    token: 'cancel-test',
    hooks: b.hooks,
    on: { started: () => (started = true), status: () => {} },
  })
  join.join(id)
  await new Promise((r) => setTimeout(r, 800))
  assert.equal(started, false, 'a cancelled lobby must not be joinable')

  host.dispose()
  join.dispose()
})

test('a host who joins somebody else no longer names a lobby', async () => {
  // The path a lobby list left on screen beside a Host button takes: list,
  // host, then click a row. `join` goes out on whatever socket the session
  // holds, which by then is the hosting one, and the relay takes that socket's
  // own lobby down as it pairs it. The session went on naming the lobby all
  // the same -- an id for something that was no longer there, and to a game
  // that hands its lobby id to people who want to watch, a match that was not
  // this one.
  const a = makeGame(0)
  const b = makeGame(1)
  const started = [-1, -1]
  let listed = []

  const theirs = createCoop({
    url: URL,
    token: 'host-joins-test',
    hooks: a.hooks,
    on: { started: (s) => (started[0] = s.seat), status: () => {} },
  })
  const mine = createCoop({
    url: URL,
    token: 'host-joins-test',
    hooks: b.hooks,
    on: {
      started: (s) => (started[1] = s.seat),
      lobbies: (ls) => (listed = ls),
      status: () => {},
    },
  })

  // Disposed whatever happens. A session keeps a heartbeat, and the first
  // time this test failed, as it was written to, the two it left running
  // held the whole run open after the last test had reported.
  try {
    theirs.host({ name: 'theirs', levelName: 't', payload: {}, seed: 9 })
    await new Promise((r) => setTimeout(r, 800))
    mine.list()
    await new Promise((r) => setTimeout(r, 800))
    const row = listed.find((l) => l.id === theirs.hostedLobbyId)
    assert.ok(row, 'their lobby should be on the list')

    // Private, so that there is a code to lose as well as an id.
    mine.host({ name: 'mine', levelName: 't', payload: {}, seed: 10, private: true })
    await new Promise((r) => setTimeout(r, 800))
    assert.ok(mine.hostedLobbyId, 'a host should hold the id of the lobby it opened')
    assert.ok(mine.hostedCode, 'and its code')

    mine.join(row.id)
    await new Promise((r) => setTimeout(r, 800))
    assert.deepEqual(started, [0, 1], 'the row still on screen should pair them, the one who clicked as the joiner')
    assert.equal(mine.hostedLobbyId, null, 'a session that joined somebody else has no lobby left to name')
    assert.equal(mine.hostedCode, null, 'and no code to read out')
    assert.equal(
      theirs.hostedLobbyId,
      row.id,
      'the host keeps its id: the lobby became the match, and the id is how a watcher finds it',
    )
  } finally {
    theirs.dispose()
    mine.dispose()
  }
})

test('a mismatched pairing token refuses to pair', async () => {
  // Joined BY ID rather than through the list, deliberately. Protocol 2 scopes
  // the list, so a client on the wrong token now sees nothing to click -- which
  // is the better outcome and also means the list can no longer be used to
  // reach the relay's own token check. This goes at it directly.
  const a = makeGame(0)
  const b = makeGame(1)

  const host = createCoop({ url: URL, token: 'token-A', hooks: a.hooks, on: { status: () => {} } })
  const join = createCoop({ url: URL, token: 'token-B', hooks: b.hooks, on: { status: () => {} } })

  host.host({ name: 'h', levelName: 't', payload: {}, seed: 1 })
  await new Promise((r) => setTimeout(r, 800))
  const id = host.hostedLobbyId
  assert.ok(id, 'the host should have a lobby')

  // The joiner has to have an open socket before it can send a join.
  join.list()
  await new Promise((r) => setTimeout(r, 800))
  join.join(id)
  await new Promise((r) => setTimeout(r, 800))

  assert.equal(join.running, false, 'a different token must not start a game')

  host.dispose()
  join.dispose()
})
