import { app, BrowserWindow, dialog, ipcMain, shell, globalShortcut, Notification, safeStorage, session } from 'electron'
import fs from 'fs'
import { join } from 'path'
import { startServer, StartedServer } from '../../server/index'
import { registrarSafari } from './safari'

import { decidirServidor, modoDesktop, pastaDaChave, pastaDoPerfil, urlDoServidor, type Saude } from './servidor'

/**
 * The desktop app is a client of the rickOS server — same as the web version (decisões em ./servidor.ts):
 *  - app instalado = cliente do Stable: conecta ao Stable (RICKOS_SERVER_URL ou 127.0.0.1:4318) que se
 *    identifica como stable; se não houver, mostra o erro e NÃO abre o banco (nunca há servidor embutido).
 *  - `npm run dev` = Development: reusa um servidor Development ou embute um sobre a pasta sintética.
 * O perfil do Chromium fica fora da pasta de dados (um por ambiente).
 * Only native things stay here: window, global shortcut, notifications, openExternal.
 */
let modo: ReturnType<typeof modoDesktop> = 'stable'
let erroDeInicio: string | null = null
try {
  modo = modoDesktop(process.env, app.isPackaged)
  // antes do ready: o Chromium cria o perfil na primeira escrita
  app.setPath('userData', pastaDoPerfil(modo, process.env))
} catch (e) {
  erroDeInicio = e instanceof Error ? e.message : String(e)
}
let serverUrl = ''
/** Chave de acesso do servidor: SÓ neste processo (nunca vai ao renderer). */
let chave = process.env.RICKOS_TOKEN || ''
let embedded: StartedServer | null = null
const RENDERER_DEV = process.env['ELECTRON_RENDERER_URL'] || ''

/** Chave local do servidor deste modo (mesmo usuário): só o access.key, nunca dados. */
function chaveLocal(): string {
  try {
    return fs.readFileSync(join(pastaDaChave(modo, process.env), 'access.key'), 'utf8').trim()
  } catch {
    return ''
  }
}

async function sondar(url: string): Promise<Saude | null> {
  try {
    const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1500) })
    try {
      return (await r.json()) as Saude
    } catch {
      return {}
    }
  } catch {
    return null
  }
}

async function ensureServer(): Promise<void> {
  if (erroDeInicio) throw new Error(erroDeInicio)
  const d = await decidirServidor(modo, process.env, sondar)
  if (d.tipo === 'erro') throw new Error(d.motivo)
  if (d.tipo === 'conectar') {
    serverUrl = d.url
    chave ||= chaveLocal()
    return
  }
  // Development sem servidor: embute um (a pasta passa pela política de server/ambiente.ts — sintética).
  // Em dev, o renderer vem do Vite (proxy de /api): só essa origem a mais é permitida.
  const porta = Number(new URL(urlDoServidor(modo, process.env)).port)
  embedded = await startServer({ port: porta, host: '127.0.0.1', token: '', staticDir: join(__dirname, '../../dist') }, { origensExtras: RENDERER_DEV ? [new URL(RENDERER_DEV).origin] : [] })
  serverUrl = embedded.url
  chave = embedded.chave
}

/**
 * Abre a sessão do navegador da janela: troca a chave por um cookie HttpOnly no servidor e grava
 * esse cookie no armazenamento da janela, para a origem da interface. O renderer não vê a chave.
 */
async function abrirSessao(uiUrl: string): Promise<void> {
  if (!chave) throw new Error('chave de acesso indisponível')
  const res = await fetch(`${serverUrl}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chave }) })
  if (!res.ok) throw new Error(`sessão recusada (HTTP ${res.status})`)
  for (const c of res.headers.getSetCookie()) {
    const [par] = c.split(';')
    const i = par.indexOf('=')
    const maxAge = Number(/Max-Age=(\d+)/i.exec(c)?.[1] ?? 0)
    await session.defaultSession.cookies.set({ url: uiUrl, name: par.slice(0, i), value: decodeURIComponent(par.slice(i + 1)), httpOnly: true, sameSite: 'strict', expirationDate: Date.now() / 1000 + maxAge })
  }
}

async function rpc<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = await fetch(`${serverUrl}/api/rpc/${channel}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(chave ? { Authorization: `Bearer ${chave}` } : {}) },
    body: JSON.stringify({ args })
  })
  const j = (await res.json()) as { ok: boolean; result: T; error?: string }
  if (!j.ok) throw new Error(j.error)
  return j.result
}

