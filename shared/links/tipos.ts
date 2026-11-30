/** Links V2 — contratos compartilhados entre servidor e front (docs/links/arquitetura.md). */

export const FINALIDADES = ['inbox', 'primary', 'later', 'library'] as const
export type Finalidade = (typeof FINALIDADES)[number]
export const ehFinalidade = (v: unknown): v is Finalidade => typeof v === 'string' && (FINALIDADES as readonly string[]).includes(v)

import type { RegraRecorrencia } from './recorrencia'

/** Ver depois (L4): intenção opcional e estado de consumo, só por ação explícita. */
export const INTENCOES = ['assistir', 'ler', 'estudar', 'experimentar', 'investigar', 'comprar', 'fazer', 'revisitar'] as const
export type IntencaoConsumo = (typeof INTENCOES)[number]
export const ESTADOS_CONSUMO = ['pending', 'in_progress', 'done'] as const
export type EstadoConsumo = (typeof ESTADOS_CONSUMO)[number]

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
  /** Importação que criou o link (LK-303) e grupo/pasta de origem, quando houver. */
  importId: number | null
  originGroup: string | null
  /** "Abrir marcados" (legado, preservado). */
  checked: boolean
  tags: TagResumo[]
  projects: ProjetoResumo[]
  /** L4: recorrência (só faz sentido em Primários) e o estado dela. */
  recurrence: RegraRecorrencia | null
  recurLastDoneOn: string | null
  recurLastOutcome: 'done' | 'skipped' | null
  recurSnoozedUntil: string | null
  /** L4: consumo (Ver depois) e fila prioritária manual. */
  consumeIntent: IntencaoConsumo | null
  consumeState: EstadoConsumo | null
  consumedAt: string | null
  queuePosition: number | null
  queuedAt: string | null
  /** L7: resumo gerado por pedido explícito (o conteúdo da página nunca é guardado). */
  resumo: ResumoLink | null
}

