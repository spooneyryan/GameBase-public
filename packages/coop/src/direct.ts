/**
 * Co-op frames over a direct link between the two browsers.
 *
 * `createDirectConnect` returns a function `CoopOptions.connect` accepts. The
 * session is unchanged: it talks to one socket, as it always has. Behind that
 * socket are two paths. One is the relay socket, which carries the lobby, the
 * pairing, the seat hold and everything else exactly as before. The other is
 * a WebRTC data channel the two players negotiate through the relay once they
 * are paired. The design, and the seven decisions it rests on, are in
 * docs/COOP-DIRECT.md. In short:
 *
 * - **Race (D1).** Every frame meant for the partner goes on both paths, and
 *   the first copy to arrive wins. Each frame carries the sending transport's
 *   id `k` and a sequence number `q`, and the receiver delivers each `(k, q)`
 *   once and in order, so the session still sees one reliable, ordered
 *   stream. If the channel dies, the relay's copies are already on their way,
 *   so there is no failover moment to get wrong. Watchers see everything.
 * - **Consent before signalling (D2).** Each side says `hello` with whether
 *   its player allows a direct link. Nothing that reveals an address, no
 *   peer connection and no candidate, exists until both said yes.
 * - **No default STUN server and no TURN (D3, D4).** The game names its ICE
 *   servers. When no direct path forms, the match plays on the relay, which
 *   is where every match played before this existed.
 * - **The relay socket is the lifeline (D7).** Losing it ends the transport
 *   and the session reclaims its seat as it always has; losing the channel
 *   changes nothing the session can see.
 *
 * Use one `createDirectConnect` per session. It remembers the seat across a
 * reconnect, because a resumed socket is told it is back but not which seat
 * it holds, and seat 0 is always the one that offers.
 *
 * There are no timers. The deadlines (five seconds for the partner's hello,
 * ten for a channel to open, three before retrying a lost one) are checked
 * whenever a frame goes out or comes in, which during play is every tick. A
 * timer in a library is a thing a test cannot drive, and the testkit runs on
 * a manual clock.
 *
 * The WebRTC calls are made with `.then`, never `await`. A real
 * `RTCPeerConnection` returns promises and this works the same; the testkit's
 * fake returns values that call back at once, so a whole negotiation happens
 * inside the simulated link's own delivery, on its clock.
 */

import { PEER_BOUND, SIGNAL } from './protocol.js'
import type { CoopSocket } from './coop.js'

/** A telemetry instance or a plain function, as every GameBase module takes it. */
export type DirectReportSink =
  | ((name: string, data?: unknown) => unknown)
  | { event(name: string, data?: unknown): unknown }

/** Anything with `then`: a promise, or the testkit's fake that answers at once. */
export interface Thenable<T> {
  then(ok: (value: T) => unknown, bad?: (error: unknown) => unknown): unknown
}

/** The subset of `RTCDataChannel` the transport uses. */
export interface DataChannelLike {
  readonly readyState: string
  send(data: string): void
  close(): void
  onopen: ((ev: unknown) => unknown) | null
  onclose: ((ev: unknown) => unknown) | null
  onmessage: ((ev: { data: unknown }) => unknown) | null
}

export interface DescriptionLike {
  type: string
  sdp?: string
}

/** The subset of `RTCPeerConnection` the transport uses. */
export interface PeerConnectionLike {
  createDataChannel(label: string, init: { negotiated: boolean; id: number }): DataChannelLike
  createOffer(): Thenable<DescriptionLike>
  createAnswer(): Thenable<DescriptionLike>
  setLocalDescription(description: DescriptionLike): Thenable<unknown>
  setRemoteDescription(description: DescriptionLike): Thenable<unknown>
  addIceCandidate(candidate: unknown): Thenable<unknown>
  onicecandidate: ((ev: { candidate: unknown }) => unknown) | null
  onconnectionstatechange: ((ev: unknown) => unknown) | null
  readonly connectionState: string
  close(): void
}

export interface DirectIceServer {
  urls: string | string[]
  username?: string
  credential?: string
}

