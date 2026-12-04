// Full-resolution pictures: the pixel arithmetic, and the one step only a
// browser can do.
//
// The split is deliberate and it is the same one the arcade package draws.
// Decoding a GIF, averaging a picture down to a grid and choosing a palette
// are arithmetic, so they live in `@ccllc/arcade/sprite` where `node --test`
// can reach them. Turning a PNG or a JPEG into RGBA is genuinely the
// browser's job — it is a decoder nobody should write twice — so that step
// is here, and everything around it is written as a pure function that can
// be tested without a DOM.
//
// The other thing this file exists for is that an `ImageSpriteAsset` is a
// data URL, and the editor cannot work on one. Editing megabytes of base64
// per stroke is not slow, it is impossible; so the editor holds a
// `Uint8ClampedArray` and this module is the boundary where that becomes a
// document and back.

import { decodeGif, isImageData, rgbaToPixels } from "@ccllc/arcade/sprite";
import type { AnimationClip } from "@ccllc/arcade/sprite";
import type { ImageSpriteAsset, RasterSpriteAsset } from "@ccllc/arcade/shmup";

/** One decoded picture. A still has a single frame; a GIF has its own. */
export interface Picture {
  width: number;
  height: number;
  frames: Array<{ rgba: Uint8ClampedArray; delay: number }>;
}

/** How large an imported picture may be before it is scaled to fit. */
export const IMPORT_MAX_SIDE = 2048;
/** Above this, an opaque picture is stored as JPEG rather than PNG. */
export const PNG_BUDGET = 1_500_000;

// -- pure ---------------------------------------------------------------

/** Whether any pixel is less than fully opaque. Decides png versus jpeg. */
export function hasTransparency(rgba: Uint8ClampedArray): boolean {
  for (let at = 3; at < rgba.length; at += 4) if (rgba[at]! < 255) return true;
  return false;
}

/** The largest size within `max` on both sides that keeps the aspect ratio. */
export function fitWithin(
  width: number,
  height: number,
  max = IMPORT_MAX_SIDE,
): { width: number; height: number } {
  if (width <= max && height <= max) return { width, height };
  const scale = Math.min(max / width, max / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Paint a filled disc. Hard-edged on purpose: a soft brush wants a whole
 * blending model, and every tool in the pixel editor beside this one is
 * hard, so a soft one here would be the odd tool rather than the nice one.
 *
 * `color` is `[r, g, b]`, or null to erase.
 */
export function paintDisc(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  radius: number,
  color: readonly [number, number, number] | null,
): void {
  const reach = Math.max(0, Math.floor(radius));
  const inside = (radius + 0.5) * (radius + 0.5);
  for (let y = centerY - reach; y <= centerY + reach; y += 1) {
    if (y < 0 || y >= height) continue;
    for (let x = centerX - reach; x <= centerX + reach; x += 1) {
      if (x < 0 || x >= width) continue;
      const dx = x - centerX;
      const dy = y - centerY;
      if (dx * dx + dy * dy > inside) continue;
      const at = (y * width + x) * 4;
      if (color === null) {
        rgba[at] = 0; rgba[at + 1] = 0; rgba[at + 2] = 0; rgba[at + 3] = 0;
      } else {
        rgba[at] = color[0]; rgba[at + 1] = color[1]; rgba[at + 2] = color[2]; rgba[at + 3] = 255;
      }
    }
  }
}

/**
 * A line of discs between two points.
 *
 * A pointer moving quickly reports positions many pixels apart, so a brush
 * that painted only where events landed would draw a dotted line at speed.
 * Every paint program interpolates; this is that.
 */
export function strokeDisc(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  radius: number,
  color: readonly [number, number, number] | null,
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(toX - fromX, toY - fromY)));
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    paintDisc(rgba, width, height, Math.round(fromX + (toX - fromX) * t), Math.round(fromY + (toY - fromY) * t), radius, color);
  }
}

/**
 * Flood fill with a tolerance, because a photograph has no flat regions.
 *
 * Tolerance is squared distance across the four channels, so 0 means the
 * pixel-editor behaviour — an exact match — and anything above it lets the
 * fill cross the noise a camera or a JPEG leaves behind.
 */
