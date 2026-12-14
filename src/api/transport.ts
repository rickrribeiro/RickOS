import { t } from '../i18n'
/**
 * HTTP transport to the rickOS server — the same on desktop (Electron) and web.
 *  - desktop: the preload exposes `window.desktop.serverUrl` (the embedded server)
 *  - web: same origin (the server serves the front; Vite proxies /api in dev)
 */

/**
 * Autenticação: SESSÃO POR COOKIE (HttpOnly, SameSite=Strict), aberta em POST /api/session com a
 * chave de acesso. O front nunca guarda nem envia token: nada em localStorage, header ou URL.
 * Tudo é mesma origem: a web é servida pelo servidor (ou o Vite faz proxy de /api) e o desktop
 * carrega a interface do próprio servidor local (o main do Electron abre a sessão por ele).
 */
export function serverBase(): string {
  return ''
}

/**
 * Erros que o SERVIDOR devolveu (validação, regra de negócio ou falha já registrada lá): o log de erros do front
 * não os registra de novo (Fase 7.1). WeakSet em vez de subclasse: o erro continua exatamente o mesmo `Error`.
 */
const errosDoServidor = new WeakSet<object>()
export const veioDoServidor = (e: unknown): boolean => !!e && typeof e === 'object' && errosDoServidor.has(e)
function doServidor(mensagem: string): Error {
  const e = new Error(mensagem)
  errosDoServidor.add(e)
  return e
}

/** Fired when the server rejects the session, so the app can show the login screen. */
export const UNAUTHORIZED_EVENT = 'rickos:unauthorized'

/** Há sessão válida? (GET /api/session — nunca chama IA nem toca dados.) */
export async function sessaoAtiva(): Promise<boolean> {
  try {
    const r = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
    const j = (await r.json()) as { autenticado?: boolean }
    return !!j.autenticado
  } catch {
    return true // servidor fora não é problema de autenticação
  }
}

/** Troca a chave de acesso por uma sessão (cookie). A chave não fica guardada no navegador. */
export async function entrar(chave: string): Promise<'ok' | 'invalida' | 'bloqueado'> {
  const r = await fetch('/api/session', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chave }) })
  return r.ok ? 'ok' : r.status === 429 ? 'bloqueado' : 'invalida'
}

/**
 * Encerra a sessão do rickOS neste navegador/dispositivo: o servidor invalida a sessão e apaga o cookie
 * (HttpOnly). Não há token guardado no cliente. Não toca em integrações (a conta ChatGPT, por exemplo,
 * continua conectada: desconectá-la é outra ação, em Integrações).
 */
export async function sair(): Promise<void> {
  await fetch('/api/session', { method: 'DELETE', credentials: 'same-origin' }).catch(() => undefined)
}

/** Sair e voltar ao fluxo de autenticação: recarregar fecha o SSE e o AuthGate pede a chave de novo. */
export async function sairDoRickos(recarregar: () => void = () => window.location.reload()): Promise<void> {
  await sair()
  recarregar()
}

export async function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  // JSON can't carry `undefined` (some handlers treat undefined as "keep" and null as
  // "clear"), so send the indices of undefined args and let the server restore them.
  const undef: number[] = []
  args.forEach((a, i) => {
    if (a === undefined) undef.push(i)
  })
  const res = await fetch(`/api/rpc/${encodeURIComponent(channel)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ args, undef })
  })
  if (res.status === 401) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
    throw doServidor(t('api.naoAutorizado'))
  }
  const json = (await res.json()) as { ok: boolean; result?: T; error?: string }
  if (!json.ok) throw doServidor(json.error || t('api.falhaEm', { channel }))
  return json.result as T
}

// ── Push events (SSE) ─────────────────────────────────────────────────────────
type Listener = (payload: unknown) => void
const listeners = new Map<string, Set<Listener>>()
let source: EventSource | null = null
const reconnectListeners = new Set<() => void>()
let everOpened = false

function ensureSource(): void {
  if (source) return
  source = new EventSource('/api/events') // mesma origem: o cookie de sessão vai sozinho
  // O EventSource reconecta sozinho (ex.: servidor reiniciou). Eventos perdidos nesse
  // intervalo não voltam: quem depende deles recarrega o estado ao reconectar.
  source.onopen = () => {
    if (everOpened) reconnectListeners.forEach((fn) => fn())
    everOpened = true
  }
  source.onmessage = (ev) => {
    try {
      const { channel, payload } = JSON.parse(ev.data) as { channel: string; payload: unknown }
      listeners.get(channel)?.forEach((fn) => fn(payload))
    } catch {
      // malformed event — ignore
    }
  }
}

export function subscribe(channel: string, fn: Listener): () => void {
  ensureSource()
  let set = listeners.get(channel)
  if (!set) {
    set = new Set()
    listeners.set(channel, set)
  }
  set.add(fn)
  return () => {
    set?.delete(fn)
  }
}

/** Chamado quando a conexão de eventos volta depois de cair (não na primeira conexão). */
export function onReconnect(fn: () => void): () => void {
  ensureSource()
  reconnectListeners.add(fn)
  return () => {
    reconnectListeners.delete(fn)
  }
}

/** URL de um endpoint que devolve arquivo (mesma origem; a sessão vai no cookie, nunca na URL). */
export function downloadUrl(pathname: string): string {
  return pathname
}

/** URL de um caminho com query string (mesma origem; sem credencial na URL). */
export function authedUrl(pathWithQuery: string): string {
  return pathWithQuery
}
