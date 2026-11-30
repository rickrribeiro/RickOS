/**
 * Links V2 — utilitários PUROS de URL (servidor e front). Sem rede, sem banco, sem IA.
 * Decisões: docs/links/decisoes.md (ADR-L05 duplicatas, ADR-L06 busca) e docs/links/arquitetura.md §4.
 *
 * Regra de ouro: a URL fornecida pelo usuário é guardada como veio (só `trim`). Tudo aqui DERIVA dela.
 */

/** Esquemas que nunca são aceitos, nem por allowlist do usuário. */
export const ESQUEMAS_PERIGOSOS = ['javascript', 'data', 'vbscript', 'file', 'blob', 'about', 'filesystem', 'view-source'] as const
/** Esquemas aceitos por padrão para salvar e abrir. */
export const ESQUEMAS_PADRAO = ['http', 'https'] as const

// Esquemas reconhecidos mesmo sem "//" (para não confundir "localhost:3000" com um esquema).
const ESQUEMAS_SEM_BARRAS = new Set<string>([...ESQUEMAS_PERIGOSOS, 'mailto', 'tel', 'sms', 'urn', 'news', 'magnet'])

export type MotivoInvalida = 'vazia' | 'esquema_perigoso' | 'esquema_nao_permitido' | 'malformada' | 'sem_host' | 'longa_demais'

export type UrlValidada =
  | { ok: true; original: string; abrir: string; esquema: string; host: string }
  | { ok: false; original: string; motivo: MotivoInvalida }

export const TAMANHO_MAXIMO_URL = 8192

/** Remove o que o parser WHATWG também ignoraria (tab/CR/LF em qualquer lugar; controles e espaço nas pontas). */
function limpar(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '')
}

/** Esquema explícito da entrada (minúsculo) ou null quando a entrada não tem esquema (ex.: "example.com/x"). */
export function esquemaDe(raw: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):(.*)$/is.exec(limpar(raw))
  if (!m) return null
  const esquema = m[1].toLowerCase()
  if (m[2].startsWith('//') || ESQUEMAS_SEM_BARRAS.has(esquema)) return esquema
  return null // "localhost:3000/x", "example.com:8080" → host:porta, não esquema
}

/**
 * Valida para salvar/abrir. `esquemasExtras` = allowlist do usuário (ex.: ['mailto', 'obsidian']); esquemas
 * perigosos continuam recusados mesmo se listados.
 */
export function validarUrl(raw: string, esquemasExtras: readonly string[] = []): UrlValidada {
  const original = (raw ?? '').trim()
  if (!original) return { ok: false, original, motivo: 'vazia' }
  if (original.length > TAMANHO_MAXIMO_URL) return { ok: false, original, motivo: 'longa_demais' }
  const limpo = limpar(original)
  const explicito = esquemaDe(limpo)
  const candidato = explicito ? limpo : `https://${limpo}`
  let u: URL
  try {
    u = new URL(candidato)
  } catch {
    return { ok: false, original, motivo: explicito && perigoso(explicito) ? 'esquema_perigoso' : 'malformada' }
  }
  const esquema = u.protocol.slice(0, -1).toLowerCase()
  if (perigoso(esquema)) return { ok: false, original, motivo: 'esquema_perigoso' }
  const permitidos = new Set<string>([...ESQUEMAS_PADRAO, ...esquemasExtras.map((e) => e.toLowerCase())])
  if (!permitidos.has(esquema)) return { ok: false, original, motivo: 'esquema_nao_permitido' }
  if ((esquema === 'http' || esquema === 'https') && !u.hostname) return { ok: false, original, motivo: 'sem_host' }
  return { ok: true, original, abrir: u.href, esquema, host: u.hostname.toLowerCase() }
}

function perigoso(esquema: string): boolean {
  return (ESQUEMAS_PERIGOSOS as readonly string[]).includes(esquema.toLowerCase())
}

/** URL pronta para o navegador, ou null se não puder ser aberta com segurança. */
export function urlAbrir(raw: string, esquemasExtras: readonly string[] = []): string | null {
  const v = validarUrl(raw, esquemasExtras)
  return v.ok ? v.abrir : null
}