export function fillRegion(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  color: readonly [number, number, number] | null,
  tolerance = 32,
): void {
  const start = (startY * width + startX) * 4;
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return;
  const target: [number, number, number, number] = [rgba[start]!, rgba[start + 1]!, rgba[start + 2]!, rgba[start + 3]!];
  const limit = tolerance * tolerance * 4;
  const replacement: [number, number, number, number] = color === null
    ? [0, 0, 0, 0]
    : [color[0], color[1], color[2], 255];
  if (target.every((channel, index) => channel === replacement[index])) return;

  const matches = (at: number) => {
    const dr = rgba[at]! - target[0];
    const dg = rgba[at + 1]! - target[1];
    const db = rgba[at + 2]! - target[2];
    const da = rgba[at + 3]! - target[3];
    return dr * dr + dg * dg + db * db + da * da <= limit;
  };

  const seen = new Uint8Array(width * height);
  const queue: number[] = [startY * width + startX];
  while (queue.length) {
    const cell = queue.pop()!;
    if (seen[cell]) continue;
    const at = cell * 4;
    if (!matches(at)) continue;
    seen[cell] = 1;
    rgba[at] = replacement[0];
    rgba[at + 1] = replacement[1];
    rgba[at + 2] = replacement[2];
    rgba[at + 3] = replacement[3];
    const x = cell % width;
    const y = (cell - x) / width;
    if (x > 0) queue.push(cell - 1);
    if (x < width - 1) queue.push(cell + 1);
    if (y > 0) queue.push(cell - width);
    if (y < height - 1) queue.push(cell + width);
  }
}

/**
 * Rotate by quarter turns. Positive is clockwise; the size swaps on an odd
 * number of them.
 *
 * Quarter turns only, and that is not a placeholder for something better.
 * They are exact — every output pixel is an input pixel, so a photograph
 * survives any number of them with no resampling and no loss — where an
 * arbitrary angle has to interpolate, grow the canvas to fit the corners,
 * and leave transparent wedges behind. Those are all reasonable things for
 * an editor to do and none of them are what "rotate this ninety degrees"
 * should cost.
 *
 * @param turns Any integer; it is taken modulo four, so -1 is one turn left.
 */
export function rotateRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  turns: number,
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const quarter = ((Math.round(turns) % 4) + 4) % 4;
  if (quarter === 0) return { rgba: rgba.slice(), width, height };
  const swapped = quarter !== 2;
  const outWidth = swapped ? height : width;
  const outHeight = swapped ? width : height;
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);

  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      // Destination-driven, so every output pixel is written exactly once
      // and no rounding can leave a gap.
      let sx: number;
      let sy: number;
      if (quarter === 1) { sx = y; sy = height - 1 - x; }
      else if (quarter === 2) { sx = width - 1 - x; sy = height - 1 - y; }
      else { sx = width - 1 - y; sy = x; }
      const from = (sy * width + sx) * 4;
      const to = (y * outWidth + x) * 4;
      out[to] = rgba[from]!;
      out[to + 1] = rgba[from + 1]!;
      out[to + 2] = rgba[from + 2]!;
      out[to + 3] = rgba[from + 3]!;
    }
  }
  return { rgba: out, width: outWidth, height: outHeight };
}

/**
 * Mirror the picture across one axis. Dimensions are unchanged, unlike a
 * rotation, because a flip does not swap them.
 *
 * Destination-driven like `rotateRgba`, and for the same reason: every output
 * pixel is written exactly once, so there is no rounding and no gap. Doing it
 * in place by swapping columns would be faster and would have to special-case
 * the middle column of an odd width, which is exactly the kind of saving that
 * buys a bug.
 */
export function mirrorRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  axis: "x" | "y",
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sx = axis === "x" ? width - 1 - x : x;
      const sy = axis === "y" ? height - 1 - y : y;
      const from = (sy * width + sx) * 4;
      const to = (y * width + x) * 4;
      out[to] = rgba[from]!;
      out[to + 1] = rgba[from + 1]!;
      out[to + 2] = rgba[from + 2]!;
      out[to + 3] = rgba[from + 3]!;
    }
  }
  return { rgba: out, width, height };
}

/** Cut a rectangle out, clamped to the picture. Returns the new buffer. */
export function cropRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  left: number,
  top: number,
  cropWidth: number,
  cropHeight: number,
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const x0 = Math.max(0, Math.min(width - 1, Math.round(left)));
  const y0 = Math.max(0, Math.min(height - 1, Math.round(top)));
  const w = Math.max(1, Math.min(width - x0, Math.round(cropWidth)));
  const h = Math.max(1, Math.min(height - y0, Math.round(cropHeight)));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const from = ((y0 + y) * width + x0) * 4;
    out.set(rgba.subarray(from, from + w * 4), y * w * 4);
  }
  return { rgba: out, width: w, height: h };
}

