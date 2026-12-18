/**
 * A fake `RTCPeerConnection`, for testing `@ccllc/coop/direct` on the
 * simulated link.
 *
 * Node has no WebRTC (`typeof RTCPeerConnection` is `undefined`), so no test in
 * `npm test` can open a real data channel. This proves the transport's logic
 * (who offers, consent, the trickle, framing, de-duplication, falling back,
 * renegotiating) and cannot prove the stack: real ICE, real SCTP, real NATs.
 * docs/COOP-DIRECT.md §4.2 and §4.3 are for those.
 *
 * Two fakes find each other through their session descriptions, which carry
 * nothing but the fake's id. The channel opens once both sides have each
 * other's description and a candidate, after one trip of the route's latency,
 * and frames on it travel the route: same clock, same queue as the relay
 * link, so the race between the two paths is a real race.
 *
 * Every method that returns a promise in a browser returns a value here that
 * calls back at once, inside the call. That is why the transport uses `.then`
 * and never `await`: a negotiation then finishes inside the link's own
 * delivery, with no microtask queue for a synchronous test to wait on.
 */

import type { DataChannelLike, DescriptionLike, PeerConnectionLike, Thenable } from '@ccllc/coop/direct'
import type { Link } from './link.js'

export interface FakePeerOptions {
  /**
   * `ok` connects. `fail` never connects, and reports `failed` three seconds
   * after both sides are ready, as a browser does when no candidate pair
   * works. `slow` connects after `slowMs`.
   */
  ice?: 'ok' | 'fail' | 'slow'
  /** For `ice: 'slow'`. Default 12 seconds, past the transport's ten. */
  slowMs?: number
}

export interface FakePeerNetwork {
  /** Pass as `createDirectConnect({ peerConnection })`. */
  peerConnection(config: unknown): PeerConnectionLike
  /** Peer connections made so far. Zero means no address was ever gathered. */
  readonly created: number
  /** Channels that opened so far, counting each pair once. */
  readonly opened: number
  /** The open channels die at once, both ends, as a path that stops carrying anything. */
  drop(): void
  /** Change how later connections behave. */
  set(options: FakePeerOptions): void
}

const now = <T>(value: T): Thenable<T> => ({
  then(ok) {
    ok(value)
    return undefined
  },
})

export function createFakePeerNetwork(link: Link, route = 'direct', initial: FakePeerOptions = {}): FakePeerNetwork {
  let options: FakePeerOptions = { ...initial }
  let sequence = 0
  let opened = 0
  const all = new Map<number, FakePeer>()

  class FakeChannel implements DataChannelLike {
    readyState = 'connecting'
    onopen: ((ev: unknown) => unknown) | null = null
    onclose: ((ev: unknown) => unknown) | null = null
    onmessage: ((ev: { data: unknown }) => unknown) | null = null
    partner: FakeChannel | null = null
    constructor(readonly id: number) {}

    open(): void {
      if (this.readyState !== 'connecting') return
      this.readyState = 'open'
      this.onopen?.({})
    }

    send(data: string): void {
      if (this.readyState !== 'open') throw new Error('InvalidStateError: the channel is not open')
      const to = this.partner
      if (!to) return
      link.sendOn(route, this.id, data, (raw) => {
        if (to.readyState === 'open') to.onmessage?.({ data: raw })
      })
    }

    /** Closed here, and at the far end one route trip later. */
    close(): void {
      if (this.readyState === 'closed') return
      this.readyState = 'closed'
      const to = this.partner
      if (to && to.readyState !== 'closed') {
        link.sendOn(route, this.id, '', () => to.die())
      }
    }

    die(): void {
      if (this.readyState === 'closed') return
      this.readyState = 'closed'
      this.onclose?.({})
    }
  }

  class FakePeer implements PeerConnectionLike {
    onicecandidate: ((ev: { candidate: unknown }) => unknown) | null = null
    onconnectionstatechange: ((ev: unknown) => unknown) | null = null
    connectionState = 'new'
    readonly id = sequence++
    channel: FakeChannel | null = null
    local: DescriptionLike | null = null
    remote: DescriptionLike | null = null
    heardCandidate = false
    partner: FakePeer | null = null
    started = false

    createDataChannel(): DataChannelLike {
      this.channel = new FakeChannel(this.id)
      return this.channel
    }

    createOffer(): Thenable<DescriptionLike> {
      return now({ type: 'offer', sdp: `fake:${this.id}` })
    }

    createAnswer(): Thenable<DescriptionLike> {
      return now({ type: 'answer', sdp: `fake:${this.id}` })
    }

    setLocalDescription(description: DescriptionLike): Thenable<unknown> {
      this.local = description
      return {
        then: (ok) => {
          ok(undefined)
          // Gathering starts once the local description is set, and the
          // candidate is announced after the call that set it has returned:
          // after the offer or answer has been sent.
          if (this.connectionState !== 'closed') {
            this.onicecandidate?.({ candidate: { candidate: `candidate:fake ${this.id}`, sdpMid: '0' } })
            this.onicecandidate?.({ candidate: null })
          }
          return undefined
        },
      }
    }

    setRemoteDescription(description: DescriptionLike): Thenable<unknown> {
      this.remote = description
      const id = Number(String(description.sdp ?? '').replace('fake:', ''))
      this.partner = all.get(id) ?? null
      return now(undefined)
    }

    addIceCandidate(candidate: unknown): Thenable<unknown> {
      if (candidate) this.heardCandidate = true
      this.tryConnect()
      return now(undefined)
    }

    ready(): boolean {
      return this.local !== null && this.remote !== null && this.heardCandidate && this.connectionState !== 'closed'
    }

    tryConnect(): void {
      const other = this.partner
      if (!other || other.partner !== this || !this.ready() || !other.ready()) return
      if (this.started || other.started) return
      this.started = true
      other.started = true
      const ice = options.ice ?? 'ok'
      if (ice === 'fail') {
        link.after(3_000, () => {
          for (const side of [this, other]) {
            if (side.connectionState === 'closed') continue
            side.connectionState = 'failed'
            side.onconnectionstatechange?.({})
          }
        })
        return
      }
      const open = (): void => {
        const a = this.channel
        const b = other.channel
        if (!a || !b || this.connectionState === 'closed' || other.connectionState === 'closed') return
        a.partner = b
        b.partner = a
        this.connectionState = 'connected'
        other.connectionState = 'connected'
        opened += 1
        a.open()
        b.open()
      }
      if (ice === 'slow') link.after(options.slowMs ?? 12_000, open)
      else link.sendOn(route, this.id, '', open)
    }

    close(): void {
      if (this.connectionState === 'closed') return
      this.connectionState = 'closed'
      this.channel?.close()
      all.delete(this.id)
    }

    constructor() {
      all.set(this.id, this)
    }
  }

  return {
    peerConnection: () => new FakePeer(),
    get created() {
      return sequence
    },
    get opened() {
      return opened
    },
    drop() {
      for (const peer of all.values()) {
        if (peer.channel?.readyState === 'open') {
          peer.connectionState = 'failed'
          peer.channel.die()
        }
      }
    },
    set(next) {
      options = { ...options, ...next }
    },
  }
}