/** Última barreira antes de abrir: exige esquema EXPLÍCITO e permitido (a URL deve vir de `urlAbrir`). */
export function podeAbrir(href: string, esquemasExtras: readonly string[] = []): boolean {
  return esquemaDe(href) !== null && validarUrl(href, esquemasExtras).ok
}

function parse(raw: string): URL | null {
  const v = validarUrl(raw, ['mailto'])
  if (!v.ok) return null
  try {
    return new URL(v.abrir)
  } catch {
    return null
  }
}

// ── Deduplicação (ADR-L05) ───────────────────────────────────────────────────

/**
 * Chave de duplicata EXATA, conservadora: a serialização WHATWG. Iguala só o que é a mesma URL por definição
 * (caixa de esquema/host, IDN→punycode, porta padrão, path vazio → "/"). Mantém distintos http×https,
 * fragmento, query (inclusive rastreamento e ordem), path (inclusive "/" final) e userinfo.
 * URL inválida → o próprio texto aparado (só iguala texto idêntico).
 */
export function urlKey(raw: string): string {
  const u = parse(raw)
  return u ? u.href : (raw ?? '').trim()
}

export const PARAMETROS_RASTREAMENTO = ['fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', '_hsenc', '_hsmi'] as const
export function ehRastreamento(nome: string): boolean {
  const n = nome.toLowerCase()
  return n.startsWith('utm_') || (PARAMETROS_RASTREAMENTO as readonly string[]).includes(n)
}

/** Pares da query na ordem original, sem decodificar (para não mudar o significado). */
function paresQuery(search: string): Array<[string, string]> {
  const q = search.startsWith('?') ? search.slice(1) : search
  if (!q) return []
  return q.split('&').filter(Boolean).map((p) => {
    const i = p.indexOf('=')
    return i < 0 ? [p, ''] : [p.slice(0, i), p.slice(i + 1)]
  })
}

function nomeParametro(bruto: string): string {
  try {
    return decodeURIComponent(bruto.replace(/\+/g, ' '))
  } catch {
    return bruto
  }
}

/**
 * Chave de POSSÍVEL duplicata (só sugestão, nunca pula nem funde): ignora protocolo, "www.", userinfo,
 * fragmento, "/" final, parâmetros de rastreamento e a ordem dos demais parâmetros.
 */
export function chaveParecida(raw: string): string {
  const u = parse(raw)
  if (!u) return (raw ?? '').trim().toLowerCase()
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  const porta = u.port ? `:${u.port}` : ''
  const caminho = u.pathname.replace(/\/+$/, '')
  const pares = paresQuery(u.search)
    .filter(([k]) => !ehRastreamento(nomeParametro(k)))
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
  const query = pares.length ? '?' + pares.map(([k, v]) => (v ? `${k}=${v}` : k)).join('&') : ''
  return `${host}${porta}${caminho}${query}`
}

export type Diferenca = 'protocolo' | 'www' | 'credenciais' | 'fragmento' | 'barra_final' | 'rastreamento' | 'ordem_parametros'

/** O que separa duas URLs que são possíveis duplicatas (lista vazia = duplicata exata ou não comparável). */
export function diferencasEntre(a: string, b: string): Diferenca[] {
  const ua = parse(a)
  const ub = parse(b)
  if (!ua || !ub || ua.href === ub.href) return []
  const out: Diferenca[] = []
  if (ua.protocol !== ub.protocol) out.push('protocolo')
  const wa = ua.hostname.toLowerCase().startsWith('www.')
  const wb = ub.hostname.toLowerCase().startsWith('www.')
  if (wa !== wb) out.push('www')
  if (ua.username !== ub.username || ua.password !== ub.password) out.push('credenciais')
  if (ua.hash !== ub.hash) out.push('fragmento')
  if (ua.pathname !== ub.pathname && ua.pathname.replace(/\/+$/, '') === ub.pathname.replace(/\/+$/, '')) out.push('barra_final')
  const qa = paresQuery(ua.search)
  const qb = paresQuery(ub.search)
  const semRastro = (q: Array<[string, string]>): Array<[string, string]> => q.filter(([k]) => !ehRastreamento(nomeParametro(k)))
  if (qa.some(([k]) => ehRastreamento(nomeParametro(k))) || qb.some(([k]) => ehRastreamento(nomeParametro(k)))) {
    const ra = qa.filter(([k]) => ehRastreamento(nomeParametro(k))).map((p) => p.join('=')).sort().join('&')
    const rb = qb.filter(([k]) => ehRastreamento(nomeParametro(k))).map((p) => p.join('=')).sort().join('&')
    if (ra !== rb) out.push('rastreamento')
  }
  const sa = semRastro(qa).map((p) => p.join('='))
  const sb = semRastro(qb).map((p) => p.join('='))
  if (sa.join('&') !== sb.join('&') && [...sa].sort().join('&') === [...sb].sort().join('&')) out.push('ordem_parametros')
  return out
}

