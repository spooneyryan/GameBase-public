/**
 * AIR HOCKEY — a complete co-op game in one file.
 *
 * Read top to bottom. It is a whole working two-player game, deliberately the
 * smallest one worth playing, and every part of using this component appears
 * here once: a deterministic simulation, a packed input, snapshot and restore,
 * the session wiring, a lobby and a renderer.
 *
 * The file is in five parts:
 *
 *   1. THE SIMULATION — what happens. Deterministic, fixed timestep.
 *   2. SNAPSHOTS      — save and restore, which is what buys rollback.
 *   3. THE SESSION    — the co-op wiring. Shorter than the simulation.
 *   4. INPUT          — reading a hand and packing it for the wire.
 *   5. RENDERING      — what it looks like. Never affects what happens.
 *
 * The one rule that decides where anything goes: does it affect what HAPPENS,
 * or only what it LOOKS LIKE? The first goes in part 1 and must be identical
 * on both machines forever. The second goes in part 5 and may differ freely.
 *
 * Run it with `npm run sample` from the repository root, then open two windows.
 */

import { createCoop, type CoopSession } from '@ccllc/coop'
import { createDirectConnect, type PeerConnectionLike } from '@ccllc/coop/direct'

// ===========================================================================
// 1. THE SIMULATION
// ===========================================================================

export const DT = 1 / 60
const TABLE_W = 1
const TABLE_H = 1.8
const PUCK_R = 0.035
const PADDLE_R = 0.062
const GOAL_W = 0.36
const PADDLE_SPEED = 2.4
const MAX_PUCK_SPEED = 2.6
const FRICTION = 0.9988
const WALL_BOUNCE = 0.94
const HIT_TRANSFER = 0.75
const FACEOFF_TICKS = 48
const WIN_SCORE = 7

interface Body {
  x: number
  y: number
  vx: number
  vy: number
}

