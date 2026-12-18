/**
 * Which messages the relay passes from one player to the other.
 *
 * The relay forwards these without reading them, and drops every other type
 * it does not answer itself. Three things have to agree on this list: the
 * relay (`Relay.cs`), the testkit's fake relay, and `./direct`, which sends
 * exactly these types over a direct link when one is up. It was written
 * twice before this file, once in each relay, and `scripts/check-protocol.mjs`
 * now holds `Relay.cs`'s copy to this one, as it holds the version.
 *
 * Kept in a file of its own, with no imports, so `./direct` and the testkit
 * can read it without pulling in the session.
 */
export const PEER_BOUND = ['in', 'pause', 'resume-play', 'again', 'restart', 'fp'] as const

export type PeerBoundType = (typeof PEER_BOUND)[number]

/**
 * The signalling message for a direct link: offers, answers, ICE candidates
 * and the consent hello. The relay passes it to the partner and to nobody
 * else, never to a watcher, because it carries addresses. It is not in
 * `PEER_BOUND` for that reason: everything in `PEER_BOUND` is copied to the
 * watchers. A relay that predates it drops it, and a session ignores it.
 */
export const SIGNAL = 'sig'
