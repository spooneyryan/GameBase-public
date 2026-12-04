// The rollback lab: two complete clients, one relay, one link you can ruin.
//
// The site demonstrated every package except the headline one. Co-op was two
// pages of prose and a latency table, which is the one thing about netcode that
// nobody believes until they have seen it — the claim is that at 150ms one
// player's input still lands on the very next tick, and prose cannot show that.
//
// Nothing here is faked. It is the real `createCoop` from `packages/coop`, the
// real conformant relay from `packages/coop-testkit`, and the real simulated
// link, running two sessions in one page against a clock this file advances. If
// the netcode breaks, this page breaks.

import { createMatch } from "@ccllc/coop-testkit";
import { makeGame, VIEW, PADDLE, BALL } from "./coop-pong.js";

const $ = (id) => document.getElementById(id);

const ui = {
  latency: $("latency"), jitter: $("jitter"), loss: $("loss"),
  rollback: $("rollback"),
  latencyOut: $("latency-out"), jitterOut: $("jitter-out"), lossOut: $("loss-out"),
  restart: $("restart"),
  canvases: [$("view-0"), $("view-1")],
  stats: [$("stats-0"), $("stats-1")],
  verdict: $("verdict"),
};

let match = null;
let games = null;
/** Where each player is steering, in view pixels. Read by localInput. */
const aim = [VIEW.height / 2, VIEW.height / 2];
/** The demo drives the paddles itself, so the page is a demonstration and not a chore. */
let phase = 0;

function conditions() {
  return {
    latencyMs: Number(ui.latency.value),
    jitterMs: Number(ui.jitter.value),
    lossRate: Number(ui.loss.value) / 100,
    seed: 1234,
  };
}

function build() {
  match?.dispose();
  games = [makeGame(), makeGame()];
  phase = 0;

  // The two paddles chase the ball on slightly different rhythms, so the input
  // stream is neither constant (which would be predicted perfectly and never
  // exercise rollback) nor random (which would not be deterministic).
  games[0].hooks.localInput = () => Math.round(aim[0]);
  games[1].hooks.localInput = () => Math.round(aim[1]);

  match = createMatch({
    hooks: (seat) => games[seat].hooks,
    seed: 20260822,
    link: conditions(),
    // Rollback is what supplying snapshot/restore buys; the toggle takes them
    // away, which is the honest way to show the difference — the alternative
    // mode is not a setting, it is the absence of two hooks.
    ...(ui.rollback.checked ? {} : { hooks: (seat) => withoutRollback(games[seat].hooks) }),
  });
  ui.verdict.textContent = "";
  // Drawn once, right now. A hidden or non-compositing tab gets no animation
  // frames, and a page that sits on "starting..." with two empty canvases reads
  // as broken rather than as not-yet-visible.
  tick();
}

function withoutRollback(hooks) {
  const { snapshot, restore, ...rest } = hooks;
  void snapshot; void restore;
  return rest;
}

function drawOne(canvas, game, seat) {
  const context = canvas.getContext("2d");
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.width * dpr * (VIEW.height / VIEW.width)));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const scale = canvas.width / VIEW.width;
  context.setTransform(scale * 1, 0, 0, scale * 1, 0, 0);

  const styles = getComputedStyle(document.documentElement);
  const ground = styles.getPropertyValue("--game-canvas-ground").trim() || "#0b1020";
  const grid = styles.getPropertyValue("--game-canvas-grid").trim() || "#1b2740";
  const accent = styles.getPropertyValue("--game-canvas-accent").trim() || "#64e3ff";
  const alt = styles.getPropertyValue("--game-canvas-alt").trim() || "#eaff62";
  const ink = styles.getPropertyValue("--game-canvas-ink").trim() || "#dbe7ff";

  context.fillStyle = ground;
  context.fillRect(0, 0, VIEW.width, VIEW.height);
  context.fillStyle = grid;
  for (let y = 0; y < VIEW.height; y += 16) context.fillRect(VIEW.width / 2 - 1, y, 2, 8);

  const s = game.state;
  context.fillStyle = seat === 0 ? accent : ink;
  context.fillRect(PADDLE.x - PADDLE.w / 2, s.paddleY[0] / 100 - PADDLE.h / 2, PADDLE.w, PADDLE.h);
  context.fillStyle = seat === 1 ? accent : ink;
  context.fillRect(VIEW.width - PADDLE.x - PADDLE.w / 2, s.paddleY[1] / 100 - PADDLE.h / 2, PADDLE.w, PADDLE.h);

  context.fillStyle = alt;
  context.beginPath();
  context.arc(s.ballX / 100, s.ballY / 100, BALL, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = ink;
  context.font = "700 14px ui-monospace, monospace";
  context.textAlign = "center";
  context.fillText(`${s.score[0]} — ${s.score[1]}`, VIEW.width / 2, 20);
}

