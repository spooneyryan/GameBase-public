/**
 * Watching a match, which an inputs-only architecture gets nearly for free.
 *
 * A spectator is a third socket that receives both input streams and sends
 * none, and the simulation it runs is the same one the players run. No other
 * netcode architecture gets this cheaply: where the server owns the world,
 * spectating means a second serialisation of that world and a second thing to
 * keep correct. Here it is the game you already have, stepped over frames the
 * relay was forwarding anyway.
 *
 * DELIBERATELY NOT `createCoop` WITH A FLAG. A player's session predicts,
 * rewinds and re-simulates because their own input latency is the thing being
 * bought; a watcher's is not, so a watcher can simply run behind and never
 * predict anything. That makes this plain lockstep — wait until both seats'
 * input for a tick is in hand, then step — which is a few dozen lines, has no
 * rollback path to be wrong, and above all does not put a second mode through
 * the code that players depend on.
 *
 * What it costs: a watcher sees the game a latency or so late. That is the
 * right trade for somebody who is not playing.
 */

import { PROTOCOL_VERSION, type CoopSocket } from './coop.js'

export interface SpectatorHooks<TInput> {
  /** Build a fresh run. The same hook a player's session gets. */
  start(ctx: { payload: unknown; seed: number; players: number }): void
  /** Advance exactly one tick. `inputs[0]` is the host's, `[1]` the joiner's. */
  step(inputs: TInput[]): void
  isFinished?(): boolean
}

export interface SpectatorEvents {
  status?(text: string, kind: 'info' | 'error' | 'mismatch'): void
  started?(ctx: { payload: unknown; seed: number }): void
  /**
   * The match ended, the players left, there was nothing to watch, or the
   * match was already too far along to join.
   *
   * `'too-late'` is the one worth handling separately, and it is a real limit
   * rather than a bug. A watcher builds the game by stepping it from tick zero,
   * so it needs every input from tick zero — and the relay forwards frames, it
   * does not keep them. Attaching to a match already minutes old means the
   * early inputs simply do not exist anywhere any more.
   *
   * Without this the watcher would sit at tick zero forever, which looks
   * exactly like a frozen game. Offer to watch the next match instead.
   */
  ended?(reason: 'over' | 'no-match' | 'no-connection' | 'left' | 'too-late'): void
}

export interface SpectatorOptions<TInput> {
  url: string
  /** The same pairing token the players are using. A watcher on the wrong build watches a divergence. */
  token: string
  /** The match to watch — a lobby id, from whatever listed it. */
  matchId: string
  hooks: SpectatorHooks<TInput>
  on?: SpectatorEvents
  tps?: number
  connect?: (url: string) => CoopSocket
}

export interface Spectator {
  readonly running: boolean
  /** Ticks behind the newest input either player has sent. */
  readonly behind: number
  /** Drive it. Call every frame, exactly like a player's `pump`. */
  pump(now: number): void
  leave(): void
  dispose(): void
}

