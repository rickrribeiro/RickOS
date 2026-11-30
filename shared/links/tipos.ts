/** Links V2 — contratos compartilhados entre servidor e front (docs/links/arquitetura.md). */

export const FINALIDADES = ['inbox', 'primary', 'later', 'library'] as const
export type Finalidade = (typeof FINALIDADES)[number]
export const ehFinalidade = (v: unknown): v is Finalidade => typeof v === 'string' && (FINALIDADES as readonly string[]).includes(v)

export const ORIGENS = ['manual', 'legado', 'colar', 'onetab', 'html', 'json', 'safari'] as const
export type Origem = (typeof ORIGENS)[number]

export interface TagResumo {
  id: number
  name: string
  color: string | null
}

export interface ProjetoResumo {
  id: number
  name: string
}

export interface LinkV2 {
  id: number
  /** Exatamente o que o usuário forneceu (só trim). */
  url: string
  /** Pronta para o navegador; null = não pode ser aberta com segurança. */
  abrir: string | null
  /** Sem credenciais e com valores sensíveis mascarados (exibição padrão). */
  urlExibicao: string
  sensivel: boolean
  interno: boolean
  title: string
  domain: string | null
  purpose: Finalidade
  archivedAt: string | null
  description: string | null
  note: string | null
  reason: string | null
  categoryId: number | null
  pinned: boolean
  sortOrder: number | null
  /** Aberturas registradas pelo rickOS desde a V2 (sem contagem retroativa). */
  openCount: number
  lastOpenedAt: string | null
  createdAt: string
  updatedAt: string
  source: string
  /** "Abrir marcados" (legado, preservado). */
  checked: boolean
  tags: TagResumo[]
  projects: ProjetoResumo[]
}

export interface DadosLink {
  url: string
  title?: string | null
  purpose?: Finalidade
  description?: string | null
  note?: string | null
  reason?: string | null
  categoryId?: number | null
  /** Nomes (cria as que não existem, reaproveita por nameKey). */
  tags?: string[]
  projectIds?: number[]
  checked?: boolean
  pinned?: boolean
  source?: Origem
}

export type PatchLink = Partial<Omit<DadosLink, 'source'>>

export interface CategoriaLinks {
  id: number
  name: string
  color: string
  icon: string | null
  sortOrder: number
  count: number
}

export interface TagLinks {
  id: number
  name: string
  color: string | null
  count: number
}

export interface SugestaoTag {
  id: number
  name: string
  count: number
  motivo: 'prefixo' | 'contem' | 'coocorrencia' | 'frequente'
}

export interface RedundanciaTag {
  a: TagLinks
  b: TagLinks
  motivo: 'plural' | 'separadores' | 'grafia'
}

export type FiltroArquivados = 'nao' | 'sim' | 'todos'
export type ModoTags = 'qualquer' | 'todas'

export interface FiltrosLinks {
  termo?: string
  finalidades?: Finalidade[]
  arquivados?: FiltroArquivados
  categoriaId?: number | 'nenhuma'
  tagIds?: number[]
  tagsModo?: ModoTags
  semTags?: boolean
  projetoId?: number
  dominio?: string
  /** ISO (inclusive). */
  criadoDe?: string
  /** ISO (exclusivo). */
  criadoAte?: string
  abertoDe?: string
  abertoAte?: string
  nuncaAberto?: boolean
  origem?: string
  marcados?: boolean
}

export const ORDENS = ['recentes', 'atualizados', 'titulo', 'ultimo_acesso', 'mais_abertos', 'manual'] as const
export type OrdemLinks = (typeof ORDENS)[number]

export interface PaginaLinks {
  itens: LinkV2[]
  total: number
}

export interface ContagensLinks {
  total: number
  ativos: number
  arquivados: number
  marcados: number
  porFinalidade: Record<Finalidade, number>
}

export type OperacaoLote =
  | { tipo: 'finalidade'; valor: Finalidade }
  | { tipo: 'categoria'; valor: number | null }
  | { tipo: 'tags_adicionar'; nomes: string[] }
  | { tipo: 'tags_remover'; tagIds: number[] }
  | { tipo: 'projetos_adicionar'; projectIds: number[] }
  | { tipo: 'projetos_remover'; projectIds: number[] }
  | { tipo: 'arquivar' }
  | { tipo: 'restaurar' }
  | { tipo: 'excluir' }

export interface PreviaLote {
  token: string
  selecionados: number
  /** Links que efetivamente mudam. */
  afetados: number
  /** Ids pedidos que não existem mais. */
  ausentes: number
  /** Até 5 títulos de exemplo dos afetados. */
  amostra: string[]
}

export interface ResultadoLote {
  alterados: number
}

export interface PreviaMesclagem {
  token: string
  /** Links que passam a usar o destino. */
  links: number
}

export const LIMITES = {
  titulo: 500,
  texto: 10_000,
  tagsPorLink: 50,
  nomeTag: 60,
  nomeCategoria: 60,
  lote: 5_000,
  pagina: 200
} as const
