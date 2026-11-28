import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'
import { dataDir } from '../../config'
import { broadcast } from '../../events'
import { tt } from '../../i18n'
import { cifrarBlob, decifrarBlob } from '../../services/secrets'
import { chaveEmArquivoPermitida, cofreDoSistema } from './cofre'
import type { EstadoChatgpt, ModeloChatgpt } from '../../../shared/chatgpt'

/**
 * "Sign in with ChatGPT" (uso do plano ChatGPT para apps open-source e projetos pessoais que rodam
 * localmente), seguindo o fluxo OFICIAL documentado em developers.openai.com/siwc:
 *  - registro dinâmico pelo próprio authorize (`client_id=dynamic_agent_client` + `agent_name_hint` +
 *    `ext_agent_host_id`); o callback devolve o client_id emitido (`oaiapp_…`), guardado e reusado;
 *  - PKCE S256, `state` e `nonce` novos a cada tentativa; callback em loopback `127.0.0.1` (nunca
 *    `localhost`), mesmo `redirect_uri` no authorize e na troca do código;
 *  - escopos de identidade + `offline_access resource.invoke chatgpt.tokens.use.direct`; inferência
 *    só se o escopo `chatgpt.tokens.use.direct` veio concedido;
 *  - id_token validado (assinatura pelo JWKS do discovery, iss, aud = client_id emitido, exp, nonce);
 *  - access token de 1 h; refresh com rotação do refresh token, serializado; revogação no sair.
 * Tokens: SÓ neste processo (servidor/main do Electron), num arquivo cifrado (AES-GCM com a chave do
 * app) gravado de forma atômica com permissão 0600. Nunca vão ao renderer/PWA, ao banco, a logs nem a
 * URLs (por isso o authorize nunca leva `id_token_hint`: a URL passa pelo front para abrir o navegador).
 * Nada de endpoints privados do ChatGPT, cookies, scraping nem credenciais do Codex.
 */
export const AUTH = 'https://auth.openai.com'
export const AUTHORIZE = `${AUTH}/api/accounts/authorize`
export const TOKEN = `${AUTH}/api/accounts/oauth/token`
export const DISCOVERY = `${AUTH}/.well-known/openid-configuration`
export const API = 'https://api.openai.com/v1'
export const ESCOPOS = ['openid', 'profile', 'email', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct']
export const ESCOPO_PLANO = 'chatgpt.tokens.use.direct'
export const NOME_APP = 'rickOS'
const PORTA_PADRAO = 1455
const CAMINHO_CALLBACK = '/auth/callback'
const EXPIRA_CONEXAO_MS = 10 * 60_000
const MARGEM_REFRESH_MS = 2 * 60_000
/** Erros de refresh que tornam o refresh token inutilizável (errors-and-recovery). */
const REFRESH_TERMINAL = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'])

// ── injeção para testes (sem rede) ───────────────────────────────────────────

type Fetch = typeof fetch
let fetchAtual: Fetch = (...a) => fetch(...a)
export function definirFetchDeTeste(f: Fetch | null): void {
  fetchAtual = f ?? ((...a) => fetch(...a))
}
export const http_ = (...a: Parameters<Fetch>): ReturnType<Fetch> => fetchAtual(...a)

// ── arquivos ─────────────────────────────────────────────────────────────────

interface Registro {
  client_id: string
  subject: string | null
  email: string | null
}

interface Credenciais {
  client_id: string
  subject: string
  email: string | null
  issuer: string
  ext_agent_host_id: string
  id_token: string
  access_token: string
  refresh_token: string
  token_type: string
  expires_at: number
  earliest_refresh_at: number | null
  scopes: string[]
  saved_at: string
}

const dir = (): string => {
  const d = path.join(dataDir(), 'chatgpt')
  fs.mkdirSync(d, { recursive: true, mode: 0o700 })
  return d
}
const arq = (nome: string): string => path.join(dir(), nome)

/** Escrita atômica com dono-somente (0600). */
function gravarAtomico(file: string, conteudo: string): void {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(tmp, conteudo, { mode: 0o600 })
  fs.renameSync(tmp, file)
  fs.chmodSync(file, 0o600)
}

function lerJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return null
  }
}

/** Um id de host opaco e estável por instalação (urn:uuid), criado antes da primeira conexão. */
export function hostId(): string {
  const f = arq('host.json')
  const h = lerJson<{ ext_agent_host_id: string }>(f)
  if (h?.ext_agent_host_id) return h.ext_agent_host_id
  const novo = `urn:uuid:${crypto.randomUUID()}`
  gravarAtomico(f, JSON.stringify({ ext_agent_host_id: novo }, null, 2))
  return novo
}