export function createSpectator<TInput>(opts: SpectatorOptions<TInput>): Spectator {
  const tps = opts.tps ?? 60
  const dt = 1 / tps

  let ws: CoopSocket | null = null
  let everOpen = false
  let running = false
  let tick = 0
  let acc = 0
  let last = 0
  let generation = 0
  let deliberate = false

  /** Each seat's inputs, by tick. Both come off the wire; neither is ours. */
  const seats: Array<Map<number, TInput>> = [new Map(), new Map()]
  /** The newest tick either seat has sent, for `behind`. */
  let newest = 0

  const status = (text: string, kind: 'info' | 'error' | 'mismatch' = 'info') =>
    opts.on?.status?.(text, kind)

  const say = (msg: unknown): void => {
    try {
      ws?.send(JSON.stringify(msg))
    } catch {
      // The socket died between the check and the send. Its own close handler
      // is where that gets dealt with.
    }
  }

  function onMessage(raw: string): void {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    switch (msg.t) {
      case 'mismatch':
        status('this build cannot watch that match — refresh to update', 'mismatch')
        end('no-match')
        break
      case 'gone':
        status('that match has finished')
        end('no-match')
        break
      case 'start': {
        const payload = msg.level
        const seed = Number(msg.seed) | 0
        tick = 0
        acc = 0
        newest = 0
        seats[0]!.clear()
        seats[1]!.clear()
        running = true
        opts.hooks.start({ payload, seed, players: 2 })
        opts.on?.started?.({ payload, seed })
        status('watching')
        break
      }
      case 'restart': {
        // The players asked for another game. Rebuild on the new seed rather
        // than carrying a half-finished one forward.
        generation += 1
        tick = 0
        acc = 0
        newest = 0
        seats[0]!.clear()
        seats[1]!.clear()
        const seed = Number(msg.seed) | 0
        opts.hooks.start({ payload: null, seed, players: 2 })
        break
      }
      case 'in': {
        if (!running) return
        // `seat` is added by the relay on the watcher's copy only. A player
        // knows which frames are theirs because they sent them; a watcher has
        // no other way to tell, and putting the two streams into the wrong
        // seats is a deterministic replay of a different game.
        const seat = (Number(msg.seat) | 0) === 1 ? 1 : 0
        const first = Number(msg.tick) | 0
        const aims = msg.aims as TInput[]
        if (!Array.isArray(aims)) return
        for (let i = 0; i < aims.length; i++) {
          seats[seat]!.set(first + i, aims[i] as TInput)
          if (first + i > newest) newest = first + i
        }
        break
      }
      case 'peer-gone':
        status('the match ended')
        end('over')
        break
      default:
        // pause, resume-play, fp, watchers: nothing a watcher has to do. `fp`
        // in particular is the players' own alarm, and a watcher comparing
        // against it would be reporting on somebody else's game.
        break
    }
  }

  /**
   * How far ahead the players may be before catching up is hopeless.
   *
   * A watcher steps from tick zero and needs every input from tick zero. The
   * relay forwards frames and keeps none, so the only source for the early
   * ones is a player’s own resync buffer — ten seconds of them. Past that the
   * inputs do not exist anywhere, and waiting is waiting for nothing.
   */
  const CATCH_UP_LIMIT = 600

  function end(reason: 'over' | 'no-match' | 'no-connection' | 'left' | 'too-late'): void {
    const was = running
    running = false
    // CLEARED BEFORE CLOSING, not after. A fake socket — and a real one on some
    // paths — runs its close handler synchronously inside `close()`, and that
    // handler ends the session too. With `ws` still set it does not recognise
    // the socket as already abandoned, so it fires a second `ended` with a
    // reason of its own: a watcher that had just been told "too-late" was told
    // "over" first, in that order, which is a confusing way to learn why you
    // are not watching anything.
    const sock = ws
    ws = null
    try {
      sock?.close()
    } catch {
      // Already gone, which is one of the ways we get here.
    }
    seats[0]!.clear()
    seats[1]!.clear()
    if (was || reason !== 'left') opts.on?.ended?.(reason)
  }

  /**
   * Plain lockstep: a tick advances only once BOTH seats' input for it is in
   * hand. No prediction, so nothing to correct and nothing to rewind — a
   * watcher simply runs a little behind, which is the right trade for somebody
   * who is not playing.
   */
  function pump(now: number): void {
    if (!running) return
    acc += Math.max(0, Math.min(1.2, (now - last) / 1000))
    last = now

    // Capped so a tab returning from the background catches up in bursts
    // rather than in one enormous frame.
    let budget = 240
    while (acc >= dt && budget-- > 0) {
      if (opts.hooks.isFinished?.()) {
        acc -= dt
        continue
      }
      const a = seats[0]!.get(tick)
      const b = seats[1]!.get(tick)
      if (a === undefined || b === undefined) {
        // JOINED TOO LATE, rather than merely waiting. Frames are arriving for
        // ticks far past the one we are stuck on, which means the players are
        // fine and the inputs we need are simply gone. Say so: without this,
        // a watcher that attached to a match already in progress sat at tick
        // zero forever, which looks exactly like a frozen game.
        if (newest - tick > CATCH_UP_LIMIT) {
          status('that match was already too far along to watch')
          end('too-late')
          return
        }
        // Waiting on the wire. The time spent waiting is not owed to the
        // simulation: banking it would make the watcher sprint through
        // hundreds of ticks the moment input arrives, which is still the right
        // game and a horrible thing to watch.
        acc = Math.min(acc, dt * 30)
        return
      }
      opts.hooks.step([a, b])
      // Retired behind the play head. Nothing rewinds here, so there is no
      // reason to keep a tick once it has been stepped.
      seats[0]!.delete(tick - 2)
      seats[1]!.delete(tick - 2)
      tick += 1
      acc -= dt
    }
  }

  const open = opts.connect ?? ((u: string) => new WebSocket(u) as unknown as CoopSocket)
  const sock = open(opts.url)
  ws = sock
  sock.addEventListener('open', () => {
    everOpen = true
    say({ t: 'spectate', id: opts.matchId, mp: opts.token, v: PROTOCOL_VERSION })
    status('looking for that match…')
  })
  sock.addEventListener('message', (e) => onMessage(String((e as { data: unknown }).data)))
  sock.addEventListener('close', () => {
    if (ws !== sock) return
    if (!everOpen) {
      ws = null
      running = false
      status(`could not reach the co-op server at ${opts.url}`, 'error')
      opts.on?.ended?.('no-connection')
      return
    }
    // No resume for a watcher. A player's seat is held because their state is
    // irreplaceable; a watcher can simply start watching again, and pretending
    // otherwise would be machinery with nothing behind it.
    end(deliberate ? 'left' : 'over')
  })

  return {
    get running() {
      return running
    },
    get behind() {
      return Math.max(0, newest - tick)
    },
    pump,
    leave() {
      deliberate = true
      end('left')
    },
    dispose() {
      deliberate = true
      end('left')
    },
  }
}