export interface State {
  tick: number
  puck: Body
  paddles: Body[]
  scores: number[]
  faceoff: number
  serveTo: number
  over: boolean
  winner: number | null
  /** The RNG lives IN the state, so it is snapshotted and restored with it. */
  rngState: number
  /** One-tick flag for the renderer. Presentation, not simulation. */
  scoredBy: number | null
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

/**
 * mulberry32. Pure integer arithmetic, so every engine agrees to the bit.
 * `Math.random()` here would be a different game on each machine within a
 * second of the first serve.
 */
function rand(s: State): number {
  s.rngState = (s.rngState + 0x6d2b79f5) | 0
  let t = s.rngState
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function createSim(seed: number): State {
  return {
    tick: 0,
    puck: { x: TABLE_W / 2, y: TABLE_H / 2, vx: 0, vy: 0 },
    paddles: [
      { x: TABLE_W / 2, y: TABLE_H * 0.82, vx: 0, vy: 0 },
      { x: TABLE_W / 2, y: TABLE_H * 0.18, vx: 0, vy: 0 },
    ],
    scores: [0, 0],
    faceoff: FACEOFF_TICKS,
    serveTo: 0,
    over: false,
    winner: null,
    rngState: seed | 0,
    scoredBy: null,
  }
}

/** Seat 0 defends the bottom, seat 1 the top. Neither may cross the line. */
export function halfBounds(seat: number): [number, number] {
  return seat === 0
    ? [TABLE_H / 2 + PADDLE_R, TABLE_H - PADDLE_R]
    : [PADDLE_R, TABLE_H / 2 - PADDLE_R]
}

function serve(s: State): void {
  s.puck.x = TABLE_W / 2
  s.puck.y = TABLE_H / 2
  const speed = 0.85
  // The sideways slice comes from the seeded stream, so both machines serve
  // the same puck. This is the only randomness in the game.
  s.puck.vx = (rand(s) - 0.5) * 0.9 * speed
  s.puck.vy = (s.serveTo === 0 ? 1 : -1) * speed
}

function goal(s: State, scorer: number): void {
  s.scores[scorer] = (s.scores[scorer] ?? 0) + 1
  s.scoredBy = scorer
  s.serveTo = scorer === 0 ? 1 : 0
  s.faceoff = FACEOFF_TICKS
  s.puck = { x: TABLE_W / 2, y: TABLE_H / 2, vx: 0, vy: 0 }
  if ((s.scores[scorer] ?? 0) >= WIN_SCORE) {
    s.over = true
    s.winner = scorer
  }
}

/**
 * One tick. Takes no time argument — a tick IS the unit of time — and reads
 * nothing outside its arguments. Both machines run this over the same inputs
 * and must agree to the last bit.
 */
export function step(s: State, targets: number[]): void {
  s.scoredBy = null
  if (s.over) {
    s.tick++
    return
  }

  // Paddles move toward the hand, at a hand's pace rather than instantly.
  for (let i = 0; i < s.paddles.length; i++) {
    const p = s.paddles[i]!
    const t = unpackInput(targets[i] ?? packInput(p.x, p.y))
    const [loY, hiY] = halfBounds(i)
    let dx = clamp(t.x, PADDLE_R, TABLE_W - PADDLE_R) - p.x
    let dy = clamp(t.y, loY, hiY) - p.y
    const d = Math.sqrt(dx * dx + dy * dy)
    const max = PADDLE_SPEED * DT
    if (d > max && d > 0) {
      dx = (dx / d) * max
      dy = (dy / d) * max
    }
    p.x += dx
    p.y += dy
    p.vx = dx / DT
    p.vy = dy / DT
  }

  if (s.faceoff > 0) {
    s.faceoff--
    if (s.faceoff === 0) serve(s)
    s.tick++
    return
  }

  const puck = s.puck
  puck.x += puck.vx * DT
  puck.y += puck.vy * DT

  if (puck.x < PUCK_R) {
    puck.x = PUCK_R
    puck.vx = -puck.vx * WALL_BOUNCE
  } else if (puck.x > TABLE_W - PUCK_R) {
    puck.x = TABLE_W - PUCK_R
    puck.vx = -puck.vx * WALL_BOUNCE
  }

  const inMouth = Math.abs(puck.x - TABLE_W / 2) < GOAL_W / 2
  if (puck.y < PUCK_R) {
    if (inMouth) goal(s, 0)
    else {
      puck.y = PUCK_R
      puck.vy = -puck.vy * WALL_BOUNCE
    }
  } else if (puck.y > TABLE_H - PUCK_R) {
    if (inMouth) goal(s, 1)
    else {
      puck.y = TABLE_H - PUCK_R
      puck.vy = -puck.vy * WALL_BOUNCE
    }
  }

  // Strikes: push out along the contact normal, reflect, then add a share of
  // the hand's own motion — which is what makes a hit feel like a hit.
  if (!s.over) {
    const reach = PUCK_R + PADDLE_R
    for (const p of s.paddles) {
      const dx = puck.x - p.x
      const dy = puck.y - p.y
      const d2 = dx * dx + dy * dy
      if (d2 >= reach * reach) continue
      const d = Math.sqrt(d2)
      const nx = d > 0 ? dx / d : 0
      const ny = d > 0 ? dy / d : 1
      puck.x = p.x + nx * reach
      puck.y = p.y + ny * reach
      const into = puck.vx * nx + puck.vy * ny
      if (into < 0) {
        puck.vx -= 2 * into * nx
        puck.vy -= 2 * into * ny
      }
      puck.vx += p.vx * HIT_TRANSFER
      puck.vy += p.vy * HIT_TRANSFER
    }
  }

  puck.vx *= FRICTION
  puck.vy *= FRICTION
  const sp2 = puck.vx * puck.vx + puck.vy * puck.vy
  if (sp2 > MAX_PUCK_SPEED * MAX_PUCK_SPEED) {
    const sp = Math.sqrt(sp2)
    puck.vx = (puck.vx / sp) * MAX_PUCK_SPEED
    puck.vy = (puck.vy / sp) * MAX_PUCK_SPEED
  }

  s.tick++
}

/**
 * A cheap number that changes when the state changes. Exchanged with the peer
 * for settled ticks, so a divergence announces itself within half a second.
 * Floats are rounded to integers first: this is compared across a JSON trip.
 */
export function fingerprint(s: State): number {
  let h = 0x811c9dc5
  const mix = (n: number): void => {
    h ^= n | 0
    h = Math.imul(h, 0x01000193) >>> 0
  }
  mix(s.tick)
  mix(s.rngState)
  mix(s.faceoff)
  mix(s.over ? 1 : 0)
  mix(Math.round(s.puck.x * 1e6))
  mix(Math.round(s.puck.y * 1e6))
  mix(Math.round(s.puck.vx * 1e6))
  mix(Math.round(s.puck.vy * 1e6))
  for (const p of s.paddles) {
    mix(Math.round(p.x * 1e6))
    mix(Math.round(p.y * 1e6))
  }
  for (const sc of s.scores) mix(sc)
  return h >>> 0
}

// ===========================================================================
// 2. SNAPSHOTS
// ===========================================================================

/**
 * Save and restore the WHOLE state. Anything missed here is a divergence that
 * shows up only under a bad connection, and only sometimes.
 *
 * This is twenty lines because air hockey's state is nine numbers. A game with
 * pooled entities has more work to do — scan to the high-water mark, and
 * deactivate the tail on restore, or a replayed run inherits an enemy nobody
 * spawned. What does not change is that it must be cheap: it runs every tick.
 */
export interface Snap {
  tick: number
  puck: [number, number, number, number]
  paddles: Array<[number, number, number, number]>
  scores: number[]
  faceoff: number
  serveTo: number
  over: boolean
  winner: number | null
  rngState: number
}

export function takeSnapshot(s: State, into?: Snap): Snap {
  // `into` is a buffer the session has finished with. Refilling it rather than
  // allocating is the difference between rollback being free and rollback
  // being a garbage collector problem.
  const snap: Snap = into ?? ({ puck: [0, 0, 0, 0], paddles: [], scores: [] } as unknown as Snap)
  snap.tick = s.tick
  snap.puck[0] = s.puck.x
  snap.puck[1] = s.puck.y
  snap.puck[2] = s.puck.vx
  snap.puck[3] = s.puck.vy
  while (snap.paddles.length < s.paddles.length) snap.paddles.push([0, 0, 0, 0])
  for (let i = 0; i < s.paddles.length; i++) {
    const p = s.paddles[i]!
    const d = snap.paddles[i]!
    d[0] = p.x
    d[1] = p.y
    d[2] = p.vx
    d[3] = p.vy
  }
  snap.scores.length = 0
  for (const sc of s.scores) snap.scores.push(sc)
  snap.faceoff = s.faceoff
  snap.serveTo = s.serveTo
  snap.over = s.over
  snap.winner = s.winner
  snap.rngState = s.rngState
  return snap
}

export function restoreSnapshot(s: State, snap: Snap): void {
  s.tick = snap.tick
  s.puck.x = snap.puck[0]
  s.puck.y = snap.puck[1]
  s.puck.vx = snap.puck[2]
  s.puck.vy = snap.puck[3]
  for (let i = 0; i < s.paddles.length; i++) {
    const p = snap.paddles[i]
    if (!p) continue
    const d = s.paddles[i]!
    d.x = p[0]
    d.y = p[1]
    d.vx = p[2]
    d.vy = p[3]
  }
  for (let i = 0; i < s.scores.length; i++) s.scores[i] = snap.scores[i] ?? 0
  s.faceoff = snap.faceoff
  s.serveTo = snap.serveTo
  s.over = snap.over
  s.winner = snap.winner
  s.rngState = snap.rngState
  // Not restored on purpose: a one-tick renderer flag, recomputed by the very
  // next step and meaningless between them.
  s.scoredBy = null
}

// ===========================================================================
// 4. INPUT  (defined before the session, which uses it)
// ===========================================================================

const QUANT = 4095

/**
 * A target position as ONE INTEGER. Inputs are compared with `===` to decide
 * whether a prediction held, so they must be exactly comparable — an object
 * would be compared by reference and every tick would count as a miss.
 *
 * Twelve bits an axis is finer than a hand can aim and fits in seven
 * characters of JSON.
 */
export function packInput(x: number, y: number): number {
  const qx = Math.round(clamp(x / TABLE_W, 0, 1) * QUANT)
  const qy = Math.round(clamp(y / TABLE_H, 0, 1) * QUANT)
  return qx * (QUANT + 1) + qy
}

export function unpackInput(v: number): { x: number; y: number } {
  const qx = Math.floor(v / (QUANT + 1))
  return { x: (qx / QUANT) * TABLE_W, y: ((v - qx * (QUANT + 1)) / QUANT) * TABLE_H }
}

// ===========================================================================
// 3. THE SESSION
// ===========================================================================
//
// Everything above is the game. This is the whole of the netcode integration.

let sim: State = createSim(1)
let seat = 0
let hand = { x: TABLE_W / 2, y: TABLE_H * 0.82 }
let coop: CoopSession

const base = new URL('.', document.baseURI)
const wsUrl = `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}${base.pathname}ws/mp`

// A DIRECT LINK, when the page is opened with ?direct=on (docs/COOP-DIRECT.md).
// Off by default, as in the package: it shows each player's IP address to the
// other, and to the STUN server named here. `fail` gathers no candidates at
// all, so the attempt must fall back to the relay. The peer connection is put
// on `window.directPeer`, so `directPeer.close()` in the console kills the
// direct path mid-match, which the match should not notice.
const directMode = new URLSearchParams(location.search).get('direct') ?? 'off'
const direct =
  directMode === 'on' || directMode === 'fail'
    ? createDirectConnect({
        iceServers: directMode === 'fail' ? [] : [{ urls: 'stun:stun.cloudflare.com:3478' }],
        peerConnection: (config) => {
          const pc = new RTCPeerConnection({
            ...config,
            iceTransportPolicy: directMode === 'fail' ? 'relay' : 'all',
          })
          ;(window as unknown as { directPeer: RTCPeerConnection }).directPeer = pc
          return pc as unknown as PeerConnectionLike
        },
        report: (name, data) => console.info('[direct]', name, data),
      })
    : null

coop = createCoop<number>({
  url: wsUrl,
  ...(direct ? { connect: direct } : {}),

  // Two clients pair only if these match EXACTLY. Bump it whenever the
  // simulation changes, or a cached page will pair with a new build and the
  // two will quietly play different games.
  token: 'air-hockey-sample-1',

  tps: 1 / DT,

  hooks: {
    // The four required hooks.
    localInput: () => packInput(hand.x, hand.y),
    isFinished: () => sim.over,
    step: (targets) => step(sim, targets),
    start: (ctx) => {
      seat = ctx.seat
      sim = createSim(ctx.seed)
      hand = { x: TABLE_W / 2, y: seat === 0 ? TABLE_H * 0.82 : TABLE_H * 0.18 }
      ui.panel.classList.add('hidden')
      ui.again.classList.add('hidden')
    },

    // The three that buy rollback. Without them this is delay-based lockstep:
    // correct, but at 150ms the world runs at 30% of real time.
    snapshot: (reuse) => takeSnapshot(sim, reuse as Snap | undefined),
    restore: (snap) => restoreSnapshot(sim, snap as Snap),
    fingerprint: () => fingerprint(sim),

    // Optional, and the reason the other paddle glides instead of lurching.
    // The default guess is "they stopped", which for a hand swinging at a
    // puck is wrong in exactly the moments that matter.
    predictInput: (recent, ahead) => {
      const n = recent.length
      if (n < 3) return recent[n - 1] ?? packInput(TABLE_W / 2, TABLE_H / 2)
      const a = unpackInput(recent[n - 3]!)
      const c = unpackInput(recent[n - 1]!)
      const k = Math.min(ahead, 6) / 2
      return packInput(c.x + (c.x - a.x) * k, c.y + (c.y - a.y) * k)
    },
  },

  on: {
    status: (text) => say(text, false),
    lobbies: (games) => {
      ui.list.innerHTML = ''
      // One relay serves every game built on this component, so the list
      // arrives holding other games' lobbies and older builds of this one.
      // `joinable` is the session comparing each lobby's pairing token against
      // ours; without filtering on it the player gets a row of buttons of
      // which an unknown number are duds.
      const mine = games.filter((g) => g.joinable)
      if (!mine.length) {
        return say(
          games.length
            ? `nobody is hosting this build (${games.length} other game${games.length > 1 ? 's' : ''} on the relay) — host it yourself`
            : 'nobody is hosting — host it yourself',
        )
      }
      say('pick a game:', false)
      for (const g of mine) {
        const b = document.createElement('button')
        b.type = 'button'
        b.textContent = g.name
        b.addEventListener('click', () => coop.join(g.id))
        ui.list.append(b)
      }
    },
    ended: (reason) => say(reason === 'peer-gone' ? 'the other player left' : 'not connected'),
    // Supposed to be impossible. Say it plainly rather than let two people
    // play different games in silence.
    desync: (tick, detail) => say(`desync at tick ${tick} (${detail}) — restart`, false),
  },
})

// ===========================================================================
// 5. RENDERING, INPUT READING, LOBBY
// ===========================================================================
//
// None of this affects what happens. It may use the wall clock, it may be
// sloppy, and it may differ between the two machines.

const ui = {
  canvas: document.getElementById('table') as HTMLCanvasElement,
  panel: document.getElementById('panel') as HTMLDivElement,
  text: document.getElementById('panel-text') as HTMLParagraphElement,
  list: document.getElementById('lobbies') as HTMLDivElement,
  host: document.getElementById('host') as HTMLButtonElement,
  join: document.getElementById('join') as HTMLButtonElement,
  again: document.getElementById('again') as HTMLButtonElement,
  stats: document.getElementById('stats') as HTMLDivElement,
}
const ctx = ui.canvas.getContext('2d')!

function say(text: string, buttons = true): void {
  ui.panel.classList.remove('hidden')
  ui.text.textContent = text
  ui.host.classList.toggle('hidden', !buttons)
  ui.join.classList.toggle('hidden', !buttons)
}

ui.host.addEventListener('click', () =>
  coop.host({
    name: `player ${Math.floor(performance.now()) % 1000}`,
    levelName: 'air hockey',
    payload: {},
    // Minting a seed outside the simulation is fine — it is sent to both
    // machines, which is what makes the run reproducible.
    seed: (performance.now() * 1000) | 0,
  }),
)
ui.join.addEventListener('click', () => coop.list())
ui.again.addEventListener('click', () => coop.rematch())

function aimAt(clientX: number, clientY: number): void {
  const r = ui.canvas.getBoundingClientRect()
  const x = ((clientX - r.left) / r.width) * TABLE_W
  const fy = (clientY - r.top) / r.height
  const y = (seat === 0 ? fy : 1 - fy) * TABLE_H
  const [lo, hi] = halfBounds(seat)
  hand = { x, y: clamp(y, lo, hi) }
}
ui.canvas.addEventListener('pointermove', (e) => aimAt(e.clientX, e.clientY))
ui.canvas.addEventListener('pointerdown', (e) => {
  ui.canvas.setPointerCapture(e.pointerId)
  aimAt(e.clientX, e.clientY)
})
ui.canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false })