const lerRegistro = (): Registro | null => lerJson<Registro>(arq('registro.json'))
const gravarRegistro = (r: Registro): void => gravarAtomico(arq('registro.json'), JSON.stringify(r, null, 2))

/**
 * Credenciais (v2): `credenciais.v2.enc`, AES-256-GCM com uma chave que mora no COFRE DO SISTEMA
 * (Keychain/Secret Service; ver cofre.ts), não no diretório de dados. Sem cofre: fail-closed, salvo
 * RICKOS_SIWC_CHAVE_EM_ARQUIVO=1 (usa a chave do app; risco documentado).
 * v1 (`credenciais.enc`, chave do app no mesmo diretório) NÃO é migrada em silêncio: o estado avisa
 * e só "Desconectar" (que revoga e apaga) ou uma nova conexão resolvem.
 */
const ARQ_V2 = 'credenciais.v2.enc'
const ARQ_V1 = 'credenciais.enc'
const PREFIXO_COFRE = 'kc1:'

function chaveDoCofre(criar: boolean): Buffer | null {
  const cofre = cofreDoSistema()
  if (!cofre) return null
  let k = cofre.ler()
  if (!k && criar) {
    k = crypto.randomBytes(32).toString('base64url')
    cofre.gravar(k)
  }
  return k ? Buffer.from(k, 'base64url') : null
}

function cifrarCredenciais(txt: string): string {
  const chave = chaveDoCofre(true)
  if (!chave) {
    if (!chaveEmArquivoPermitida()) throw new Error(tt('chatgpt.semCofre'))
    return cifrarBlob(txt)
  }
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', chave, iv)
  const enc = Buffer.concat([c.update(txt, 'utf8'), c.final()])
  return PREFIXO_COFRE + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64')
}

function decifrarCredenciais(bruto: string): string | null {
  if (bruto.startsWith(PREFIXO_COFRE)) {
    const chave = chaveDoCofre(false)
    if (!chave) return null
    try {
      const raw = Buffer.from(bruto.slice(PREFIXO_COFRE.length), 'base64')
      const d = crypto.createDecipheriv('aes-256-gcm', chave, raw.subarray(0, 12))
      d.setAuthTag(raw.subarray(12, 28))
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
    } catch {
      return null
    }
  }
  return chaveEmArquivoPermitida() ? decifrarBlob(bruto) : null
}

function lerArquivo(nome: string, decifrar: (b: string) => string | null): Credenciais | null {
  try {
    const txt = decifrar(fs.readFileSync(arq(nome), 'utf8'))
    return txt ? (JSON.parse(txt) as Credenciais) : null
  } catch {
    return null
  }
}

function lerCredenciais(): Credenciais | null {
  return lerArquivo(ARQ_V2, decifrarCredenciais)
}

/** Credenciais no formato antigo (chave do app no mesmo diretório). Só para revogar e apagar. */
const lerCredenciaisV1 = (): Credenciais | null => lerArquivo(ARQ_V1, decifrarBlob)
const temFormatoAntigo = (): boolean => fs.existsSync(arq(ARQ_V1))

const gravarCredenciais = (c: Credenciais): void => gravarAtomico(arq(ARQ_V2), cifrarCredenciais(JSON.stringify(c)))

/** Só testes: ler/regravar as credenciais (ex.: forçar expiração) sem expor a cifra. */
export const credenciaisDeTeste = { ler: lerCredenciais, gravar: (c: Record<string, unknown>): void => gravarCredenciais(c as unknown as Credenciais), arquivo: (): string => arq(ARQ_V2) }

/** Muda a cada desconexão/apagamento: um refresh iniciado antes não pode regravar a sessão. */
let epoca = 0

function apagarCredenciais(): void {
  epoca++
  for (const n of [ARQ_V2, ARQ_V1]) {
    try {
      fs.rmSync(arq(n), { force: true })
    } catch {
      /* já não existe */
    }
  }
}

// ── estado público (o único que sai deste módulo para o front) ───────────────

let ultimoErro: string | null = null
let pendente: { state: string; nonce: string; verifier: string; redirectUri: string; servidor: http.Server; clientIdEsperado: string | null; timer: NodeJS.Timeout } | null = null

