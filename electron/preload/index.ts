import { contextBridge, ipcRenderer } from 'electron'

/**
 * Desktop-only bridge. All data goes through the rickOS server over HTTP
 * (src/api/createApi.ts) — the same path the web version uses. This exposes only
 * what a browser can't do: global shortcut, native notifications, system browser.
 */
const serverUrl = ipcRenderer.sendSync('desktop:serverUrl') as string

const desktop = {
  serverUrl,
  onQuickCapture: (cb: () => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('quick-capture:open', listener)
    return () => {
      ipcRenderer.removeListener('quick-capture:open', listener)
    }
  },
  notify: (title: string, body: string) => ipcRenderer.send('desktop:notify', title, body),
  openExternal: (url: string) => ipcRenderer.send('desktop:openExternal', url),
  setBadge: (text: string) => ipcRenderer.send('desktop:setBadge', text),
  /** Captura de abas do Safari (LK-308): só no app desktop do macOS (na web não existe). */
  safari:
    process.platform === 'darwin'
      ? {
          estado: () => ipcRenderer.invoke('desktop:safari:estado'),
          ler: (ids: number[]) => ipcRenderer.invoke('desktop:safari:ler', ids),
          mostrar: (id: number) => ipcRenderer.invoke('desktop:safari:mostrar', id),
          fechar: (pedidos: Array<{ janelaId: number; url: string; titulo: string }>) => ipcRenderer.invoke('desktop:safari:fechar', pedidos)
        }
      : undefined
}

contextBridge.exposeInMainWorld('desktop', desktop)

export type DesktopAPI = typeof desktop
