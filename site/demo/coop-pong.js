// The demo's simulation, on its own so it can be tested without a browser.
//
// Split out for one reason: the page it belongs to cannot be driven in this
// environment -- the preview pane does not composite, so requestAnimationFrame
// never fires and the animation cannot be watched. The interesting half of a
// demo is the simulation anyway, and a simulation that is a module is a
// simulation a test can play twenty seconds of.
//
// Deterministic on purpose: integers only, no clock, no randomness, and every
// quantity scaled by 100 so the arithmetic never leaves the exactly-specified
// part of IEEE-754.
export const VIEW = { width: 320, height: 220 };
export const PADDLE = { w: 8, h: 44, x: 18 };
export const BALL = 6;

/**
 * A pong that is deterministic on purpose: integers only, no clock, no
 * randomness, and every quantity scaled by 100 so the arithmetic never leaves
 * the exactly-specified part of IEEE-754. Small enough to read in one sitting,
 * which is the other half of a demo's job.
 */
export function makeGame() {
  const state = {
    tick: 0,
    ballX: 0, ballY: 0, ballVX: 0, ballVY: 0,
    paddleY: [0, 0],
    score: [0, 0],
  };
  const reset = (seed, toward) => {
    state.ballX = (VIEW.width / 2) * 100;
    state.ballY = (VIEW.height / 2) * 100;
    // Direction from the seed rather than from a generator: one number decides
    // the whole run, which is exactly what a seed is for.
    state.ballVX = toward * 210;
    state.ballVY = ((seed % 7) - 3) * 55 || 110;
  };
  return {
    state,
    hooks: {
      // Input is a quantized paddle target: one small integer, comparable with
      // `===`, which is what the prediction check needs.
      localInput: () => 0,
      start: ({ seed }) => {
        state.tick = 0;
        state.score = [0, 0];
        state.paddleY = [(VIEW.height / 2) * 100, (VIEW.height / 2) * 100];
        reset(seed, 1);
      },
      step: (inputs) => {
        for (let seat = 0; seat < 2; seat += 1) {
          const target = (inputs[seat] | 0) * 100;
          const current = state.paddleY[seat];
          // Move toward the target at a fixed rate: the paddle is the thing
          // being predicted, so it has to be a function of the input and
          // nothing else.
          const delta = Math.max(-620, Math.min(620, target - current));
          state.paddleY[seat] = Math.max(
            (PADDLE.h / 2) * 100,
            Math.min((VIEW.height - PADDLE.h / 2) * 100, current + delta),
          );
        }
        state.ballX += state.ballVX;
        state.ballY += state.ballVY;
        if (state.ballY < BALL * 100 && state.ballVY < 0) state.ballVY = -state.ballVY;
        if (state.ballY > (VIEW.height - BALL) * 100 && state.ballVY > 0) state.ballVY = -state.ballVY;

        for (let seat = 0; seat < 2; seat += 1) {
          const px = (seat === 0 ? PADDLE.x : VIEW.width - PADDLE.x) * 100;
          const towards = seat === 0 ? state.ballVX < 0 : state.ballVX > 0;
          if (!towards) continue;
          if (Math.abs(state.ballX - px) > 700) continue;
          if (Math.abs(state.ballY - state.paddleY[seat]) > (PADDLE.h / 2 + BALL) * 100) continue;
          state.ballVX = -state.ballVX;
          // A little English off the paddle, so a rally is not a metronome.
          state.ballVY += Math.round((state.ballY - state.paddleY[seat]) / 24);
        }

        if (state.ballX < 0) { state.score[1] += 1; reset(state.tick + 1, 1); }
        if (state.ballX > VIEW.width * 100) { state.score[0] += 1; reset(state.tick + 3, -1); }
        state.tick += 1;
      },
      isFinished: () => false,
      snapshot: (reuse) => {
        const snap = reuse ?? { paddleY: [0, 0], score: [0, 0] };
        snap.tick = state.tick;
        snap.ballX = state.ballX; snap.ballY = state.ballY;
        snap.ballVX = state.ballVX; snap.ballVY = state.ballVY;
        snap.paddleY[0] = state.paddleY[0]; snap.paddleY[1] = state.paddleY[1];
        snap.score[0] = state.score[0]; snap.score[1] = state.score[1];
        return snap;
      },
      restore: (snap) => {
        state.tick = snap.tick;
        state.ballX = snap.ballX; state.ballY = snap.ballY;
        state.ballVX = snap.ballVX; state.ballVY = snap.ballVY;
        state.paddleY[0] = snap.paddleY[0]; state.paddleY[1] = snap.paddleY[1];
        state.score[0] = snap.score[0]; state.score[1] = snap.score[1];
      },
      fingerprint: () => {
        let h = 0x811c9dc5;
        for (const n of [state.tick, state.ballX, state.ballY, state.ballVX, state.ballVY,
          state.paddleY[0], state.paddleY[1], state.score[0], state.score[1]]) {
          h = Math.imul((h ^ (n | 0)) >>> 0, 0x01000193) >>> 0;
        }
        return h;
      },
    },
  };
}