export function estado(): EstadoChatgpt {
  const c = lerCredenciais()
  const r = lerRegistro()
  return {
    conectado: !!c,
    conectando: !!pendente,
    email: c?.email ?? r?.email ?? null,
    planoAutorizado: !!c?.scopes.includes(ESCOPO_PLANO),
    formatoAntigo: !c && temFormatoAntigo(),
    clienteRegistrado: !!r?.client_id,
    acessoExpiraEm: c ? new Date(c.expires_at).toISOString() : null,
    erro: ultimoErro
  }
}

function avisar(): void {
  broadcast('chatgpt:estado', estado())
}

// ── PKCE e utilitários ───────────────────────────────────────────────────────

export const b64url = (b: Buffer): string => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const aleatorio = (n = 32): string => b64url(crypto.randomBytes(n))
export const desafioPkce = (verifier: string): string => b64url(crypto.createHash('sha256').update(verifier).digest())

export function montarUrlAutorizacao(p: { clientId: string | null; hostId: string; redirectUri: string; state: string; nonce: string; challenge: string }): string {
  const q = new URLSearchParams()
  q.set('client_id', p.clientId ?? 'dynamic_agent_client')
  if (!p.clientId) q.set('agent_name_hint', NOME_APP) // só no registro inicial
  q.set('ext_agent_host_id', p.hostId)
  q.set('response_type', 'code')
  q.set('redirect_uri', p.redirectUri)
  q.set('scope', ESCOPOS.join(' '))
  q.set('resource', API)
  q.set('state', p.state)
  q.set('nonce', p.nonce)
  q.set('code_challenge_method', 'S256')
  q.set('code_challenge', p.challenge)
  return `${AUTHORIZE}?${q.toString()}`
}

// ── discovery e validação do id_token ────────────────────────────────────────

interface Discovery {
  issuer: string
  jwks_uri: string
  revocation_endpoint?: string
}
let discoveryCache: { em: number; d: Discovery } | null = null

async function discovery(): Promise<Discovery> {
  if (discoveryCache && Date.now() - discoveryCache.em < 3_600_000) return discoveryCache.d
  const r = await http_(DISCOVERY)
  if (!r.ok) throw new Error(tt('chatgpt.erroDiscovery', { status: r.status }))
  const d = (await r.json()) as Discovery
  discoveryCache = { em: Date.now(), d }
  return d
}

const decodificar = (parte: string): Record<string, unknown> => JSON.parse(Buffer.from(parte, 'base64url').toString('utf8')) as Record<string, unknown>

/** Assinatura pelo JWKS publicado + iss, aud (client_id emitido), exp e nonce desta tentativa. */
export async function validarIdToken(idToken: string, clientId: string, nonce: string): Promise<{ sub: string; email: string | null; iss: string }> {
  const partes = idToken.split('.')
  if (partes.length !== 3) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'formato' }))
  const cab = decodificar(partes[0]) as { alg?: string; kid?: string }
  const claims = decodificar(partes[1]) as { iss?: string; aud?: string | string[]; exp?: number; nonce?: string; sub?: string; email?: string }
  const algs: Record<string, string> = { RS256: 'RSA-SHA256', ES256: 'SHA256' }
  if (!cab.alg || !algs[cab.alg]) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: `alg ${cab.alg ?? '?'}` }))
  const d = await discovery()
  const jr = await http_(d.jwks_uri)
  if (!jr.ok) throw new Error(tt('chatgpt.erroDiscovery', { status: jr.status }))
  const { keys } = (await jr.json()) as { keys: (crypto.JsonWebKey & { kid?: string })[] }
  const jwk = keys.find((k) => k.kid === cab.kid) ?? (keys.length === 1 ? keys[0] : undefined)
  if (!jwk) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'chave desconhecida' }))
  const chave = crypto.createPublicKey({ key: jwk, format: 'jwk' })
  const ok = crypto.verify(algs[cab.alg], Buffer.from(`${partes[0]}.${partes[1]}`), cab.alg === 'ES256' ? { key: chave, dsaEncoding: 'ieee-p1363' } : chave, Buffer.from(partes[2], 'base64url'))
  if (!ok) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'assinatura' }))
  if (claims.iss !== d.issuer) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'iss' }))
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (!aud.includes(clientId)) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'aud' }))
  if (!claims.exp || claims.exp * 1000 < Date.now() - 60_000) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'exp' }))
  if (claims.nonce !== nonce) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'nonce' }))
  if (!claims.sub) throw new Error(tt('chatgpt.idTokenInvalido', { motivo: 'sub' }))
  return { sub: claims.sub, email: claims.email ?? null, iss: claims.iss }
}