/**
 * One-time: secrets the old build encrypted with the OS keychain (safeStorage) can
 * only be read here. Decrypt them and save through the server, which re-encrypts
 * with its own key — works for the embedded server and for one already running.
 */
async function migrateLegacySecrets(): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) return
  const legacy = await rpc<Record<string, string>>('settings:legacySecrets')
  for (const [key, b64] of Object.entries(legacy)) {
    try {
      await rpc('settings:set', key, safeStorage.decryptString(Buffer.from(b64, 'base64')))
    } catch {
      // not decryptable on this machine — leave it
    }
  }
}

// Sync IPC used by the preload to learn where the server is (before the page runs).
ipcMain.on('desktop:serverUrl', (e) => {
  e.returnValue = serverUrl
})
ipcMain.on('desktop:notify', (_e, title: string, body: string) => {
  try {
    // silent: o renderer toca o som do rickOS (com liga/desliga no sino)
    if (Notification.isSupported()) new Notification({ title, body, silent: true }).show()
  } catch {
    // ignore
  }
})
ipcMain.on('desktop:openExternal', (_e, url: string) => {
  if (/^https?:\/\//i.test(url) || url.startsWith('mailto:')) void shell.openExternal(url)
})

/** A interface vem do próprio servidor (mesma origem da API): nada de file:// nem Origin "null". */
const uiUrl = (): string => RENDERER_DEV || `${serverUrl}/`

// Captura de abas do Safari (LK-308): só macOS, só pela própria interface do rickOS.
registrarSafari(uiUrl)

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#18181b',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      nodeIntegration: false,
      contextIsolation: true
    }
  })

  win.on('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // a janela só navega dentro da própria origem; o resto abre no navegador do sistema
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== new URL(uiUrl()).origin) {
      e.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })
  void win.loadURL(uiUrl())
}

app.whenReady().then(async () => {
  try {
    await ensureServer()
    await abrirSessao(uiUrl())
    await migrateLegacySecrets().catch((e) => console.error('[rickOS] migração de segredos:', e))
  } catch (e) {
    // sem servidor confiável não há janela: nada de abrir o banco nem de conectar a outro ambiente
    const motivo = e instanceof Error ? e.message : String(e)
    console.error('[rickOS] não foi possível iniciar:', motivo)
    dialog.showErrorBox(`rickOS (${modo})`, motivo)
    app.exit(1)
    return
  }
  createWindow()

  // Global quick-capture: focus the window and open the capture modal
  globalShortcut.register('CommandOrControl+Shift+Space', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    win.webContents.send('quick-capture:open')
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  // On macOS the app stays alive (Dock). Elsewhere quitting goes through before-quit, which waits for the server.
  if (process.platform !== 'darwin') app.quit()
})

// N3: com servidor embutido (só Development), o app só termina depois que o servidor fecha e grava o banco.
// Se o fechamento falha ou passa de 10 s, sai com código 1 (o banco fica no último estado gravado).
let encerrando = false
app.on('before-quit', (e) => {
  if (!embedded || encerrando) return
  e.preventDefault()
  encerrando = true
  const limite = setTimeout(() => {
    console.error('[rickOS] o servidor embutido não fechou em 10 s; saindo sem confirmar a última gravação.')
    app.exit(1)
  }, 10_000)
  embedded.close().then(
    () => {
      clearTimeout(limite)
      app.exit(0)
    },
    (err: unknown) => {
      clearTimeout(limite)
      console.error('[rickOS] falha ao fechar o servidor embutido:', err instanceof Error ? err.message : err)
      app.exit(1)
    }
  )
})