/**
 * An undo stack for pixels, bounded by BYTES rather than by entries.
 *
 * `useHistory` is right for documents and wrong for this: it clones whole
 * values, and a whole value here is four megabytes at 1024 square. Twenty
 * entries of that is eighty megabytes held for a feature nobody has used
 * yet. Bounding by size means a small picture gets a deep history and a
 * huge one gets a shallow one, which is the trade a person would make.
 */
export function createPixelHistory(limitBytes = 48 * 1024 * 1024) {
  let past: Array<{ rgba: Uint8ClampedArray; width: number; height: number }> = [];
  let future: typeof past = [];
  let bytes = 0;

  const trim = () => {
    while (past.length > 1 && bytes > limitBytes) {
      const dropped = past.shift();
      if (dropped) bytes -= dropped.rgba.length;
    }
  };

  return {
    get canUndo() { return past.length > 1; },
    get canRedo() { return future.length > 0; },
    /** The baseline. Clears everything, as opening a new picture should. */
    reset(entry: { rgba: Uint8ClampedArray; width: number; height: number }) {
      past = [{ ...entry, rgba: entry.rgba.slice() }];
      future = [];
      bytes = entry.rgba.length;
    },
    commit(entry: { rgba: Uint8ClampedArray; width: number; height: number }) {
      past.push({ ...entry, rgba: entry.rgba.slice() });
      bytes += entry.rgba.length;
      future = [];
      trim();
    },
    undo() {
      if (past.length <= 1) return null;
      const entry = past.pop()!;
      bytes -= entry.rgba.length;
      future.push(entry);
      const top = past[past.length - 1];
      if (!top) return null;
      return { ...top, rgba: top.rgba.slice() };
    },
    redo() {
      const entry = future.pop();
      if (!entry) return null;
      past.push(entry);
      bytes += entry.rgba.length;
      return { ...entry, rgba: entry.rgba.slice() };
    },
  };
}

export type PixelHistory = ReturnType<typeof createPixelHistory>;

// -- browser ------------------------------------------------------------

/** A canvas of this size, however the environment makes one. */
function scratchCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Decode any picture this package accepts into RGBA frames.
 *
 * GIF goes through the arcade decoder rather than the browser, and not for
 * purity: `createImageBitmap` hands back the FIRST frame of an animated
 * GIF and no way to ask for the rest, so the browser path would silently
 * turn a walk cycle into a standing pose.
 */
export async function decodePicture(file: File | Blob): Promise<Picture> {
  const buffer = new Uint8Array(await file.arrayBuffer());
  const isGif = buffer.length > 3 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46;
  if (isGif) {
    const decoded = decodeGif(buffer);
    return {
      width: decoded.width,
      height: decoded.height,
      frames: decoded.frames.map((frame) => ({ rgba: frame.rgba, delay: frame.delay })),
    };
  }

  const bitmap = await createImageBitmap(new Blob([buffer]));
  try {
    const canvas = scratchCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This browser did not give up a 2D context.");
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, frames: [{ rgba: data.data, delay: 0 }] };
  } finally {
    bitmap.close();
  }
}

/**
 * RGBA to a data URL an `ImageSpriteAsset` may carry.
 *
 * PNG when it can be — it is lossless, and hand-drawn artwork put through
 * JPEG picks up ringing along every hard edge. JPEG only when the picture
 * is opaque AND the PNG came out over budget, which is the photograph
 * case: a megapixel photo is several megabytes as PNG and a few hundred
 * kilobytes as JPEG, and nobody wants the difference stored in a document.
 */
export function rgbaToDataUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  budget = PNG_BUDGET,
): string {
  const canvas = scratchCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser did not give up a 2D context.");
  context.putImageData(new ImageData(rgba.slice(), width, height), 0, 0);
  const png = canvas.toDataURL("image/png");
  if (png.length <= budget || hasTransparency(rgba)) return png;
  const jpeg = canvas.toDataURL("image/jpeg", 0.88);
  return jpeg.length < png.length ? jpeg : png;
}

