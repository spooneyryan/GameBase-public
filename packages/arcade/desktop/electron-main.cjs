// Main-process half of the desktop bridge. Call `registerArcadeDesktop(window)`
// once per BrowserWindow, after creating it.
//
// The renderer half is `electron-preload.cjs`. Together they let
// `createPresentation` drive the real window instead of the DOM Fullscreen API,
// and let it remember a windowed size across full-screen round trips — which is
// the gap in Pinball's desktop build today, where the window is a hardcoded
// 1600x1000 with no bounds memory.

const { ipcMain } = require("electron");

const CHANNEL = {
  isFullscreen: "arcade:is-fullscreen",
  setFullscreen: "arcade:set-fullscreen",
  changed: "arcade:fullscreen-changed",
  getBounds: "arcade:get-bounds",
  setBounds: "arcade:set-bounds",
};

let installed = false;

/** Handlers are global, so install them once and resolve the window per event. */
function installHandlers() {
  if (installed) return;
  installed = true;
  const { BrowserWindow } = require("electron");
  const windowFor = (event) => BrowserWindow.fromWebContents(event.sender);

  ipcMain.on(CHANNEL.isFullscreen, (event) => {
    event.returnValue = windowFor(event)?.isFullScreen() ?? false;
  });

  ipcMain.on(CHANNEL.getBounds, (event) => {
    const bounds = windowFor(event)?.getBounds();
    event.returnValue = bounds ? { width: bounds.width, height: bounds.height } : { width: 0, height: 0 };
  });

  ipcMain.handle(CHANNEL.setFullscreen, (event, value) => {
    windowFor(event)?.setFullScreen(value === true);
  });

  ipcMain.on(CHANNEL.setBounds, (event, next) => {
    const window = windowFor(event);
    if (!window || window.isFullScreen()) return;
    if (!Number.isFinite(next?.width) || !Number.isFinite(next?.height)) return;
    window.setBounds({ width: Math.round(next.width), height: Math.round(next.height) });
  });
}

function registerArcadeDesktop(window) {
  installHandlers();
  const notify = (value) => {
    if (!window.isDestroyed()) window.webContents.send(CHANNEL.changed, value);
  };
  window.on("enter-full-screen", () => notify(true));
  window.on("leave-full-screen", () => notify(false));
  return window;
}

module.exports = { registerArcadeDesktop, ARCADE_CHANNELS: CHANNEL };
