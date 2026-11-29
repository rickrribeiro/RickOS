"use strict";
const electron = require("electron");
const serverUrl = electron.ipcRenderer.sendSync("desktop:serverUrl");
const desktop = {
  serverUrl,
  onQuickCapture: (cb) => {
    const listener = () => cb();
    electron.ipcRenderer.on("quick-capture:open", listener);
    return () => {
      electron.ipcRenderer.removeListener("quick-capture:open", listener);
    };
  },
  notify: (title, body) => electron.ipcRenderer.send("desktop:notify", title, body),
  openExternal: (url) => electron.ipcRenderer.send("desktop:openExternal", url)
};
electron.contextBridge.exposeInMainWorld("desktop", desktop);
