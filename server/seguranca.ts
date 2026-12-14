import { AsyncLocalStorage } from 'async_hooks'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { dataDir, getConfig, isLocalHost } from './config'

/**
 * Segurança HTTP do rickOS — UM lugar para autenticação, Host, Origin, CORS e CSRF.
 *
 * Antes: sem RICKOS_TOKEN (o padrão no desktop e na web local) nada era autenticado, o CORS
 * refletia qualquer Origin e o token ia em query string. Qualquer site aberto no navegador
 * lia e alterava os dados por 127.0.0.1.
 *
 * Agora:
 *  - CHAVE DE ACESSO sempre: RICKOS_TOKEN, ou `access.key` (0600) no diretório de dados, criada uma
 *    vez. Fail-closed se não der para ler/criar.
 *  - NAVEGADOR (web, PWA, renderer do Electron): sessão por cookie HttpOnly + SameSite=Strict
 *    (nome por porta), aberta em POST /api/session com a chave. O id fica só como hash (sha256)
 *    em `sessions.json` (0600). O renderer nunca vê a chave.
 *  - FORA DO NAVEGADOR (main do Electron, CLI, hook do Claude): `Authorization: Bearer <chave>` só no
 *    header. Credencial em query string não é mais aceita.
 *  - HOST em allowlist (loopback na porta do servidor, URL pública, IPs locais quando em 0.0.0.0,
 *    RICKOS_ALLOWED_HOSTS): barra DNS rebinding.
 *  - ORIGIN em allowlist (as mesmas origens + RICKOS_ALLOWED_ORIGINS + dev explícito). `null` é
 *    recusado. CORS só ecoa origem permitida. Sem Origin não é autenticação.
 *  - CSRF: com cookie, todo método que altera exige Origin presente e permitido; GET com cookie exige
 *    Sec-Fetch-Site same-origin/none (ou Origin permitido).
 */

export const COOKIE_PREFIXO = 'rickos_sid_'
const TTL_SESSAO_MS = 30 * 24 * 3_600_000
const LOGIN_JANELA_MS = 10 * 60_000
const LOGIN_MAX_FALHAS = 10

// ── chave de acesso ──────────────────────────────────────────────────────────

let chaveCache: string | null = null

/** Chave de acesso do servidor. Fail-closed: lança se não conseguir ler/criar. */
export function chaveDeAcesso(): string {
  const cfg = getConfig()
  if (cfg.token) return cfg.token
  if (chaveCache) return chaveCache
  const arq = arquivoChave()
  try {
    if (fs.existsSync(arq)) {
      const k = fs.readFileSync(arq, 'utf8').trim()
      if (k.length < 32) throw new Error('chave curta')
      chaveCache = k
    } else {
      const k = crypto.randomBytes(32).toString('base64url')
      fs.writeFileSync(arq, k + '\n', { mode: 0o600, flag: 'wx' })
      chaveCache = k
    }
    fs.chmodSync(arq, 0o600)
  } catch (e) {
    throw new Error(`[rickOS] não foi possível preparar a chave de acesso em ${arq}: ${e instanceof Error ? e.message : e}`)
  }
  return chaveCache!
}

export const arquivoChave = (): string => path.join(dataDir(), 'access.key')

export function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

// ── allowlists ───────────────────────────────────────────────────────────────

export interface Politica {
  hosts: Set<string>
  origens: Set<string>
}

let politica: Politica | null = null
let origensExtrasDeProcesso: string[] = []

/** Origens extras vindas do processo que embute o servidor (ex.: renderer de dev do Electron). */
export function definirOrigensExtras(lista: string[]): void {
  origensExtrasDeProcesso = lista
  politica = null
}

const normOrigem = (o: string): string => {
  const u = new URL(o)
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`origem inválida: ${o}`)
  if (u.pathname !== '/' || u.search || u.hash || u.username) throw new Error(`origem inválida (só esquema://host:porta): ${o}`)
  return u.origin
}

