// Loopback-only browser wizard for the GameBase Project Builder.
//
// The browser never receives filesystem powers. It can ask for catalog
// consequences, ask the server to prepare one reviewable plan, and redeem that
// exact plan once. Every write still runs through generator.mjs.

import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join, parse, resolve } from "node:path";

import { PROJECT_ROOT, loadCatalog } from "./catalog.mjs";
import { CLONE_BUILD_COMMANDS, planCloneLinks } from "./clone-links.mjs";
import { GenerationError, planProject, requireCloneBuilt, writeProject } from "./generator.mjs";
import { resolveSelection, SelectionError } from "./resolver.mjs";

const APP_ROOT = resolve(import.meta.dirname, "app");
const STATIC_FILES = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/app.js", "app.js"],
  ["/build-profile-notice.js", "build-profile-notice.js"],
  ["/styles.css", "styles.css"],
]);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function errorBody(error) {
  if (error instanceof GenerationError || error instanceof SelectionError) {
    return { error: error.message, code: error.code ?? "selection-error" };
  }
  return { error: "The builder could not complete that request.", code: "internal-error" };
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) throw new GenerationError("Request is too large.", "request-too-large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new GenerationError("Request body is not valid JSON.", "invalid-json");
  }
}

function openBrowser(url) {
  const command = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  child.on("error", () => {});
}

/**
 * Show a directory in the operating system's file manager. Spawning is the
 * success signal: explorer.exe reports exit code 1 even when it opened the
 * window, so waiting on the exit code would call every success a failure.
 */
function revealDirectory(dir) {
  return new Promise((done, reject) => {
    const command = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
    const child = spawn(command, [dir], { detached: true, stdio: "ignore", windowsHide: true });
    child.once("error", (error) => reject(new GenerationError("Could not open the folder: " + error.message, "folder-open-failed")));
    child.once("spawn", () => {
      child.unref();
      done();
    });
  });
}

async function nearestExistingDirectory(value, cwd) {
  const requested = typeof value === "string" && value.trim() ? value : ".";
  let current = resolve(cwd, requested);
  const root = parse(current).root;
  while (true) {
    try {
      if ((await stat(current)).isDirectory()) return current;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (current === root) return root;
    current = dirname(current);
  }
}

function runPicker(command, args, { env } = {}) {
  return new Promise((done, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    let errorOutput = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { errorOutput += chunk; });
    child.once("error", (error) => reject(new GenerationError("Could not open the project-folder browser: " + error.message, "folder-picker-unavailable")));
    child.once("close", (code) => {
      if (code === 0) done(output.trim() || null);
      else if (code === 1) done(null);
      else reject(new GenerationError("The project-folder browser failed" + (errorOutput.trim() ? ": " + errorOutput.trim() : "."), "folder-picker-failed"));
    });
  });
}

// The dialog is given an owner that sits above every other window. The
// click that asks for it happens in the browser, and Windows does not let
// a process started in the background take the foreground from the window
// somebody is using: with no owner the chooser opened behind the browser,
// with no taskbar button either, and Browse looked like it did nothing.
// An owned window always stays above its owner, so a topmost owner puts
// the chooser in front. The owner is one transparent pixel off the screen.
export const WINDOWS_FOLDER_PICKER = `Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Opacity = 0
$owner.Show()
$owner.Activate()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Select or create the project folder'
$dialog.ShowNewFolderButton = $true
$initial = [Environment]::GetEnvironmentVariable('GAMEBASE_BUILDER_INITIAL_DIR')
if ($initial) { $dialog.SelectedPath = $initial }
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) }
$dialog.Dispose()
$owner.Dispose()`;

/** Open the operating system's folder chooser without exposing file contents. */
export async function chooseProjectDirectory({ initialDir, cwd = process.cwd() } = {}) {
  const initial = await nearestExistingDirectory(initialDir, cwd);
  if (process.platform === "win32") {
    return runPicker("powershell.exe", ["-NoProfile", "-STA", "-Command", WINDOWS_FOLDER_PICKER], {
      env: { GAMEBASE_BUILDER_INITIAL_DIR: initial },
    });
  }
  if (process.platform === "darwin") {
    return runPicker("/usr/bin/osascript", ["-e", 'POSIX path of (choose folder with prompt "Select or create the project folder")']);
  }
  return runPicker("zenity", ["--file-selection", "--directory", "--title=Select or create the project folder", "--filename=" + initial + "/"]);
}

/**
 * Whether this machine has ever been given a credential for the GameBase feed.
 * It only chooses which of two visible options the wizard starts on, so it
 * looks for the line a sign-in leaves behind and never at what the line holds.
 * Somebody who has signed in probably wants the feed; somebody who has not
 * would be handed a project that cannot install.
 */