// ── troca de código e refresh ────────────────────────────────────────────────

interface RespostaToken {
  access_token: string
  refresh_token: string
  id_token?: string
  token_type: string
  expires_in: number
  scope?: string
  earliest_refresh_at?: number | string
}

async function postToken(campos: Record<string, string>): Promise<RespostaToken> {
  const r = await http_(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(campos).toString() })
  const corpo = (await r.json().catch(() => ({}))) as Partial<RespostaToken> & { error?: string; error_description?: string }
  if (!r.ok || !corpo.access_token) throw Object.assign(new Error(tt('chatgpt.erroToken', { codigo: corpo.error ?? String(r.status) })), { codigo: corpo.error ?? null, status: r.status })
  return corpo as RespostaToken
}

const quando = (v: number | string | undefined): number | null => (v == null ? null : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || null)

// ── conexão (authorize + callback em loopback) ───────────────────────────────

function ouvir(porta: number): Promise<{ servidor: http.Server; porta: number }> {
  return new Promise((ok, falha) => {
    const servidor = http.createServer()
    servidor.once('error', falha)
    servidor.listen(porta, '127.0.0.1', () => ok({ servidor, porta: (servidor.address() as { port: number }).port }))
  })
}

function encerrarPendente(): void {
  if (!pendente) return
  clearTimeout(pendente.timer)
  pendente.servidor.close()
  pendente = null
}

const escaparHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Página do callback: texto sempre escapado (mensagens podem trazer códigos vindos da URL ou da OpenAI). */
export const pagina = (titulo: string, texto: string): string =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>rickOS</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.3rem">${escaparHtml(titulo)}</h1><p>${escaparHtml(texto)}</p></body>`

/**
 * Começa a conexão: sobe o listener ANTES de devolver a URL do authorize (o front abre no navegador
 * do sistema). A URL não leva token nenhum. Precisa ser aberta neste mesmo computador: o callback
 * 127.0.0.1 só chega aqui.
 */