/** Monta a política a partir da configuração. Fail-closed: entrada inválida → erro (o servidor não sobe). */
export function montarPolitica(): Politica {
  const cfg = getConfig()
  const porta = cfg.port
  const hosts = new Set<string>([`127.0.0.1:${porta}`, `localhost:${porta}`, `[::1]:${porta}`])
  if (!isLocalHost(cfg.host)) {
    // exposto na rede (celular): os endereços desta máquina na porta do servidor
    for (const lista of Object.values(os.networkInterfaces()))
      for (const a of lista ?? []) hosts.add(a.family === 'IPv6' ? `[${a.address.split('%')[0]}]:${porta}` : `${a.address}:${porta}`)
    if (cfg.host !== '0.0.0.0' && cfg.host !== '::') hosts.add(`${cfg.host}:${porta}`)
  }
  const origens = new Set<string>()
  for (const h of hosts) origens.add(`http://${h}`)
  if (cfg.publicUrl) {
    const pub = new URL(normOrigem(cfg.publicUrl))
    hosts.add(pub.host)
    origens.add(pub.origin)
  }
  const lista = (v: string | undefined): string[] => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  for (const h of lista(process.env.RICKOS_ALLOWED_HOSTS)) {
    if (!/^[a-z0-9.\-[\]:]+$/i.test(h)) throw new Error(`[rickOS] RICKOS_ALLOWED_HOSTS inválido: ${h}`)
    hosts.add(h.toLowerCase())
  }
  for (const o of [...lista(process.env.RICKOS_ALLOWED_ORIGINS), ...origensExtrasDeProcesso]) origens.add(normOrigem(o))
  // `npm run dev:web`: o Vite (porta da web) faz proxy de /api — só essas duas origens, explícitas
  if (process.env.RICKOS_DEV_WEB === '1') {
    const p = Number(process.env.RICKOS_WEB_PORT || 5320)
    if (!Number.isInteger(p) || p <= 0) throw new Error('[rickOS] RICKOS_WEB_PORT inválido')
    origens.add(`http://127.0.0.1:${p}`)
    origens.add(`http://localhost:${p}`)
  }
  politica = { hosts: new Set([...hosts].map((h) => h.toLowerCase())), origens }
  return politica
}

const pol = (): Politica => politica ?? montarPolitica()

export const hostPermitido = (host: string | undefined): boolean => !!host && pol().hosts.has(host.toLowerCase())
export const origemPermitida = (origin: string | undefined): boolean => !!origin && origin !== 'null' && pol().origens.has(origin)

// ── sessões (cookie) ─────────────────────────────────────────────────────────

interface Sessao {
  criadaEm: number
  expiraEm: number
}
let sessoes: Map<string, Sessao> | null = null
const arqSessoes = (): string => path.join(dataDir(), 'sessions.json')
const hashId = (id: string): string => crypto.createHash('sha256').update(id).digest('hex')

function carregarSessoes(): Map<string, Sessao> {
  if (sessoes) return sessoes
  sessoes = new Map()
  try {
    const j = JSON.parse(fs.readFileSync(arqSessoes(), 'utf8')) as Record<string, Sessao>
    for (const [h, s] of Object.entries(j)) if (s.expiraEm > Date.now()) sessoes.set(h, s)
  } catch {
    /* sem arquivo: nenhuma sessão */
  }
  return sessoes
}