// ── Domínio e risco ──────────────────────────────────────────────────────────

/** Host sem "www.", minúsculo; null se a URL não tiver host. */
export function dominio(raw: string): string | null {
  const u = parse(raw)
  if (!u || !u.hostname) return null
  return u.hostname.toLowerCase().replace(/^www\./, '')
}

const SUFIXOS_INTERNOS = ['.local', '.localhost', '.lan', '.internal', '.intranet', '.home', '.home.arpa', '.corp', '.ts.net', '.test', '.invalid']

function ipv4ParaNumero(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m) return null
  const p = m.slice(1).map(Number)
  if (p.some((n) => n > 255)) return null
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]
}

const FAIXAS_V4_PRIVADAS: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]

/** IPv4 em faixa privada, loopback, link-local, CGNAT, documentação, multicast ou reservada. */
export function ipv4Privado(ip: string): boolean {
  const n = ipv4ParaNumero(ip)
  if (n === null) return false
  return FAIXAS_V4_PRIVADAS.some(([base, bits]) => {
    const b = ipv4ParaNumero(base)!
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
    return ((n & mask) >>> 0) === ((b & mask) >>> 0)
  })
}

/** Expande um IPv6 (sem colchetes) em 8 grupos de 16 bits; null se inválido. */
function ipv6Grupos(ip: string): number[] | null {
  let s = ip.toLowerCase()
  const zona = s.indexOf('%')
  if (zona >= 0) s = s.slice(0, zona)
  // IPv4 embutido no fim (::ffff:1.2.3.4)
  const v4 = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s)
  if (v4) {
    const n = ipv4ParaNumero(v4[1])
    if (n === null) return null
    s = s.slice(0, -v4[1].length) + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16)
  }
  const partes = s.split('::')
  if (partes.length > 2) return null
  const esq = partes[0] ? partes[0].split(':') : []
  const dir = partes.length === 2 && partes[1] ? partes[1].split(':') : []
  const faltam = 8 - esq.length - dir.length
  if (partes.length === 1 && faltam !== 0) return null
  if (faltam < 0) return null
  const todos = [...esq, ...Array(partes.length === 2 ? faltam : 0).fill('0'), ...dir]
  if (todos.length !== 8 || todos.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  return todos.map((g) => parseInt(g, 16))
}

/** IPv6 loopback, não especificado, ULA (fc00::/7), link-local (fe80::/10), ou IPv4 mapeado/compatível privado. */
export function ipv6Privado(ip: string): boolean {
  const g = ipv6Grupos(ip.replace(/^\[|\]$/g, ''))
  if (!g) return false
  if (g.every((x) => x === 0)) return true // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10
  if ((g[0] & 0xff00) === 0xff00) return true // multicast
  const mapeado = g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)
  if (mapeado || nat64) {
    const v4 = `${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`
    return ipv4Privado(v4)
  }
  return false
}

export function ipPrivado(ip: string): boolean {
  return ip.includes(':') ? ipv6Privado(ip) : ipv4Privado(ip)
}

/** Nomes de parâmetro que costumam carregar credencial ou segredo. */
const SENSIVEIS = new Set(['token', 'access_token', 'id_token', 'refresh_token', 'code', 'key', 'api_key', 'apikey', 'sig', 'signature', 'password', 'passwd', 'pwd', 'pass', 'secret', 'client_secret', 'session', 'sessionid', 'session_id', 'sid', 'auth', 'authorization', 'jwt', 'otp', 'ticket'])
export function parametroSensivel(nome: string): boolean {
  const n = nomeParametro(nome).toLowerCase()
  return SENSIVEIS.has(n) || n.startsWith('x-amz-') || /(^|[_-])(token|secret|password|apikey|api_key|signature)$/.test(n)
}