export interface DirectOptions {
  /**
   * STUN servers, and TURN if a game wants one. There is no default (D3): a
   * library that contacted a third party on import would make that choice for
   * every game. The docs suggest `stun:stun.cloudflare.com:3478`.
   */
  iceServers: DirectIceServer[]
  /**
   * Asked at every start and every resume. False sends `hello` with
   * `ok: false`, which carries nothing else, and the match stays on the
   * relay. Default: always yes.
   */
  consent?: () => boolean
  /** The relay socket. Default: the browser's WebSocket. The testkit passes its fake. */
  open?: (url: string) => CoopSocket
  /** The peer connection. Default: `new RTCPeerConnection`. The testkit passes its fake. */
  peerConnection?: (config: { iceServers: DirectIceServer[] }) => PeerConnectionLike
  /** Where the deadlines read the time. Default: `performance.now`. */
  now?: () => number
  /** `direct-up`, `direct-failed`, `direct-lost`, `direct-declined`, `direct-no-answer`, `direct-error`. */
  report?: DirectReportSink
}

export type DirectReason = 'off' | 'peer-off' | 'no-answer' | 'connecting' | 'failed' | 'lost'

export interface DirectState {
  readonly path: 'relay' | 'direct'
  /** Why the path is `relay`, when it is; null while it is `direct`. */
  readonly reason: DirectReason | null
  /**
   * Partner frames handed to the session, by the path whose copy arrived
   * first, over this transport's life. Under race both paths carry every
   * frame; this says which one the player was actually playing on.
   */
  readonly delivered: { readonly relay: number; readonly direct: number }
}

export type DirectConnect = ((url: string) => CoopSocket) & { readonly state: DirectState }

/** How long to wait for the partner's hello before deciding it has no direct link. */
const HELLO_WAIT_MS = 5_000
/** How long a negotiation may take before it counts as failed. */
const OPEN_WAIT_MS = 10_000
/** How long after a channel is lost before seat 0 tries once more. */
const RETRY_AFTER_MS = 3_000
/** Negotiations per round: the first, and one retry after a lost channel. */
const MAX_ATTEMPTS = 2

const PEER = new Set<string>(PEER_BOUND)

const randomId = (): string => Math.random().toString(36).slice(2, 10)

type Wire = Record<string, unknown> & { t?: unknown }

const parse = (raw: string): Wire | null => {
  try {
    const value = JSON.parse(raw) as unknown
    return value && typeof value === 'object' ? (value as Wire) : null
  } catch {
    return null
  }
}

