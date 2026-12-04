// The workspace's arithmetic, without React: how wide each rail is for the
// room there is. Lifted from the Platformer Construction Set, which was the
// one set whose rails resized with the window without forgetting the widths
// the person had chosen; Starline had the same code by parity, and the Racer
// had fixed rails. Pure, so the stacking rule can be tested in node.

import type { ShellRailLimit, ShellRailLimits } from "@ccllc/arcade/editor";

/** The narrowest stage worth editing in; below it the rails stack instead. */
export const SHELL_STAGE_MIN = 460;

/**
 * One rail's width: what was asked for, held inside its limits, and never
 * so wide that the stage falls under its minimum beside the other rail.
 */
export function railWidth(limit: ShellRailLimit, requested: number, available = Infinity, other = 0, stageMin = SHELL_STAGE_MIN): number {
  return Math.round(Math.max(limit.min, Math.min(limit.max, requested, available - stageMin - other)));
}

export interface RailFit {
  palette: number;
  inspector: number;
  /** Too narrow for both rails and the stage side by side: they stack. */
  stacked: boolean;
}

/**
 * Both rails for the room there is. When the window shrinks the rails give
 * up their extra width in proportion, down to their floors, and only then
 * does the workspace stack — so a preferred width survives a small window
 * and comes back when the window does. A rail that is absent (`undefined`)
 * takes no room and is left out of the stacking sum.
 */
export function fitRails(
  available: number,
  requested: { palette?: number; inspector?: number },
  limits: ShellRailLimits,
  stageMin = SHELL_STAGE_MIN,
): RailFit {
  const hasPalette = requested.palette !== undefined;
  const hasInspector = requested.inspector !== undefined;
  const paletteMin = hasPalette ? limits.palette.min : 0;
  const inspectorMin = hasInspector ? limits.inspector.min : 0;
  const palette = hasPalette ? railWidth(limits.palette, requested.palette ?? 0) : 0;
  const inspector = hasInspector ? railWidth(limits.inspector, requested.inspector ?? 0) : 0;
  const stackWidth = paletteMin + inspectorMin + stageMin;
  const spare = Math.max(0, available - stackWidth);
  const wanted = (palette - paletteMin) + (inspector - inspectorMin);
  const fraction = wanted ? Math.min(1, spare / wanted) : 1;
  return {
    palette: Math.floor(paletteMin + (palette - paletteMin) * fraction),
    inspector: Math.floor(inspectorMin + (inspector - inspectorMin) * fraction),
    stacked: available < stackWidth,
  };
}