export interface ResumoLink {
  summary: string
  keyPoints: string[]
  keywords: string[]
  generatedAt: string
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
  /** L4. `null` remove. */
  recurrence?: RegraRecorrencia | null
  consumeIntent?: IntencaoConsumo | null
  consumeState?: EstadoConsumo | null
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
  /** Links criados por uma importação ("Ver links importados"). */
  importId?: number
  /** L5: membros de uma coleção. */
  colecaoId?: number
  /** L8: links vinculados a um tópico de Estudos. */
  estudoId?: number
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

// ── Importação (LK-303) ──────────────────────────────────────────────────────

export const STATUS_PREVIA = ['novo', 'parecido', 'existente', 'duplicado_lote', 'invalido'] as const
export type StatusPrevia = (typeof STATUS_PREVIA)[number]

/** O que fazer com cada item na confirmação. Padrões: novo/parecido → importar; existente → usar_existente; duplicado_lote/invalido → ignorar. */
export type AcaoImportacao = 'importar' | 'ignorar' | 'usar_existente' | 'manter_ambos' | 'completar_existente'

export interface ItemPrevia {
  i: number
  url: string
  urlExibicao: string
  titulo: string | null
  grupo: string | null
  status: StatusPrevia
  /** invalido: motivo da validação. */
  motivo?: string
  /** duplicado_lote: índice do primeiro item igual. */
  duplicadoDe?: number
  /** existente: o link que já está no rickOS (nunca é alterado sem escolha explícita). */
  existente?: { id: number; title: string; purpose: Finalidade; arquivado: boolean; tituloProvisorio: boolean }
  /** parecido: com quem e por quê (só sugestão de revisão). */
  parecido?: { linkId?: number; i?: number; titulo: string; diferencas: string[] }
  tags: string[]
  adicionadoEm: string | null
  /** JSON próprio: há classificações a restaurar. */
  temClassificacao?: boolean
  /** Ação padrão sugerida para o status. */
  acaoPadrao: AcaoImportacao
}

export interface PreviaImportacao {
  id: string
  formato: string
  criadaEm: string
  itens: ItemPrevia[]
  erros: Array<{ linha?: number; motivo: string }>
  grupos: Array<{ nome: string; quantidade: number }>
  truncado: boolean
  contagens: Record<StatusPrevia, number>
  /** JSON próprio: categorias/tags que a restauração criaria (só se escolhida). */
  restauracao?: { categoriasNovas: string[]; tagsNovas: string[] }
}

export interface DecisoesImportacao {
  /** Id único do clique de confirmação: reenvio técnico com o mesmo reqId não cria nada de novo. */
  reqId: string
  destino: Finalidade
  categoriaId?: number | null
  /** Tags aplicadas a todos os links criados. */
  tags?: string[]
  /** Grupos/pastas escolhidos para virar tag (nunca automático). */
  gruposComoTag?: string[]
  /** Usar as tags que vieram da fonte (Firefox `TAGS`, JSON). */
  tagsDaFonte?: boolean
  /** JSON próprio: restaurar finalidade, categoria, tags, notas, marcado, arquivamento e datas. */
  restaurarJson?: boolean
  /** Só os itens cuja ação difere do padrão; `url`/`titulo` corrigidos pelo usuário. */
  itens?: Array<{ i: number; acao?: AcaoImportacao; titulo?: string | null }>
}

export type ResultadoItemImportacao = 'criado' | 'reutilizado' | 'completado' | 'ignorado' | 'invalido'

export interface ResultadoImportacao {
  importId: number
  /** true quando este reqId já tinha sido aplicado (reenvio técnico). */
  repetida: boolean
  criados: number
  reutilizados: number
  completados: number
  ignorados: number
  invalidos: number
  /** Por item (índice da prévia): resultado e link. Só confirmado depois de gravado no arquivo. */
  porItem: Array<{ i: number; resultado: ResultadoItemImportacao; linkId: number | null }>
}

/** A confirmação encontrou o banco diferente da prévia (outra aba/aparelho mudou links): revise de novo. */
export interface PreviaMudou {
  previaMudou: true
  previa: PreviaImportacao
}

// ── IA manual (LK-307) ───────────────────────────────────────────────────────

export interface CamposProposta {
  finalidade?: Finalidade
  categoria?: string | null
  categoriaNova?: string | null
  tags?: string[]
  tagsNovas?: Array<{ nome: string; motivo: string }>
  titulo?: string | null
  descricao?: string | null
  confianca: 'alta' | 'media' | 'baixa'
  /** Em que a sugestão se baseou (aqui: só título, domínio e URL; nunca o conteúdo da página). */
  base: 'url_titulo'
}

export interface PropostaIa {
  id: number
  linkId: number
  campos: CamposProposta
  criadaEm: string
  /** O link mudou depois da sugestão: aprovar exige confirmação explícita. */
  desatualizada: boolean
  link: LinkV2
}

export interface EstimativaIa {
  quantidade: number
  internos: number
  motor: string
  modelo: string
  effort: string
  lotes: number
  /** Caracteres de dados de links enviados (medida real; tokens dependem do modelo). */
  caracteres: number
  /** Os 3 primeiros itens EXATAMENTE como serão enviados. */
  exemplo: Array<{ id: number; titulo: string; dominio: string | null; url: string | null }>
}

export interface JobIa {
  id: string
  total: number
  feitos: number
  propostas: number
  falhas: number[]
  estado: 'rodando' | 'concluido' | 'cancelado'
  /** L7: job de enriquecimento (ausente = classificação). `inacessiveis`: conteúdo público não disponível. */
  tipo?: 'enriquecer'
  inacessiveis?: number[]
}

/** Valores escolhidos/corrigidos pelo usuário ao aprovar (só os campos aprovados). */
export interface AprovacaoProposta {
  purpose?: Finalidade
  categoryId?: number | null
  categoriaNova?: string
  tagsAdicionar?: string[]
  title?: string
  description?: string
}

// ── L4: rotina, fila e radar ─────────────────────────────────────────────────

export interface ItemParaHoje {
  link: LinkV2
  pendente: boolean
  atual: string | null
  proxima: string
  adiado: boolean
}

/** Destino ao concluir um conteúdo (RQ-V3). Excluir continua sendo a ação comum, com confirmação. */
export type DestinoConsumo = 'manter' | 'library' | 'primary' | 'arquivar'

export const REGRAS_RADAR = ['recorrencia', 'inbox_antigo', 'ver_depois_esquecido', 'em_andamento_parado', 'fila_parada'] as const
export type RegraRadar = (typeof REGRAS_RADAR)[number]
export const LIMIARES_RADAR = [7, 30, 60, 90] as const
export type LimiaresRadar = Record<Exclude<RegraRadar, 'recorrencia'>, number>
export const LIMIARES_PADRAO: LimiaresRadar = { inbox_antigo: 7, ver_depois_esquecido: 60, em_andamento_parado: 30, fila_parada: 30 }

export interface GrupoRadar {
  regra: RegraRadar
  total: number
  itens: LinkV2[]
}

export interface FiltroSalvo {
  id: number
  name: string
  query: FiltrosLinks
  pinned: boolean
  sortOrder: number
}

// ── L5: coleções e sessões ───────────────────────────────────────────────────

/** Grupo MANUAL de links (≠ filtro salvo, que é uma consulta). Excluir a coleção não exclui links. */
export interface Colecao {
  id: number
  name: string
  description: string | null
  color: string
  icon: string | null
  favorite: boolean
  sortOrder: number
  count: number
}

export interface DadosColecao {
  name: string
  description?: string | null
  color?: string
  icon?: string | null
  favorite?: boolean
}

/** Snapshot de navegação: referências (URL, título, ordem, janela), nunca o estado das páginas. */
export interface SessaoResumo {
  id: number
  name: string
  note: string | null
  source: string
  capturedAt: string
  archivedAt: string | null
  itens: number
  janelas: number
}

export interface ItemSessao {
  id: number
  position: number
  windowIndex: number
  /** URL e título como estavam na captura (não mudam se o link for editado ou excluído). */
  url: string
  title: string | null
  abrir: string | null
  urlExibicao: string
  /** Link permanente associado: o vinculado na captura ou um existente com a mesma URL. */
  linkId: number | null
}

export interface DadosSessao {
  name: string
  note?: string | null
  source: 'selecao' | 'safari' | 'importacao'
  capturedAt?: string
  itens: Array<{ url: string; title?: string | null; windowIndex?: number; linkId?: number | null }>
}

// ── L7/L8: relacionados, integrações ─────────────────────────────────────────

export interface Relacionado {
  link: LinkV2
  /** Por que entrou (regras determinísticas) ou o motivo dado pela IA. */
  motivos: string[]
  pontos: number
}

export interface EstudoResumo {
  id: number
  name: string
}