/**
 * One step of game time, drawn.
 *
 * Split out of the animation loop so it can be called ONCE, synchronously, as
 * soon as a match is built. A hidden or non-compositing tab gets no animation
 * frames at all, and without this the page sat on "starting…" with two empty
 * canvases — which reads as broken rather than as not-yet-visible. The skin
 * demo learned the same lesson and for the same reason; its `apply()` calls
 * `draw()` synchronously.
 */
function tick() {
  if (!match) return;
  // Sixteen milliseconds of game time. The link, the relay and both sessions
  // all run on this clock, which is why the page needs no timers and behaves
  // identically on a slow machine.
  phase += 0.03;
  const ball = games[0].state.ballY / 100;
  // Each paddle tracks the ball with its own lag and wobble, so the two input
  // streams differ and predictions are wrong often enough to be interesting.
  aim[0] = Math.max(20, Math.min(VIEW.height - 20, ball + Math.sin(phase) * 26));
  aim[1] = Math.max(20, Math.min(VIEW.height - 20, ball + Math.sin(phase * 0.7 + 1) * 34));

  match.advance(16);

  for (let seat = 0; seat < 2; seat += 1) {
    drawOne(ui.canvases[seat], games[seat], seat);
    const stats = match.sessions[seat].stats;
    ui.stats[seat].textContent = [
      `tick ${games[seat].state.tick}`,
      `rollbacks ${stats.rollbacks}`,
      `re-simulated ${stats.resimulated}`,
      `window ${stats.window}`,
      `delay ${stats.inputDelay}`,
    ].join(" · ");
  }

  // THE POINT OF THE PAGE, stated by the page. Two runs at the same tick, or a
  // desync nobody is hiding.
  const drift = games[0].state.tick - games[1].state.tick;
  if (match.desyncs.length > 0) {
    ui.verdict.textContent = `desync at tick ${match.desyncs[0].tick} — that should never happen on a link this component supports; see below`;
    ui.verdict.dataset.state = "bad";
  } else if (ui.rollback.checked) {
    ui.verdict.textContent =
      `both runs agree · ${Math.abs(drift)} tick${Math.abs(drift) === 1 ? "" : "s"} apart · ${match.link.dropped} frame${match.link.dropped === 1 ? "" : "s"} lost`;
    ui.verdict.dataset.state = "good";
  } else {
    ui.verdict.textContent =
      "waiting for every input — correct, and you can feel the link in the ball";
    ui.verdict.dataset.state = "warn";
  }
}

function frameLoop() {
  tick();
  requestAnimationFrame(frameLoop);
}

function syncLabels() {
  ui.latencyOut.textContent = `${ui.latency.value} ms`;
  ui.jitterOut.textContent = `± ${ui.jitter.value} ms`;
  ui.lossOut.textContent = `${ui.loss.value} %`;
}

for (const control of [ui.latency, ui.jitter, ui.loss]) {
  control.addEventListener("input", () => {
    syncLabels();
    // Reshaped live rather than rebuilt: watching the ball while dragging the
    // latency slider is the demonstration.
    match?.reshape(conditions());
  });
}
ui.rollback.addEventListener("change", build);
ui.restart.addEventListener("click", build);

syncLabels();
build();
requestAnimationFrame(frameLoop);
