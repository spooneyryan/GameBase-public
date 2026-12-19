// Hand-written declarations for @ccllc/arcade/view3d/racing.

import type { RacingBuiltRoute, RacingLook, RacingRace } from "../racing/index.js";
import type { MeshData, Projector, Stage, Three, ViewRect } from "./index.js";

export const RACING_LAYERS: Readonly<{ verge: number; road: number; kerb: number; patch: number; line: number }>;
export const RACING_WALL_3D: Readonly<{ tall: number; rail: number }>;

/** The static track as triangles: verges, road, kerbs, patches and the line; walls and drops. */
export function racingTrackMesh(route: RacingBuiltRoute, look: RacingLook): { ground: MeshData; walls: MeshData };

export interface RacingView extends ViewRect {
  /** Whose car the camera rides with. */
  seat: number;
}

export interface RacingView3dOptions {
  /** A car's colour; its entrant's livery by default. */
  liveryOf?: (race: RacingRace, index: number) => string;
  propColour?: (kind: string) => string;
  pickupColour?: (kind: string) => string;
  shadowSize?: number;
}

export interface RacingView3d {
  readonly stage: Stage;
  resize(width: number, height: number, dpr: number): void;
  /** A new race: every camera starts again behind its car. */
  reset(): void;
  render(
    race: RacingRace,
    views: readonly RacingView[],
    frame?: { mode?: "chase" | "cockpit"; dt?: number; time?: number; shadows?: boolean; zoom?: number },
  ): Projector<RacingView & { key: number }>[];
  pan(seat: number, dx: number, dy: number): void;
  hold(seat: number, holding: boolean): void;
  resetView(seat: number): void;
  kick(seat: number, amount: number): void;
  flash(x: number, y: number, power: number): void;
  dispose(): void;
}

export function createRacingView3d(THREE: Three, canvas: HTMLCanvasElement, options?: RacingView3dOptions): RacingView3d;