export interface Risco {
  interno: boolean
  sensivel: boolean
  motivos: string[]
}

function paresDoFragmento(hash: string): Array<[string, string]> {
  const h = hash.startsWith('#') ? hash.slice(1) : hash
  return h.includes('=') ? paresQuery(h.replace(/^[/!]*\??/, '')) : []
}

export function classificarRisco(raw: string): Risco {
  const motivos: string[] = []
  const u = parse(raw)
  if (!u) return { interno: false, sensivel: false, motivos }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (host) {
    if (host === 'localhost') motivos.push('host_local')
    else if (/^[\d.]+$/.test(host) || host.includes(':')) {
      if (ipPrivado(host)) motivos.push('ip_privado')
    } else if (!host.includes('.')) motivos.push('nome_sem_ponto')
    else if (SUFIXOS_INTERNOS.some((s) => host.endsWith(s))) motivos.push('sufixo_interno')
  }
  const interno = motivos.length > 0
  let sensivel = false
  if (u.username || u.password) {
    motivos.push('credenciais_na_url')
    sensivel = true
  }
  for (const [k] of [...paresQuery(u.search), ...paresDoFragmento(u.hash)]) {
    if (parametroSensivel(k)) {
      motivos.push(`parametro_sensivel:${nomeParametro(k).toLowerCase()}`)
      sensivel = true
    }
  }
  return { interno, sensivel, motivos }
}

export const MASCARA = '•••'

/** Versão para exibição/busca/IA: sem userinfo e com valores de parâmetros sensíveis mascarados. */
export function redigir(raw: string): string {
  const u = parse(raw)
  if (!u) return (raw ?? '').trim()
  const mascarar = (pares: Array<[string, string]>): string =>
    pares.map(([k, v]) => (parametroSensivel(k) && v ? `${k}=${MASCARA}` : v ? `${k}=${v}` : k)).join('&')
  const cred = u.username || u.password ? `${MASCARA}@` : ''
  const auth = u.protocol === 'mailto:' ? '' : '//'
  const query = u.search ? '?' + mascarar(paresQuery(u.search)) : ''
  let hash = u.hash
  const ph = paresDoFragmento(u.hash)
  if (ph.length && ph.some(([k]) => parametroSensivel(k))) {
    const prefixo = /^#[/!]*\??/.exec(u.hash)?.[0] ?? '#'
    hash = prefixo + mascarar(ph)
  }
  const hostPorta = u.host
  return `${u.protocol}${auth}${cred}${hostPorta}${u.pathname}${query}${hash}`
}

// ── Texto ────────────────────────────────────────────────────────────────────

/** Minúsculo, sem acentos, espaços colapsados. Mesma regra para indexar e para buscar. */
export function normalizarTexto(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Chave de unicidade de tags/categorias: sem acento, sem caixa, espaços colapsados. */
export function nomeKey(nome: string): string {
  return normalizarTexto(nome)
}

/** Nome exibido: só aparado e com espaços colapsados (mantém caixa e acentos do usuário). */
export function nomeExibido(nome: string): string {
  return (nome ?? '').replace(/\s+/g, ' ').trim()
}

/** Escapa `\`, `%` e `_` para `LIKE ... ESCAPE '\'`. */
export function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

export interface CamposBusca {
  title?: string | null
  url: string
  description?: string | null
  note?: string | null
  reason?: string | null
  summary?: string | null
}

/** `searchText`: título, domínio, URL REDIGIDA (nunca credenciais), descrição, nota, motivo, resumo. */
export function textoDeBusca(c: CamposBusca): string {
  return normalizarTexto([c.title, dominio(c.url), redigir(c.url), c.description, c.note, c.reason, c.summary].filter(Boolean).join(' \n '))
}

/** Título provisório para link salvo só com URL: domínio + começo do caminho. */
export function tituloProvisorio(raw: string): string {
  const u = parse(raw)
  if (!u) return (raw ?? '').trim().slice(0, 120)
  const host = u.hostname.replace(/^www\./, '')
  let caminho = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')
  try {
    caminho = decodeURIComponent(caminho)
  } catch {
    /* mantém codificado */
  }
  const t = `${host}${caminho}`
  return t.length > 120 ? `${t.slice(0, 117)}…` : t || (raw ?? '').trim().slice(0, 120)
}
