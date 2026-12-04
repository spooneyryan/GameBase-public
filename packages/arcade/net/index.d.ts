export type TransportState = "idle" | "connecting" | "open" | "closed";

export interface Transport {
  readonly state: TransportState;
  connect(): Promise<void>;
  /** False when the message was queued because the socket is not open yet. */
  send(message: unknown): boolean;
  close(): void;
  onMessage(listener: (message: any) => void): () => void;
  onStateChange(listener: (state: TransportState) => void): () => void;
}

export function createWebSocketTransport(options: {
  url: string;
  protocols?: string | string[];
  reconnect?: boolean;
  maxRetries?: number;
  WebSocketImpl?: typeof WebSocket;
  setTimeoutImpl?: (callback: () => void, delay: number) => unknown;
}): Transport & { readonly retries: number };

/** Two transports wired to each other. For tests and local two-player. */
export function createLoopbackPair(): [Transport, Transport];

import type { Stick } from "../core/index.js";

export declare const INPUT_LOG_VERSION: 2;

export interface InputLog {
  format: "arcade-input-log";
  /** 1 for a stickless recording, which stays byte-identical to what 1 wrote. */
  version: number;
  id: string;
  seed: number;
  actions: string[];
  /** Analogue channels, in wire order. Absent or empty on a version 1 log. */
  sticks?: string[];
  /**
   * `[step, state]` — one entry per change, not per step. `state` is the
   * action bits, then `|` and two integers per stick when there are any:
   * `"0101|2047,0"`.
   */
  frames: [number, string][];
  steps: number;
  meta: Record<string, unknown>;
}

export interface InputRecorder {
  readonly step: number;
  readonly frames: number;
  capture(input: {
    isDown(name: string): boolean;
    /** Only consulted for the channels named in `sticks`. */
    stick?(name: string): Stick;
  }): void;
  reset(): void;
  /** Drop everything after `target` and resume there; for a host that rewound. */
  rewindTo(target: number): number;
  toJSON(): InputLog;
}

export function createInputRecorder(options: {
  actions: string[];
  /** Append-only, exactly like `actions`: the order is part of the format. */
  sticks?: string[];
  seed?: number;
  meta?: Record<string, unknown>;
}): InputRecorder;

export interface InputPlayer {
  readonly step: number;
  readonly finished: boolean;
  readonly seed: number;
  advance(): void;
  isDown(name: string): boolean;
  pressed(name: string): boolean;
  released(name: string): boolean;
  axis(negative: string, positive: string): number;
  /**
   * One recorded channel by name — NOT the same call as `Input.stick`, which
   * takes four action names because it derives a vector from hardware. A
   * recording already holds the answer. Unknown names read as centred.
   */
  stick(name: string): Stick;
  poll(): void;
  releaseAll(): void;
  reset(): void;
}

export function createInputPlayer(log: InputLog): InputPlayer;

/**
 * xorshift128 — identical across engines, which `Math.random` is not. A
 * recorded simulation must not call `Math.random` anywhere in its update path.
 */
export function createSeededRandom(seed?: number): () => number;
