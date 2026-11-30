/**
 * Links V2 — busca convencional de metadados leves (LK-306, ADR-L13). Só por ação do usuário; SEM IA.
 *
 * Proteções (arquitetura §10):
 * - só http/https, portas 80/443, sem credenciais na URL, nunca para links internos/privados;
 * - o destino é validado NO MOMENTO DA CONEXÃO: o `lookup` do socket resolve uma vez, recusa se QUALQUER endereço
 *   for privado/loopback/link-local/CGNAT/metadados (v4, v6, mapeados) e conecta exatamente no endereço validado
 *   (sem segunda resolução → sem DNS rebinding); depois de conectar, o IP efetivo do socket é conferido de novo;
 * - redirecionamentos manuais (no máx. 3), cada um revalidado do zero;
 * - tempo total limitado, corpo limitado (para ao achar </head>), só text/html ou xhtml;
 * - nenhum cookie, credencial ou sessão; User-Agent genérico; no máx. 4 buscas simultâneas;
 * - o corpo nunca é gravado: só o título/nome do site extraídos voltam para a interface, e o usuário decide aplicar.
 */
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { decodificarEntidades } from '../../shared/links/importacao'
import { classificarRisco, ipPrivado, redigir, validarUrl } from '../../shared/links/url'

export type MotivoBusca = 'url_invalida' | 'interno' | 'porta' | 'credenciais' | 'ip_privado' | 'dns' | 'timeout' | 'tipo' | 'status' | 'redirecionamentos' | 'rede'

export class ErroBusca extends Error {
  constructor(public motivo: MotivoBusca) {
    super(motivo)
  }
}

export interface Metadados {
  titulo: string | null
  site: string | null
  /** URL final depois dos redirecionamentos, redigida (sem credenciais/valores sensíveis). */
  urlFinal: string
}

export interface OpcoesBusca {
  /** Resolução DNS (injetável nos testes). Padrão: dns.lookup com todos os endereços. */
  resolver?: (host: string) => Promise<Array<{ address: string; family: number }>>
  /** Política de IP (injetável nos testes). Padrão: recusa qualquer IP privado/reservado. */
  ipPermitido?: (ip: string) => boolean
  portas?: number[]
  timeoutMs?: number
  maxBytes?: number
  maxRedirecionamentos?: number
  /** Corpo inteiro (até maxBytes) em vez de parar no fim do <head>. Usado só pelo enriquecimento (L7). */
  corpoInteiro?: boolean
}

const PADRAO = { portas: [80, 443], timeoutMs: 8000, maxBytes: 512 * 1024, maxRedirecionamentos: 3, corpoInteiro: false }
const USER_AGENT = 'Mozilla/5.0 (compatible; rickOS-links/1.0; +metadados)'

// ── limite de concorrência ───────────────────────────────────────────────────
const MAX_SIMULTANEAS = 4
let emAndamento = 0
const fila: Array<() => void> = []
async function comVaga<T>(fn: () => Promise<T>): Promise<T> {
  if (emAndamento >= MAX_SIMULTANEAS) await new Promise<void>((ok) => fila.push(ok))
  emAndamento++
  try {
    return await fn()
  } finally {
    emAndamento--
    fila.shift()?.()
  }
}

const resolverPadrao = async (host: string): Promise<Array<{ address: string; family: number }>> => dns.promises.lookup(host, { all: true, verbatim: true })

/** Checagens que não dependem de rede. */
function validarDestino(u: URL, portas: number[]): void {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ErroBusca('url_invalida')
  if (u.username || u.password) throw new ErroBusca('credenciais')
  if (classificarRisco(u.href).interno) throw new ErroBusca('interno')
  const porta = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80
  if (!portas.includes(porta)) throw new ErroBusca('porta')
}

interface RespostaBruta {
  status: number
  location: string | null
  contentType: string
  corpo: Buffer
}

