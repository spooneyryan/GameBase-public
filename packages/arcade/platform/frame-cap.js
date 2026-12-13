// A ceiling on frames a second, for a player who wants one.
//
// The browser offers one animation frame per screen refresh: 60, 120, 144 or
// 240 a second. A game whose players asked for less (a hot laptop, a battery,
// a fan) needs a way to pass some of them over. This is that, in the shape
// `createLoop` already takes as its scheduler:
//
//     const cap = createFrameCap({ cap: () => settings.get("frameCap") })
//     createLoop({ requestFrame: cap.request, cancelFrame: cap.cancel, ... })
//
// Frames are due on a steady beat `1000 / cap` ms apart, not "at least that
// long since the last one": 90 on a 120 Hz screen then draws three refreshes
// in four, where a minimum gap would draw every other one and give 60. A beat
// that has fallen far behind (a slow screen, a tab in the background) starts
// again from now rather than racing to catch up.
//
// Burrow Brawl and Carnage each wrote this file, the same file, byte for byte.

/** A refresh this close to the beat counts as on it: refresh times wobble by a fraction of a millisecond. */
const FRAME_CAP_SLACK_MS = 1;

/**
 * @param {object} [options]
 * @param {number | (() => number)} [options.cap] Frames a second at most. A
 *        function is read every frame, so a setting applies live. Zero, a
 *        negative number, `Infinity` or anything not a number means no cap.
 * @param {(callback: (timestamp: number) => void) => number} [options.requestFrame]
 * @param {(handle: number) => void} [options.cancelFrame]
 */
export function createFrameCap({
  cap = 0,
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (handle) => cancelAnimationFrame(handle),
} = {}) {
  const readCap = typeof cap === "function" ? cap : () => cap;
  // The handle of the frame asked for most recently: a passed-over frame asks
  // again, and `cancel` must stop that one, not the first.
  let handle = 0;
  let due = -Infinity;

  /** Frames a second, or 0 for no cap. */
  function framesPerSecond() {
    const fps = Number(readCap());
    return fps > 0 && Number.isFinite(fps) ? fps : 0;
  }

  return {
    /** The cap now, in frames a second; 0 when there is none. */
    get cap() {
      return framesPerSecond();
    },

    /** Call `callback` at the next frame that is due. Returns a handle for `cancel`. */
    request(callback) {
      const offered = (timestamp) => {
        const fps = framesPerSecond();
        if (fps > 0) {
          const every = 1000 / fps;
          if (timestamp < due - FRAME_CAP_SLACK_MS) {
            handle = requestFrame(offered);
            return;
          }
          due = timestamp - due > every ? timestamp + every : due + every;
        }
        callback(timestamp);
      };
      handle = requestFrame(offered);
      return handle;
    },

    /** Stop the frame last asked for, however many refreshes it has passed over. */
    cancel() {
      cancelFrame(handle);
    },
  };
}
