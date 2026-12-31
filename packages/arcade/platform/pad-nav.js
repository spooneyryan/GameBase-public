// Menus by gamepad: any pad moves round whatever screen is up.
//
// `createInput` reads pads for playing; moving through a page of buttons is a
// different job, and every game with a pad and a menu wrote it again. This is
// Carnage's, generalised. It works on the DOM a game already has -- the
// screens are elements and the controls are buttons, links, inputs and
// selects -- so it lives in `platform` beside `touch` and `camera-gestures`,
// and like them takes its document, pads, clock and frame scheduler as
// arguments. That is what lets its tests run in Node.
//
// Standard mapping:
//   d-pad or left stick   move focus to the nearest control that way;
//                         left and right step a range input or a select
//   A (0)                 click the focused control
//   B (1)                 Escape
//   Start (9)             Escape in play or on an ordinary screen (pause,
//                         back); Enter, or A, on a screen with keys of its own
//
// Spatial, not tab order: the next control is the nearest one WHOLLY that way
// (past the near edge, not merely a centre a little further over), scored by
// the distance along the direction plus twice the distance off to the side.
// A control inside `[data-pad-group]` is placed as the whole group, going from
// it and coming to it, so a `◀ label ▶` bar is one stop and not three.
//
// A screen with keys of its own (`ownKeys`) gets the pad as synthetic arrow
// and Enter keys instead, falling back to moving focus only when nothing
// handled the arrow. Elsewhere focus moves directly, because in play the
// arrows are also driving keys and the game's input claims them.
//
// Pads are polled every frame for edges, during play too, so a button already
// held for gas when a screen opens is not a press. Presses in the first
// moment of a new screen are dropped for the same reason: A held through the
// finish line must not press Again.
//
// `suspended` is for the moment a screen wants the pad for itself: a controls
// screen asking "press the button for Fire" must not have that button click
// something, or Start close the screen. While it says so the pads are still
// read, so nothing held then is a press afterwards, and nothing is acted on.

const PAD_NAV_DPAD = { up: 12, down: 13, left: 14, right: 15 };
const PAD_NAV_A = 0;
const PAD_NAV_B = 1;
const PAD_NAV_START = 9;
const PAD_NAV_ARROWS = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };
const PAD_NAV_FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
/** How far a control may overlap the one focused and still count as past it, in CSS pixels. */
const PAD_NAV_OVERLAP = 4;

/** @typedef {"up" | "down" | "left" | "right"} PadNavDirection */

/**
 * @param {object} options
 * @param {() => (Element | null)} options.screen The screen up now, or null
 *        while the game is being played. Read every poll; a different element
 *        is a new screen.
 * @param {(screen: Element) => boolean} [options.ownKeys] Screens that answer
 *        arrow keys and Enter themselves: the pad sends them keys. Default
 *        none.
 * @param {() => boolean} [options.suspended] True while something else has
 *        the pad: nothing is moved, clicked or sent. Read every poll.
 * @param {() => ArrayLike<Gamepad|null>} [options.getGamepads]
 * @param {() => number} [options.now] Milliseconds; `performance.now` by default.
 * @param {Document} [options.document]
 * @param {EventTarget} [options.target] Where `gamepadconnected` is heard,
 *        for `start`. The window by default.
 * @param {(callback: (timestamp: number) => void) => number} [options.requestFrame]
 * @param {(handle: number) => void} [options.cancelFrame]
 * @param {number} [options.settleMs] Presses dropped after a screen changes. 350.
 * @param {number} [options.stick] Left-stick deflection that counts as a direction. 0.55.
 * @param {number} [options.firstRepeatMs] A held direction repeats after this. 380.
 * @param {number} [options.repeatMs] And then this often. 130.
 */
