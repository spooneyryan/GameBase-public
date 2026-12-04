// Somewhere for telemetry to go.
//
//   npm run telemetry
//
// `createTelemetry` is careful, private by default, and posts to "the endpoint
// you supply" — and nothing in this ecosystem supplied one. So the module has
// been complete and unused: a game could turn it on and had nowhere to point
// it, which is a feature that exists in the same way an unplugged instrument
// does.
//
// This is the smallest thing that closes that. It accepts the beacon, appends
// one JSON object per payload to a file, and serves a summary page. No
// dependencies, on purpose — the same argument serve-site.mjs makes: a tool
// that needs an install before it can be used is a tool nobody uses.
//
// NOT a production service and it says so on the page. There is no auth, no
// quota and no retention policy, and it should never face the internet. What it
// is for is the development loop this repository has never had: turn telemetry
// on, play for ten minutes, and read what your own game reported about itself.

import { createServer } from "node:http";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT ?? 8178);
const file = resolve(process.env.TELEMETRY_FILE ?? resolve(import.meta.dirname, "../artifacts/telemetry.jsonl"));
// A cap, because a game left running overnight against a receiver with none is
// how a laptop runs out of disk. Payloads past it are counted and dropped, and
// the page says so rather than quietly losing them.
const maxBytes = Number(process.env.TELEMETRY_MAX_BYTES ?? 64 * 1024 * 1024);

let written = 0;
let payloads = 0;
let dropped = 0;
let rejected = 0;

const json = (response, status, body) => {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
    // The beacon is cross-origin whenever the game is served from anywhere but
    // this port, which during development it always is.
    "access-control-allow-origin": "*",
  });
  response.end(text);
};

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    // sendBeacon caps around 64 KB; anything an order of magnitude past that is
    // not this module's payload.
    if (size > 2 * 1024 * 1024) throw new Error("payload too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Is this the shape `createTelemetry` sends?
 *
 * Checked because an open port collects whatever finds it, and a summary built
 * over arbitrary JSON reports on scanner traffic as though it were a game.
 */
function looksLikeTelemetry(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    typeof value.app === "string" &&
    typeof value.session === "string" &&
    Array.isArray(value.events),
  );
}

/** Fold the log into something worth looking at. */
function summarize(lines) {
  const apps = new Map();
  const errors = [];
  let events = 0;

  for (const line of lines) {
    let payload;
    try { payload = JSON.parse(line); } catch { continue; }
    if (!looksLikeTelemetry(payload)) continue;

    const app = apps.get(payload.app) ?? {
      app: payload.app,
      sessions: new Set(),
      versions: new Set(),
      counts: new Map(),
      timings: new Map(),
      fps: [],
      degraded: 0,
    };
    apps.set(payload.app, app);
    app.sessions.add(payload.session);
    if (payload.version) app.versions.add(payload.version);
    if (payload.perf) {
      if (Number.isFinite(payload.perf.fpsMedian)) app.fps.push(payload.perf.fpsMedian);
      if (payload.perf.degraded) app.degraded += 1;
    }

    for (const event of payload.events) {
      events += 1;
      const key = `${event.type}:${event.name}`;
      app.counts.set(key, (app.counts.get(key) ?? 0) + 1);
      if (event.type === "timing" && Number.isFinite(event.data?.ms)) {
        const seen = app.timings.get(event.name) ?? [];
        seen.push(event.data.ms);
        app.timings.set(event.name, seen);
      }
      if (event.type === "error") {
        errors.push({ app: payload.app, name: event.name, data: event.data, at: event.t });
      }
    }
  }

  return {
    events,
    apps: [...apps.values()].map((app) => ({
      app: app.app,
      sessions: app.sessions.size,
      versions: [...app.versions],
      degradedSessions: app.degraded,
      medianFps: app.fps.length ? median(app.fps) : null,
      // Most frequent first: the long tail of a telemetry log is noise, and
      // what anyone actually wants is the top of it.
      top: [...app.counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20),
      timings: [...app.timings.entries()].map(([name, values]) => ({
        name,
        count: values.length,
        median: median(values),
        // p95 rather than max: one 4-second frame from a laptop waking up says
        // nothing, and it is exactly the number a maximum reports.
        p95: percentile(values, 0.95),
      })),
    })),
    errors: errors.slice(-25).reverse(),
  };
}

