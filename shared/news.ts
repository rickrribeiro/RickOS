/** Resumo Diário de Notícias (Google News RSS + Gemini). Tipos puros compartilhados servidor ↔ front. */

export const NEWS_DEFAULT_CATEGORIES = ['Brasil', 'Mundo', 'Tech', 'Finance']

/** Um tópico resumido pelo Gemini, sempre ligado a uma notícia real do feed. */
export interface NewsTopic {
  categoria: string
  titulo_resumido: string
  resumo_curto: string
  /** Link do item do Google News (redireciona para a matéria original). */
  url_fonte: string
  /** Veículo que publicou (ex.: "g1", "Folha"), vindo do RSS. */
  fonte?: string
}

export interface NewsCategoryDigest {
  categoria: string
  topics: NewsTopic[]
  /** Quantas notícias do dia-alvo vieram do RSS (antes do resumo). */
  collected: number
  /** Quantas memórias pessoais entraram no prompt desta categoria (ausente = nenhuma). */
  memoryItems?: number
  /** Falha só desta categoria (RSS ou Gemini); as outras continuam. */
  error?: string
}

export interface NewsDigest {
  /** Quando a busca rodou (ISO). */
  generatedAt: string
  /** Dia das notícias (YYYY-MM-DD, local do cliente que pediu). */
  targetDate: string
  model: string
  categories: NewsCategoryDigest[]
}

export interface NewsConfig {
  hasGeminiKey: boolean
  categories: string[]
}

export interface NewsState {
  config: NewsConfig
  digest: NewsDigest | null
  /** Último Radar IA & Tech (guardado à parte: tem janela própria e atualiza sozinho). */
  radar: NewsRadar | null
  /** Notícias abertas em "Ler mais" guardadas como evidência para sugerir memórias. */
  readsCount: number
  /** Busca rodando no servidor (segundo plano); `only` = só essas categorias. null = parado. */
  generating: { only: string[] | null; startedAt: string } | null
  /** Erro da última busca (some quando outra começa). */
  lastError: string | null
}

// ─── 🚀 Radar IA & Tech ───────────────────────────────────────────────────────

/**
 * Categoria reservada do Radar IA & Tech na lista de categorias (`news_categories`). O nome
 * exibido vem do i18n; o usuário pode remover e adicionar de novo como as outras.
 */
export const NEWS_RADAR_ID = '@radar'
/** Itens mostrados no radar por atualização (pode ter menos: nada é preenchido à força). */
export const RADAR_MAX_ITENS = 8
/** Janela móvel do radar: hoje + 6 dias anteriores (local do cliente). */
export const RADAR_JANELA_DIAS = 7

export const RADAR_TIPOS = ['lancamento', 'atualizacao', 'emergente', 'em_alta', 'pesquisa'] as const
export type RadarTipo = (typeof RADAR_TIPOS)[number]
export const RADAR_RECOMENDACOES = ['agora', 'acompanhar', 'explorar'] as const
export type RadarRecomendacao = (typeof RADAR_RECOMENDACOES)[number]

/** Link SEMPRE vindo da coleta (nunca da IA). `tipo` vira o rótulo na tela. */
export interface RadarLink {
  tipo: 'fonte' | 'github' | 'huggingface' | 'discussao'
  url: string
}

/** Métrica copiada da fonte no momento da coleta (nunca estimada pela IA). */
export interface RadarMetrica {
  tipo: 'pontos' | 'comentarios' | 'estrelas' | 'curtidas' | 'downloads'
  valor: number
  /** Nome da fonte que mediu (ex.: "Hacker News"). */
  fonte: string
}

export interface RadarItem {
  /** Título curto escrito pela IA (pt-BR). */
  titulo: string
  /** Título como veio da fonte. */
  tituloOriginal: string
  tipo: RadarTipo
  recomendacao: RadarRecomendacao
  temas: string[]
  /** Publicação/lançamento (ISO), da fonte. */
  publicadoEm: string
  resumo: string
  porQueImporta: string
  comoAproveitar: string
  experimento: string
  /** Por que essa recomendação (🟢/🟡/🔵): utilidade, disponibilidade, maturidade. */
  justificativa: string
  links: RadarLink[]
  metricas: RadarMetrica[]
  /** Nomes das fontes onde apareceu (depois da deduplicação). */
  fontes: string[]
}

export interface RadarFonteStatus {
  id: string
  nome: string
  ok: boolean
  /** Itens dentro da janela vindos desta fonte. */
  itens: number
  erro?: string
}

export interface NewsRadar {
  generatedAt: string
  /** Início da janela (ISO). */
  desde: string
  model: string
  itens: RadarItem[]
  /** Índice em `itens` do "💡 Vale testar hoje" (derivado, sem chamada extra de IA). */
  destaque: number | null
  /** Itens coletados na janela (antes da deduplicação). */
  coletados: number
  /** Candidatos mandados à IA depois de deduplicar e pré-filtrar. */
  candidatos: number
  fontes: RadarFonteStatus[]
  /** Quantas memórias pessoais personalizaram o radar (ausente = nenhuma). */
  memoryItems?: number
  /** Falha da última atualização; os itens são os da atualização anterior que deu certo. */
  error?: string
}
