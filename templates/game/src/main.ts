// The session, the lobby and the drawing — everything that is NOT the
// simulation.
//
// Presentation may be sloppy, may read the wall clock, may use `Math.random`,
// and may differ between the two players. That is fine and expected. What it
// must never do is feed back into `step`.

import { createCoop, type CoopSession } from '@ccllc/coop'
import { coopUrl, mintSeed } from '@ccllc/coop/determinism'
import { readKeys } from './input.js'
import {
  VIEW,
  TPS,
  createSim,
  fingerprint,
  isFinished,
  restore,
  snapshot,
  step,
  type Input,
  type State,
} from './sim.js'

// BUMP THIS WHENEVER THE SIMULATION CHANGES.
//
// Two clients pair only if these match exactly, so it must carry everything
// that defines behaviour. Two versions that pair happily and then disagree is a
// worse failure than refusing to pair — and this component's own
// PROTOCOL_VERSION cannot help, because it knows nothing about your physics
// constants and cannot.
const TOKEN = '__GAME_TOKEN__-v1'

const canvas = document.getElementById('screen') as HTMLCanvasElement
const context = canvas.getContext('2d')!
const ui = {
  status: document.getElementById('status')!,
  lobby: document.getElementById('lobby')!,
  list: document.getElementById('lobbies')!,
  host: document.getElementById('host') as HTMLButtonElement,
  join: document.getElementById('join') as HTMLButtonElement,
  code: document.getElementById('code') as HTMLInputElement,
  join_code: document.getElementById('join-code') as HTMLButtonElement,
}

const down = new Set<string>()
addEventListener('keydown', (event) => {
  down.add(event.code)
  if (event.code === 'Space') event.preventDefault()
})
addEventListener('keyup', (event) => down.delete(event.code))
// Held keys must be released when focus leaves, or alt-tabbing mid-move leaves
// the ship gliding into a rock.
addEventListener('blur', () => down.clear())

let sim: State = createSim(0)
let seat = 0

const say = (text: string) => { ui.status.textContent = text }

const coop: CoopSession = createCoop<Input>({
  // NEVER a root-absolute "/ws/mp": from a page at /MyGame/ that resolves
  // outside the application, and nothing reaches the server to be logged.
  url: coopUrl('ws/mp'),
  token: TOKEN,
  tps: TPS,

  hooks: {
    localInput: () => readKeys(down),
    start: (ctx) => {
      seat = ctx.seat
      sim = createSim(ctx.seed, ctx.players)
    },
    step: (inputs) => step(sim, inputs),
    isFinished: () => isFinished(sim),

    // These three are what buy rollback. Without them the game is still
    // correct — it just waits out half the round trip before your own move
    // appears.
    snapshot: (reuse) => snapshot(sim, reuse as State | undefined),
    restore: (snap) => restore(sim, snap as State),
    fingerprint: () => fingerprint(sim),
  },

  on: {
    status: (text) => say(text),
    started: () => { ui.lobby.hidden = true },
    ended: (reason) => {
      ui.lobby.hidden = false
      say(reason === 'peer-gone' ? 'the other player left' : 'not connected')
    },
    // A dropped socket no longer ends the match: the seat is held open while
    // this fires. SHOW IT — a game that silently freezes is indistinguishable
    // from a game that broke.
    interrupted: (interrupted) => say(interrupted ? 'connection lost — reconnecting…' : 'back in the game'),
    desync: (tick, detail, report) => {
      say(`desync at tick ${tick} (${detail}) — this should be impossible`)
      // The flight recorder. Plain JSON, and the best bug report anyone can
      // send you: `replayMatch` in @ccllc/coop/replay turns it back into the
      // tick the two runs actually parted company at.
      console.warn('desync report', report)
    },
    lobbies: (list) => {
      ui.list.innerHTML = ''
      // FILTER ON `joinable`. One relay serves every game built on this, so the
      // list holds other games' lobbies and older builds of yours; without this
      // the player gets buttons of which an unknown number are duds.
      const mine = list.filter((lobby) => lobby.joinable)
      if (!mine.length) { say('nobody is hosting — host it yourself'); return }
      say('pick a game:')
      for (const lobby of mine) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = lobby.name
        button.addEventListener('click', () => coop.join(lobby.id))
        ui.list.append(button)
      }
    },
  },
})

ui.host.addEventListener('click', () => {
  coop.host({ name: 'player', levelName: 'duel', payload: {}, seed: mintSeed() })
})
ui.join.addEventListener('click', () => coop.list())
ui.join_code.addEventListener('click', () => coop.joinByCode(ui.code.value))

function draw(): void {
  const scale = canvas.width / VIEW.width
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.fillStyle = '#0b1020'
  context.fillRect(0, 0, VIEW.width, VIEW.height)

  for (const rock of sim.rocks) {
    context.fillStyle = '#7c8aa5'
    context.beginPath()
    context.arc(rock.x, rock.y, rock.size, 0, Math.PI * 2)
    context.fill()
  }
  sim.ships.forEach((ship, index) => {
    if (!ship.alive) return
    context.fillStyle = index === seat ? '#64e3ff' : '#eaff62'
    context.beginPath()
    context.moveTo(ship.x, ship.y - 10)
    context.lineTo(ship.x + 8, ship.y + 8)
    context.lineTo(ship.x - 8, ship.y + 8)
    context.fill()
  })

  context.fillStyle = '#dbe7ff'
  context.font = '700 12px ui-monospace, monospace'
  context.fillText(`${sim.ships.map((s) => s.score).join('  ')}`, 10, 18)
  if (coop.hostedCode) {
    context.fillText(`code ${coop.hostedCode}`, 10, VIEW.height - 10)
  }
  if (coop.watchers > 0) {
    context.fillText(`${coop.watchers} watching`, VIEW.width - 90, 18)
  }
}

function frame(now: number): void {
  // The session owns the clock now. `pump` steps every tick that has come due,
  // which is not the same as one per frame: a client drawing at 30fps still
  // owes the simulation sixty ticks a second.
  coop.pump(now)
  draw()
  requestAnimationFrame(frame)
}

function fit(): void {
  const dpr = Math.max(1, devicePixelRatio || 1)
  const width = Math.min(VIEW.width * 2, canvas.parentElement!.clientWidth)
  canvas.style.width = `${width}px`
  canvas.style.height = `${(width * VIEW.height) / VIEW.width}px`
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(((width * VIEW.height) / VIEW.width) * dpr)
}

addEventListener('resize', fit)
fit()
say('host a game, or join one')
requestAnimationFrame(frame)
