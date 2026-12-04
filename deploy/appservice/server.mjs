// Serves the built site on the GameBase App Service.
//
// The site is static -- every byte of it -- so this file exists for one reason:
// App Service is not a static host. The app is Linux on NODE|24-lts, which has
// no IIS to lean on (that is the Windows plan, where a web.config would do this
// job instead) and no PM2 either -- Microsoft dropped it from the Node images at
// 18, so the `pm2 serve /home/site/wwwroot` recipe every other article gives you
// is dead on this app. What the container will run is a Node process. So a Node
// process is what ships.
//
// NOT scripts/serve-site.mjs, and the difference is not tidiness. That one
// serves the REPOSITORY root, deliberately, so site/assets/skins.js can reach
// packages/arcade by the relative path it is written with; and it binds loopback
// because .git is inside the tree it serves. Both are exactly wrong here. This
// serves the built drop, where build-site.mjs has already repointed that import
// at the staged copy, and it has to answer the platform over the container
// network. Two servers because there are two trees and two threat models.
//
// Zero dependencies, node: builtins only -- the same rule the rest of this site
// is held to. The deploy is a zip of static files plus this one, nothing
// installs at startup, so nothing can fail to.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

// The payload is this file and package.json at the top, with the whole static
// drop one level down in site/ -- so the served tree is site/ and the host is
// NOT IN IT. Flattening the two together also works and was the first version
// of this file; what it buys you is /server.mjs and /package.json answering 200
// on the public site. Nothing there is secret, but a site serving its own web
// server's source reads as a mistake because it is one.
//
// SITE_ROOT overrides it, which is how the drop gets checked by hand before it
// is anybody's problem.
const root = resolve(process.env.SITE_ROOT ?? join(import.meta.dirname, "site"));

// App Service hands the port in through PORT and expects the process to be
// listening on it within a couple of minutes; the fallback is only for running
// this by hand.
const port = Number(process.env.PORT ?? 8177);

// 0.0.0.0, and this is the one line that decides whether the app comes up at
// all. The platform reaches this process from outside the container, so a
// loopback bind -- the correct default for the dev server, and what you get for
// free by leaving the argument off -- produces a container that starts cleanly,
// logs nothing wrong, and is declared unhealthy for not answering HTTP pings.
const host = "0.0.0.0";

// Only the first five are ever requested by a page: the drop also carries
// .jsx sources and the arcade's Electron .cjs files, which nothing fetches. They
// are here anyway, because "served as a download" beats "served as octet-stream"
// on the day somebody does open one.
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".jsx": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".cs": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
  res.end(body);
};

const server = createServer(async (req, res) => {
  // A static tree answers reads. Anything else is a mistake or a probe, and
  // saying so costs less than working out later why a POST got an index page.
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" });
    return res.end("method not allowed");
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return send(res, 400, "bad request");
  }
  if (pathname.endsWith("/")) pathname += "index.html";

  // Resolve first, then check the result is still under the root. Checking the
  // request string instead is how %2e%2e gets out of a served tree.
  const target = resolve(join(root, normalize(pathname)));
  if (target !== root && !target.startsWith(root + sep)) return send(res, 403, "forbidden");

  let info;
  try {
    info = await stat(target);
  } catch {
    // A REAL 404, and it stays that way. The tempting thing here is to fall back
    // to index.html the way a single-page app wants -- it is what the arcade's
    // Static Web App does through navigationFallback, and docs/STATIC-WEB-APP.md
    // already records what it cost: on a multi-page site every missing asset
    // stops being an error and becomes a silent copy of the home page. A script
    // tag that quietly receives HTML fails somewhere else entirely.
    return send(res, 404, `not found: ${pathname}`);
  }
  if (info.isDirectory()) {
    res.writeHead(302, { location: pathname.replace(/\/?$/, "/") });
    return res.end();
  }

  // Nothing on this site is content-hashed -- assets/site.js keeps its name
  // across every deploy -- so a far-future max-age would pin visitors to the
  // JavaScript of whichever release they first landed on. Revalidate every time
  // and make that cheap with an ETag: a 304 is a header exchange, and the
  // version stamped into the pages stays the version being read.
  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, { etag, "cache-control": "no-cache" });
    return res.end();
  }

  res.writeHead(200, {
    "content-type": TYPES[extname(target).toLowerCase()] ?? "application/octet-stream",
    "content-length": info.size,
    "cache-control": "no-cache",
    etag,
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(target).pipe(res);
});

server.listen(port, host, () => {
  console.log(`GameBase site: serving ${root} on ${host}:${port}`);
});
