// The view camera: how much of the world a view shows, and where.
//
// Presentation, not simulation. `runnjump` and `topdown` have cameras inside
// their step, because an auto-scroller's edge can kill and a room flip gates
// doors; this one decides only what the player sees. It may read the wall
// clock and `Math.random`, two machines may disagree about it, and nothing it
// does reaches `step()`.
//
// Burrow Brawl and Carnage each wrote one, and between them they are the
// whole of it: a centre and a zoom over a world, kept inside the world's
// edges (or the world centred, when it is smaller than the view); a follow
// that eases toward a target and ignores it inside a dead zone; a zoom that
// eases in log space, so doubling and halving feel alike, while holding the
// world point under the pointer still; a drag that moves the world 1:1 with
// the pointer; a pinch; a pause in following after the player has moved the
// view by hand; screen shake; and drawing through it with the view's left and
// top edges on whole device pixels, so crisp art does not shimmer. What to
// follow is the game's: it hands `update` a target each frame.
//
// Units. The view is `viewWidth` x `viewHeight` in whatever units the context
// is in when `apply` is called (a display's design pixels, or CSS pixels for
// one half of a split screen); at zoom 1 one of those is one world unit. A
// view point `(vx, vy)` sees the world point
//
//     world = centre + (view - viewSize / 2) / zoom
//
// Nothing here allocates per frame unless asked for a fresh point.

const VIEW_CAMERA_MIN_EASE = 1e-3;

