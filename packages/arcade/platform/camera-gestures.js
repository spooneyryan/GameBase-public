// Pointer gestures for a view camera: wheel, drag and pinch.
//
//   wheel                 zoom about the pointer (eased by the camera)
//   ctrl + wheel          a trackpad pinch: the same, more sensitive
//   drag, any button      pan, past a few pixels only, so a click stays a click
//   one-finger drag       pan
//   two-finger pinch      zoom about the fingers and pan with them, at once
//
// A right-button drag eats the context menu that follows it, and a plain right
// click keeps it; a left drag eats the click that follows it; the middle
// button never autoscrolls or pastes. Anything aimed at a button, a link or a
// form field is left alone, so a HUD laid over the canvas still works.
//
// The camera is anything with `zoomBy`, `pinch`, `panBy` and `hold`:
// `createViewCamera` is the one this was written for. Burrow Brawl's arena
// was the first, and this is its input layer, generalised over the mapping
// from the page to the view.

/** CSS pixels a pointer moves with a button down before it counts as a drag. */
const GESTURE_DRAG_SLOP = 5;
/** Zoom per pixel of wheel: a mouse notch (100 px) is about x0.78 or x1.28. */
const GESTURE_WHEEL_RATE = 0.0025;
/** A trackpad pinch reports small ctrl-wheel deltas; it wants more per pixel. */
const GESTURE_PINCH_RATE = 0.011;
/** A context menu or click this soon after a drag ended belongs to the drag. */
const GESTURE_AFTER_DRAG_MS = 400;
const GESTURE_IGNORE = 'button, input, select, textarea, label, a[href], [contenteditable=""], [contenteditable="true"]';

/**
 * @param {HTMLElement} element What listens: the canvas, or the element that
 *        holds the canvas and anything laid over it.
 * @param {{zoomBy(factor: number, x?: number, y?: number): void,
 *          pinch(fx: number, fy: number, tx: number, ty: number, factor: number): void,
 *          panBy(dx: number, dy: number): void, hold(holding: boolean): void,
 *          viewWidth?: number, viewHeight?: number}} camera
 * @param {object} [options]
 * @param {(clientX: number, clientY: number, out: {x: number, y: number}) => unknown} [options.toView]
 *        Client coordinates to view units, written into `out`. By default the
 *        view fills `element`: `display.toWorld` is the one to pass when a
 *        display letterboxes.
 * @param {() => number} [options.unitsPerPixel] View units per CSS pixel, for
 *        a drag. By default the camera's view width over the element's.
 * @param {number[]} [options.dragButtons] Mouse buttons that pan. Default all three.
 * @param {boolean} [options.wheel] Zoom on the wheel. Default true.
 * @param {number} [options.wheelRate]
 * @param {number} [options.pinchRate]
 * @param {number} [options.dragSlop]
 * @param {string} [options.ignore] A selector for targets left alone.
 * @param {() => number} [options.now] For the after-drag window; injectable for tests.
 * @returns {() => void} Removes every listener.
 */
