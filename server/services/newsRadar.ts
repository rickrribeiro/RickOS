/**
 * 🚀 Radar IA & Tech (Resumo de Notícias): coleta DETERMINÍSTICA em fontes públicas sem credencial,
 * normalização, deduplicação, pré-filtro barato e validação da resposta da IA.
 *
 * Fluxo de uma atualização (`montarRadar`):
 *   fontes (em paralelo, falha isolada) → janela de 7 dias → deduplicação (URL canônica + título)
 *   → pontuação (recência, temas, tração, confiabilidade, memória, já visto) → até MAX_CANDIDATOS
 *   com vagas de descoberta → UMA chamada de IA (feita por quem chama: `executarIa`, em news.ts,
 *   pelo gateway) → validação por índice. Links, datas e métricas vêm SEMPRE da coleta.
 *
 * Nada pessoal sai daqui para as fontes: as consultas são fixas e genéricas. O contexto da
 * Memória Pessoal só entra (por `memoria`) depois da coleta, para pontuar e para o prompt.
 * Todo texto coletado é dado não confiável: vai limpo, truncado e delimitado ao prompt.
 */
import {
  RADAR_JANELA_DIAS,
  RADAR_MAX_ITENS,
  RADAR_RECOMENDACOES,
  RADAR_TIPOS,
  type NewsRadar,
  type RadarFonteStatus,
  type RadarItem,
  type RadarLink,
  type RadarMetrica,
  type RadarRecomendacao,
  type RadarTipo
} from '../../shared/news'
import { tt } from '../i18n'
import { rssItems, xmlTag } from './rss'

// ─── Tipos ────────────────────────────────────────────────────────────────────

type TipoFonte = 'oficial' | 'comunidade' | 'repositorio' | 'modelo' | 'imprensa'

export interface Candidato {
  titulo: string
  descricao: string
  /** URL principal (a primeira da coleta). */
  url: string
  /** Chave de deduplicação (URL canônica). */
  chave: string
  links: RadarLink[]
  /** Publicação mais antiga entre as fontes (lançamento). */
  publicadoEm: string
  /** Atividade mais recente entre as fontes (para a recência). */
  ativoEm: string
  metricas: RadarMetrica[]
  fontes: string[]
  tipoFonte: TipoFonte
}

export type Buscar = (url: string, init?: RequestInit) => Promise<Response>

interface Contexto {
  desde: Date
  agora: Date
}

interface Fonte {
  id: string
  nome: string
  tipo: TipoFonte
  url: (c: Contexto) => string
  ler: (corpo: string, c: Contexto) => Omit<Candidato, 'chave' | 'fontes' | 'tipoFonte' | 'ativoEm'>[]
  headers?: Record<string, string>
}

// ─── Fontes ───────────────────────────────────────────────────────────────────

