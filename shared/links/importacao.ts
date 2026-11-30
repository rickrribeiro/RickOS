/**
 * Links V2 — leitores de importação (LK-301/302). PUROS e determinísticos: sem rede, sem IA, sem DOM.
 * Só LEEM: separam itens brutos (URL como veio, título fornecido, grupo, ordem, data) e erros por linha.
 * Validação, normalização, deduplicação e persistência ficam em outras camadas (server/links/importacao.ts).
 *
 * Formatos (docs/links/importacao.md):
 *  - colar:  uma URL por linha, várias separadas por espaço, `[título](url)`, `título <sep> url`, `url <sep> título`
 *  - onetab: "URL | título" por linha; linha em branco separa grupos (a exportação não traz nome de grupo)
 *  - html:   arquivo de favoritos no formato Netscape (Safari, Chrome, Edge, Firefox, Brave…)
 *  - json:   exportação própria do rickOS ({ formato: 'rickos-links', versao: 1 })
 * Nada do conteúdo é executado: HTML é tokenizado como texto, entidades são decodificadas, scripts ignorados.
 */

export const FORMATOS_IMPORTACAO = ['colar', 'onetab', 'html', 'json'] as const
export type FormatoImportacao = (typeof FORMATOS_IMPORTACAO)[number]

export const LIMITES_IMPORTACAO = {
  /** Tamanho máximo do texto/arquivo (caracteres). Favoritos com ícones embutidos podem ser grandes. */
  tamanho: 20_000_000,
  itens: 20_000,
  titulo: 500,
  erros: 500
} as const

export interface ItemBruto {
  /** Posição no arquivo (0..n), preserva a ordem original. */
  ordem: number
  /** Linha de origem (1..n), quando faz sentido no formato. */
  linha?: number
  url: string
  /** Título fornecido pela fonte (nunca inferido). */
  titulo: string | null
  /** Caminho de pastas (html) ou "Grupo N" (onetab). */
  grupo: string | null
  /** Data de inclusão informada pela fonte (ISO), quando houver. */
  adicionadoEm: string | null
  /** Tags informadas pela fonte (Firefox `TAGS`, JSON próprio). */
  tags: string[]
  descricao: string | null
  /** Campos extras do JSON próprio (restauração). */
  json?: ItemJson
}

export interface ErroImportacao {
  linha?: number
  motivo: 'linha_sem_url' | 'json_invalido' | 'formato_desconhecido' | 'item_invalido' | 'limite_itens' | 'limite_tamanho' | 'versao_nao_suportada'
}

export interface GrupoImportacao {
  nome: string
  quantidade: number
}

export interface ResultadoLeitura {
  formato: FormatoImportacao
  itens: ItemBruto[]
  erros: ErroImportacao[]
  grupos: GrupoImportacao[]
  /** true quando parou no limite de itens. */
  truncado: boolean
  /** Categorias/tags (e, desde a L5, coleções, sessões e filtros salvos) declaradas no JSON próprio (restauração). */
  json?: { categorias: CategoriaJson[]; tags: TagJson[]; colecoes?: ColecaoJson[]; sessoes?: SessaoJson[]; filtrosSalvos?: FiltroSalvoJson[] }
}

// ── JSON próprio (versão 1) ──────────────────────────────────────────────────

export const FORMATO_JSON = 'rickos-links'
export const VERSAO_JSON = 1

