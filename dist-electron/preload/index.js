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
  openExternal: (url) => electron.ipcRenderer.send("desktop:openExternal", url),
  /** Captura de abas do Safari (LK-308): só no app desktop do macOS (na web não existe). */
  safari: process.platform === "darwin" ? {
    estado: () => electron.ipcRenderer.invoke("desktop:safari:estado"),
    ler: (ids) => electron.ipcRenderer.invoke("desktop:safari:ler", ids),
    mostrar: (id) => electron.ipcRenderer.invoke("desktop:safari:mostrar", id),
    fechar: (pedidos) => electron.ipcRenderer.invoke("desktop:safari:fechar", pedidos)
  } : void 0
};
electron.contextBridge.exposeInMainWorld("desktop", desktop);