const seg = (d: Date): number => Math.floor(d.getTime() / 1000)
const dia = (d: Date): string => d.toISOString().slice(0, 10)
const hn = (id: string): string => `https://news.ycombinator.com/item?id=${id}`
const ehGithub = (u: string): boolean => /^https?:\/\/(www\.)?github\.com\/[^/]+\/[^/?#]+/i.test(u)

function linkPrincipal(url: string): RadarLink {
  return { tipo: ehGithub(url) ? 'github' : /huggingface\.co\//i.test(url) ? 'huggingface' : 'fonte', url }
}

function semHtml(s: string): string {
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

interface HitHn {
  objectID: string
  title?: string
  url?: string | null
  points?: number
  num_comments?: number
  created_at?: string
  story_text?: string | null
}

function lerHn(nome: string) {
  return (corpo: string): ReturnType<Fonte['ler']> => {
    const hits = (JSON.parse(corpo) as { hits?: HitHn[] }).hits ?? []
    return hits
      .filter((h) => h.title && h.created_at)
      .map((h) => {
        const discussao = hn(h.objectID)
        const url = h.url || discussao
        const links: RadarLink[] = [linkPrincipal(url)]
        if (url !== discussao) links.push({ tipo: 'discussao', url: discussao })
        return {
          titulo: h.title!,
          descricao: semHtml(h.story_text ?? '').slice(0, 300),
          url,
          links,
          publicadoEm: h.created_at!,
          metricas: [
            { tipo: 'pontos', valor: h.points ?? 0, fonte: nome },
            { tipo: 'comentarios', valor: h.num_comments ?? 0, fonte: nome }
          ]
        }
      })
  }
}

function lerRss(corpo: string, c: Contexto): ReturnType<Fonte['ler']> {
  const out: ReturnType<Fonte['ler']> = []
  for (const bloco of rssItems(corpo)) {
    const data = new Date(xmlTag(bloco, 'pubDate'))
    if (isNaN(data.getTime()) || data < c.desde) continue
    const veiculo = xmlTag(bloco, 'source')
    let titulo = xmlTag(bloco, 'title')
    // O Google News anexa " - Veículo" ao título
    if (veiculo && titulo.endsWith(` - ${veiculo}`)) titulo = titulo.slice(0, -(veiculo.length + 3))
    const url = xmlTag(bloco, 'link')
    if (!titulo || !/^https?:\/\//i.test(url)) continue
    const descricao = semHtml(xmlTag(bloco, 'description'))
    out.push({
      titulo,
      // a descrição do Google News só repete o título; o veículo ajuda a julgar a fonte
      descricao: veiculo ? `(${veiculo})` : descricao.slice(0, 300),
      url,
      links: [linkPrincipal(url)],
      publicadoEm: data.toISOString(),
      metricas: []
    })
  }
  return out
}

function rss(id: string, nome: string, tipo: TipoFonte, url: string): Fonte {
  return { id, nome, tipo, url: () => url, ler: lerRss }
}

function googleNews(id: string, consulta: string, idioma: 'en' | 'pt'): Fonte {
  const local = idioma === 'en' ? 'hl=en-US&gl=US&ceid=US:en' : 'hl=pt-BR&gl=BR&ceid=BR:pt-419'
  return rss(id, 'Google News', 'imprensa', `https://news.google.com/rss/search?q=${encodeURIComponent(`${consulta} when:7d`)}&${local}`)
}

/**
 * Conjunto inicial enxuto (todas públicas, gratuitas, sem chave): descoberta (HN, Show HN,
 * GitHub, Hugging Face, Lobsters), fontes oficiais (RSS) e imprensa por consulta fixa
 * (cobre a Anthropic, que não publica RSS). Fora por ora: Product Hunt (API exige token) e arXiv
 * (ruído alto; pesquisa com tração aparece no HN e no Hugging Face).
 */
export const FONTES_RADAR: Fonte[] = [
  {
    id: 'hn',
    nome: 'Hacker News',
    tipo: 'comunidade',
    url: (c) => `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=${encodeURIComponent(`created_at_i>${seg(c.desde)},points>60`)}&hitsPerPage=80`,
    ler: lerHn('Hacker News')
  },
  {
    id: 'showhn',
    nome: 'Show HN',
    tipo: 'comunidade',
    url: (c) => `https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=${encodeURIComponent(`created_at_i>${seg(c.desde)},points>15`)}&hitsPerPage=40`,
    ler: lerHn('Hacker News')
  },
  {
    id: 'github',
    nome: 'GitHub',
    tipo: 'repositorio',
    // repositórios CRIADOS na janela: as estrelas são todas recentes (tração real, não acumulada)
    url: (c) => `https://api.github.com/search/repositories?q=${encodeURIComponent(`created:>${dia(c.desde)} stars:>80`)}&sort=stars&order=desc&per_page=50`,
    headers: { Accept: 'application/vnd.github+json' },
    ler: (corpo) => {
      type Repo = { html_url: string; full_name: string; description: string | null; language: string | null; topics?: string[]; stargazers_count: number; created_at: string; archived?: boolean; fork?: boolean }
      return ((JSON.parse(corpo) as { items?: Repo[] }).items ?? [])
        .filter((r) => !r.archived && !r.fork)
        .map((r) => ({
          titulo: r.full_name,
          descricao: [r.description ?? '', r.language ? `[${r.language}]` : '', r.topics?.length ? `tópicos: ${r.topics.slice(0, 6).join(', ')}` : ''].filter(Boolean).join(' ').slice(0, 300),
          url: r.html_url,
          links: [{ tipo: 'github', url: r.html_url }],
          publicadoEm: r.created_at,
          metricas: [{ tipo: 'estrelas', valor: r.stargazers_count, fonte: 'GitHub' }]
        }))
    }
  },
  {
    id: 'huggingface',
    nome: 'Hugging Face',
    tipo: 'modelo',
    url: () => 'https://huggingface.co/api/models?sort=trendingScore&limit=40',
    ler: (corpo, c) => {
      type Modelo = { id: string; likes?: number; downloads?: number; createdAt?: string; pipeline_tag?: string; library_name?: string }
      return (JSON.parse(corpo) as Modelo[])
        .filter((m) => m.createdAt && new Date(m.createdAt) >= c.desde)
        .map((m) => {
          const url = `https://huggingface.co/${m.id}`
          return {
            titulo: m.id,
            descricao: ['modelo', m.pipeline_tag, m.library_name].filter(Boolean).join(' · '),
            url,
            links: [{ tipo: 'huggingface' as const, url }],
            publicadoEm: m.createdAt!,
            metricas: [
              { tipo: 'curtidas' as const, valor: m.likes ?? 0, fonte: 'Hugging Face' },
              { tipo: 'downloads' as const, valor: m.downloads ?? 0, fonte: 'Hugging Face' }
            ]
          }
        })
    }
  },
  {
    id: 'lobsters',
    nome: 'Lobsters',
    tipo: 'comunidade',
    url: () => 'https://lobste.rs/hottest.json',
    ler: (corpo, c) => {
      type Hist = { title: string; url: string; comments_url: string; score: number; comment_count: number; created_at: string; tags: string[]; description_plain?: string }
      return (JSON.parse(corpo) as Hist[])
        .filter((h) => h.score >= 10 && new Date(h.created_at) >= c.desde)
        .map((h) => {
          const url = h.url || h.comments_url
          const links: RadarLink[] = [linkPrincipal(url)]
          if (url !== h.comments_url) links.push({ tipo: 'discussao', url: h.comments_url })
          return {
            titulo: h.title,
            descricao: [`tags: ${h.tags.join(', ')}`, (h.description_plain ?? '').slice(0, 200)].filter(Boolean).join(' '),
            url,
            links,
            publicadoEm: new Date(h.created_at).toISOString(),
            metricas: [
              { tipo: 'pontos', valor: h.score, fonte: 'Lobsters' },
              { tipo: 'comentarios', valor: h.comment_count, fonte: 'Lobsters' }
            ]
          }
        })
    }
  },
  rss('openai', 'OpenAI', 'oficial', 'https://openai.com/news/rss.xml'),
  rss('google-ai', 'Google AI', 'oficial', 'https://blog.google/innovation-and-ai/technology/ai/rss/'),
  rss('deepmind', 'Google DeepMind', 'oficial', 'https://deepmind.google/blog/rss.xml'),
  rss('hf-blog', 'Hugging Face Blog', 'oficial', 'https://huggingface.co/blog/feed.xml'),
  rss('github-changelog', 'GitHub Changelog', 'oficial', 'https://github.blog/changelog/feed/'),
  rss('unity', 'Unity Blog', 'oficial', 'https://unity.com/blog/rss'),
  rss('dotnet', '.NET Blog', 'oficial', 'https://devblogs.microsoft.com/dotnet/feed/'),
  googleNews('gnews-anthropic', 'Anthropic OR "Claude Code"', 'en'),
  googleNews('gnews-agentes', '"AI agent" OR "coding agent" OR "Model Context Protocol" OR "open-source model"', 'en'),
  googleNews('gnews-pt', '"inteligência artificial" (lança OR lançamento OR "código aberto" OR ferramenta)', 'pt')
]

// ─── Coleta ───────────────────────────────────────────────────────────────────

const USER_AGENT = 'Mozilla/5.0 (compatible; rickOS-radar/1.0)'
const TIMEOUT_MS = 20_000

function erroDeFonte(status: number, nome: string): Error {
  if (status === 403 || status === 429) return new Error(tt('services.radarLimiteDaFonte', { fonte: nome, status }))
  return new Error(tt('services.radarFonteRespondeu', { fonte: nome, status }))
}

interface Coletado extends Omit<Candidato, 'chave'> {
  _ordem: number
}

async function coletarFonte(f: Fonte, c: Contexto, buscar: Buscar): Promise<Coletado[]> {
  const res = await buscar(f.url(c), { headers: { 'User-Agent': USER_AGENT, ...(f.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw erroDeFonte(res.status, f.nome)
  const itens = f.ler(await res.text(), c)
  return itens
    .filter((it) => {
      const d = new Date(it.publicadoEm)
      return !isNaN(d.getTime()) && d >= c.desde && d <= new Date(c.agora.getTime() + 3_600_000)
    })
    .map((it, i) => ({ ...it, fontes: [f.nome], tipoFonte: f.tipo, ativoEm: it.publicadoEm, _ordem: i }))
}

export async function coletar(fontes: Fonte[], c: Contexto, buscar: Buscar): Promise<{ itens: Coletado[]; status: RadarFonteStatus[] }> {
  const res = await Promise.allSettled(fontes.map((f) => coletarFonte(f, c, buscar)))
  const status: RadarFonteStatus[] = []
  const itens: Coletado[] = []
  res.forEach((r, i) => {
    const f = fontes[i]
    if (r.status === 'fulfilled') {
      itens.push(...r.value)
      status.push({ id: f.id, nome: f.nome, ok: true, itens: r.value.length })
    } else {
      const msg = r.reason instanceof Error ? r.reason.message : String(r.reason)
      status.push({ id: f.id, nome: f.nome, ok: false, itens: 0, erro: /timeout|abort/i.test(msg) ? tt('services.radarFonteTempo', { fonte: f.nome }) : msg.slice(0, 200) })
    }
  })
  return { itens, status }
}

// ─── Normalização e deduplicação ──────────────────────────────────────────────

const RASTREIO = /^(utm_|ref$|ref_src$|source$|fbclid$|gclid$|mc_|s$)/i

/** URL canônica para comparar: sem www, sem rastreio, sem barra final; GitHub = dono/repo. */
export function chaveUrl(url: string): string {
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase().replace(/^www\./, '')
    const partes = u.pathname.split('/').filter(Boolean)
    if (host === 'github.com' && partes.length >= 2) return `github.com/${partes[0]}/${partes[1]}`.toLowerCase()
    if (host === 'huggingface.co' && partes.length >= 2 && partes[0] !== 'blog') return `huggingface.co/${partes[0]}/${partes[1]}`.toLowerCase()
    const q = [...u.searchParams.entries()].filter(([k]) => !RASTREIO.test(k)).sort(([a], [b]) => a.localeCompare(b))
    const busca = q.length ? `?${q.map(([k, v]) => `${k}=${v}`).join('&')}` : ''
    return `${host}${u.pathname.replace(/\/+$/, '')}${busca}`
  } catch {
    return url.trim().toLowerCase()
  }
}

const VAZIAS = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'with', 'is', 'are', 'by', 'from', 'your', 'new', 'de', 'da', 'do', 'e', 'o', 'os', 'as', 'um', 'uma', 'para', 'com', 'em', 'no', 'na'])

/** Sufixos de variantes do mesmo modelo (quantização, formato, versão sem filtro). */
const VARIANTES = /^(gguf|awq|gptq|mlx|exl2|onnx|fp8|fp16|bf16|int4|int8|\d+bit|q\d\w*|uncensored|abliterated|gsq|rco|instruct|it)$/

function palavras(titulo: string): Set<string> {
  // "dono/nome" (GitHub, Hugging Face): compara só o nome, sem o dono e sem sufixos de variante
  const repo = titulo.match(/^[\w.-]+\/([\w.-]+)$/)
  if (repo) return new Set(repo[1].toLowerCase().split(/[-_]+/).filter((w) => w && !VARIANTES.test(w)))
  return new Set(
    titulo
      .toLowerCase()
      .replace(/^(show|ask|launch) hn:\s*/, '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9.+#]+/)
      .filter((w) => w.length > 1 && !VAZIAS.has(w))
  )
}

function parecidos(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 3 || b.size < 3) return false
  let comum = 0
  for (const w of a) if (b.has(w)) comum++
  return comum / (a.size + b.size - comum) >= 0.7
}

const PRIORIDADE: Record<TipoFonte, number> = { oficial: 0, repositorio: 1, modelo: 2, comunidade: 3, imprensa: 4 }

/** Junta a mesma novidade vinda de fontes diferentes (mesma URL canônica ou título quase igual). */
export function deduplicar(itens: Coletado[]): Candidato[] {
  const ordenados = [...itens].sort((a, b) => PRIORIDADE[a.tipoFonte] - PRIORIDADE[b.tipoFonte] || a._ordem - b._ordem)
  const grupos: { c: Candidato; chaves: Set<string>; palavras: Set<string> }[] = []
  for (const it of ordenados) {
    const chaves = new Set(it.links.map((l) => chaveUrl(l.url)))
    const pals = palavras(it.titulo)
    const g = grupos.find((x) => [...chaves].some((k) => x.chaves.has(k)) || parecidos(x.palavras, pals))
    if (!g) {
      const { _ordem: _, ...c } = it
      grupos.push({ c: { ...c, chave: chaveUrl(it.url), links: [...it.links], metricas: [...it.metricas], fontes: [...it.fontes] }, chaves, palavras: pals })
      continue
    }
    const c = g.c
    for (const l of it.links) {
      const k = chaveUrl(l.url)
      if (!c.links.some((x) => chaveUrl(x.url) === k)) c.links.push(l)
      g.chaves.add(k)
    }
    for (const m of it.metricas) if (!c.metricas.some((x) => x.tipo === m.tipo && x.fonte === m.fonte)) c.metricas.push(m)
    for (const f of it.fontes) if (!c.fontes.includes(f)) c.fontes.push(f)
    if (it.publicadoEm < c.publicadoEm) c.publicadoEm = it.publicadoEm
    if (it.ativoEm > c.ativoEm) c.ativoEm = it.ativoEm
    if (!c.descricao && it.descricao) c.descricao = it.descricao
  }
  return grupos.map((g) => g.c)
}

// ─── Pré-filtro (pontuação barata, sem IA) ────────────────────────────────────

/** Temas de interesse genéricos (orientação inicial; a descoberta não depende deles). */
const TEMAS: { id: string; peso: number; re: RegExp }[] = [
  { id: 'ia', peso: 0.35, re: /\b(ai|llms?|gpt[\w.-]*|claude|gemini|openai|anthropic|deepmind|mistral|deepseek|qwen|llama|inference|fine-?tun\w*|multimodal|embeddings?|rag|tokens?|transformers?|diffusion|open-?weights?|gguf|ollama|vllm|reasoning|intelig[eê]ncia artificial|ia)\b/i },
  { id: 'agentes', peso: 0.35, re: /\b(agents?|agentic|multi-?agents?|mcp|model context protocol|claude code|codex|cursor|copilot|aider|hooks?|plugins?|skills?|orchestrat\w*|browser automation|computer use|playwright|autonomous|agentes?)\b/i },
  { id: 'engenharia', peso: 0.3, re: /\b(architecture|testing|tests?|formal verification|static analysis|linters?|refactor\w*|observability|opentelemetry|ci\/cd|kubernetes|docker|databases?|postgres\w*|sqlite|queues?|kafka|distributed|compilers?|typescript|rust|golang|python|frameworks?|librar(y|ies)|sdks?|apis?|cli|terminal|devtools?|ide|editor|debugg\w*|profil\w*|performance|wasm|webassembly)\b/i },
  { id: 'jogos', peso: 0.35, re: /\b(unity|unreal|godot|game ?dev|gamedev|game engine|c#|\.net|dotnet|netcode|multiplayer|game servers?|ecs|simulation|jogos?)\b/i },
  { id: 'produto', peso: 0.15, re: /\b(open[- ]source|c[oó]digo aberto|self-?host\w*|alternative to|free|saas|launch\w*|releas\w*|introduc\w*|announc\w*|show hn|lan[cç]a\w*)\b/i }
]

/** Assuntos sem aplicação técnica (finanças, política, processos, boatos): caem bastante no ranking. */
const RUIDO = /\b(raises?|raised|funding|series [a-e]|valuation|ipo|stocks?|shares|earnings|revenue|lawsuits?|sues|sued|court|layoffs?|acqui(res|red|sition)|rumou?rs?|leak(ed|s)?|congress|senate|regulat\w*|investimento|a[cç][oõ]es|processo judicial|demiss\w*)\b/i

/** "How Empresa uses/turns/keeps…": história de cliente em blog oficial, quase sempre marketing. */
const CASO_DE_CLIENTE = /^[Hh]ow [A-Z][\w&.'-]*(?: [A-Z][\w&.'-]*){0,2} (?:uses?|used|turns?|lets|keeps|helps|built|builds|scales?|cut|cuts|saves?|is using|accelerates?)\b/

const TRACAO: Record<RadarMetrica['tipo'], number> = { pontos: 1500, estrelas: 8000, curtidas: 2000, downloads: 1_000_000, comentarios: 1000 }
const CONFIABILIDADE: Record<TipoFonte, number> = { oficial: 1, modelo: 0.8, comunidade: 0.7, repositorio: 0.6, imprensa: 0.55 }

export interface Pontuado extends Candidato {
  pontos: number
  relevancia: number
  tracao: number
}

function recencia(horas: number): number {
  if (horas <= 24) return 1
  if (horas <= 72) return 0.75
  return Math.max(0.3, 0.75 - (0.45 * (horas - 72)) / 96)
}

function tracaoDe(c: Candidato): number {
  let t = 0
  for (const m of c.metricas) {
    if (m.tipo === 'comentarios' || m.valor <= 0) continue
    t = Math.max(t, Math.min(1, Math.log10(m.valor + 1) / Math.log10(TRACAO[m.tipo])))
  }
  // fontes oficiais não publicam métrica; mais de uma fonte falando do mesmo assunto também é tração
  if (c.tipoFonte === 'oficial') t = Math.max(t, 0.35)
  return Math.min(1, t + 0.25 * (c.fontes.length - 1))
}

/** Termos (≥ 5 letras) das memórias usadas, para pontuar sem IA o que combina com o usuário. */
export function termosDeMemoria(titulos: string[]): string[] {
  const out = new Set<string>()
  for (const t of titulos) for (const w of palavras(t)) if (w.length >= 5) out.add(w)
  return [...out].slice(0, 60)
}

export function pontuar(c: Candidato, agora: Date, termos: string[], vistos: Set<string>): Pontuado {
  const texto = `${c.titulo} ${c.descricao}`
  const relevancia = Math.min(1, TEMAS.reduce((s, t) => s + (t.re.test(texto) ? t.peso : 0), 0))
  const tracao = tracaoDe(c)
  const horas = (agora.getTime() - new Date(c.ativoEm).getTime()) / 3_600_000
  const baixo = texto.toLowerCase()
  const memoria = Math.min(0.3, termos.filter((w) => baixo.includes(w)).length * 0.15)
  let pontos = 0.25 * relevancia + 0.25 * recencia(horas) + 0.35 * tracao + 0.1 * CONFIABILIDADE[c.tipoFonte] + memoria
  if (RUIDO.test(texto)) pontos *= 0.4
  else if (CASO_DE_CLIENTE.test(c.titulo)) pontos *= 0.7
  if (vistos.has(c.chave)) pontos *= 0.5
  return { ...c, pontos, relevancia, tracao }
}

export const MAX_CANDIDATOS = 36
const MAX_POR_FONTE = 7
/** Vagas para descobertas FORA dos temas conhecidos (evita bolha): muita tração, nenhum tema. */
const VAGAS_DESCOBERTA = 5

/** Escolhe os candidatos mandados à IA: melhores por pontos, no máx. 7 por fonte, + vagas de descoberta. */
export function selecionar(itens: Pontuado[], max = MAX_CANDIDATOS): Pontuado[] {
  const porPontos = [...itens].sort((a, b) => b.pontos - a.pontos)
  const escolhidos: Pontuado[] = []
  const porFonte = new Map<string, number>()
  const cabe = (c: Pontuado): boolean => (porFonte.get(c.fontes[0]) ?? 0) < MAX_POR_FONTE
  const pegar = (c: Pontuado): void => {
    escolhidos.push(c)
    porFonte.set(c.fontes[0], (porFonte.get(c.fontes[0]) ?? 0) + 1)
  }
  const descobertas = porPontos.filter((c) => c.relevancia === 0 && c.tracao >= 0.5 && !RUIDO.test(`${c.titulo} ${c.descricao}`)).slice(0, VAGAS_DESCOBERTA)
  for (const c of descobertas) if (cabe(c)) pegar(c)
  for (const c of porPontos) {
    if (escolhidos.length >= max) break
    if (!escolhidos.includes(c) && cabe(c)) pegar(c)
  }
  return escolhidos.slice(0, max).sort((a, b) => b.pontos - a.pontos)
}

// ─── Prompt (dados não confiáveis) ────────────────────────────────────────────

/** Texto externo → linha segura: sem controles, sem marcação, sem os delimitadores do prompt, truncado. */
export function limparTexto(s: string, max: number): string {
  return s
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ')
    .replace(/<\/?[a-z_]+[^>]*>/gi, ' ')
    .replace(/[<>]/g, ' ')
    .replace(/```/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

const fmtNum = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n))

function hostDe(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Lista numerada que vai ao modelo: SEM URLs (a IA escolhe por índice; o link vem da coleta). */
export function blocoCandidatos(cands: Candidato[]): string {
  return cands
    .map((c, i) => {
      const meta = [
        c.tipoFonte,
        c.fontes.join(' + '),
        c.publicadoEm.slice(0, 10),
        hostDe(c.url),
        ...c.metricas.map((m) => `${fmtNum(m.valor)} ${m.tipo} (${m.fonte})`)
      ].filter(Boolean)
      const desc = limparTexto(c.descricao, 280)
      return `[${i + 1}] ${limparTexto(c.titulo, 160)}\n    ${meta.join(' · ')}${desc ? `\n    ${desc}` : ''}`
    })
    .join('\n')
}

// ─── Resposta da IA ───────────────────────────────────────────────────────────

interface ItemIa {
  indice?: unknown
  tipo?: unknown
  recomendacao?: unknown
  titulo?: unknown
  temas?: unknown
  resumo?: unknown
  por_que_importa?: unknown
  como_aproveitar?: unknown
  experimento?: unknown
  justificativa?: unknown
}

/** Texto da IA: sem URLs (link só da coleta) nem marcação, truncado. */
function textoIa(v: unknown, max: number): string {
  return limparTexto(String(v ?? '').replace(/\b(https?:\/\/|www\.)\S+/gi, ''), max)
}

const TIPO_PADRAO: Record<TipoFonte, RadarTipo> = { oficial: 'lancamento', repositorio: 'emergente', modelo: 'lancamento', comunidade: 'em_alta', imprensa: 'atualizacao' }

/**
 * Valida a resposta da IA contra os candidatos: índice tem que existir e não repetir; tipo e
 * recomendação só dos enums; links, data e métricas vêm do candidato. JSON quebrado ou
 * nenhum índice válido (quando a IA devolveu itens) = erro, para a busca mostrar a falha.
 */
export function validarResposta(texto: string, cands: Candidato[]): RadarItem[] {
  let bruto: unknown
  try {
    bruto = JSON.parse(texto)
  } catch {
    throw new Error(tt('services.radarRespostaInvalida'))
  }
  const lista = Array.isArray(bruto) ? bruto : (bruto as { itens?: unknown } | null)?.itens
  if (!Array.isArray(lista)) throw new Error(tt('services.radarRespostaInvalida'))
  const usados = new Set<number>()
  const out: RadarItem[] = []
  for (const raw of lista as ItemIa[]) {
    if (out.length >= RADAR_MAX_ITENS) break
    if (!raw || typeof raw !== 'object') continue
    const n = typeof raw.indice === 'number' ? raw.indice : Number(raw.indice)
    const c = Number.isInteger(n) ? cands[n - 1] : undefined
    if (!c || usados.has(n)) continue
    const titulo = textoIa(raw.titulo, 140)
    const resumo = textoIa(raw.resumo, 400)
    if (!titulo || !resumo) continue
    usados.add(n)
    const tipo = RADAR_TIPOS.includes(raw.tipo as RadarTipo) ? (raw.tipo as RadarTipo) : TIPO_PADRAO[c.tipoFonte]
    const recomendacao = RADAR_RECOMENDACOES.includes(raw.recomendacao as RadarRecomendacao) ? (raw.recomendacao as RadarRecomendacao) : 'acompanhar'
    out.push({
      titulo,
      tituloOriginal: limparTexto(c.titulo, 200),
      tipo,
      recomendacao,
      temas: (Array.isArray(raw.temas) ? raw.temas : []).map((t) => textoIa(t, 24)).filter(Boolean).slice(0, 4),
      publicadoEm: c.publicadoEm,
      resumo,
      porQueImporta: textoIa(raw.por_que_importa, 400),
      comoAproveitar: textoIa(raw.como_aproveitar, 400),
      experimento: textoIa(raw.experimento, 400),
      justificativa: textoIa(raw.justificativa, 240),
      links: c.links.slice(0, 4),
      metricas: c.metricas.filter((m) => m.valor > 0),
      fontes: c.fontes
    })
  }
  if (lista.length > 0 && out.length === 0) throw new Error(tt('services.radarIndicesInvalidos'))
  return out
}

/** "💡 Vale testar hoje": o primeiro 🟢 (a IA ordena por relevância). Sem chamada extra de IA. */
export function escolherDestaque(itens: RadarItem[]): number | null {
  const i = itens.findIndex((it) => it.recomendacao === 'agora' && !!it.experimento)
  return i >= 0 ? i : null
}

// ─── Atualização completa ─────────────────────────────────────────────────────

/** Início (instante) da janela: meia-noite local de 6 dias atrás. `tzOffsetMin` = `getTimezoneOffset()` do cliente. */
export function inicioJanela(agora: Date, tzOffsetMin: number, dias = RADAR_JANELA_DIAS): Date {
  const local = new Date(agora.getTime() - tzOffsetMin * 60_000)
  const meiaNoite = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - (dias - 1))
  return new Date(meiaNoite + tzOffsetMin * 60_000)
}

export interface ParamsIaRadar {
  desde: string
  ate: string
  maxItens: number
  memoria: string
  candidatos: string
}

export interface OpcoesRadar {
  agora: Date
  tzOffsetMin: number
  buscar: Buscar
  /** Contexto da Memória Pessoal (vazio se desligada/indisponível). Recebe os títulos mais bem pontuados. */
  memoria: (titulos: string[]) => Promise<{ block: string; titulos: string[] }>
  /** Chaves de URL já mostradas em atualizações de OUTROS dias (caem no ranking; não somem). */
  vistos: Set<string>
  /** A única chamada de IA (gateway, em news.ts). Devolve o texto JSON. */
  executarIa: (p: ParamsIaRadar) => Promise<string>
  model: string
  fontes?: Fonte[]
}

export async function montarRadar(o: OpcoesRadar): Promise<NewsRadar> {
  const desde = inicioJanela(o.agora, o.tzOffsetMin)
  const ctx = { desde, agora: o.agora }
  const { itens, status } = await coletar(o.fontes ?? FONTES_RADAR, ctx, o.buscar)
  if (status.every((s) => !s.ok)) throw new Error(tt('services.radarNenhumaFonte', { erro: status[0]?.erro ?? '' }))

  const unicos = deduplicar(itens)
  const semMemoria = unicos.map((c) => pontuar(c, o.agora, [], o.vistos))
  const topo = [...semMemoria].sort((a, b) => b.pontos - a.pontos).slice(0, 25).map((c) => c.titulo)
  const mem = await o.memoria(topo).catch(() => ({ block: '', titulos: [] as string[] }))
  const termos = termosDeMemoria(mem.titulos)
  const cands = selecionar(termos.length ? unicos.map((c) => pontuar(c, o.agora, termos, o.vistos)) : semMemoria)

  const base = {
    generatedAt: o.agora.toISOString(),
    desde: desde.toISOString(),
    model: o.model,
    coletados: itens.length,
    candidatos: cands.length,
    fontes: status,
    memoryItems: mem.titulos.length || undefined
  }
  if (!cands.length) return { ...base, itens: [], destaque: null }

  const texto = await o.executarIa({
    desde: dia(desde),
    ate: dia(o.agora),
    maxItens: RADAR_MAX_ITENS,
    memoria: mem.block,
    candidatos: blocoCandidatos(cands)
  })
  const lista = validarResposta(texto, cands)
  return { ...base, itens: lista, destaque: escolherDestaque(lista) }
}
