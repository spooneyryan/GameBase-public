// The harness docs/INTEGRATION.md used to print and tell people to copy.
//
// Every consumer maintained its own second implementation of the pairing
// protocol as a result -- which is precisely the shape this repository's own
// rules name as how the previous architecture went wrong ("a second copy of the
// relay is how a concurrency bug once lived for a week in one copy while every
// test exercised the other"). One copy, one conformance suite, and the real C#
// relay is measured against the same list.
//
// A devDependency, never a dependency: nothing here should reach a game's
// production bundle.

export { Link, type LinkConditions } from "./link.js";
export {
  createFakeRelay,
  TESTKIT_PROTOCOL_VERSION,
  type FakeRelay,
  type FakeClient,
  type FakeRelayOptions,
} from "./relay.js";
export { createFakePeerNetwork, type FakePeerNetwork, type FakePeerOptions } from "./peer.js";
export {
  SCENARIOS,
  type Scenario,
  type ConformanceHarness,
  type ConformanceClient,
  type ConformanceAssert,
} from "./conformance.js";
export {
  createMatch,
  expectHealthy,
  type Match,
  type MatchOptions,
  type MatchEvent,
  type MatchPace,
  type MatchDirectOptions,
} from "./match.js";