export function attachCameraGestures(element, camera, {
  toView,
  unitsPerPixel,
  dragButtons = [0, 1, 2],
  wheel = true,
  wheelRate = GESTURE_WHEEL_RATE,
  pinchRate = GESTURE_PINCH_RATE,
  dragSlop = GESTURE_DRAG_SLOP,
  ignore = GESTURE_IGNORE,
  now = () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
} = {}) {
  const mapView = toView ?? ((clientX, clientY, out) => {
    const rect = element.getBoundingClientRect();
    const sx = rect.width > 0 && camera.viewWidth ? camera.viewWidth / rect.width : 1;
    const sy = rect.height > 0 && camera.viewHeight ? camera.viewHeight / rect.height : sx;
    out.x = (clientX - rect.left) * sx;
    out.y = (clientY - rect.top) * sy;
  });
  const perPixel = unitsPerPixel ?? (() => {
    const width = element.getBoundingClientRect().width;
    return width > 0 && camera.viewWidth ? camera.viewWidth / width : 1;
  });

  const ignored = (target) => !!target && typeof target.closest === "function" && !!target.closest(ignore);

  // One mouse or pen drag at a time.
  let dragId = -1;
  let dragButton = -1;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let rightDragEndedAt = -Infinity;
  let leftDragEndedAt = -Infinity;

  // Up to two touches; a third finger is ignored.
  const touchId = [-1, -1];
  const touchX = [0, 0];
  const touchY = [0, 0];
  let touchDragging = false;
  let touchStartX = 0;
  let touchStartY = 0;

  const a = { x: 0, y: 0 };
  const b = { x: 0, y: 0 };

  const touchCount = () => (touchId[0] >= 0 ? 1 : 0) + (touchId[1] >= 0 ? 1 : 0);

  function capture(id) {
    try {
      element.setPointerCapture?.(id);
    } catch {
      // A pointer already gone cannot be captured; the drag still works.
    }
  }

  function onWheel(event) {
    if (!wheel || ignored(event.target)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
    const delta = event.deltaY * unit;
    if (!Number.isFinite(delta) || delta === 0) return;
    let factor = Math.exp(-delta * (event.ctrlKey ? pinchRate : wheelRate));
    factor = factor < 0.5 ? 0.5 : factor > 2 ? 2 : factor;
    mapView(event.clientX, event.clientY, a);
    camera.zoomBy(factor, a.x, a.y);
  }

  function onPointerDown(event) {
    if (ignored(event.target)) return;
    if (event.pointerType === "touch") {
      const slot = touchId[0] < 0 ? 0 : touchId[1] < 0 ? 1 : -1;
      if (slot < 0) return;
      touchId[slot] = event.pointerId;
      touchX[slot] = event.clientX;
      touchY[slot] = event.clientY;
      if (touchCount() === 2) {
        // A pinch is a camera gesture from its first moment.
        touchDragging = true;
        camera.hold(true);
      } else {
        touchDragging = false;
        touchStartX = event.clientX;
        touchStartY = event.clientY;
      }
      return;
    }
    if (dragId >= 0 || !dragButtons.includes(event.button)) return;
    dragId = event.pointerId;
    dragButton = event.button;
    dragging = false;
    startX = lastX = event.clientX;
    startY = lastY = event.clientY;
  }

  function onPointerMove(event) {
    if (event.pointerType === "touch") {
      const slot = touchId[0] === event.pointerId ? 0 : touchId[1] === event.pointerId ? 1 : -1;
      if (slot < 0) return;
      if (touchCount() === 2) {
        const other = 1 - slot;
        const ox = touchX[other];
        const oy = touchY[other];
        const before = Math.hypot(touchX[slot] - ox, touchY[slot] - oy);
        const after = Math.hypot(event.clientX - ox, event.clientY - oy);
        mapView((touchX[slot] + ox) / 2, (touchY[slot] + oy) / 2, a);
        mapView((event.clientX + ox) / 2, (event.clientY + oy) / 2, b);
        touchX[slot] = event.clientX;
        touchY[slot] = event.clientY;
        camera.pinch(a.x, a.y, b.x, b.y, before > 0 && after > 0 ? after / before : 1);
        return;
      }
      if (!touchDragging) {
        if (Math.hypot(event.clientX - touchStartX, event.clientY - touchStartY) < dragSlop) return;
        touchDragging = true;
        camera.hold(true);
      }
      const scale = perPixel();
      camera.panBy((event.clientX - touchX[slot]) * scale, (event.clientY - touchY[slot]) * scale);
      touchX[slot] = event.clientX;
      touchY[slot] = event.clientY;
      return;
    }
    if (event.pointerId !== dragId) return;
    if (!dragging) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < dragSlop) return;
      dragging = true;
      capture(event.pointerId);
      camera.hold(true);
    }
    const scale = perPixel();
    camera.panBy((event.clientX - lastX) * scale, (event.clientY - lastY) * scale);
    lastX = event.clientX;
    lastY = event.clientY;
  }

  function onPointerEnd(event) {
    if (event.pointerType === "touch") {
      const slot = touchId[0] === event.pointerId ? 0 : touchId[1] === event.pointerId ? 1 : -1;
      if (slot < 0) return;
      touchId[slot] = -1;
      if (touchCount() === 0) {
        if (touchDragging) camera.hold(false);
        touchDragging = false;
      } else {
        // Back to one finger after a pinch: it pans on from where it is.
        const rest = touchId[0] >= 0 ? 0 : 1;
        touchStartX = touchX[rest];
        touchStartY = touchY[rest];
      }
      return;
    }
    if (event.pointerId !== dragId) return;
    if (dragging) {
      camera.hold(false);
      if (dragButton === 2) rightDragEndedAt = now();
      else if (dragButton === 0) leftDragEndedAt = now();
    }
    dragId = -1;
    dragButton = -1;
    dragging = false;
  }

  function onContextMenu(event) {
    // Only the menu that ends a right-button drag. (Where the menu opens on
    // press rather than release, a drag cannot be told from a click yet, so
    // the menu shows and the drag does not happen.)
    if ((dragging && dragButton === 2) || now() - rightDragEndedAt < GESTURE_AFTER_DRAG_MS) {
      event.preventDefault();
      rightDragEndedAt = -Infinity;
    }
  }

  function onClick(event) {
    if (now() - leftDragEndedAt < GESTURE_AFTER_DRAG_MS) {
      event.preventDefault();
      event.stopPropagation();
      leftDragEndedAt = -Infinity;
    }
  }

  // The middle button: no autoscroll on press, no paste or link on release.
  function onMiddle(event) {
    if (event.button === 1 && dragButtons.includes(1) && !ignored(event.target)) event.preventDefault();
  }

  element.addEventListener("wheel", onWheel, { passive: false });
  element.addEventListener("pointerdown", onPointerDown);
  element.addEventListener("pointermove", onPointerMove);
  element.addEventListener("pointerup", onPointerEnd);
  element.addEventListener("pointercancel", onPointerEnd);
  element.addEventListener("contextmenu", onContextMenu);
  element.addEventListener("click", onClick, true);
  element.addEventListener("mousedown", onMiddle);
  element.addEventListener("auxclick", onMiddle);
  return () => {
    element.removeEventListener("wheel", onWheel);
    element.removeEventListener("pointerdown", onPointerDown);
    element.removeEventListener("pointermove", onPointerMove);
    element.removeEventListener("pointerup", onPointerEnd);
    element.removeEventListener("pointercancel", onPointerEnd);
    element.removeEventListener("contextmenu", onContextMenu);
    element.removeEventListener("click", onClick, true);
    element.removeEventListener("mousedown", onMiddle);
    element.removeEventListener("auxclick", onMiddle);
  };
}
