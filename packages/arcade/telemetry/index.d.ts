import type { PerformanceMonitor, PerfSummary } from "../core/index.js";

export interface TelemetryEvent {
  t: number;
  type: "event" | "error" | "timing" | "quality";
  name: string;
  data?: unknown;
}

export interface TelemetryPayload {
  app: string;
  version: string;
  session: string;
  startedAt: number;
  sentAt: number;
  final: boolean;
  device: {
    dpr: number;
    viewport: string | null;
    platform: string | null;
    cores: number | null;
  };
  perf?: PerfSummary;
  events: TelemetryEvent[];
}

export interface Telemetry {
  readonly session: string;
  readonly enabled: boolean;
  /** Buffered but unsent. */
  readonly pending: number;
  /**
   * Attach a frame-rate monitor after construction, for when the monitor is
   * created later than the telemetry instance.
   */
  attachPerformance(perf: PerformanceMonitor | null): Telemetry;
  event(name: string, data?: unknown): boolean;
  error(name: string, data?: unknown): boolean;
  timing(name: string, milliseconds: number): boolean;
  flush(options?: { final?: boolean }): Promise<boolean>;
  setEnabled(value: boolean): void;
  destroy(): void;
}

/**
 * Off unless a caller turns it on, and collects nothing identifying: no URLs
 * beyond a supplied app tag, no user-agent parsing, no input.
 */
export function createTelemetry(options: {
  app: string;
  endpoint?: string;
  version?: string;
  enabled?: boolean;
  sampleRate?: number;
  maxBuffer?: number;
  flushIntervalMs?: number;
  captureErrors?: boolean;
  perf?: PerformanceMonitor;
  send?: (endpoint: string, payload: TelemetryPayload) => boolean | Promise<boolean>;
  document?: Document;
  window?: Window & typeof globalThis;
}): Telemetry;
