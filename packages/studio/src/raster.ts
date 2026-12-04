// Pixel operations on the RasterSpriteAsset format: a flat row-major array of
// CSS colour strings where "" is transparent. Pure functions -- the editor
// component owns the React state, these own the arithmetic.

/** Flood-fill from `start`, replacing the contiguous region of its colour. */
export function floodFill(
  pixels: readonly string[],
  width: number,
  height: number,
  start: number,
  replacement: string,
): string[] {
  const target = pixels[start];
  if (target === replacement || target === undefined) return pixels.slice();
  const next = pixels.slice();
  const queue = [start];
  const seen = new Set<number>();
  while (queue.length) {
    const index = queue.pop()!;
    if (seen.has(index) || next[index] !== target) continue;
    seen.add(index);
    next[index] = replacement;
    const x = index % width;
    const y = Math.floor(index / width);
    if (x > 0) queue.push(index - 1);
    if (x < width - 1) queue.push(index + 1);
    if (y > 0) queue.push(index - width);
    if (y < height - 1) queue.push(index + width);
  }
  return next;
}

/** Mirror the grid horizontally (across the vertical axis) or vertically. */
export function flipPixels(
  pixels: readonly string[],
  width: number,
  height: number,
  horizontal: boolean,
): string[] {
  const next: string[] = Array(pixels.length).fill("");
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = horizontal ? width - 1 - x : x;
      const ny = horizontal ? y : height - 1 - y;
      next[ny * width + nx] = pixels[y * width + x] ?? "";
    }
  }
  return next;
}