function gravarSessoes(): void {
  const s = carregarSessoes()
  const tmp = `${arqSessoes()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(s)), { mode: 0o600 })
  fs.renameSync(tmp, arqSessoes())
}

export const nomeCookie = (): string => `${COOKIE_PREFIXO}${getConfig().port}`

export function criarSessao(): { id: string; expiraEm: number } {
  const id = crypto.randomBytes(32).toString('base64url')
  const agora = Date.now()
  const s = { criadaEm: agora, expiraEm: agora + TTL_SESSAO_MS }
  carregarSessoes().set(hashId(id), s)
  gravarSessoes()
  return { id, expiraEm: s.expiraEm }
}

export function sessaoValida(id: string | undefined): boolean {
  if (!id) return false
  const s = carregarSessoes().get(hashId(id))
  if (!s) return false
  if (s.expiraEm <= Date.now()) {
    carregarSessoes().delete(hashId(id))
    gravarSessoes()
    return false
  }
  return true
}

export function encerrarSessao(id: string | undefined): void {
  if (id && carregarSessoes().delete(hashId(id))) gravarSessoes()
}

/** Só testes: expira uma sessão já criada. */
export function expirarSessaoDeTeste(id: string): void {
  const s = carregarSessoes().get(hashId(id))
  if (s) s.expiraEm = Date.now() - 1
}

export function cookieDaRequisicao(req: FastifyRequest): string | undefined {
  const bruto = req.headers.cookie ?? ''
  const nome = nomeCookie()
  for (const parte of bruto.split(';')) {
    const [k, ...v] = parte.trim().split('=')
    if (k === nome) return decodeURIComponent(v.join('='))
  }
  return undefined
}

export function cabecalhoCookie(req: FastifyRequest | null, id: string, expiraEm: number): string {
  const segura = getConfig().publicUrl.startsWith('https://') || req?.headers['x-forwarded-proto'] === 'https'
  return `${nomeCookie()}=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor((expiraEm - Date.now()) / 1000)}${segura ? '; Secure' : ''}`
}

export const cabecalhoCookieApagado = (): string => `${nomeCookie()}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`

// ── limite de tentativas de login ────────────────────────────────────────────

const falhas = new Map<string, number[]>()
export function loginBloqueado(ip: string): boolean {
  const agora = Date.now()
  const l = (falhas.get(ip) ?? []).filter((t) => agora - t < LOGIN_JANELA_MS)
  falhas.set(ip, l)
  return l.length >= LOGIN_MAX_FALHAS
}
export const registrarFalhaLogin = (ip: string): void => void falhas.set(ip, [...(falhas.get(ip) ?? []), Date.now()])
export const limparFalhasDeTeste = (): void => falhas.clear()

// ── guarda central ───────────────────────────────────────────────────────────

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS'])
/** Rotas de /api sem sessão: saúde, a própria sessão e o retorno do OAuth do Google (tem state próprio). */
const PUBLICAS = [/^\/api\/health$/, /^\/api\/session$/, /^\/api\/google\/callback(\?|$)/]
/** O agente do Beeper autentica com a chave própria dele (X-RickOS-Agent-Key), em agentRelay. */
const AGENTE = /^\/api\/chats\/agent\//

export type Credencial = 'cookie' | 'bearer' | TokenDeFinalidade | null

// ── credenciais de finalidade restrita ──────────────────────────────────────────
// Tokens próprios (≠ chave de acesso), um arquivo 0600 por finalidade em `<dados>/hooks/`, lidos pelos scripts em
// tempo de execução. Cada um vale SÓ para as rotas da sua finalidade; em qualquer outra, 403. Arquivo com a chave
// geral (formato antigo) ou curto demais não vale.
//   hook        o SessionEnd do Claude ("onde parei"): projects:claudeSession
//   observacao  hooks e fontes de telemetria da Central de Decisões: registrar eventos e resultados (Fase 6B.9).
//               Não executa processo, não aprova ferramenta, não toca worktree, não lê decisões
//   agente      agentes pedindo decisão: solicitar, consultar a resposta do PRÓPRIO pedido (ticket) e cancelar o
//               próprio pendente. Nunca responde decisão nem faz operação de administração
// Limite declarado: separa erro de agente, não um processo com leitura do disco (que pode ler a chave geral).

export type TokenDeFinalidade = 'hook' | 'observacao' | 'agente'
const rotasDe = (canais: string[]): ReadonlySet<string> => new Set(canais.map((c) => `POST /api/rpc/${c}`))
export const ROTAS_POR_FINALIDADE: Readonly<Record<TokenDeFinalidade, ReadonlySet<string>>> = {
  hook: rotasDe(['projects:claudeSession']),
  observacao: rotasDe(['decisoes:evento', 'decisoes:hook', 'decisoes:resultado']),
  agente: rotasDe(['decisoes:solicitar', 'decisoes:consultar', 'decisoes:cancelar'])
}
/** Rotas que o token do hook pode chamar (método + caminho exato). */
export const ROTAS_DO_HOOK: ReadonlySet<string> = ROTAS_POR_FINALIDADE.hook
const ARQUIVOS: Record<TokenDeFinalidade, string> = { hook: 'hook.key', observacao: 'observacao.key', agente: 'agente.key' }
export const arquivoDoToken = (f: TokenDeFinalidade): string => path.join(dataDir(), 'hooks', ARQUIVOS[f])
export const arquivoTokenDoHook = (): string => arquivoDoToken('hook')

const tokensCache = new Map<TokenDeFinalidade, { mtimeMs: number; valor: string | null }>()

/** Token vigente da finalidade (null: não emitido, curto demais ou igual à chave geral). */
export function tokenDe(f: TokenDeFinalidade): string | null {
  const arq = arquivoDoToken(f)
  let mtimeMs: number
  try {
    mtimeMs = fs.statSync(arq).mtimeMs
  } catch {
    tokensCache.delete(f)
    return null
  }
  const c = tokensCache.get(f)
  if (c?.mtimeMs === mtimeMs) return c.valor
  let v: string | null = null
  try {
    v = fs.readFileSync(arq, 'utf8').trim()
  } catch {
    v = null
  }
  if (!v || v.length < 32 || iguais(v, chaveDeAcesso())) v = null
  tokensCache.set(f, { mtimeMs, valor: v })
  return v
}

/** Emite (ou rotaciona) o token da finalidade. O anterior deixa de valer na hora. */
export function emitirToken(f: TokenDeFinalidade): void {
  const arq = arquivoDoToken(f)
  fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 })
  const tmp = `${arq}.${process.pid}.tmp`
  fs.writeFileSync(tmp, crypto.randomBytes(32).toString('base64url') + '\n', { mode: 0o600 })
  fs.renameSync(tmp, arq)
  fs.chmodSync(arq, 0o600)
  tokensCache.delete(f)
}

/** Revoga o token da finalidade (apaga o arquivo). */
export function revogarToken(f: TokenDeFinalidade): void {
  try {
    fs.unlinkSync(arquivoDoToken(f))
  } catch {
    /* já não existia */
  }
  tokensCache.delete(f)
}

export const tokenDoHook = (): string | null => tokenDe('hook')
export const emitirTokenDoHook = (): void => emitirToken('hook')
export const revogarTokenDoHook = (): void => revogarToken('hook')

export function credencialDe(req: FastifyRequest): Credencial {
  const h = req.headers.authorization ?? ''
  if (h.startsWith('Bearer ')) {
    const dado = h.slice(7)
    if (iguais(dado, chaveDeAcesso())) return 'bearer'
    for (const f of ['hook', 'observacao', 'agente'] as const) {
      const t = tokenDe(f)
      if (t && iguais(dado, t)) return f
    }
  }
  if (sessaoValida(cookieDaRequisicao(req))) return 'cookie'
  return null
}

const ultimosAvisos = new Map<string, number>()

/** Registro mínimo de recusas (sem query string, cabeçalhos de credencial ou corpo), 1 linha/min por padrão. */
function registrarRecusa(req: FastifyRequest, codigo: number, motivo: string): void {
  const rota = req.url.split('?')[0].slice(0, 120)
  const chave = `${codigo}|${motivo}|${req.ip}|${req.headers.origin ?? '-'}|${rota}`
  const agora = Date.now()
  if (agora - (ultimosAvisos.get(chave) ?? 0) < 60_000) return
  ultimosAvisos.set(chave, agora)
  if (ultimosAvisos.size > 500) ultimosAvisos.clear()
  const limpo = (v: unknown): string => String(v ?? '-').replace(/[^\x20-\x7e]/g, '?').slice(0, 120)
  console.warn(`[rickOS] acesso recusado ${codigo} (${motivo}) ${req.method} ${limpo(rota)} ip=${limpo(req.ip)} origin=${limpo(req.headers.origin)} host=${limpo(req.headers.host)}`)
}

function negar(reply: FastifyReply, codigo: 401 | 403, motivo: string): void {
  registrarRecusa(reply.request, codigo, motivo)
  reply.code(codigo).header('Cache-Control', 'no-store').send({ ok: false, error: codigo === 401 ? 'unauthorized' : 'forbidden', motivo })
}

/**
 * Hook onRequest: Host, CORS/preflight, Origin e autenticação. Tudo que é /api passa por aqui;
 * o front estático (sem dados) só precisa de Host válido.
 */
export async function guarda(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!hostPermitido(req.headers.host)) return negar(reply, 403, 'host')
  const url = req.url
  const ehApi = url.startsWith('/api/')
  const origin = req.headers.origin
  if (origin !== undefined) {
    if (!origemPermitida(origin)) return negar(reply, 403, 'origin')
    reply.header('Access-Control-Allow-Origin', origin)
    reply.header('Access-Control-Allow-Credentials', 'true')
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    reply.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  }
  reply.header('Vary', 'Origin')
  if (req.method === 'OPTIONS') {
    reply.code(204).send()
    return
  }
  if (!ehApi || PUBLICAS.some((r) => r.test(url))) return
  if (AGENTE.test(url)) return
  const cred = credencialDe(req)
  if (!cred) return negar(reply, 401, 'sem credencial')
  if (cred !== 'cookie' && cred !== 'bearer' && !ROTAS_POR_FINALIDADE[cred].has(`${req.method} ${url.split('?')[0]}`)) return negar(reply, 403, `escopo do token (${cred})`)
  if (cred === 'cookie') {
    if (!METODOS_SEGUROS.has(req.method)) {
      // CSRF: navegador sempre manda Origin em POST; sem ele (ou fora da allowlist) não altera nada
      if (!origin) return negar(reply, 403, 'csrf')
    } else {
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin' && site !== 'none' && !origin) return negar(reply, 403, 'csrf')
    }
  }
}

/** Para respostas que precisam saber se a requisição vem de um cliente autenticado (ex.: health). */
export const autenticado = (req: FastifyRequest): boolean => {
  const c = credencialDe(req)
  return c === 'cookie' || c === 'bearer'
}

/**
 * Operações destrutivas (substituem ou apagam dados em bloco): só pedidas do PRÓPRIO computador do servidor.
 * A guarda é no servidor (esconder o botão no front não basta) e vale mesmo com cliente autenticado.
 */
export const CANAIS_SO_LOCAIS: ReadonlySet<string> = new Set(['app:importDbData', 'app:restoreSnapshot', 'finance:resetImportedData', 'backup:executar'])

/** Cabeçalhos que um proxy reverso acrescenta: presentes = a origem real não é este computador (ou é desconhecida). */
const CABECALHOS_DE_PROXY = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'x-real-ip', 'via', 'cf-connecting-ip', 'true-client-ip']

/**
 * A requisição veio deste computador? Olha o endereço do SOCKET (não req.ip nem cabeçalhos, que o cliente controla)
 * e trata qualquer cabeçalho de proxy como remoto: atrás de um proxy na mesma máquina, o socket é loopback mas o
 * cliente real pode ser o celular.
 */
export function requisicaoLocal(req: { socket: { remoteAddress?: string }; headers: Record<string, unknown> }): boolean {
  const ip = req.socket.remoteAddress ?? ''
  const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
  return loopback && !CABECALHOS_DE_PROXY.some((h) => req.headers[h] !== undefined)
}

// ── Origem da chamada RPC (Fase 6B.0) ──────────────────────────────────────────────────────────────────────────────
/**
 * Contexto da requisição HTTP em curso: `local` = veio deste computador (`requisicaoLocal`). Fora de uma requisição
 * (agendador, boot, testes que chamam `callRpc` direto) não há cliente remoto, e `chamadaRemota()` é falso.
 * Serve às políticas POR CAMPO (o canal é remoto, mas um campo dele não pode vir de fora: `bypassPermissions`,
 * comando do agente, pastas que viram execução); o canal inteiro só local continua sendo `visibilidade: 'local'`.
 */
const origemDaChamada = new AsyncLocalStorage<{ local: boolean; credencial: Credencial | undefined }>()
/** `credencial` undefined = chamada interna (agendador, testes, código do próprio servidor). */
export const comOrigem = <T>(local: boolean, f: () => T, credencial?: Credencial): T => origemDaChamada.run({ local, credencial }, f)
export const chamadaRemota = (): boolean => origemDaChamada.getStore()?.local === false
/** Credencial da requisição em curso; undefined fora de requisição HTTP (chamada interna). */
export const credencialDaChamada = (): Credencial | undefined => origemDaChamada.getStore()?.credencial

/** Recusa de política por origem: o servidor responde 403 com a mensagem traduzida de "só neste computador". */
export class OperacaoSoLocal extends Error {
  constructor(public readonly oque: string) {
    super(`operação só local: ${oque}`)
    this.name = 'OperacaoSoLocal'
  }
}
export function exigirChamadaLocal(oque: string): void {
  if (chamadaRemota()) throw new OperacaoSoLocal(oque)
}
