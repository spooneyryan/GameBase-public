// Serves the project site in site/.
//
// It serves the REPOSITORY ROOT rather than site/, which looks like a mistake
// and is not: site/assets/skins.js imports the real `applySkin` out of
// packages/arcade, so the site is skinned by the library it documents instead of
// carrying a copy of the palettes. Rooted at site/, that import resolves above
// the served tree and 404s, and the page silently loses its skin picker.
//
// No dependencies, on purpose. A docs site that needs an install step before it
// can be read is a docs site nobody reads.

import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";

// SITE_ROOT serves somewhere else instead, which is how a built drop gets
// checked under the sub-path it will actually be deployed at: point it at a
// directory containing GameBase/ and ask for /GameBase/. A site that works at
// the root and breaks one level down is the classic way to find out on the day.
const root = resolve(process.env.SITE_ROOT ?? resolve(import.meta.dirname, ".."));
const landing = process.env.SITE_ROOT ? null : "/site/";
// 8177 rather than anything in the 4173/5173 range, which Vite's dev and
// preview servers claim by default -- and one of the games is a Vite app.
const port = Number(process.env.PORT ?? 8177);

// LOOPBACK ONLY, and not out of caution for its own sake. This serves the
// repository ROOT -- that is the whole point of it, so skins.js can reach
// packages/arcade -- which means `.git` is inside the served tree. Left on the
// default all-interfaces bind, `npm run site` on any shared network publishes
// this private repository's entire history to everyone on that wifi, over a URL
// nobody has to guess: /.git/config.
//
// HOST=0.0.0.0 opts out, which is worth having: checking the mobile layout from
// a real phone needs it. Do that on a network you trust, and stop the server
// afterwards.
const host = process.env.HOST ?? "127.0.0.1";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".md": "text/plain; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".cs": "text/plain; charset=utf-8",
};

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  res.end(body);
};

const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return send(res, 400, "bad request");
  }

  if (pathname === "/" && landing) {
    res.writeHead(302, { location: landing });
    return res.end();
  }
  if (pathname.endsWith("/")) pathname += "index.html";

  // Resolve, then check the result is still under the root. Checking the
  // request string instead is how `%2e%2e` gets out of a served tree.
  const target = resolve(join(root, normalize(pathname)));
  if (target !== root && !target.startsWith(root + sep)) return send(res, 403, "forbidden");

  let info;
  try {
    info = await stat(target);
  } catch {
    return send(res, 404, `not found: ${pathname}`);
  }
  if (info.isDirectory()) {
    res.writeHead(302, { location: pathname.replace(/\/?$/, "/") });
    return res.end();
  }

  res.writeHead(200, {
    "content-type": TYPES[extname(target).toLowerCase()] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": "no-cache",
  });
  createReadStream(target).pipe(res);
});

server.listen(port, host, () => {
  console.log(`serving ${root}`);
  console.log(`GameBase site  ->  http://localhost:${port}${landing ?? "/"}`);
  if (host !== "127.0.0.1") {
    console.log(`WARNING: bound to ${host}, so this repository -- including .git -- is`);
    console.log("         readable by anything else on this network.");
  }
  console.log("Ctrl+C to stop.");
});
