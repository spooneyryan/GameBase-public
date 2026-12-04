// @ccllc/arcade — the shared runtime for the Chris and Ryan browser games.
//
// Layered by dependency: core has no DOM assumptions, platform touches the
// browser, and skin/telemetry/net build on both. Import the sub-path you need
// (`@ccllc/arcade/core`) rather than this barrel when you care about how much
// a game pulls in.

export * from "./core/index.js";
export * from "./platform/index.js";
export * from "./skin/index.js";
export { createTelemetry } from "./telemetry/index.js";
export * from "./net/index.js";