export interface CategoriaJson {
  nome: string
  cor?: string
  icone?: string | null
  ordem?: number
}
export interface TagJson {
  nome: string
  cor?: string | null
}
export interface ItemJson {
  url: string
  titulo?: string | null
  finalidade?: string
  categoria?: string | null
  tags?: string[]
  nota?: string | null
  descricao?: string | null
  motivo?: string | null
  marcado?: boolean
  fixado?: boolean
  arquivadoEm?: string | null
  criadoEm?: string | null
  atualizadoEm?: string | null
  ultimoAcesso?: string | null
  aberturas?: number
  origem?: string | null
  grupoOrigem?: string | null
  projetos?: Array<{ id: number; nome: string }>
  /** L4 (opcionais; arquivos antigos não têm). */
  recorrencia?: unknown
  recorrenciaUltima?: string | null
  recorrenciaResultado?: string | null
  intencao?: string | null
  estadoConsumo?: string | null
  consumidoEm?: string | null
  posicaoFila?: number | null
  naFilaDesde?: string | null
  /** L7: resumo gerado (nunca o conteúdo da página). L8: tópicos de Estudos por nome. */
  enriquecimento?: { resumo: string; conceitos?: string[]; palavrasChave?: string[]; geradoEm?: string } | null
  estudos?: string[]
}
/** L5: coleção com os membros por URL, na ordem manual. */
export interface ColecaoJson {
  nome: string
  descricao?: string | null
  cor?: string
  icone?: string | null
  favorita?: boolean
  ordem?: number
  links: string[]
}
/** L5: sessão (snapshot), itens com URL/título/janela como capturados. */
export interface SessaoJson {
  nome: string
  nota?: string | null
  origem?: string
  capturadaEm?: string
  arquivadaEm?: string | null
  itens: Array<{ url: string; titulo?: string | null; janela?: number }>
}
/** L4: filtro salvo; ids de categoria/tags/coleção vão também por NOME (`refs`) para remapear na restauração. */
export interface FiltroSalvoJson {
  nome: string
  consulta: Record<string, unknown>
  fixado?: boolean
  ordem?: number
  refs?: { categoria?: string | null; tags?: string[]; colecao?: string | null }
}
export interface ArquivoJson {
  formato: typeof FORMATO_JSON
  versao: number
  /** 'integral' (recuperação, inclui notas e metadados) ou 'compartilhar' (sem dados privados). */
  modo?: 'integral' | 'compartilhar'
  exportadoEm: string
  categorias: CategoriaJson[]
  tags: TagJson[]
  links: ItemJson[]
  /** Desde a L5 (opcionais, só no modo completo). */
  colecoes?: ColecaoJson[]
  sessoes?: SessaoJson[]
  filtrosSalvos?: FiltroSalvoJson[]
}

// ── utilidades ───────────────────────────────────────────────────────────────

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }

/** Decodifica entidades HTML (nomeadas comuns e numéricas). Nunca interpreta marcação. */
export function decodificarEntidades(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    const k = e.toLowerCase()
    if (k.startsWith('#x')) return codigo(parseInt(k.slice(2), 16), m)
    if (k.startsWith('#')) return codigo(parseInt(k.slice(1), 10), m)
    return ENTIDADES[k] ?? m
  })
}
function codigo(n: number, original: string): string {
  if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return original
  return String.fromCodePoint(n)
}

