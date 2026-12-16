import { app, BrowserWindow, dialog, ipcMain, shell, globalShortcut, Notification, safeStorage, session, type IpcMainEvent } from 'electron'
import fs from 'fs'
import { join } from 'path'
import { registrarSafari } from './safari'

import { decidirServidor, mesmaOrigem, modoDesktop, pastaDaChave, pastaDoPerfil, permissaoPermitida, urlExternaPermitida, type Saude } from './servidor'

/**
 * The desktop app is a client of the rickOS server — same as the web version (decisões em ./servidor.ts):
 *  - app instalado = cliente do Stable: conecta ao Stable (RICKOS_SERVER_URL ou 127.0.0.1:4318) que se
 *    identifica como stable; se não houver, mostra o erro e NÃO abre o banco (nunca há servidor embutido).
 *  - `npm run dev` = Development: conecta ao servidor Development que o próprio `npm run dev` sobe (espera
 *    até ele responder). O Electron nunca embute servidor nem carrega o código do banco.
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

/** Em Development o `npm run dev` sobe servidor e app juntos: o app espera o servidor responder (até 90 s). */
const ESPERA_DEV_MS = 90_000

async function ensureServer(): Promise<void> {
  if (erroDeInicio) throw new Error(erroDeInicio)
  const limite = Date.now() + (modo === 'development' ? ESPERA_DEV_MS : 0)
  for (;;) {
    const d = await decidirServidor(modo, process.env, sondar)
    if (d.tipo === 'conectar') {
      serverUrl = d.url
      chave ||= chaveLocal()
      return
    }
    if (!d.ausente || Date.now() >= limite) throw new Error(d.motivo)
    await new Promise((r) => setTimeout(r, 500))
  }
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
 * with its own key.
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

/** A interface vem do próprio servidor (mesma origem da API): nada de file:// nem Origin "null". */
const uiUrl = (): string => RENDERER_DEV || `${serverUrl}/`

/** Todo IPC só aceita mensagens da própria interface (nunca de iframes ou páginas de outra origem). */
const daInterface = (e: IpcMainEvent): boolean => mesmaOrigem(e.senderFrame?.url, uiUrl())
const abrirFora = (url: unknown): void => {
  if (urlExternaPermitida(url)) void shell.openExternal(url)
}

// Sync IPC used by the preload to learn where the server is (before the page runs).
ipcMain.on('desktop:serverUrl', (e) => {
  e.returnValue = daInterface(e) ? serverUrl : ''
})
ipcMain.on('desktop:notify', (e, title: unknown, body: unknown) => {
  if (!daInterface(e) || typeof title !== 'string' || typeof body !== 'string') return
  try {
    // silent: o renderer toca o som do rickOS (com liga/desliga no sino)
    if (Notification.isSupported()) new Notification({ title: title.slice(0, 256), body: body.slice(0, 2048), silent: true }).show()
  } catch {
    // ignore
  }
})
ipcMain.on('desktop:openExternal', (e, url: unknown) => {
  if (daInterface(e)) abrirFora(url)
})
// Selo do ícone do app (Dock no macOS). Fora do macOS só há contador numérico: usa o número do texto, se houver.
ipcMain.on('desktop:setBadge', (e, text: unknown) => {
  if (!daInterface(e) || typeof text !== 'string') return
  const selo = text.slice(0, 8)
  try {
    if (process.platform === 'darwin') app.dock?.setBadge(selo)
    else app.setBadgeCount(Number.parseInt(selo.replace(/\D/g, ''), 10) || 0)
  } catch {
    // ignore
  }
})

// Qualquer conteúdo web do app: sem <webview>, sem janelas novas (links vão para o navegador do sistema).
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (ev) => ev.preventDefault())
  contents.setWindowOpenHandler(({ url }) => {
    abrirFora(url)
    return { action: 'deny' }
  })
})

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
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true
    }
  })

  win.on('ready-to-show', () => win.show())
  // a janela só navega dentro da própria origem; o resto abre no navegador do sistema
  win.webContents.on('will-navigate', (e, url) => {
    if (!mesmaOrigem(url, uiUrl())) {
      e.preventDefault()
      abrirFora(url)
    }
  })
  void win.loadURL(uiUrl())
}

app.whenReady().then(async () => {
  // Permissões do Chromium: só as que a interface usa, só para a origem dela; o resto é negado.
  session.defaultSession.setPermissionRequestHandler((wc, permissao, responder, detalhes) =>
    responder(permissaoPermitida(permissao, detalhes.requestingUrl || wc?.getURL(), uiUrl()))
  )
  session.defaultSession.setPermissionCheckHandler((_wc, permissao, origem) => permissaoPermitida(permissao, origem, uiUrl()))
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
}).catch((e) => console.error('[rickOS] inicialização:', e))

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})

app.on('window-all-closed', () => {
  // On macOS the app stays alive (Dock). O app não tem servidor próprio: fechar nunca afeta o banco.
  if (process.platform !== 'darwin') app.quit()
})