export async function hasFeedSignIn({
  rootDir = PROJECT_ROOT,
  userConfig = process.env.NPM_CONFIG_USERCONFIG || join(homedir(), ".npmrc"),
} = {}) {
  try {
    const route = await readFile(resolve(rootDir, "templates/game/.npmrc"), "utf8");
    // npm keys a credential by the registry's address without its scheme,
    // and a sign-in may record it with or without the trailing `registry/`.
    const registry = route.match(/^@ccllc:registry=https?:(\/\/\S+?)(?:registry\/)?\s*$/m)?.[1];
    if (!registry) return false;
    const lines = (await readFile(userConfig, "utf8")).split(/\r?\n/);
    return lines.some((line) => line.trim().startsWith(registry) && /:(_authToken|_password|_auth)\s*=/.test(line));
  } catch {
    return false;
  }
}

function publicCatalog(catalog, { packagesFrom, packagesFromReason }) {
  return {
    schemaVersion: catalog.schemaVersion,
    groups: catalog.groups,
    shells: catalog.shells,
    packageOrigins: catalog.packageOrigins,
    packagesFrom,
    packagesFromReason,
    // Shown beside the clone option so the choice names a real folder. It is
    // this server's own location, which the person launching it already knows.
    cloneDirectory: PROJECT_ROOT,
    features: catalog.features.map(({ id, group, label, summary, supportedShells, requires }) => ({
      id, group, label, summary, supportedShells, requires,
    })),
  };
}

function reviewId(plan) {
  return createHash("sha256")
    .update(JSON.stringify(plan.summary))
    .update(randomBytes(16))
    .digest("hex");
}