function requisitar(u: URL, o: Required<Omit<OpcoesBusca, 'resolver' | 'ipPermitido'>> & Pick<OpcoesBusca, 'resolver' | 'ipPermitido'>, prazo: number): Promise<RespostaBruta> {
  const resolver = o.resolver ?? resolverPadrao
  const permitido = o.ipPermitido ?? ((ip: string) => !ipPrivado(ip))
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(host) && !permitido(host)) return Promise.reject(new ErroBusca('ip_privado'))
  return new Promise((resolve, reject) => {
    let terminou = false
    const falhar = (e: ErroBusca): void => {
      if (terminou) return
      terminou = true
      reject(e)
      req.destroy()
    }
    // lookup do socket: resolve UMA vez, valida TODOS os endereços e conecta no validado
    const lookup = (hostname: string, opts: dns.LookupOptions, cb: (err: Error | null, address: string | dns.LookupAddress[], family?: number) => void): void => {
      resolver(hostname)
        .then((addrs) => {
          if (!addrs.length) return cb(new ErroBusca('dns'), '', 0)
          if (addrs.some((a) => !permitido(a.address))) return cb(new ErroBusca('ip_privado'), '', 0)
          const escolhido = addrs[0]
          if (opts?.all) cb(null, [{ address: escolhido.address, family: escolhido.family }])
          else cb(null, escolhido.address, escolhido.family)
        })
        .catch(() => cb(new ErroBusca('dns'), '', 0))
    }
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.request(
      u,
      {
        method: 'GET',
        lookup: lookup as unknown as typeof dns.lookup,
        agent: false,
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml;q=0.9', 'accept-encoding': 'identity', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8' }
      },
      (res) => {
        const status = res.statusCode ?? 0
        const location = typeof res.headers.location === 'string' ? res.headers.location : null
        const contentType = String(res.headers['content-type'] ?? '')
        if (status >= 300 && status < 400) {
          terminou = true
          res.resume()
          req.destroy()
          return resolve({ status, location, contentType, corpo: Buffer.alloc(0) })
        }
        const partes: Buffer[] = []
        let total = 0
        res.on('data', (c: Buffer) => {
          if (terminou) return
          partes.push(c)
          total += c.length
          if (total >= o.maxBytes || (!o.corpoInteiro && /<\/head\s*>/i.test(c.toString('latin1')))) {
            terminou = true
            resolve({ status, location, contentType, corpo: Buffer.concat(partes).subarray(0, o.maxBytes) })
            req.destroy()
          }
        })
        res.on('end', () => {
          if (terminou) return
          terminou = true
          resolve({ status, location, contentType, corpo: Buffer.concat(partes) })
        })
        res.on('error', () => falhar(new ErroBusca('rede')))
      }
    )
    req.on('socket', (s) => {
      s.on('connect', () => {
        const ip = (s.remoteAddress ?? '').replace(/^::ffff:/, '')
        if (!ip || !permitido(ip)) falhar(new ErroBusca('ip_privado'))
      })
    })
    req.setTimeout(Math.max(1, prazo - Date.now()), () => falhar(new ErroBusca('timeout')))
    const relogio = setTimeout(() => falhar(new ErroBusca('timeout')), Math.max(1, prazo - Date.now()))
    req.on('close', () => clearTimeout(relogio))
    req.on('error', (e) => falhar(e instanceof ErroBusca ? e : new ErroBusca('rede')))
    req.end()
  })
}