function fit(): void {
  const scale = Math.min(
    (window.innerWidth - 32) / TABLE_W,
    (window.innerHeight - 120) / TABLE_H,
  )
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  ui.canvas.style.width = `${TABLE_W * scale}px`
  ui.canvas.style.height = `${TABLE_H * scale}px`
  ui.canvas.width = Math.round(TABLE_W * scale * dpr)
  ui.canvas.height = Math.round(TABLE_H * scale * dpr)
}
window.addEventListener('resize', fit)
fit()

function disc(x: number, y: number, r: number, fill: string, glow = 0): void {
  const W = ui.canvas.width
  const H = ui.canvas.height
  const py = (seat === 0 ? y / TABLE_H : 1 - y / TABLE_H) * H
  ctx.shadowBlur = glow
  ctx.shadowColor = fill
  ctx.beginPath()
  ctx.arc((x / TABLE_W) * W, py, (r / TABLE_W) * W, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.shadowBlur = 0
}

function draw(): void {
  const W = ui.canvas.width
  const H = ui.canvas.height
  const unit = W / TABLE_W
  ctx.fillStyle = '#0d1420'
  ctx.fillRect(0, 0, W, H)

  ctx.strokeStyle = '#1e2c42'
  ctx.lineWidth = Math.max(1, unit * 0.006)
  ctx.beginPath()
  ctx.moveTo(0, H / 2)
  ctx.lineTo(W, H / 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(W / 2, H / 2, unit * 0.16, 0, Math.PI * 2)
  ctx.stroke()

  const mouth = (GOAL_W / TABLE_W) * W
  for (const atTop of [true, false]) {
    ctx.strokeStyle = atTop === (seat === 0) ? '#c0392b' : '#2980b9'
    ctx.lineWidth = Math.max(2, unit * 0.02)
    ctx.beginPath()
    ctx.moveTo((W - mouth) / 2, atTop ? 0 : H)
    ctx.lineTo((W + mouth) / 2, atTop ? 0 : H)
    ctx.stroke()
  }

  if (!coop.running) return

  for (let i = 0; i < sim.paddles.length; i++) {
    const p = sim.paddles[i]!
    disc(p.x, p.y, PADDLE_R, i === seat ? '#3fa9f5' : '#e0674a', i === seat ? 18 : 8)
    disc(p.x, p.y, PADDLE_R * 0.45, '#0d1420')
  }
  disc(sim.puck.x, sim.puck.y, PUCK_R, sim.scoredBy !== null ? '#f1c40f' : '#ecf0f1', 12)

  ctx.font = `${Math.round(unit * 0.14)}px ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.fillStyle = '#7f8c9b'
  ctx.fillText(String(sim.scores[seat === 0 ? 1 : 0] ?? 0), W * 0.12, H * 0.28)
  ctx.fillText(String(sim.scores[seat] ?? 0), W * 0.12, H * 0.78)

  if (sim.over) {
    ctx.fillStyle = sim.winner === seat ? '#2ecc71' : '#e74c3c'
    ctx.font = `${Math.round(unit * 0.12)}px ui-monospace, monospace`
    ctx.fillText(sim.winner === seat ? 'YOU WIN' : 'YOU LOSE', W / 2, H / 2)
    ui.again.classList.remove('hidden')
  }
}

/**
 * The frame loop. When a session is running it owns the clock — `pump` steps
 * every tick that has come due, re-simulates after a correction, and keeps
 * running from a background heartbeat this loop never sees.
 */
let lastStats = 0
function frame(now: number): void {
  if (coop.running) coop.pump(now)
  draw()
  if (now - lastStats > 250) {
    lastStats = now
    const s = coop.stats
    ui.stats.textContent = coop.running
      ? `ping ${Math.round(s.rtt)}ms · +${s.ahead}t ahead · ${s.rollbacks} rewinds · ` +
        `${s.checked} checks · tick ${(s.stepMs * 1000).toFixed(0)}µs` +
        (direct ? ` · ${direct.state.path}${direct.state.reason ? ` (${direct.state.reason})` : ''}` : '')
      : `first to ${WIN_SCORE}`
  }
  requestAnimationFrame(frame)
}

say('air hockey — first to 7')
requestAnimationFrame(frame)