export async function iniciarConexao(): Promise<{ url: string }> {
  // fail-closed: sem cofre do sistema (e sem opt-in explícito), nem começa
  if (!cofreDoSistema() && !chaveEmArquivoPermitida()) throw new Error(tt('chatgpt.semCofre'))
  encerrarPendente()
  ultimoErro = null
  const reg = lerRegistro()
  let l: { servidor: http.Server; porta: number }
  try {
    l = await ouvir(PORTA_PADRAO)
  } catch {
    l = await ouvir(0) // outra porta livre (só a porta pode variar)
  }
  const redirectUri = `http://127.0.0.1:${l.porta}${CAMINHO_CALLBACK}`
  const state = aleatorio()
  const nonce = aleatorio()
  const verifier = aleatorio(48)
  pendente = {
    state,
    nonce,
    verifier,
    redirectUri,
    servidor: l.servidor,
    clientIdEsperado: reg?.client_id ?? null,
    timer: setTimeout(() => {
      ultimoErro = tt('chatgpt.conexaoExpirou')
      encerrarPendente()
      avisar()
    }, EXPIRA_CONEXAO_MS)
  }
  l.servidor.on('request', (req, res) => {
    void tratarCallback(req.url ?? '/').then(
      (r) => {
        res.writeHead(r.ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' })
        res.end(pagina(r.ok ? tt('chatgpt.paginaOkTitulo') : tt('chatgpt.paginaErroTitulo'), r.ok ? tt('chatgpt.paginaOkTexto') : r.mensagem))
      },
      () => {
        res.writeHead(500)
        res.end()
      }
    )
  })
  avisar()
  return { url: montarUrlAutorizacao({ clientId: reg?.client_id ?? null, hostId: hostId(), redirectUri, state, nonce, challenge: desafioPkce(verifier) }) }
}

export function cancelarConexao(): void {
  encerrarPendente()
  avisar()
}

/** Trata o retorno do navegador. Exportado para os testes. */
export async function tratarCallback(urlRel: string): Promise<{ ok: boolean; mensagem: string }> {
  const p = pendente
  const u = new URL(urlRel, 'http://127.0.0.1')
  if (u.pathname !== CAMINHO_CALLBACK || !p) return { ok: false, mensagem: tt('chatgpt.callbackInesperado') }
  if (u.searchParams.get('state') !== p.state) return { ok: false, mensagem: tt('chatgpt.callbackInesperado') } // nada muda: pode ser um pedido forjado
  const falhar = (m: string): { ok: false; mensagem: string } => {
    ultimoErro = m
    encerrarPendente()
    avisar()
    return { ok: false, mensagem: m }
  }
  if (u.searchParams.get('error')) return falhar(tt('chatgpt.acessoNegado', { erro: u.searchParams.get('error') ?? '' }))
  const code = u.searchParams.get('code')
  if (!code) return falhar(tt('chatgpt.semCodigo'))
  const emitido = u.searchParams.get('client_id')
  let clientId: string
  if (p.clientIdEsperado) {
    if (emitido && emitido !== p.clientIdEsperado) return falhar(tt('chatgpt.clienteDiferente'))
    clientId = p.clientIdEsperado
  } else {
    if (!emitido) return falhar(tt('chatgpt.registroIncompleto'))
    clientId = emitido
  }
  try {
    const t = await postToken({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: p.verifier, redirect_uri: p.redirectUri, resource: API })
    if (!t.id_token) return falhar(tt('chatgpt.idTokenInvalido', { motivo: 'ausente' }))
    const id = await validarIdToken(t.id_token, clientId, p.nonce)
    const reg = lerRegistro()
    if (reg?.subject && reg.subject !== id.sub) return falhar(tt('chatgpt.contaDiferente'))
    gravarRegistro({ client_id: clientId, subject: id.sub, email: id.email })
    const escopos = (t.scope ?? u.searchParams.get('scope') ?? '').split(/[\s+]+/).filter(Boolean)
    if (!escopos.includes(ESCOPO_PLANO)) {
      // identidade sem uso do plano: não guarda tokens nem permite inferência
      apagarCredenciais()
      return falhar(tt('chatgpt.semEscopoPlano'))
    }
    if (pendente !== p) return { ok: false, mensagem: tt('chatgpt.callbackInesperado') } // cancelado/desconectado durante a troca
    gravarCredenciais({
      client_id: clientId,
      subject: id.sub,
      email: id.email,
      issuer: id.iss,
      ext_agent_host_id: hostId(),
      id_token: t.id_token,
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      token_type: t.token_type,
      expires_at: Date.now() + t.expires_in * 1000,
      earliest_refresh_at: quando(t.earliest_refresh_at),
      scopes: escopos,
      saved_at: new Date().toISOString()
    })
    ultimoErro = null
    encerrarPendente()
    avisar()
    return { ok: true, mensagem: '' }
  } catch (e) {
    return falhar(e instanceof Error ? e.message : String(e))
  }
}

// ── token de acesso (refresh serializado) ────────────────────────────────────

let refrescando: Promise<string> | null = null
const TRAVA = (): string => arq('refresh.lock')
const TRAVA_VELHA_MS = 60_000

/** Trava de refresh ENTRE processos (servidor e scripts no mesmo diretório): o refresh token rotaciona. */
async function comTravaDeRefresh<T>(fn: () => Promise<T>): Promise<T> {
  const ate = Date.now() + 15_000
  for (;;) {
    try {
      const fd = fs.openSync(TRAVA(), 'wx', 0o600)
      fs.writeSync(fd, String(process.pid))
      fs.closeSync(fd)
      break
    } catch {
      try {
        if (Date.now() - fs.statSync(TRAVA()).mtimeMs > TRAVA_VELHA_MS) fs.rmSync(TRAVA(), { force: true })
      } catch {
        /* sumiu entre o stat e o rm */
      }
      if (Date.now() > ate) throw new Error(tt('chatgpt.reconectar'))
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  try {
    return await fn()
  } finally {
    fs.rmSync(TRAVA(), { force: true })
  }
}

/** Access token válido para uma chamada (renova antes de expirar). Só para o motor; nunca sai do servidor. */
export async function tokenDeAcesso(): Promise<string> {
  const c = lerCredenciais()
  if (!c) throw new Error(temFormatoAntigo() ? tt('chatgpt.formatoAntigo') : tt('chatgpt.naoConectado'))
  if (!c.scopes.includes(ESCOPO_PLANO)) throw new Error(tt('chatgpt.semEscopoPlano'))
  if (c.expires_at - MARGEM_REFRESH_MS > Date.now()) return c.access_token
  refrescando ??= renovar(c).finally(() => (refrescando = null))
  return refrescando
}

async function renovar(c0: Credenciais): Promise<string> {
  const minhaEpoca = epoca
  return comTravaDeRefresh(async () => {
    // outro processo pode ter renovado enquanto esperávamos a trava: relê antes de gastar o refresh token
    const c = lerCredenciais()
    if (!c || c.subject !== c0.subject) throw new Error(tt('chatgpt.naoConectado'))
    if (c.expires_at - MARGEM_REFRESH_MS > Date.now()) return c.access_token
    if (c.earliest_refresh_at && Date.now() < c.earliest_refresh_at && c.expires_at > Date.now()) return c.access_token
    return renovarAgora(c, minhaEpoca)
  })
}

async function renovarAgora(c: Credenciais, minhaEpoca: number): Promise<string> {
  try {
    const t = await postToken({ grant_type: 'refresh_token', client_id: c.client_id, refresh_token: c.refresh_token, resource: API })
    if (epoca !== minhaEpoca) throw new Error(tt('chatgpt.naoConectado')) // desconectou no meio: não regrava
    const novo: Credenciais = { ...c, access_token: t.access_token, refresh_token: t.refresh_token || c.refresh_token, token_type: t.token_type || c.token_type, expires_at: Date.now() + t.expires_in * 1000, earliest_refresh_at: quando(t.earliest_refresh_at), scopes: t.scope ? t.scope.split(/\s+/).filter(Boolean) : c.scopes, id_token: t.id_token ?? c.id_token, saved_at: new Date().toISOString() }
    gravarCredenciais(novo)
    return novo.access_token
  } catch (e) {
    const codigo = (e as { codigo?: string | null }).codigo
    if (codigo && REFRESH_TERMINAL.has(codigo)) {
      apagarCredenciais() // refresh inutilizável: precisa conectar de novo (registro e host continuam)
      ultimoErro = tt('chatgpt.reconectar')
      avisar()
    }
    throw e
  }
}

// ── modelos e desconexão ─────────────────────────────────────────────────────

export async function listarModelos(): Promise<ModeloChatgpt[]> {
  const token = await tokenDeAcesso()
  const r = await http_(`${API}/models`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(tt('chatgpt.erroModelos', { status: r.status }))
  const j = (await r.json()) as { models?: Record<string, unknown>[]; data?: Record<string, unknown>[] }
  const lista = j.models ?? j.data ?? []
  return lista
    .filter((m) => m.visibility === undefined || m.visibility === 'list')
    .map((m) => {
      const niveis = (m.supported_reasoning_levels ?? m.supported_reasoning_efforts) as ({ effort?: string } | string)[] | undefined
      return {
        slug: String(m.slug ?? m.id ?? ''),
        nome: String(m.display_name ?? m.slug ?? m.id ?? ''),
        esforcos: Array.isArray(niveis) ? niveis.map((n) => (typeof n === 'string' ? n : String(n.effort ?? ''))).filter(Boolean) : null,
        esforcoPadrao: typeof m.default_reasoning_level === 'string' ? m.default_reasoning_level : null
      }
    })
    .filter((m) => m.slug)
}

/** Catálogo como a OpenAI devolveu (auditoria): o JSON de GET /v1/models, sem nenhum token. */
export async function catalogoBruto(): Promise<unknown> {
  const token = await tokenDeAcesso()
  const r = await http_(`${API}/models`, { headers: { Authorization: `Bearer ${token}` } })
  if (!r.ok) throw new Error(tt('chatgpt.erroModelos', { status: r.status }))
  return r.json()
}

/** Sair: para, tenta revogar o refresh token, apaga os tokens (mantém registro e host). */
export async function desconectar(): Promise<{ revogado: boolean }> {
  encerrarPendente()
  epoca++ // um refresh em andamento não regrava a sessão
  await (refrescando?.catch(() => undefined) ?? Promise.resolve())
  // revoga com o que houver (formato atual ou o antigo), dentro da trava de refresh entre processos
  return comTravaDeRefresh(async () => {
    const c = lerCredenciais() ?? lerCredenciaisV1()
    let revogado = false
    if (c) {
      try {
        const d = await discovery()
        if (d.revocation_endpoint) {
          const r = await http_(d.revocation_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: c.refresh_token, token_type_hint: 'refresh_token', client_id: c.client_id }).toString() })
          revogado = r.ok
        }
      } catch {
        revogado = false
      }
    }
    apagarCredenciais()
    cofreDoSistema()?.apagar()
    ultimoErro = c && !revogado ? tt('chatgpt.revogacaoNaoConfirmada') : null
    avisar()
    return { revogado }
  })
}