function extrair(corpo: Buffer, contentType: string): { titulo: string | null; site: string | null } {
  const cabeca = corpo.toString('latin1')
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(cabeca)?.[1] ?? 'utf-8'
  let html: string
  try {
    html = new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(corpo)
  } catch {
    html = new TextDecoder('utf-8').decode(corpo)
  }
  const meta = (prop: string): string | null => {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i')
    const tag = re.exec(html)?.[0]
    const v = tag ? /content=["']([^"']*)["']/i.exec(tag)?.[1] : null
    return v ?? null
  }
  const limpar = (s: string | null): string | null => {
    if (!s) return null
    const t = decodificarEntidades(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
    return t ? t.slice(0, 300) : null
  }
  const titulo = limpar(meta('og:title') ?? meta('twitter:title') ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? null)
  return { titulo, site: limpar(meta('og:site_name')) }
}

/** Texto visível de um HTML (sem scripts, estilos, menus, rodapés nem formulários); prefere <article>/<main>. */
export function extrairTexto(html: string): string {
  let h = html.replace(/<!--[\s\S]*?-->/g, ' ')
  for (const tag of ['script', 'style', 'noscript', 'svg', 'nav', 'header', 'footer', 'form', 'aside', 'template', 'iframe']) {
    h = h.replace(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}\\s*>`, 'gi'), ' ')
  }
  const foco = /<article\b[\s\S]*?<\/article\s*>/i.exec(h)?.[0] ?? /<main\b[\s\S]*?<\/main\s*>/i.exec(h)?.[0] ?? /<body\b[\s\S]*$/i.exec(h)?.[0] ?? h
  return decodificarEntidades(foco.replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

/**
 * Texto público de uma página (L7), com as MESMAS proteções de rede (SSRF, portas, redirecionamentos, tempo, tamanho
 * até 1 MB, só HTML). Fica só em memória: quem chama usa e descarta. Não envia cookies nem credenciais, então não
 * passa de login/paywall — nesses casos o texto vem curto e o enriquecimento informa a limitação.
 */
export async function buscarTextoPublico(url: string, opcoes: OpcoesBusca = {}): Promise<{ titulo: string | null; texto: string; urlFinal: string }> {
  const o = { ...PADRAO, maxBytes: 1024 * 1024, timeoutMs: 12_000, ...opcoes, corpoInteiro: true }
  const v = validarUrl(url)
  if (!v.ok) throw new ErroBusca('url_invalida')
  return comVaga(async () => {
    const prazo = Date.now() + o.timeoutMs
    let atual = new URL(v.abrir)
    for (let salto = 0; salto <= o.maxRedirecionamentos; salto++) {
      validarDestino(atual, o.portas)
      const r = await requisitar(atual, o, prazo)
      if (r.status >= 300 && r.status < 400) {
        if (!r.location) throw new ErroBusca('status')
        try {
          atual = new URL(r.location, atual)
        } catch {
          throw new ErroBusca('url_invalida')
        }
        continue
      }
      if (r.status < 200 || r.status >= 300) throw new ErroBusca('status')
      if (!/text\/html|application\/xhtml\+xml/i.test(r.contentType)) throw new ErroBusca('tipo')
      const { titulo } = extrair(r.corpo, r.contentType)
      const charset = /charset=["']?([\w-]+)/i.exec(r.contentType)?.[1] ?? 'utf-8'
      let html: string
      try {
        html = new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(r.corpo)
      } catch {
        html = new TextDecoder('utf-8').decode(r.corpo)
      }
      return { titulo, texto: extrairTexto(html), urlFinal: redigir(atual.href) }
    }
    throw new ErroBusca('redirecionamentos')
  })
}

/** Busca título e nome do site de uma URL pública. Lança ErroBusca com o motivo; nunca grava nada. */
export async function buscarMetadados(url: string, opcoes: OpcoesBusca = {}): Promise<Metadados> {
  const o = { ...PADRAO, ...opcoes }
  const v = validarUrl(url)
  if (!v.ok) throw new ErroBusca('url_invalida')
  return comVaga(async () => {
    const prazo = Date.now() + o.timeoutMs
    let atual = new URL(v.abrir)
    for (let salto = 0; salto <= o.maxRedirecionamentos; salto++) {
      validarDestino(atual, o.portas)
      const r = await requisitar(atual, o, prazo)
      if (r.status >= 300 && r.status < 400) {
        if (!r.location) throw new ErroBusca('status')
        let prox: URL
        try {
          prox = new URL(r.location, atual)
        } catch {
          throw new ErroBusca('url_invalida')
        }
        atual = prox
        continue
      }
      if (r.status < 200 || r.status >= 300) throw new ErroBusca('status')
      if (!/text\/html|application\/xhtml\+xml/i.test(r.contentType)) throw new ErroBusca('tipo')
      return { ...extrair(r.corpo, r.contentType), urlFinal: redigir(atual.href) }
    }
    throw new ErroBusca('redirecionamentos')
  })
}
