import { extractFromText } from './agent'
import { getMemoryContext, type MemoryContext } from './context'
import { startManualJob } from './jobs'
import { MemoryError } from './repo'
import type { PedidoBriefing } from '../../shared/briefingEstudo'
import { ampliarBriefing, buscarBriefing } from './studyBriefing'

/**
 * Integrações APROVADAS com outros módulos (docs/memoria/integracoes.md, 2026-11-25).
 *
 * Cada canal fixa o `useCase` aqui no servidor: o front só manda a consulta (o que a
 * operação já sabe — destino, cidade, tarefas), nunca categorias, sensibilidade ou outro
 * caso de uso. A política (`policy.ts`) continua decidindo o que sai. Tudo é opcional:
 * memória vazia/indisponível devolve bloco vazio e a funcionalidade segue como antes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

export interface ConsumerBlock {
  allowed: boolean
  degraded: boolean
  /** Instruções pessoais + fatos, prontos para anexar ao prompt (vazio = nada relevante). */
  block: string
  /** Títulos das memórias usadas (para mostrar ao usuário / casar catálogos sem LLM). */
  items: { id: number; title: string; category: string | null }[]
  tokens: number
}

const q = (v: unknown, max = 1500): string => String(v ?? '').slice(0, max)

function toBlock(c: MemoryContext): ConsumerBlock {
  return {
    allowed: c.allowed,
    degraded: c.degraded,
    block: [c.instructions, c.text].filter(Boolean).join('\n\n'),
    items: c.items.map((i) => ({ id: i.id, title: i.title, category: i.category })),
    tokens: c.tokens
  }
}

const consume = async (useCase: string, query: string, purpose: string): Promise<ConsumerBlock> => toBlock(await getMemoryContext({ useCase, query, purpose }))

/** Produção por ação explícita do usuário: extrai já (sem esperar o agente periódico) e manda ao Inbox. */
async function produce(useCase: string, text: string, sourceRef: string): Promise<number> {
  const t = String(text ?? '').trim()
  if (t.length < 20) throw new MemoryError('Escreva um pouco mais para a IA sugerir memórias.')
  if (t.length > 20000) throw new MemoryError('Texto longo demais (máx. 20 mil caracteres).')
  return startManualJob('produce', () => extractFromText({ useCase, text: t, sourceKind: 'producer', sourceRef, op: 'agente' }))
}

/**
 * Resumo de Notícias (`news.digest`): consumer chamado no SERVIDOR por `services/news.ts`,
 * porque o Gemini roda lá. A consulta são a categoria + as manchetes do dia; o bloco vai
 * no prompt do Gemini (sai do app, para o Google — aprovado pelo usuário em 2026-11-25).
 */
export function newsDigestContext(category: string, headlines: string[]): Promise<ConsumerBlock> {
  return consume('news.digest', q(`notícias interesses ${category} ${headlines.join(' ')}`), 'priorizar as notícias do dia pelos interesses do usuário')
}

/**
 * Radar IA & Tech (`news.radar`, só consumo, aprovado em 2026-12-16): chamado no SERVIDOR por
 * `services/news.ts`. A consulta são as novidades mais bem pontuadas; o bloco vai ao prompt do
 * Gemini e os títulos das memórias pontuam os candidatos localmente. Não há canal de produção.
 */
export function newsRadarContext(titles: string[]): Promise<ConsumerBlock> {
  return consume(
    'news.radar',
    q(`tecnologias ferramentas projetos objetivos profissionais desenvolvimento ${titles.join(' ')}`),
    'personalizar o radar de novidades de IA e tecnologia: o que o usuário usa, constrói e quer aprender'
  )
}

function pedidoBriefing(p: unknown): PedidoBriefing {
  const o = (p ?? {}) as Record<string, unknown>
  const tipo = o.tipoEstudo === 'idioma' || o.tipoEstudo === 'outro' ? o.tipoEstudo : 'engenharia'
  return { nome: q(o.nome, 200), tipoEstudo: tipo, idiomaAlvo: tipo === 'idioma' ? q(o.idiomaAlvo, 60) || null : null, pedido: q(o.pedido, 1500), objetivo: q(o.objetivo, 1500) }
}

/**
 * Fonte da evidência de leitura das Notícias para `memory:produceNews`. Notícias consome a Memória
 * (`newsDigestContext`); para a Memória não importar Notícias de volta (ciclo), quem compõe o servidor
 * (server/rpc.ts) liga a fonte no boot. Sem fonte ligada, o canal falha alto em vez de produzir vazio.
 */
let fonteDasNoticias: (() => Promise<string>) | null = null
export function ligarEvidenciaDasNoticias(fonte: (() => Promise<string>) | null): void {
  fonteDasNoticias = fonte
}
function evidenciaDasNoticias(): Promise<string> {
  if (!fonteDasNoticias) return Promise.reject(new Error('[rickOS] memória: fonte de evidência das Notícias não ligada (server/rpc.ts)'))
  return fonteDasNoticias()
}

export function registerMemoryIntegrations(handle: Handle): void {
  // ── Consumers ──
  handle('memory:ctxTripItinerary', (_e, destination?: string) =>
    consume('assistant.trip_itinerary', `viagem roteiro destino ${q(destination, 200)}`, 'personalizar um roteiro de viagem')
  )
  handle('memory:ctxTravelInterests', (_e, keywords?: string) => consume('travel.recommendations', q(keywords, 800), 'casar recomendações de viagem com interesses'))
  handle('memory:ctxStays', (_e, query?: string) => consume('stays.analysis', `hospedagem ${q(query, 400)}`, 'ranquear hospedagens'))
  handle('memory:ctxWeekPlan', (_e, query?: string) => consume('assistant.week_plan', `rotina semana trabalho ${q(query)}`, 'planejar a semana'))
  handle('memory:ctxWeeklyReview', (_e, query?: string) => consume('home.weekly_review', `objetivos semana aprendizados produtividade ${q(query)}`, 'revisão semanal'))

  // Estudos → briefing do estudo guiado (exceção localizada: só sugestões ao usuário; nada vai às
  // chamadas pedagógicas). Busca sem LLM; "Ampliar" = 1 chamada explícita do modelo rápido.
  handle('memory:briefingEstudo', (_e, p: unknown) => buscarBriefing(pedidoBriefing(p)))
  handle('memory:briefingEstudoIa', (_e, p: unknown) => ampliarBriefing(pedidoBriefing(p)))

  // ── Producers (só por botão, só texto escrito pelo usuário) ──
  handle('memory:produceWeeklyReview', (_e, text: string) => produce('home.weekly_review', text, `revisao-semanal#${new Date().toISOString().slice(0, 10)}`))
  handle('memory:produceNews', async () => produce('news.digest', await evidenciaDasNoticias(), `noticias#${new Date().toISOString().slice(0, 10)}`))
  handle('memory:produceBraindump', (_e, text: string) => produce('braindump.extract', text, `braindump#${new Date().toISOString().slice(0, 10)}`))
}