/**
 * An `image` asset from a buffer, ready to save.
 *
 * The encoder is a parameter for the same reason `rasterAssetCanvas` takes
 * a canvas factory: everything real uses the default, and a test that only
 * cares about the shape of what comes out should not need a browser to
 * find out. It is the one line in this file's asset path that a DOM.
 */
export function imageAsset(
  id: string,
  name: string,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  encode: (rgba: Uint8ClampedArray, width: number, height: number) => string = rgbaToDataUrl,
): ImageSpriteAsset {
  return { id, name, kind: "image", width, height, data: encode(rgba, width, height) };
}

/**
 * A new, empty image asset at the given size.
 *
 * Every host that offers "+ image" needs this, and without it each one
 * invents the same canvas dance — or worse, hands the editor an asset with
 * a `data` string that `normalizeAssets` will drop on the way into a
 * document. An image asset is defined by carrying real bytes, so the blank
 * one has to carry real bytes too: a fully transparent PNG.
 */
export function blankImageAsset(
  id: string,
  name = "Untitled Image",
  width = 256,
  height = 256,
): ImageSpriteAsset {
  const side = Math.max(1, Math.min(IMPORT_MAX_SIDE, Math.round(width)));
  const tall = Math.max(1, Math.min(IMPORT_MAX_SIDE, Math.round(height)));
  return imageAsset(id, name, new Uint8ClampedArray(side * tall * 4), side, tall);
}

/** The pixels behind an `image` asset, for the editor to work on. */
export async function imageAssetPixels(asset: ImageSpriteAsset): Promise<Picture> {
  if (!isImageData(asset.data)) throw new Error("That image asset carries no picture.");
  const response = await fetch(asset.data);
  return decodePicture(await response.blob());
}

/**
 * A picture as a pixel-art grid, for importing into the raster editor.
 *
 * The conversion the two kinds exist either side of. Everything but the
 * decode is `@ccllc/arcade/sprite/quantize`; this only chooses the grid.
 */
export function pictureToPixels(
  picture: Picture,
  gridWidth: number,
  gridHeight: number,
  options: { colors?: number; frame?: number } = {},
): string[] {
  const frame = picture.frames[options.frame ?? 0] ?? picture.frames[0];
  if (!frame) return new Array(gridWidth * gridHeight).fill("");
  return rgbaToPixels(frame.rgba, picture.width, picture.height, gridWidth, gridHeight, {
    colors: options.colors ?? 16,
  });
}

/**
 * An animated GIF as an animation: one image asset per frame, and a clip
 * that plays them at the delays the file asked for.
 *
 * This is the payoff the whole decoder was written for. A walk cycle
 * somebody drew in 1998 is already an animation document — frames, hold
 * times, a loop — and the only thing between it and this package's
 * `AnimationSet` was a decoder that could see past frame one.
 *
 * A delay of zero means "as fast as you can", which is what an encoder
 * writes when it has no opinion. Browsers have clamped that to a tenth of
 * a second for twenty years, and a clip that honoured the zero would play
 * a walk cycle in one frame, so the same clamp is applied here.
 *
 * @param picture From `decodePicture`.
 * @param name Used for the clip and as the stem of each frame's asset name.
 * @param makeId Id factory, so the caller owns identity.
 * @param encode The frame encoder; the default is the browser one.
 */
export function pictureToAnimation(
  picture: Picture,
  name: string,
  makeId: () => string,
  encode: (rgba: Uint8ClampedArray, width: number, height: number) => string = rgbaToDataUrl,
): { assets: ImageSpriteAsset[]; clip: AnimationClip } {
  const assets = picture.frames.map((frame, index) =>
    imageAsset(makeId(), `${name} ${index + 1}`, frame.rgba, picture.width, picture.height, encode));
  return {
    assets,
    clip: {
      id: makeId(),
      name,
      mode: "loop",
      frames: picture.frames.map((frame, index) => ({
        assetId: assets[index]!.id,
        duration: frame.delay > 0 ? frame.delay : 0.1,
        flipX: false,
        flipY: false,
      })),
    },
  };
}

/** A raster asset built from a picture, keeping the caller's grid size. */
export function pictureToRaster(
  asset: RasterSpriteAsset,
  picture: Picture,
  options: { colors?: number; frame?: number } = {},
): RasterSpriteAsset {
  return { ...asset, pixels: pictureToPixels(picture, asset.width, asset.height, options) };
}