export function createDirectConnect(options: DirectOptions): DirectConnect {
  const now = options.now ?? (() => performance.now())
  const consent = options.consent ?? (() => true)
  const openRelay = options.open ?? ((url: string) => new WebSocket(url) as unknown as CoopSocket)
  const makePeer =
    options.peerConnection ??
    ((config: { iceServers: DirectIceServer[] }) =>
      new RTCPeerConnection(config as RTCConfiguration) as unknown as PeerConnectionLike)
  const report = (name: string, data?: unknown): void => {
    const sink = options.report
    if (!sink) return
    try {
      if (typeof sink === 'function') sink(name, data)
      else sink.event(name, data)
    } catch {
      // A telemetry sink that throws must not take the match down with it.
    }
  }

  /** The seat, from `start`. Kept across a reconnect: see the file comment. */
  let seat = -1
  let state: { path: 'relay' | 'direct'; reason: DirectReason | null } = { path: 'relay', reason: 'connecting' }
  const delivered = { relay: 0, direct: 0 }

  const connect = (url: string): CoopSocket => {
    /** This transport's id: the `k` on every frame it sends. */
    const k = randomId()
    let sent = 0
    /** Per sending transport: the next sequence number due, and any held ahead of it. */
    const streams = new Map<string, { next: number; held: Map<number, Wire> }>()
    const listeners: Array<(ev: unknown) => void> = []
    let closed = false

    let peerOk: boolean | null = null
    let mineOk = false
    let phase: 'idle' | 'hello' | 'connecting' | 'direct' | 'done' = 'idle'
    let helloAt = 0
    let connectingSince = 0
    let retryAt: number | null = null
    let attempts = 0
    let wasDirect = false

    let link: string | null = null
    let pc: PeerConnectionLike | null = null
    let channel: DataChannelLike | null = null
    let remoteSet = false
    let pendingIce: unknown[] = []

    const set = (path: 'relay' | 'direct', reason: DirectReason | null): void => {
      state = { path, reason }
    }

    const relay = openRelay(url)

    const deliver = (raw: string): void => {
      for (const listener of listeners) listener({ data: raw })
    }
    const deliverFrame = (msg: Wire): void => {
      const { k: _k, q: _q, ...rest } = msg
      deliver(JSON.stringify(rest))
    }

    const sendSig = (body: Record<string, unknown>): void => {
      if (closed) return
      relay.send(JSON.stringify({ t: SIGNAL, ...body }))
    }

    const channelOpen = (): boolean => channel !== null && phase === 'direct' && channel.readyState === 'open'

    /** Close the peer connection and the channel, quietly. */
    const teardownPeer = (): void => {
      const c = channel
      const p = pc
      channel = null
      pc = null
      link = null
      remoteSet = false
      pendingIce = []
      if (c) {
        c.onopen = null
        c.onclose = null
        c.onmessage = null
        try { c.close() } catch { /* already gone */ }
      }
      if (p) {
        p.onicecandidate = null
        p.onconnectionstatechange = null
        try { p.close() } catch { /* already gone */ }
      }
    }

    /** Give up on the direct path for this round. Play stays on the relay. */
    const giveUp = (reason: DirectReason, event: string): void => {
      teardownPeer()
      phase = 'done'
      retryAt = null
      set('relay', reason)
      report(event, { seat })
      if (seat === 0) sendSig({ kind: 'bye' })
    }

    const fail = (): void => {
      if (phase !== 'connecting') return
      if (wasDirect) giveUp('lost', 'direct-failed')
      else giveUp('failed', 'direct-failed')
    }

    /** The channel went while play was direct: back to the relay, and maybe try again. */
    const lost = (): void => {
      if (closed) return
      teardownPeer()
      set('relay', 'lost')
      report('direct-lost', { seat })
      if (attempts < MAX_ATTEMPTS) {
        phase = 'connecting'
        connectingSince = now()
        if (seat === 0) retryAt = now() + RETRY_AFTER_MS
      } else {
        phase = 'done'
        if (seat === 0) sendSig({ kind: 'bye' })
      }
    }

    const check = (): void => {
      if (closed) return
      const t = now()
      if (phase === 'hello' && peerOk === null && t - helloAt > HELLO_WAIT_MS) {
        phase = 'done'
        set('relay', 'no-answer')
        report('direct-no-answer', { seat })
        return
      }
      if (retryAt !== null && t >= retryAt) {
        retryAt = null
        offer()
        return
      }
      if (phase === 'connecting' && retryAt === null && t - connectingSince > OPEN_WAIT_MS + (pc ? 0 : RETRY_AFTER_MS)) {
        fail()
      }
    }

    const onChannelMessage = (raw: string): void => {
      check()
      const msg = parse(raw)
      if (!msg) return
      if (msg.t === 'ping') {
        // Answered here, so the round trip is the partner's and the partner's
        // session never sees it.
        if (channel && channel.readyState === 'open') channel.send(JSON.stringify({ t: 'pong', at: msg.at }))
        return
      }
      if (msg.t === 'pong') {
        deliver(raw)
        return
      }
      if (typeof msg.t === 'string' && PEER.has(msg.t)) receive(msg, 'direct')
    }

    /** Make a peer connection and its pre-negotiated channel. */
    const makePeerConnection = (id: string): PeerConnectionLike => {
      teardownPeer()
      link = id
      const p = makePeer({ iceServers: options.iceServers })
      pc = p
      const c = p.createDataChannel('coop', { negotiated: true, id: 0 })
      channel = c
      const ours = link
      p.onicecandidate = (ev) => {
        if (pc !== p || !ev.candidate) return
        const cand = ev.candidate as { toJSON?: () => unknown }
        sendSig({ kind: 'ice', link: ours, cand: typeof cand.toJSON === 'function' ? cand.toJSON() : cand })
      }
      p.onconnectionstatechange = () => {
        if (pc !== p) return
        if (p.connectionState === 'failed') {
          if (phase === 'direct') lost()
          else fail()
        }
      }
      c.onopen = () => {
        if (channel !== c || closed) return
        phase = 'direct'
        wasDirect = true
        retryAt = null
        set('direct', null)
        report('direct-up', { seat, attempts })
      }
      c.onclose = () => {
        if (channel !== c) return
        if (phase === 'direct') lost()
        else fail()
      }
      c.onmessage = (ev) => onChannelMessage(String(ev.data))
      return p
    }

    const guard = (p: PeerConnectionLike) => (error: unknown): void => {
      if (pc !== p) return
      report('direct-error', { seat, error: String(error) })
      fail()
    }

    const flushIce = (p: PeerConnectionLike): void => {
      const queued = pendingIce
      pendingIce = []
      for (const cand of queued) p.addIceCandidate(cand).then(() => undefined, () => undefined)
    }

    /** Seat 0 opens a negotiation. */
    function offer(): void {
      if (closed || seat !== 0 || !mineOk || peerOk !== true) return
      attempts += 1
      phase = 'connecting'
      connectingSince = now()
      const ours = randomId()
      let p: PeerConnectionLike
      try {
        p = makePeerConnection(ours)
      } catch (error) {
        report('direct-error', { seat, error: String(error) })
        giveUp('failed', 'direct-failed')
        return
      }
      const bad = guard(p)
      p.createOffer().then((description) => {
        if (pc !== p) return
        p.setLocalDescription(description).then(() => {
          if (pc !== p) return
          sendSig({ kind: 'offer', link: ours, sdp: { type: description.type, sdp: description.sdp } })
        }, bad)
      }, bad)
    }

    /** Seat 1 answers one. */
    const answer = (theirs: string, sdp: DescriptionLike): void => {
      // THE PRIVACY RULE: a partner offering when this player said no gets
      // nothing. No peer connection, so no candidate, so no address.
      if (!mineOk || phase === 'done' || phase === 'idle') return
      phase = 'connecting'
      connectingSince = now()
      retryAt = null
      let p: PeerConnectionLike
      try {
        p = makePeerConnection(theirs)
      } catch (error) {
        report('direct-error', { seat, error: String(error) })
        giveUp('failed', 'direct-failed')
        return
      }
      const bad = guard(p)
      p.setRemoteDescription(sdp).then(() => {
        if (pc !== p) return
        remoteSet = true
        flushIce(p)
        p.createAnswer().then((description) => {
          if (pc !== p) return
          p.setLocalDescription(description).then(() => {
            if (pc !== p) return
            sendSig({ kind: 'answer', link: theirs, sdp: { type: description.type, sdp: description.sdp } })
          }, bad)
        }, bad)
      }, bad)
    }

    const onSignal = (msg: Wire): void => {
      try {
        const kind = msg.kind
        if (kind === 'hello') {
          peerOk = msg.ok === true
          if (phase === 'idle') return
          if (!peerOk) {
            if (mineOk) {
              phase = 'done'
              set('relay', 'peer-off')
              report('direct-declined', { seat, by: 'peer' })
            }
            return
          }
          if (phase === 'hello' && mineOk && seat === 0) offer()
          else if (phase === 'hello' && mineOk) {
            phase = 'connecting'
            connectingSince = now()
          }
          return
        }
        if (kind === 'offer' && seat === 1 && typeof msg.link === 'string') {
          const sdp = msg.sdp as DescriptionLike | undefined
          if (sdp && typeof sdp.type === 'string') answer(msg.link, sdp)
          return
        }
        if (kind === 'answer' && seat === 0 && msg.link === link && pc) {
          const sdp = msg.sdp as DescriptionLike | undefined
          if (!sdp || typeof sdp.type !== 'string') return
          const p = pc
          p.setRemoteDescription(sdp).then(() => {
            if (pc !== p) return
            remoteSet = true
            flushIce(p)
          }, guard(p))
          return
        }
        if (kind === 'ice' && msg.link === link && pc) {
          if (remoteSet) pc.addIceCandidate(msg.cand).then(() => undefined, () => undefined)
          else pendingIce.push(msg.cand)
          return
        }
        if (kind === 'bye') {
          teardownPeer()
          phase = 'done'
          retryAt = null
          set('relay', wasDirect ? 'lost' : 'failed')
        }
      } catch (error) {
        // A malformed signal from the partner falls back to the relay; it
        // never reaches the session.
        report('direct-error', { seat, error: String(error) })
        teardownPeer()
        phase = 'done'
        set('relay', 'failed')
      }
    }

    /** Start a round: on `start`, on our own `resumed`, and on the partner's `peer-resumed`. */
    const begin = (): void => {
      teardownPeer()
      // peerOk is NOT reset here. It is cleared when the partner drops, so a
      // hello it sent before this round began on our side is kept, and one
      // from a round before the drop never is.
      attempts = 0
      wasDirect = false
      retryAt = null
      let ok = false
      try {
        ok = consent()
      } catch {
        ok = false
      }
      mineOk = ok
      helloAt = now()
      sendSig({ kind: 'hello', ok })
      if (!ok) {
        phase = 'done'
        set('relay', 'off')
        report('direct-declined', { seat, by: 'self' })
        return
      }
      phase = 'hello'
      set('relay', 'connecting')
      if (peerOk === false) {
        phase = 'done'
        set('relay', 'peer-off')
        report('direct-declined', { seat, by: 'peer' })
      } else if (peerOk === true) {
        if (seat === 0) offer()
        else {
          phase = 'connecting'
          connectingSince = now()
        }
      }
    }

    /** A partner-bound frame from either path: each `(k, q)` once, in order. */
    function receive(msg: Wire, via: 'relay' | 'direct'): void {
      const from = msg.k
      const q = msg.q
      if (typeof from !== 'string' || typeof q !== 'number' || !Number.isInteger(q)) {
        // From a client without this transport: delivered as it always was.
        delivered[via] += 1
        deliverFrame(msg)
        return
      }
      let stream = streams.get(from)
      if (!stream) {
        // next = -1: this sender's starting point is not known yet.
        stream = { next: -1, held: new Map() }
        streams.set(from, stream)
      }
      if (stream.next < 0) {
        // A sender seen for the first time is adopted at the number its first
        // RELAY frame carries, never a channel frame's. The relay is ordered
        // and carries every frame, so its first is the lowest still owed. A
        // channel frame can arrive first, and its predecessors can have been
        // lost on the channel: adopting it would make their relay copies
        // look like duplicates, and the hole would be a desync. (The testkit
        // found exactly that, with 10% loss on the direct route.)
        if (via === 'direct') {
          stream.held.set(q, msg)
          return
        }
        stream.next = q
        for (const early of [...stream.held.keys()]) if (early < q) stream.held.delete(early)
      }
      if (q < stream.next) return
      if (q > stream.next) {
        stream.held.set(q, msg)
        return
      }
      delivered[via] += 1
      deliverFrame(msg)
      stream.next += 1
      for (let held = stream.held.get(stream.next); held; held = stream.held.get(stream.next)) {
        stream.held.delete(stream.next)
        delivered[via] += 1
        deliverFrame(held)
        stream.next += 1
      }
    }

    relay.addEventListener('message', (ev) => {
      const raw = String((ev as { data: unknown }).data)
      check()
      const msg = parse(raw)
      if (!msg) {
        deliver(raw)
        return
      }
      const t = msg.t
      if (t === SIGNAL) {
        onSignal(msg)
        return
      }
      if (typeof t === 'string' && PEER.has(t)) {
        receive(msg, 'relay')
        return
      }
      if (t === 'start') {
        seat = Number(msg.you) === 1 ? 1 : 0
        deliver(raw)
        begin()
        return
      }
      if (t === 'resumed') {
        deliver(raw)
        if (seat >= 0) begin()
        return
      }
      if (t === 'peer-resumed') {
        deliver(raw)
        begin()
        return
      }
      if (t === 'peer-dropped' || t === 'peer-gone') {
        // The partner's channel is gone with its socket, and anything it sent
        // only on the channel is lost with it. Its session re-serves from
        // where we were when it comes back, so what is held here is dropped,
        // never delivered across the hole.
        for (const stream of streams.values()) stream.held.clear()
        teardownPeer()
        peerOk = null
        phase = 'idle'
        retryAt = null
        set('relay', 'connecting')
      }
      deliver(raw)
    })

    return {
      send(data: string) {
        if (closed) return
        check()
        const msg = parse(data)
        if (!msg) {
          relay.send(data)
          return
        }
        const t = msg.t
        if (typeof t === 'string' && PEER.has(t)) {
          const framed = JSON.stringify({ ...msg, k, q: sent })
          sent += 1
          relay.send(framed)
          if (channelOpen()) {
            try { channel!.send(framed) } catch { /* the relay copy is on its way */ }
          }
          return
        }
        if (t === 'ping' && channelOpen()) {
          // The round trip that sizes the prediction window should be the
          // partner's, and while the channel is up that is this one.
          try {
            channel!.send(JSON.stringify({ t: 'ping', at: msg.at }))
            return
          } catch {
            // fall through to the relay
          }
        }
        relay.send(data)
      },
      close() {
        if (closed) return
        closed = true
        teardownPeer()
        relay.close()
      },
      addEventListener(type, cb) {
        if (type === 'message') {
          listeners.push(cb)
          return
        }
        if (type === 'close') {
          relay.addEventListener('close', (ev) => {
            closed = true
            teardownPeer()
            if (phase === 'direct') set('relay', 'lost')
            cb(ev)
          })
          return
        }
        relay.addEventListener(type, cb)
      },
    }
  }

  return Object.defineProperty(connect, 'state', {
    get: (): DirectState => ({ ...state, delivered: { ...delivered } }),
    enumerable: true,
  }) as DirectConnect
}
