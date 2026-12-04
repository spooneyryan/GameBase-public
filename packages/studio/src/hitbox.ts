// The DOM half of hitboxes: reading a drawn sprite into the alpha mask that
// `@ccllc/arcade/shmup`'s hitboxFromMask derives from, and drawing a hitbox
// over a sprite for an editor or a debug overlay. The engine owns the shapes,
// the frame and the collision test; this file owns nothing but a canvas.
//
// No React here, so a plain canvas renderer can import it; the editor dialog
// that uses it is HitboxEditor.tsx.

import type { HitMask, Hitbox } from "@ccllc/arcade/shmup";

/**
 * Draws a sprite centred on (0, 0), at rotation 0, with half-extent `extent`
 * pixels -- exactly the frame a hitbox is authored in, so what this paints is
 * what the hitbox is measured against. A host wraps its own sprite routine;
 * any mirroring it applies to the art at rotation 0 belongs in here too.
 */
export type PaintSprite = (context: CanvasRenderingContext2D, extent: number) => void;

/**
 * The alpha channel of a sprite drawn into a square of side 2 x `extent`,
 * centred, as a mask hitboxFromMask reads. The sprite's centre and the mask's
 * are the same point and one sprite unit is `extent` pixels, so the mask's
 * defaults are the right ones and are left unset. Returns null where there is
 * no 2D canvas to draw on.
 */
export function rasterizeHitMask(paint: PaintSprite, extent = 96): HitMask | null {
  const side = Math.max(2, Math.round(extent * 2));
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.save();
  context.translate(side / 2, side / 2);
  paint(context, extent);
  context.restore();
  const { data } = context.getImageData(0, 0, side, side);
  const alpha = new Uint8Array(side * side);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = data[i * 4 + 3] ?? 0;
  return { width: side, height: side, alpha };
}

export interface DrawHitboxStyle {
  /** "r,g,b" for rgba(). Default a violet that nothing else on a shmup's stage uses. */
  ink?: string;
  fill?: number;
  stroke?: number;
  lineWidth?: number;
  /** Which shape to draw brighter, with its handles: the editor's selection. */
  selected?: number | null;
}

/**
 * A hitbox over a sprite at (`x`, `y`) drawn with `extent` world units per
 * sprite unit and turned by `facingDegrees` clockwise -- the same three
 * numbers the world tests with, applied here with the canvas's own transform,
 * so the picture and the collision agree by construction.
 */
export function drawHitbox(context: CanvasRenderingContext2D, hitbox: Hitbox, x: number, y: number, extent: number, facingDegrees: number, style: DrawHitboxStyle = {}): void {
  const ink = style.ink ?? "201,124,255";
  const fill = style.fill ?? 0.12;
  const stroke = style.stroke ?? 0.7;
  const lineWidth = style.lineWidth ?? 1.5;
  const selected = style.selected ?? null;
  const angle = facingDegrees * Math.PI / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const world = (px: number, py: number) => ({ x: x + (px * c - py * s) * extent, y: y + (px * s + py * c) * extent });
  context.save();
  context.shadowBlur = 0;
  context.setLineDash([]);
  context.lineJoin = "round";
  hitbox.shapes.forEach((shape, index) => {
    const bright = index === selected;
    context.fillStyle = `rgba(${ink},${bright ? fill * 2 : fill})`;
    context.strokeStyle = `rgba(${ink},${bright ? 1 : stroke})`;
    context.lineWidth = bright ? lineWidth * 1.5 : lineWidth;
    context.beginPath();
    if (shape.kind === "circle") {
      const centre = world(shape.x, shape.y);
      context.arc(centre.x, centre.y, shape.r * extent, 0, Math.PI * 2);
    } else {
      shape.points.forEach((point, i) => {
        const p = world(point.x, point.y);
        if (i === 0) context.moveTo(p.x, p.y); else context.lineTo(p.x, p.y);
      });
      context.closePath();
    }
    context.fill();
    context.stroke();
  });
  context.restore();
}