/** `x` inside [lo, hi], or the middle of the two when the range is empty. */
function viewCameraKeep(x, lo, hi) {
  if (lo > hi) return (lo + hi) / 2;
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * @param {object} options
 * @param {number} options.viewWidth The view's size in context units.
 * @param {number} options.viewHeight
 * @param {number} [options.worldWidth] The world's size; leave both out for a
 *        world with no edges.
 * @param {number} [options.worldHeight]
 * @param {number} [options.minZoom] Default 1.
 * @param {number} [options.maxZoom] Default 4.
 * @param {number} [options.zoom] The starting zoom. Default `minZoom`.
 * @param {number} [options.zoomRate] How fast the zoom eases, per second, in
 *        log space: 16 is about 95% of the way in 190 ms. `Infinity` for none.
 * @param {number} [options.followPause] Seconds after the player last panned
 *        or zoomed about a point before following resumes. Default 3.
 * @param {number} [options.shakeDecay] Shake lost per second, in world units.
 *        Default 40.
 * @param {() => number} [options.random] For the shake; injectable for tests.
 */
export function createViewCamera({
  viewWidth,
  viewHeight,
  worldWidth = Infinity,
  worldHeight = Infinity,
  minZoom = 1,
  maxZoom = 4,
  zoom: startZoom,
  zoomRate = 16,
  followPause = 3,
  shakeDecay = 40,
  random = Math.random,
} = /** @type {any} */ ({})) {
  if (!(viewWidth > 0) || !(viewHeight > 0)) throw new Error("createViewCamera needs a positive viewWidth and viewHeight.");
  if (!(minZoom > 0) || !(maxZoom >= minZoom)) throw new Error("createViewCamera needs 0 < minZoom <= maxZoom.");

  let viewW = viewWidth;
  let viewH = viewHeight;
  let worldW = worldWidth > 0 ? worldWidth : Infinity;
  let worldH = worldHeight > 0 ? worldHeight : Infinity;

  const limit = (z) => (Number.isFinite(z) ? (z < minZoom ? minZoom : z > maxZoom ? maxZoom : z) : minZoom);

  let zoom = limit(startZoom ?? minZoom);
  let zoomTarget = zoom;
  let cx = Number.isFinite(worldW) ? worldW / 2 : 0;
  let cy = Number.isFinite(worldH) ? worldH / 2 : 0;

  // The ease's fixed point: the world point (aw) held under view point (av).
  let anchored = false;
  let awx = 0;
  let awy = 0;
  let avx = 0;
  let avy = 0;

  let clock = 0;
  let manualAt = -Infinity;
  let holding = false;

  let shake = 0;
  let jx = 0;
  let jy = 0;

  /** Keep the view inside the world, or the world centred in a bigger view. */
  function keepInside() {
    if (Number.isFinite(worldW)) cx = viewCameraKeep(cx, viewW / 2 / zoom, worldW - viewW / 2 / zoom);
    if (Number.isFinite(worldH)) cy = viewCameraKeep(cy, viewH / 2 / zoom, worldH - viewH / 2 / zoom);
    if (!Number.isFinite(cx)) cx = Number.isFinite(worldW) ? worldW / 2 : 0;
    if (!Number.isFinite(cy)) cy = Number.isFinite(worldH) ? worldH / 2 : 0;
  }

  function toWorldInto(vx, vy, out) {
    out.x = cx + (vx - viewW / 2) / zoom;
    out.y = cy + (vy - viewH / 2) / zoom;
    return out;
  }

  function anchorAt(vx, vy) {
    anchored = true;
    avx = vx;
    avy = vy;
    awx = cx + (vx - viewW / 2) / zoom;
    awy = cy + (vy - viewH / 2) / zoom;
  }

  function placeAnchor() {
    cx = awx - (avx - viewW / 2) / zoom;
    cy = awy - (avy - viewH / 2) / zoom;
  }

  const camera = {
    get zoom() { return zoom; },
    /** Where the zoom is easing to. */
    get zoomTarget() { return zoomTarget; },
    get minZoom() { return minZoom; },
    get maxZoom() { return maxZoom; },
    get centreX() { return cx; },
    get centreY() { return cy; },
    get viewWidth() { return viewW; },
    get viewHeight() { return viewH; },
    /** The world rectangle in view, shake included: for culling. */
    get left() { return cx + jx - viewW / 2 / zoom; },
    get top() { return cy + jy - viewH / 2 / zoom; },
    get right() { return cx + jx + viewW / 2 / zoom; },
    get bottom() { return cy + jy + viewH / 2 / zoom; },
    /** Whether a target handed to `update` would be followed now. */
    get following() { return !holding && clock - manualAt >= followPause; },
    get shake() { return shake; },

    /** The view changed size (a resize, a split screen). The centre stays. */
    setView(width, height) {
      if (width > 0) viewW = width;
      if (height > 0) viewH = height;
      keepInside();
    },

    /** The world changed size (a new level). Leave a side out for no edge. */
    setWorld(width, height) {
      worldW = width > 0 ? width : Infinity;
      worldH = height > 0 ? height : Infinity;
      keepInside();
    },

    /**
     * Ease the zoom toward `target`. Given a view point, the world under it
     * stays under it for the whole ease, and following pauses: the player is
     * looking at something. Without one, about the centre, and following
     * carries on (a key, or a setting, is not a pan).
     */
    zoomTo(target, viewX, viewY) {
      const next = limit(target);
      if (viewX === undefined || viewY === undefined || !Number.isFinite(viewX) || !Number.isFinite(viewY)) {
        anchored = false;
      } else {
        anchorAt(viewX, viewY);
        manualAt = clock;
      }
      zoomTarget = next;
      if (!(zoomRate < Infinity)) {
        zoom = next;
        if (anchored) placeAnchor();
        anchored = false;
        keepInside();
      }
    },

    /** `zoomTo(zoomTarget * factor, ...)`: a wheel notch, a key. */
    zoomBy(factor, viewX, viewY) {
      if (!(factor > 0) || !Number.isFinite(factor)) return;
      camera.zoomTo(zoomTarget * factor, viewX, viewY);
    },

    /**
     * Multiply the zoom by `factor` at once, keeping the world under view point
     * `from` under view point `to`: a two-finger pinch that also pans.
     */
    pinch(fromX, fromY, toX, toY, factor) {
      const wx = cx + (fromX - viewW / 2) / zoom;
      const wy = cy + (fromY - viewH / 2) / zoom;
      zoom = zoomTarget = limit(zoom * (factor > 0 && Number.isFinite(factor) ? factor : 1));
      anchored = false;
      cx = wx - (toX - viewW / 2) / zoom;
      cy = wy - (toY - viewH / 2) / zoom;
      keepInside();
      manualAt = clock;
    },

    /** Move the view by a drag of (dx, dy) view units: the world moves with the pointer. */
    panBy(dx, dy) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (anchored) {
        // Mid-ease: carry the fixed point along with the pointer instead.
        avx += dx;
        avy += dy;
        placeAnchor();
      } else {
        cx -= dx / zoom;
        cy -= dy / zoom;
      }
      keepInside();
      manualAt = clock;
    },

    /** A pointer is holding the view (a drag in progress): no following until it lets go. */
    hold(value) {
      holding = !!value;
      manualAt = clock;
    },

    /** Look at (x, y) now, with no ease; and at `zoom`, if given. Following carries on. */
    snapTo(x, y, at) {
      if (at !== undefined) zoom = zoomTarget = limit(at);
      anchored = false;
      if (Number.isFinite(x)) cx = x;
      if (Number.isFinite(y)) cy = y;
      keepInside();
    },

    /** Ease back out to `minZoom` about the centre, and follow again at once. */
    reset() {
      zoomTarget = minZoom;
      anchored = false;
      manualAt = -Infinity;
      holding = false;
    },

    /** Shake the view by up to `amount` world units; a bigger shake wins over a smaller. */
    kick(amount) {
      if (amount > shake) shake = amount;
    },

    /**
     * Once a frame, before drawing: ease the zoom, follow `target` if there is
     * one and the player has not moved the view lately, decay the shake, and
     * keep inside the world.
     *
     * The target moves the view only as far as brings it inside the dead
     * zone, a share of the half-view (0 is dead centre, 0.3 leaves a mole
     * room to shuffle), and the view eases there at `rate` per second. A lead,
     * such as velocity times a look-ahead, is the caller's to add to x and y.
     *
     * @param {number} dt Seconds since the last frame.
     * @param {{x: number, y: number, rate?: number, deadZone?: number} | null} [target]
     */
    update(dt, target) {
      const step = dt > 0 && Number.isFinite(dt) ? dt : 0;
      clock += step;
      if (zoom !== zoomTarget) {
        const k = zoomRate < Infinity ? 1 - Math.exp(-step * zoomRate) : 1;
        zoom = Math.exp(Math.log(zoom) + (Math.log(zoomTarget) - Math.log(zoom)) * k);
        if (Math.abs(zoom - zoomTarget) < zoomTarget * VIEW_CAMERA_MIN_EASE) zoom = zoomTarget;
      }
      if (anchored) {
        placeAnchor();
        if (zoom === zoomTarget) anchored = false;
      } else if (target && camera.following && Number.isFinite(target.x) && Number.isFinite(target.y)) {
        const dead = target.deadZone > 0 ? target.deadZone : 0;
        const zx = (viewW / 2 / zoom) * dead;
        const zy = (viewH / 2 / zoom) * dead;
        const wantX = target.x > cx + zx ? target.x - zx : target.x < cx - zx ? target.x + zx : cx;
        const wantY = target.y > cy + zy ? target.y - zy : target.y < cy - zy ? target.y + zy : cy;
        const rate = target.rate ?? 5;
        const k = rate < Infinity ? 1 - Math.exp(-step * rate) : 1;
        cx += (wantX - cx) * k;
        cy += (wantY - cy) * k;
      }
      keepInside();
      shake = Math.max(0, shake - step * shakeDecay);
      if (shake > 0) {
        jx = (random() - 0.5) * shake;
        jy = (random() - 0.5) * shake;
      } else {
        jx = 0;
        jy = 0;
      }
    },

    /**
     * Draw through the camera. `ctx` must already be in view units with the
     * view's top-left at its origin (for a split screen: translated to the
     * view, and clipped to it, by the caller). `pixelRatio` is device pixels
     * per view unit (`viewport.scale * viewport.dpr` for a display); given,
     * the left and top edges land on whole device pixels.
     */
    apply(ctx, pixelRatio = 0) {
      let left = camera.left;
      let top = camera.top;
      const px = pixelRatio * zoom;
      if (px > 0 && Number.isFinite(px)) {
        left = Math.round(left * px) / px;
        top = Math.round(top * px) / px;
      }
      if (zoom !== 1) ctx.scale(zoom, zoom);
      if (left !== 0 || top !== 0) ctx.translate(-left, -top);
    },

    /** The world point under view point (vx, vy). Writes into `out` when given. */
    toWorld(vx, vy, out = { x: 0, y: 0 }) {
      return toWorldInto(vx, vy, out);
    },

    /** The view point a world point is drawn at, shake left out. Writes into `out` when given. */
    toView(wx, wy, out = { x: 0, y: 0 }) {
      out.x = (wx - cx) * zoom + viewW / 2;
      out.y = (wy - cy) * zoom + viewH / 2;
      return out;
    },
  };

  keepInside();
  return camera;
}