export async function startBuilderServer({
  host = "127.0.0.1",
  port = 0,
  cwd = process.cwd(),
  open = true,
  shutdownAfterGeneration = true,
  quiet = false,
  pickDirectory = chooseProjectDirectory,
  openDirectory = revealDirectory,
  packagesFrom,
  feedSignedIn = hasFeedSignIn,
} = {}) {
  if (host !== "127.0.0.1") throw new GenerationError("The builder server only binds to 127.0.0.1.", "unsafe-host");
  const catalog = await loadCatalog();
  // Which option the page starts on. Both stay on screen; this is a default.
  let packagesFromReason = "Chosen when the builder was started.";
  if (!packagesFrom) {
    const signedIn = await feedSignedIn();
    packagesFrom = signedIn ? "feed" : "clone";
    packagesFromReason = signedIn
      ? "Chosen for you because this machine has signed in to the feed before."
      : "Chosen for you because this machine has never signed in to the feed.";
  }
  if (!catalog.packageOrigins.some((origin) => origin.id === packagesFrom)) {
    throw new GenerationError("Unknown package origin " + packagesFrom, "invalid-arguments");
  }
  const originOf = (body) => typeof body.packagesFrom === "string" ? body.packagesFrom : packagesFrom;
  const token = randomBytes(24).toString("base64url");
  const reviewedPlans = new Map();
  let generated = false;
  /** The folder this run created — the only path the reveal endpoint will ever open. */
  let createdDir = null;
  let closeTimer = null;
  let pickerOpen = false;
  let origin = "";

  const server = createServer(async (request, response) => {
    response.setHeader("cache-control", "no-store");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
    const url = new URL(request.url ?? "/", origin);

    try {
      if (request.method === "GET" && STATIC_FILES.has(url.pathname)) {
        const file = STATIC_FILES.get(url.pathname);
        const body = await readFile(resolve(APP_ROOT, file));
        response.writeHead(200, { "content-type": TYPES[extname(file)] });
        response.end(body);
        return;
      }

      if (!url.pathname.startsWith("/api/")) {
        json(response, 404, { error: "Not found." });
        return;
      }
      // /api/done may arrive as a beacon on page close, which cannot carry a
      // custom header — for that one endpoint the token may ride the URL.
      const providedToken = request.headers["x-gamebase-token"] ??
        (url.pathname === "/api/done" ? url.searchParams.get("token") : null);
      if (providedToken !== token) {
        json(response, 403, { error: "This builder link is not valid.", code: "invalid-token" });
        return;
      }
      if (request.method === "POST" && request.headers.origin !== origin) {
        json(response, 403, { error: "Request origin was refused.", code: "invalid-origin" });
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/catalog") {
        json(response, 200, publicCatalog(catalog, { packagesFrom, packagesFromReason }));
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/browse") {
        if (pickerOpen) throw new GenerationError("The project-folder browser is already open.", "folder-picker-open");
        const body = await readJson(request);
        pickerOpen = true;
        try {
          const path = await pickDirectory({ initialDir: body.initialDir, cwd });
          json(response, 200, path ? { path, cancelled: false } : { path: null, cancelled: true });
        } finally {
          pickerOpen = false;
        }
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/resolve") {
        const body = await readJson(request);
        const selection = resolveSelection(catalog, { featureIds: body.featureIds, packagesFrom: originOf(body) });
        if (selection.packagesFrom.id === "clone") {
          // Said while the choices are still being made, not at the last
          // step: a compile takes a moment and can run while they choose.
          const npmPackages = selection.packages.filter((pkg) => pkg.ecosystem === "npm");
          const links = await planCloneLinks({
            rootDir: PROJECT_ROOT,
            targetDir: cwd,
            catalog,
            npmNames: npmPackages.map((pkg) => pkg.name),
          });
          selection.cloneBuild = { directory: PROJECT_ROOT, commands: CLONE_BUILD_COMMANDS, compiled: links.compiled, unbuilt: links.unbuilt };
        }
        json(response, 200, selection);
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/plan") {
        if (generated) throw new GenerationError("This one-shot builder has already generated a project.", "already-generated");
        const body = await readJson(request);
        const plan = await planProject({
          targetDir: body.targetDir,
          displayName: body.displayName,
          shellId: "auto",
          featureIds: body.featureIds,
          packagesFrom: originOf(body),
          cwd,
          catalog,
        });
        // A plan that cannot be created is not offered for review.
        requireCloneBuilt(plan);
        reviewedPlans.clear();
        const id = reviewId(plan);
        reviewedPlans.set(id, plan);
        json(response, 200, { reviewId: id, plan: plan.summary });
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/generate") {
        if (generated) throw new GenerationError("This one-shot builder has already generated a project.", "already-generated");
        const body = await readJson(request);
        const plan = reviewedPlans.get(body.reviewId);
        if (!plan) throw new GenerationError("Review the current choices before generating.", "review-required");
        // Consume before writing. A failed write can be reviewed again, but the
        // same browser request cannot accidentally double-submit it.
        reviewedPlans.delete(body.reviewId);
        try {
          const result = await writeProject(plan);
          generated = true;
          createdDir = result.targetDir;
          json(response, 201, { result });
          // The success page may still want the reveal endpoint, so shutdown
          // waits for its /api/done (or the safety timer, for a tab that
          // closed without saying so). Write authority is already released
          // either way — `generated` is what gates that, not the process.
          if (shutdownAfterGeneration) {
            closeTimer = setTimeout(() => server.close(), 15 * 60 * 1000);
            closeTimer.unref();
          }
        } catch (error) {
          reviewedPlans.set(body.reviewId, plan);
          throw error;
        }
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/open-created") {
        // Deliberately no path in the request: the browser may reveal the
        // folder this run just wrote, never anywhere else.
        if (!generated || !createdDir) {
          throw new GenerationError("Nothing has been generated yet.", "nothing-generated");
        }
        await openDirectory(createdDir);
        json(response, 200, { opened: true, path: createdDir });
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/done") {
        // The success page is finished with this run. Closing is polite and
        // only applies to the interactive one-shot flow.
        const closing = Boolean(shutdownAfterGeneration && generated);
        json(response, 200, { closing });
        if (closing) {
          if (closeTimer) clearTimeout(closeTimer);
          setTimeout(() => server.close(), 300);
        }
        return;
      }

      json(response, 404, { error: "Not found." });
    } catch (error) {
      if (!(error instanceof GenerationError || error instanceof SelectionError)) console.error(error);
      const known = error instanceof GenerationError || error instanceof SelectionError;
      const status = error.code === "target-not-empty" ? 409 : known ? 400 : 500;
      json(response, status, errorBody(error));
    }
  });

  await new Promise((ready, reject) => {
    server.once("error", reject);
    server.listen(port, host, ready);
  });
  const address = server.address();
  origin = `http://${host}:${address.port}`;
  const url = `${origin}/?token=${encodeURIComponent(token)}`;
  if (!quiet) {
    console.log("GameBase Project Builder is ready:");
    console.log("  " + url);
    console.log("");
    console.log("The link works only on this machine and only for this run. Press Ctrl+C to stop.");
  }
  if (open) openBrowser(url);

  return {
    server,
    host,
    port: address.port,
    origin,
    url,
    token,
    close: () => new Promise((done, reject) => server.close((error) => error ? reject(error) : done())),
  };
}
