// Reference desktop bridge for Electron.
//
// `createPresentation` prefers a native bridge over the DOM Fullscreen API,
// because a wrapper can put the real window into full screen — which keeps the
// OS chrome behaving correctly and survives a reload. Wire it up with:
//
//   new BrowserWindow({ webPreferences: {
//     preload: require.resolve("@ccllc/arcade/desktop/electron-preload.cjs"),
//     contextIsolation: true, sandbox: true, nodeIntegration: false,
//   }})
//
// and in the main process, `registerArcadeDesktop(window)` from
// `electron-main.cjs`. Nothing here exposes Node to the page: the bridge is
// five named IPC channels and no general invoke.

const { contextBridge, ipcRenderer } = require("electron");

const CHANNEL = {
  isFullscreen: "arcade:is-fullscreen",
  setFullscreen: "arcade:set-fullscreen",
  changed: "arcade:fullscreen-changed",
  getBounds: "arcade:get-bounds",
  setBounds: "arcade:set-bounds",
};

let fullscreen = ipcRenderer.sendSync(CHANNEL.isFullscreen) === true;
let bounds = ipcRenderer.sendSync(CHANNEL.getBounds) || { width: 0, height: 0 };
const listeners = new Set();

ipcRenderer.on(CHANNEL.changed, (_event, value) => {
  fullscreen = value === true;
  for (const listener of listeners) listener(fullscreen);
});

contextBridge.exposeInMainWorld("arcadeDesktop", {
  platform: process.platform,
  isFullscreen: () => fullscreen,
  setFullscreen: (value) => ipcRenderer.invoke(CHANNEL.setFullscreen, value === true),
  onChange: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getBounds: () => ({ ...bounds }),
  setBounds: (next) => {
    if (!next || !Number.isFinite(next.width) || !Number.isFinite(next.height)) return;
    bounds = { width: Math.round(next.width), height: Math.round(next.height) };
    ipcRenderer.send(CHANNEL.setBounds, bounds);
  },
});