const median = (values) => percentile(values, 0.5);
const percentile = (values, fraction) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * fraction)));
  return Math.round(sorted[at] * 100) / 100;
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function page(summary) {
  const apps = summary.apps.map((app) => `
    <section>
      <h2>${escapeHtml(app.app)}</h2>
      <p class="meta">
        ${app.sessions} session${app.sessions === 1 ? "" : "s"}
        ${app.versions.length ? ` · ${escapeHtml(app.versions.join(", "))}` : ""}
        ${app.medianFps === null ? "" : ` · median ${app.medianFps} fps`}
        ${app.degradedSessions ? ` · <strong>${app.degradedSessions} degraded</strong>` : ""}
      </p>
      <table>
        <thead><tr><th>event</th><th>count</th></tr></thead>
        <tbody>${app.top.map(([key, count]) => `<tr><td>${escapeHtml(key)}</td><td>${count}</td></tr>`).join("")}</tbody>
      </table>
      ${app.timings.length ? `
      <table>
        <thead><tr><th>timing</th><th>n</th><th>median</th><th>p95</th></tr></thead>
        <tbody>${app.timings.map((t) => `<tr><td>${escapeHtml(t.name)}</td><td>${t.count}</td><td>${t.median} ms</td><td>${t.p95} ms</td></tr>`).join("")}</tbody>
      </table>` : ""}
    </section>`).join("");

  const errors = summary.errors.length ? `
    <section>
      <h2>Recent errors</h2>
      <table>
        <thead><tr><th>app</th><th>what</th><th>where</th></tr></thead>
        <tbody>${summary.errors.map((e) => `<tr><td>${escapeHtml(e.app)}</td><td>${escapeHtml(e.name)}</td><td>${escapeHtml(e.data?.source ?? e.data?.message ?? "")}</td></tr>`).join("")}</tbody>
      </table>
    </section>` : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Telemetry — GameBase</title>
<meta http-equiv="refresh" content="10">
<style>
  :root { color-scheme: light dark; }
  body { font: 15px/1.6 system-ui, sans-serif; margin: 0 auto; padding: 2rem 1.25rem 4rem; max-width: 72ch; }
  h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
  .warn { padding: .7rem .9rem; border-left: 3px solid #c2410c; background: color-mix(in srgb, #c2410c 8%, transparent); margin: 1rem 0 2rem; }
  .meta { color: #6b7280; font-size: .9rem; }
  table { border-collapse: collapse; width: 100%; margin: .75rem 0 1.5rem; font-size: .88rem; }
  th, td { text-align: left; padding: .3rem .6rem; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); }
  th { font-size: .75rem; text-transform: uppercase; letter-spacing: .05em; color: #6b7280; }
  td:not(:first-child) { font-variant-numeric: tabular-nums; }
  code { font-family: ui-monospace, monospace; }
</style></head><body>
<h1>Telemetry</h1>
<p class="meta">${payloads} payload${payloads === 1 ? "" : "s"} · ${summary.events} events · ${(written / 1024).toFixed(1)} KB${dropped ? ` · <strong>${dropped} dropped (cap reached)</strong>` : ""}${rejected ? ` · ${rejected} rejected` : ""} · refreshes every 10s</p>
<p class="warn"><strong>A development receiver.</strong> No auth, no quota, no retention policy. Do not put it on the internet.</p>
${summary.apps.length ? apps : "<p>Nothing yet. Point a game at <code>http://localhost:" + port + "/collect</code> and play.</p>"}
${errors}
<p class="meta">Log: <code>${escapeHtml(file)}</code></p>
</body></html>`;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${port}`);

  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
    });
    response.end();
    return;
  }

  if (request.method === "POST" && url.pathname === "/collect") {
    let body;
    try { body = await readBody(request); } catch { rejected += 1; json(response, 413, { ok: false }); return; }
    let payload;
    try { payload = JSON.parse(body); } catch { rejected += 1; json(response, 400, { ok: false }); return; }
    if (!looksLikeTelemetry(payload)) { rejected += 1; json(response, 400, { ok: false }); return; }
    if (written >= maxBytes) {
      dropped += 1;
      // 200 rather than an error: a beacon cannot retry and the game must not
      // be told something is wrong with IT. The page reports the drop.
      json(response, 200, { ok: true, stored: false });
      return;
    }
    const line = `${JSON.stringify(payload)}\n`;
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, line, "utf8");
    written += Buffer.byteLength(line);
    payloads += 1;
    // 204 keeps sendBeacon happy and costs no bytes on a path that runs on
    // every page teardown.
    response.writeHead(204, { "access-control-allow-origin": "*" });
    response.end();
    return;
  }

  if (url.pathname === "/summary.json" || url.pathname === "/") {
    const text = existsSync(file) ? await readFile(file, "utf8") : "";
    const summary = summarize(text.split("\n").filter(Boolean));
    if (url.pathname === "/summary.json") { json(response, 200, summary); return; }
    const html = page(summary);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }

  response.writeHead(404, { "content-type": "text/plain" });
  response.end("not found\n");
});

// LISTENS ONLY WHEN RUN DIRECTLY. `summarize` and `looksLikeTelemetry` are the
// parts with judgement in them and are worth unit-testing, and a module that
// bound a port merely because somebody imported a pure function would leave
// that test hanging forever — which is exactly what it did.
const runDirectly =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (runDirectly) {
  server.listen(port, () => {
    console.log(`telemetry receiver: http://localhost:${port}/`);
    console.log(`  point a game at:  http://localhost:${port}/collect`);
    console.log(`  writing to:       ${file}`);
    console.log("");
    console.log("  createTelemetry({ app: 'my-game', enabled: true,");
    console.log(`                    endpoint: 'http://localhost:${port}/collect' })`);
  });
}

export { summarize, looksLikeTelemetry, server };
