/**
 * The relay, exercised over a real socket.
 *
 *   npm run test:relay
 *
 * Most of what is asserted here is not written here. `SCENARIOS` comes from
 * `@ccllc/coop-testkit`, and the fake relay in that package runs the same list
 * in its own suite — which is the entire defence against a test double drifting
 * from the thing it doubles. Every consumer used to hand-copy a fake relay out
 * of docs/INTEGRATION.md, so every consumer maintained a second implementation
 * of the pairing protocol with nothing checking it. That is the shape this
 * repository's own rules name as how the previous architecture went wrong.
 *
 * Each scenario is a bug that actually shipped, or a property something else
 * depends on; each carries its own reason, printed when it fails.
 *
 * NOT part of `npm test`, deliberately: it boots the sample host and talks to a
 * port, so it can fail for reasons that have nothing to do with the relay, and
 * a suite that cries wolf gets skipped. It is fast and worth running by hand
 * before touching Relay.cs.
 */

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = process.env.RELAY_TEST_PORT ?? '5188'
const URL = `ws://localhost:${PORT}/ws/mp`

/**
 * How long the host under test holds a dropped seat. Three seconds, where the
 * relay's default is thirty: a scenario that watches a window shut has to wait
 * it out in real time on this side, and nobody runs a suite that sleeps for
 * half a minute. Still several times longer than any scenario takes to come
 * back for a seat, which is one settle and one socket.
 */
const RESUME_WINDOW_MS = 3000

/**
 * Build one workspace, and say what the compiler said if it will not build.
 *
 * A build that fails has to stop the run. Carrying on would run whatever was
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

// BUILT EVERY RUN, not only when `dist` is missing, which is how it was until
// 2026-12-04. The scenarios are the testkit's, compiled: with a `dist` older
// than `src`, a scenario added, changed or renamed in the source was not the
// one that ran, and the count at the bottom looked the same. The client goes
// first because the testkit compiles against its types. A couple of seconds
// each, and the sample host below has always been built this way.
buildWorkspace('packages/coop')
buildWorkspace('packages/coop-testkit')
const testkit = resolve(root, 'packages/coop-testkit/dist/index.js')
const { SCENARIOS, TESTKIT_PROTOCOL_VERSION } = await import(`file://${testkit}`)

let server

/**
 * A web root of two pages, for the static half of the host: a home page, and
 * a page in a folder of its own, the way a game's arena editor or demo index
 * sits beside it. The client is never built for this run, so without a root
 * of its own the host would serve nothing at all.
 */
const webroot = mkdtempSync(join(tmpdir(), 'gamebase-host-'))
writeFileSync(join(webroot, 'index.html'), '<title>home</title>')
mkdirSync(join(webroot, 'editor'))
writeFileSync(join(webroot, 'editor', 'index.html'), '<title>editor</title>')

const reachable = async () => {
  try {
    // A plain GET on the socket endpoint answers 400: it is up and refusing
    // non-WebSocket requests, which is exactly the "ready" signal we want.
    const res = await fetch(`http://localhost:${PORT}/ws/mp`)
    return res.status === 400
  } catch {
    return false
  }
}

before(async () => {
  // REFUSE TO RUN AGAINST SOMETHING ALREADY THERE. A leftover server from a
  // previous run answers the readiness poll instantly and every assertion
  // below then passes against stale code — a green suite that tested nothing,
  // which is the worst outcome available here.
  if (await reachable()) {
    throw new Error(
      `something is already serving ${PORT}. It is probably a server this ` +
        `test leaked earlier; stop it, or set RELAY_TEST_PORT to a free port.`,
    )
  }

  // Build, then run the assembly DIRECTLY rather than through `dotnet run`.
  // `dotnet run` is a launcher that spawns the app as a CHILD, so killing it
  // leaves the app holding the port — which is exactly how the stale-server
  // problem above gets created.
  execFileSync('dotnet', ['build', 'examples/host', '-c', 'Debug'], {
    cwd: root,
    stdio: 'ignore',
  })
  server = spawn(
    'dotnet',
    [
      resolve(root, 'examples/host/bin/Debug/net10.0/CoopSample.dll'),
      '--urls',
      `http://localhost:${PORT}`,
      `--Relay:ResumeWindowMs=${RESUME_WINDOW_MS}`,
      '--webroot',
      webroot,
    ],
    // No `shell`: dotnet is a real executable, and a shell wrapper means
    // kill() below reaps the shell while the server keeps the port.
    { cwd: root, stdio: 'ignore' },
  )

  // Polled rather than slept: a fixed delay is either too short on a cold
  // machine or wasted on a warm one, and the first is a flake.
  for (let i = 0; i < 60; i++) {
    if (await reachable()) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`the sample host never came up on ${PORT}`)
})