/** Remove controles e espaços repetidos; corta no limite. */
function limparTexto(s: string | null | undefined, max: number = LIMITES_IMPORTACAO.titulo): string | null {
  if (s == null) return null
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** "1700000000" (segundos; alguns navegadores usam micro/milissegundos) → ISO. */
function dataUnix(v: string | undefined): string | null {
  if (!v || !/^\d{1,19}$/.test(v)) return null
  let n = Number(v)
  if (n > 1e14) n = Math.floor(n / 1000) // microssegundos
  if (n > 1e11) n = Math.floor(n / 1000) // milissegundos
  if (n < 0 || n > 4102444800) return null // até 2100
  return new Date(n * 1000).toISOString()
}

const RE_URL = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi
/** Pontuação final que quase nunca faz parte da URL quando ela aparece no meio de texto. */
function aparar(url: string): string {
  let u = url
  while (/[.,;:!?)\]}>'"»]$/.test(u)) {
    if (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) >= (u.match(/\)/g)?.length ?? 0)) break
    u = u.slice(0, -1)
  }
  return u
}
/** "example.com/x" ou "localhost:3000" sozinho na linha (sem espaços). */
const RE_DOMINIO_SOLTO = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$|^localhost(?::\d+)?(?:[/?#]\S*)?$/i

function novoItem(ordem: number, url: string, extra: Partial<ItemBruto> = {}): ItemBruto {
  return { ordem, url: url.trim(), titulo: null, grupo: null, adicionadoEm: null, tags: [], descricao: null, ...extra }
}

function finalizar(formato: FormatoImportacao, itens: ItemBruto[], erros: ErroImportacao[], truncado: boolean, extra: Partial<ResultadoLeitura> = {}): ResultadoLeitura {
  const cont = new Map<string, number>()
  for (const i of itens) if (i.grupo) cont.set(i.grupo, (cont.get(i.grupo) ?? 0) + 1)
  return { formato, itens, erros: erros.slice(0, LIMITES_IMPORTACAO.erros), grupos: [...cont].map(([nome, quantidade]) => ({ nome, quantidade })), truncado, ...extra }
}

// ── detecção ─────────────────────────────────────────────────────────────────

export function detectarFormato(texto: string): FormatoImportacao {
  const ini = texto.slice(0, 4096).trimStart()
  if (ini.startsWith('{')) {
    if (/"formato"\s*:\s*"rickos-links"/.test(texto.slice(0, 2000))) return 'json'
  }
  if (/<!DOCTYPE\s+NETSCAPE-Bookmark-file/i.test(ini) || /<DT>\s*<(A|H3)\b/i.test(texto.slice(0, 200_000))) return 'html'
  const linhas = texto.split(/\r\n|\r|\n/).slice(0, 2000).filter((l) => l.trim())
  if (linhas.length) {
    const onetab = linhas.filter((l) => /^\S+ \| /.test(l.trim())).length
    if (onetab / linhas.length >= 0.6) return 'onetab'
  }
  return 'colar'
}

export function lerImportacao(texto: string, formato?: FormatoImportacao): ResultadoLeitura {
  const f = formato ?? detectarFormato(texto)
  if (texto.length > LIMITES_IMPORTACAO.tamanho) return finalizar(f, [], [{ motivo: 'limite_tamanho' }], false)
  switch (f) {
    case 'onetab':
      return lerOneTab(texto)
    case 'html':
      return lerHtmlFavoritos(texto)
    case 'json':
      return lerJson(texto)
    default:
      return lerColado(texto)
  }
}

// ── colar ────────────────────────────────────────────────────────────────────

const SEPARADORES = [' | ', ' — ', ' – ', ' - ', '\t']

export function lerColado(texto: string): ResultadoLeitura {
  const itens: ItemBruto[] = []
  const erros: ErroImportacao[] = []
  let truncado = false
  const linhas = texto.split(/\r\n|\r|\n/)
  for (let n = 0; n < linhas.length; n++) {
    const linha = linhas[n].trim()
    if (!linha) continue
    if (itens.length >= LIMITES_IMPORTACAO.itens) {
      truncado = true
      erros.push({ motivo: 'limite_itens' })
      break
    }
    const add = (url: string, titulo: string | null = null): void => {
      itens.push(novoItem(itens.length, url, { linha: n + 1, titulo: limparTexto(titulo) }))
    }
    // [título](url)
    const md = [...linha.matchAll(/\[([^\]]{0,500})\]\((\S+?)\)/g)]
    if (md.length) {
      for (const m of md) add(m[2], m[1])
      continue
    }
    const urls = [...linha.matchAll(RE_URL)].map((m) => aparar(m[0]))
    if (urls.length === 1) {
      // "título <sep> url" ou "url <sep> título": o resto da linha é o título fornecido
      const resto = linha.replace(urls[0], '\u0000')
      let titulo: string | null = null
      for (const sep of SEPARADORES) {
        const partes = resto.split(sep)
        if (partes.length >= 2) {
          titulo = partes.filter((p) => !p.includes('\u0000')).join(sep).trim() || null
          break
        }
      }
      add(urls[0], titulo)
      continue
    }
    if (urls.length > 1) {
      for (const u of urls) add(u)
      continue
    }
    if (RE_DOMINIO_SOLTO.test(linha)) {
      add(linha)
      continue
    }
    erros.push({ linha: n + 1, motivo: 'linha_sem_url' })
  }
  return finalizar('colar', itens, erros, truncado)
}

// ── OneTab ───────────────────────────────────────────────────────────────────

/**
 * Exportação de texto do OneTab: "URL | título" (o título pode conter " | "; só o primeiro separa). Linhas em
 * branco separam grupos; a exportação não traz o nome do grupo, então eles viram "Grupo 1", "Grupo 2"…
 */
export function lerOneTab(texto: string): ResultadoLeitura {
  const itens: ItemBruto[] = []
  const erros: ErroImportacao[] = []
  let truncado = false
  let grupo = 1
  let noGrupo = 0
  const linhas = texto.split(/\r\n|\r|\n/)
  for (let n = 0; n < linhas.length; n++) {
    const linha = linhas[n].trim()
    if (!linha) {
      if (noGrupo > 0) {
        grupo++
        noGrupo = 0
      }
      continue
    }
    if (itens.length >= LIMITES_IMPORTACAO.itens) {
      truncado = true
      erros.push({ motivo: 'limite_itens' })
      break
    }
    const i = linha.indexOf(' | ')
    const url = (i >= 0 ? linha.slice(0, i) : linha).trim()
    const titulo = i >= 0 ? linha.slice(i + 3) : null
    if (!url || /\s/.test(url)) {
      erros.push({ linha: n + 1, motivo: 'linha_sem_url' })
      continue
    }
    itens.push(novoItem(itens.length, url, { linha: n + 1, titulo: limparTexto(titulo), grupo: `Grupo ${grupo}` }))
    noGrupo++
  }
  return finalizar('onetab', itens, erros, truncado)
}

// ── HTML de favoritos (Netscape) ─────────────────────────────────────────────

function atributos(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/([a-z_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const nome = m[1].toLowerCase()
    if (nome === 'icon' || nome === 'icon_uri') continue // ícones embutidos (data:) são ignorados
    out[nome] = decodificarEntidades(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return out
}

/**
 * Tokenizador tolerante do formato Netscape: `<DL>` abre nível, `</DL>` fecha, `<H3>` nomeia a pasta do próximo
 * `<DL>`, `<A HREF>` é um favorito, `<DD>` é a descrição do favorito anterior. Marcação desconhecida é ignorada;
 * arquivos truncados ou malformados rendem o que for possível ler.
 */
export function lerHtmlFavoritos(texto: string): ResultadoLeitura {
  const itens: ItemBruto[] = []
  const erros: ErroImportacao[] = []
  let truncado = false
  const pastas: string[] = []
  let pastaPendente: string | null = null
  let ultimo: ItemBruto | null = null
  // remove blocos que nunca têm favoritos (script/style/comentários) sem interpretá-los
  const fonte = texto.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
  const baixo = fonte.toLowerCase() // uma vez só: buscar fechamentos sem custo quadrático
  const re = /<(\/?)(dl|h3|a|dd)\b([^>]*)>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(fonte))) {
    const fecha = m[1] === '/'
    const tag = m[2].toLowerCase()
    if (tag === 'dl') {
      if (!fecha) {
        if (pastaPendente !== null) pastas.push(pastaPendente)
        else pastas.push('') // <DL> sem título (raiz)
        pastaPendente = null
      } else pastas.pop()
      ultimo = null
      continue
    }
    if (tag === 'h3' && !fecha) {
      const fim = baixo.indexOf('</h3>', re.lastIndex)
      const nome = fim >= 0 ? fonte.slice(re.lastIndex, fim) : ''
      pastaPendente = limparTexto(decodificarEntidades(nome.replace(/<[^>]*>/g, '')), 200) ?? ''
      re.lastIndex = fim >= 0 ? fim + 5 : re.lastIndex
      ultimo = null
      continue
    }
    if (tag === 'a' && !fecha) {
      if (itens.length >= LIMITES_IMPORTACAO.itens) {
        truncado = true
        erros.push({ motivo: 'limite_itens' })
        break
      }
      const attrs = atributos(m[3])
      const fim = baixo.indexOf('</a>', re.lastIndex)
      const corpo = fim >= 0 ? fonte.slice(re.lastIndex, Math.min(fim, re.lastIndex + 4000)) : ''
      re.lastIndex = fim >= 0 ? fim + 4 : re.lastIndex
      const href = (attrs.href ?? '').trim()
      if (!href) {
        erros.push({ motivo: 'item_invalido' })
        ultimo = null
        continue
      }
      const grupo = pastas.filter(Boolean).join(' / ') || null
      ultimo = novoItem(itens.length, href, {
        titulo: limparTexto(decodificarEntidades(corpo.replace(/<[^>]*>/g, ''))),
        grupo,
        adicionadoEm: dataUnix(attrs.add_date),
        tags: (attrs.tags ?? '').split(',').map((t) => limparTexto(t, 60)).filter((t): t is string => !!t)
      })
      itens.push(ultimo)
      continue
    }
    if (tag === 'dd' && !fecha && ultimo) {
      const prox = fonte.slice(re.lastIndex, re.lastIndex + 4000).search(/<(dt|dl|\/dl|dd)\b/i)
      const desc = fonte.slice(re.lastIndex, prox >= 0 ? re.lastIndex + prox : re.lastIndex + 2000)
      ultimo.descricao = limparTexto(decodificarEntidades(desc.replace(/<[^>]*>/g, '')), 1000)
      ultimo = null
    }
  }
  if (!itens.length && !/<DT>|<A\b/i.test(fonte)) erros.push({ motivo: 'formato_desconhecido' })
  return finalizar('html', itens, erros, truncado)
}

// ── JSON próprio ─────────────────────────────────────────────────────────────

const str = (v: unknown, max: number = LIMITES_IMPORTACAO.titulo): string | null => (typeof v === 'string' ? limparTexto(v, max) : null)

export function lerJson(texto: string): ResultadoLeitura {
  let dados: unknown
  try {
    dados = JSON.parse(texto)
  } catch {
    return finalizar('json', [], [{ motivo: 'json_invalido' }], false)
  }
  const d = dados as Partial<ArquivoJson>
  if (!d || typeof d !== 'object' || d.formato !== FORMATO_JSON || !Array.isArray(d.links)) return finalizar('json', [], [{ motivo: 'formato_desconhecido' }], false)
  if (d.versao !== VERSAO_JSON) return finalizar('json', [], [{ motivo: 'versao_nao_suportada' }], false)
  const itens: ItemBruto[] = []
  const erros: ErroImportacao[] = []
  let truncado = false
  for (let k = 0; k < d.links.length; k++) {
    if (itens.length >= LIMITES_IMPORTACAO.itens) {
      truncado = true
      erros.push({ motivo: 'limite_itens' })
      break
    }
    const l = d.links[k] as Partial<ItemJson> | null
    if (!l || typeof l !== 'object' || typeof l.url !== 'string' || !l.url.trim()) {
      erros.push({ linha: k + 1, motivo: 'item_invalido' })
      continue
    }
    const tags = Array.isArray(l.tags) ? l.tags.map((t) => str(t, 60)).filter((t): t is string => !!t) : []
    const json: ItemJson = {
      url: l.url.trim(),
      titulo: str(l.titulo),
      finalidade: typeof l.finalidade === 'string' ? l.finalidade : undefined,
      categoria: str(l.categoria, 60),
      tags,
      nota: str(l.nota, 10_000),
      descricao: str(l.descricao, 10_000),
      motivo: str(l.motivo, 10_000),
      marcado: l.marcado === true,
      fixado: l.fixado === true,
      arquivadoEm: str(l.arquivadoEm, 40),
      criadoEm: str(l.criadoEm, 40),
      atualizadoEm: str(l.atualizadoEm, 40),
      ultimoAcesso: str(l.ultimoAcesso, 40),
      aberturas: Number.isInteger(l.aberturas) && (l.aberturas as number) >= 0 ? (l.aberturas as number) : 0,
      origem: str(l.origem, 40),
      grupoOrigem: str(l.grupoOrigem, 200),
      projetos: Array.isArray(l.projetos)
        ? l.projetos.filter((p) => p && Number.isInteger(p.id) && typeof p.nome === 'string').map((p) => ({ id: p.id, nome: str(p.nome, 200) ?? '' }))
        : [],
      recorrencia: l.recorrencia ?? null,
      recorrenciaUltima: str(l.recorrenciaUltima, 10),
      recorrenciaResultado: str(l.recorrenciaResultado, 10),
      intencao: str(l.intencao, 20),
      estadoConsumo: str(l.estadoConsumo, 20),
      consumidoEm: str(l.consumidoEm, 40),
      posicaoFila: typeof l.posicaoFila === 'number' && Number.isFinite(l.posicaoFila) ? l.posicaoFila : null,
      naFilaDesde: str(l.naFilaDesde, 40),
      enriquecimento:
        l.enriquecimento && typeof l.enriquecimento === 'object' && typeof l.enriquecimento.resumo === 'string' && l.enriquecimento.resumo.trim()
          ? {
              resumo: l.enriquecimento.resumo.slice(0, 600),
              conceitos: Array.isArray(l.enriquecimento.conceitos) ? l.enriquecimento.conceitos.filter((x): x is string => typeof x === 'string').slice(0, 6).map((x) => x.slice(0, 80)) : [],
              palavrasChave: Array.isArray(l.enriquecimento.palavrasChave) ? l.enriquecimento.palavrasChave.filter((x): x is string => typeof x === 'string').slice(0, 10).map((x) => x.slice(0, 40)) : [],
              geradoEm: str(l.enriquecimento.geradoEm, 40) ?? undefined
            }
          : null,
      estudos: Array.isArray(l.estudos) ? l.estudos.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 50) : []
    }
    itens.push(novoItem(itens.length, json.url, { linha: k + 1, titulo: json.titulo ?? null, grupo: json.grupoOrigem ?? null, tags, descricao: json.descricao ?? null, adicionadoEm: json.criadoEm ?? null, json }))
  }
  const categorias = (Array.isArray(d.categorias) ? d.categorias : [])
    .filter((c) => c && typeof c.nome === 'string' && c.nome.trim())
    .slice(0, 500)
    .map((c) => ({ nome: limparTexto(c.nome, 60)!, cor: typeof c.cor === 'string' ? c.cor.slice(0, 32) : undefined, icone: typeof c.icone === 'string' ? c.icone.slice(0, 16) : null, ordem: Number(c.ordem) || 0 }))
  const tagsDecl = (Array.isArray(d.tags) ? d.tags : [])
    .filter((t) => t && typeof t.nome === 'string' && t.nome.trim())
    .slice(0, 5000)
    .map((t) => ({ nome: limparTexto(t.nome, 60)!, cor: typeof t.cor === 'string' ? t.cor.slice(0, 32) : null }))
  const urls = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string' && !!u.trim()).slice(0, max) : [])
  const colecoes: ColecaoJson[] = (Array.isArray(d.colecoes) ? d.colecoes : [])
    .filter((c) => c && typeof c.nome === 'string' && c.nome.trim())
    .slice(0, 1000)
    .map((c) => ({
      nome: limparTexto(c.nome, 80)!,
      descricao: str(c.descricao, 2000),
      cor: typeof c.cor === 'string' && /^#[0-9a-fA-F]{6}$/.test(c.cor) ? c.cor : undefined,
      icone: str(c.icone, 8),
      favorita: c.favorita === true,
      ordem: Number(c.ordem) || 0,
      links: urls(c.links, LIMITES_IMPORTACAO.itens)
    }))
  const sessoes: SessaoJson[] = (Array.isArray(d.sessoes) ? d.sessoes : [])
    .filter((s) => s && typeof s.nome === 'string' && s.nome.trim() && Array.isArray(s.itens))
    .slice(0, 1000)
    .map((s) => ({
      nome: limparTexto(s.nome, 120)!,
      nota: str(s.nota, 4000),
      origem: typeof s.origem === 'string' ? s.origem.slice(0, 20) : undefined,
      capturadaEm: str(s.capturadaEm, 40) ?? undefined,
      arquivadaEm: str(s.arquivadaEm, 40),
      itens: s.itens
        .filter((i) => i && typeof i.url === 'string' && i.url.trim())
        .slice(0, 2000)
        .map((i) => ({ url: i.url.trim(), titulo: str(i.titulo, 500), janela: Number.isInteger(i.janela) && (i.janela as number) >= 0 ? i.janela : 0 }))
    }))
  const filtrosSalvos: FiltroSalvoJson[] = (Array.isArray(d.filtrosSalvos) ? d.filtrosSalvos : [])
    .filter((f) => f && typeof f.nome === 'string' && f.nome.trim() && f.consulta && typeof f.consulta === 'object' && !Array.isArray(f.consulta))
    .slice(0, 500)
    .map((f) => ({
      nome: limparTexto(f.nome, 80)!,
      consulta: f.consulta,
      fixado: f.fixado === true,
      ordem: Number(f.ordem) || 0,
      refs: f.refs && typeof f.refs === 'object' ? { categoria: str(f.refs.categoria, 60), tags: Array.isArray(f.refs.tags) ? f.refs.tags.filter((x): x is string => typeof x === 'string').slice(0, 50) : undefined, colecao: str(f.refs.colecao, 80) } : undefined
    }))
  return finalizar('json', itens, erros, truncado, { json: { categorias, tags: tagsDecl, colecoes, sessoes, filtrosSalvos } })
}
