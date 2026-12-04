import type { AssetPoint, VectorShape } from "@ccllc/arcade/shmup";

// Hit-testing against a shape's bounding box, with slack so thin lines and
// hairline rects are still clickable. Width and height may be negative when a
// shape was dragged up or left, hence the min/max on each axis.
export function shapeBoundsHit(shape: VectorShape, point: AssetPoint, slack = 6): boolean {
  return (
    point.x >= Math.min(shape.x, shape.x + shape.w) - slack &&
    point.x <= Math.max(shape.x, shape.x + shape.w) + slack &&
    point.y >= Math.min(shape.y, shape.y + shape.h) - slack &&
    point.y <= Math.max(shape.y, shape.y + shape.h) + slack
  );
}

// A press with a drawing tool that never moved leaves a shape with nothing in
// it: no width and no height, or a pen path of a single point. It draws
// nothing, so it is not something to keep — the editor drops it instead of
// adding a layer (and an undo step) nobody can see. A flat line still counts:
// only one of its two extents is zero. The threshold is in the sprite's own
// units, the same space `w`, `h` and `points` are stored in.
export function isEmptyShape(shape: VectorShape, threshold = 0.5): boolean {
  if (shape.type === "path") {
    const points = shape.points ?? [];
    if (points.length < 2) return true;
    const first = points[0]!;
    return points.every((point) => Math.abs(point.x - first.x) < threshold && Math.abs(point.y - first.y) < threshold);
  }
  return Math.abs(shape.w) < threshold && Math.abs(shape.h) < threshold;
}