after(async () => {
  server?.kill()
  rmSync(webroot, { recursive: true, force: true })
  // Confirm it actually died. A test that leaves a process behind poisons the
  // next run, and on Windows a killed shell wrapper does not always take the
  // process with it.
  for (let i = 0; i < 20; i++) {
    if (!(await reachable())) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`the sample host is still serving ${PORT}; kill it by hand`)
})

const open = () =>
  new Promise((res, rej) => {
    const ws = new WebSocket(URL)
    ws.inbox = []
    ws.addEventListener('message', (e) => ws.inbox.push(JSON.parse(e.data)))
    ws.addEventListener('open', () => res(ws))
    ws.addEventListener('error', rej)
  })

const send = (ws, o) => ws.send(JSON.stringify(o))

/**
 * The real relay, wearing the conformance harness interface.
 *
 * `settle` is a sleep, because there is no simulated clock on this side: the
 * frames are on a real socket to a real process. 400ms is what the previous
 * hand-written version of this suite used and never flaked on. `advanceMs` is
 * a sleep too, of the length asked for: the relay's own timers are what act.
 */
function harness() {
  const opened = []
  return {
    version: TESTKIT_PROTOCOL_VERSION,
    resumeWindowMs: RESUME_WINDOW_MS,
    async connect() {
      const ws = await open()
      opened.push(ws)
      return {
        get inbox() {
          return ws.inbox
        },
        send: (message) => send(ws, message),
        close: () => ws.close(),
      }
    },
    settle: () => new Promise((r) => setTimeout(r, 400)),
    advanceMs: (ms) => new Promise((r) => setTimeout(r, ms)),
    closeAll() {
      for (const ws of opened) {
        try {
          ws.close()
        } catch {
          // Already gone, which is one of the ways a scenario ends.
        }
      }
    },
  }
}

for (const scenario of SCENARIOS) {
  test(`relay: ${scenario.name}`, async () => {
    const h = harness()
    try {
      await scenario.run(h, assert)
    } catch (error) {
      error.message = `${error.message}\n\n  why this scenario exists: ${scenario.because}`
      throw error
    } finally {
      h.closeAll()
    }
  })
}

/**
 * Not a conformance scenario, because it is about THIS implementation rather
 * than about the protocol: the C# relay caps an assembling message at 1 MiB and
 * drops the connection rather than draining the rest of it, because a client
 * sending something that large is broken or hostile and finishing its work for
 * it is not the job. The fake has no such cap and needs none — nothing in a
 * test is trying to exhaust a test's memory.
 */
/**
 * The fallback that serves the home page for any unknown path is an endpoint,
 * and WebApplication routes before anything else unless told otherwise. So
 * until 2026-12-13 it was chosen for /editor/ before UseDefaultFiles could
 * make that /editor/index.html, and every generated game answered every folder
 * address with its home page: Carnage's editor and workshop, Burrow Brawl's
 * demo index, live. The host now routes after the static files.
 */
test('host: a folder address serves the page in that folder, and only unknown paths fall back', async () => {
  const title = async (path) => {
    const res = await fetch(`http://localhost:${PORT}${path}`)
    return `${res.status} ${(await res.text()).match(/<title>([^<]*)/)?.[1] ?? ''}`
  }
  assert.equal(await title('/'), '200 home')
  assert.equal(await title('/editor/'), '200 editor', 'the folder page, not the home page')
  assert.equal(await title('/editor/index.html'), '200 editor')
  assert.equal(await title('/no/such/page'), '200 home', 'an unknown path still falls back')
  const health = await fetch(`http://localhost:${PORT}/health/relay`)
  assert.equal(health.status, 200)
  assert.equal(typeof (await health.json()).openSockets, 'number')
})

test('relay: an oversized message closes the connection', async () => {
  const a = await open()
  send(a, { t: 'host', name: 'x'.repeat(2 * 1024 * 1024), v: TESTKIT_PROTOCOL_VERSION, mp: 'tok' })
  await new Promise((r) => setTimeout(r, 900))
  assert.notEqual(a.readyState, WebSocket.OPEN)
})