export function createPadNav({
  screen,
  ownKeys = () => false,
  suspended = () => false,
  getGamepads = () => (typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : []),
  now = () => performance.now(),
  document: doc = globalThis.document,
  target = globalThis,
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (handle) => cancelAnimationFrame(handle),
  settleMs = 350,
  stick = 0.55,
  firstRepeatMs = 380,
  repeatMs = 130,
}) {
  /** @type {Map<string, {buttons: boolean[], dir: PadNavDirection | null, repeatAt: number}>} */
  let pads = new Map();
  /** @type {Element | null} */
  let lastScreen = null;
  let settleUntil = -Infinity;
  let frame = 0;
  let looping = false;
  let listening = false;

  /** Dispatch a keydown; true when a listener took it (prevented its default). */
  function sendKey(key, at) {
    const init = { key, code: key, bubbles: true, cancelable: true };
    const Keyboard = globalThis.KeyboardEvent;
    const event = Keyboard ? new Keyboard("keydown", init) : Object.assign(new Event("keydown", init), { key, code: key });
    return !at.dispatchEvent(event);
  }

  /** @returns {HTMLElement | null} */
  function focusIn(screenEl) {
    const active = /** @type {HTMLElement | null} */ (doc?.activeElement ?? null);
    return active && active !== doc.body && screenEl.contains(active) ? active : null;
  }

  /** @returns {HTMLElement[]} */
  function candidates(screenEl) {
    return [...screenEl.querySelectorAll(PAD_NAV_FOCUSABLE)].filter((/** @type {any} */ el) =>
      el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0 && !el.closest("[hidden]"));
  }

  function focus(el, scroll = true) {
    // focusVisible: the ring shows even when the mouse was the last thing used.
    el.focus(/** @type {FocusOptions} */ ({ preventScroll: !scroll, focusVisible: true }));
    if (scroll) el.scrollIntoView?.({ block: "nearest" });
  }

  /** The nearest control wholly that way: closest along the direction, then least off to the side. */
  function nearest(from, dir, all) {
    const box = (el) => (el.closest("[data-pad-group]") ?? el).getBoundingClientRect();
    const group = from.closest("[data-pad-group]");
    const a = box(from);
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best = null;
    let bestScore = Infinity;
    for (const el of all) {
      if (el === from || (group && group.contains(el))) continue;
      const b = box(el);
      const dx = b.left + b.width / 2 - ax;
      const dy = b.top + b.height / 2 - ay;
      // Past the near edge, not merely a centre a little further over: a
      // stacked button nudged sideways is not to the right of its neighbour.
      const along = dir === "up" ? a.top - b.bottom
        : dir === "down" ? b.top - a.bottom
        : dir === "left" ? a.left - b.right
        : b.left - a.right;
      if (along < -PAD_NAV_OVERLAP) continue;
      const side = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
      const score = along + side * 2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  /** Left and right on a slider or a list change its value. */
  function stepValue(el, by) {
    const tag = el.tagName;
    if (tag === "INPUT" && el.type === "range") {
      if (by > 0) el.stepUp(); else el.stepDown();
    } else if (tag === "SELECT" && el.options.length > 0) {
      el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + by));
    } else {
      return false;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function move(screenEl, dir) {
    const active = focusIn(screenEl);
    if (active && (dir === "left" || dir === "right") && stepValue(active, dir === "left" ? -1 : 1)) return;
    if (ownKeys(screenEl) && sendKey(PAD_NAV_ARROWS[dir], active ?? doc.body)) return;
    const all = candidates(screenEl);
    const next = active ? nearest(active, dir, all) : all[0];
    if (next) focus(next);
  }

  function confirm(screenEl) {
    const active = focusIn(screenEl);
    if (active) {
      if (active.tagName === "INPUT" && /** @type {HTMLInputElement} */ (active).type === "range") return;
      active.click();
      return;
    }
    if (ownKeys(screenEl)) {
      sendKey("Enter", doc.body);
      return;
    }
    const first = candidates(screenEl)[0];
    if (first) focus(first);
  }

  /** @returns {PadNavDirection | null} */
  function directionOf(down, pad) {
    let dir = null;
    for (const name of /** @type {PadNavDirection[]} */ (Object.keys(PAD_NAV_DPAD))) if (down[PAD_NAV_DPAD[name]]) dir = name;
    if (dir) return dir;
    const x = pad.axes?.[0] ?? 0;
    const y = pad.axes?.[1] ?? 0;
    if (Math.max(Math.abs(x), Math.abs(y)) <= stick) return null;
    return Math.abs(x) > Math.abs(y) ? (x < 0 ? "left" : "right") : (y < 0 ? "up" : "down");
  }

  /**
   * Read every pad once and act on what was pressed since the last poll.
   * `start` calls this every frame; a game with a frame loop of its own may
   * call it from there instead. Returns how many pads are connected.
   */
  function poll() {
    const time = now();
    const live = Array.from(getGamepads() ?? []).filter((pad) => pad?.connected);
    const screenEl = screen() ?? null;
    if (screenEl !== lastScreen) {
      lastScreen = screenEl;
      settleUntil = time + settleMs;
      // A screen opened with a pad in hand starts on its first control.
      if (screenEl && live.length > 0 && !focusIn(screenEl)) {
        const first = candidates(screenEl)[0];
        if (first) focus(first, false);
      }
    }
    // Coming back from a suspension is a new screen as far as held buttons go.
    if (suspended()) settleUntil = time + settleMs;
    const settled = time >= settleUntil;
    const next = new Map();
    for (const pad of live) {
      const id = `${pad.index}:${pad.id}`;
      const was = pads.get(id) ?? { buttons: [], dir: null, repeatAt: 0 };
      const down = Array.from(pad.buttons ?? [], (button) => Boolean(button?.pressed));
      const pressed = (index) => down[index] && !was.buttons[index];
      const dir = directionOf(down, pad);
      if (settled) {
        if (pressed(PAD_NAV_START)) {
          if (screenEl && ownKeys(screenEl)) confirm(screenEl);
          else sendKey("Escape", doc.body);
        } else if (screenEl && pressed(PAD_NAV_A)) {
          confirm(screenEl);
        } else if (screenEl && pressed(PAD_NAV_B)) {
          sendKey("Escape", doc.body);
        }
      }
      let repeatAt = was.repeatAt;
      if (!dir) {
        repeatAt = 0;
      } else if (dir !== was.dir) {
        if (screenEl && settled) move(screenEl, dir);
        repeatAt = time + firstRepeatMs;
      } else if (time >= repeatAt) {
        if (screenEl && settled) move(screenEl, dir);
        repeatAt = time + repeatMs;
      }
      next.set(id, { buttons: down, dir, repeatAt });
    }
    pads = next;
    return live.length;
  }

  function tick() {
    frame = 0;
    const connected = poll();
    // Something the poll pressed may have stopped this.
    if (!looping) return;
    if (connected === 0) {
      // Nothing to read: sleep until a pad says it is there.
      looping = false;
      return;
    }
    frame = requestFrame(tick);
  }

  function wake() {
    if (looping) return;
    looping = true;
    frame = requestFrame(tick);
  }

  return {
    poll,

    /**
     * Poll every frame while a pad is connected, and sleep while none is.
     * A pad already plugged in is often reported only after its first
     * button press, which is when the browser fires `gamepadconnected`.
     */
    start() {
      if (!listening) {
        target.addEventListener?.("gamepadconnected", wake);
        listening = true;
      }
      if (Array.from(getGamepads() ?? []).some((pad) => pad?.connected)) wake();
    },

    /** Stop polling and stop listening. `start` again resumes. */
    stop() {
      if (listening) target.removeEventListener?.("gamepadconnected", wake);
      listening = false;
      if (frame) cancelFrame(frame);
      frame = 0;
      looping = false;
    },

    get running() { return looping; },
  };
}
