import type {
  CategoriaLinks, ContagensLinks, DadosLink, FiltrosLinks, LinkV2, OperacaoLote, OrdemLinks, PaginaLinks, PatchLink,
  PreviaLote, PreviaMesclagem, RedundanciaTag, ResultadoLote, SugestaoTag, TagLinks, PreviaImportacao, DecisoesImportacao,
  ResultadoImportacao, PreviaMudou, EstimativaIa, JobIa, PropostaIa, AprovacaoProposta, ItemParaHoje, DestinoConsumo,
  GrupoRadar, LimiaresRadar, RegraRadar, FiltroSalvo, Colecao, DadosColecao, SessaoResumo, ItemSessao, DadosSessao, Finalidade, Relacionado, EstudoResumo
} from '../../../shared/links/tipos'
import type { ArquivoJson, FormatoImportacao } from '../../../shared/links/importacao'

type CategoriaInput = { name: string; color?: string; icon?: string | null }

/** `window.api.links`: canais `links:<método>` (server/links/rpc.ts). Nenhum chama IA nem faz rede. */
export interface LinksApi {
  list: (filtros: FiltrosLinks, ordem: OrdemLinks, limite: number, offset: number) => Promise<PaginaLinks>
  ids: (filtros: FiltrosLinks, ordem: OrdemLinks) => Promise<number[]>
  get: (id: number) => Promise<LinkV2>
  getMany: (ids: number[]) => Promise<LinkV2[]>
  counts: () => Promise<ContagensLinks>
  add: (dados: DadosLink) => Promise<LinkV2>
  /** `cond.seAtualizadoEm`: só altera se o link ainda estiver nessa versão (desfazer seguro). */
  edit: (id: number, patch: PatchLink, cond?: { seAtualizadoEm?: string }) => Promise<LinkV2>
  remove: (id: number) => Promise<void>
  archive: (id: number, arquivado: boolean, cond?: { seAtualizadoEm?: string }) => Promise<LinkV2>
  mark: (id: number, marcado: boolean) => Promise<void>
  opened: (ids: number[], hoje?: string) => Promise<void>
  paraHoje: (hoje: string) => Promise<ItemParaHoje[]>
  recorrenciaResolver: (id: number, acao: 'concluir' | 'pular', hoje: string) => Promise<LinkV2>
  recorrenciaAdiar: (id: number, ate: string | null, hoje: string) => Promise<LinkV2>
  consumoConcluir: (id: number, destino: DestinoConsumo) => Promise<LinkV2>
  fila: () => Promise<LinkV2[]>
  filaAdicionar: (ids: number[]) => Promise<void>
  filaRemover: (ids: number[]) => Promise<void>
  filaReordenar: (ids: number[]) => Promise<void>
  radar: (hoje: string, limiares?: Partial<LimiaresRadar>) => Promise<GrupoRadar[]>
  radarAdiar: (linkId: number, regra: RegraRadar, ate: string, hoje: string) => Promise<void>
  filtrosSalvos: () => Promise<FiltroSalvo[]>
  filtroSalvoCriar: (nome: string, query: FiltrosLinks, fixar?: boolean) => Promise<FiltroSalvo>
  filtroSalvoAtualizar: (id: number, patch: { name?: string; pinned?: boolean; query?: FiltrosLinks }) => Promise<FiltroSalvo>
  filtroSalvoExcluir: (id: number) => Promise<void>
  filtrosSalvosReordenar: (ids: number[]) => Promise<FiltroSalvo[]>
  colecoes: () => Promise<Colecao[]>
  colecaoCriar: (d: DadosColecao, linkIds?: number[]) => Promise<Colecao>
  colecaoAtualizar: (id: number, patch: Partial<DadosColecao>) => Promise<Colecao>
  colecaoExcluir: (id: number) => Promise<void>
  colecoesReordenar: (ids: number[]) => Promise<Colecao[]>
  colecaoMembros: (id: number) => Promise<LinkV2[]>
  colecaoAdicionar: (id: number, linkIds: number[]) => Promise<number>
  colecaoRemover: (id: number, linkIds: number[]) => Promise<void>
  colecaoReordenarMembros: (id: number, linkIds: number[]) => Promise<void>
  colecoesDoLink: (linkId: number) => Promise<number[]>
  colecaoDosMarcados: (d: DadosColecao) => Promise<Colecao>
  sessoes: (arquivadas?: boolean) => Promise<SessaoResumo[]>
  sessaoCriar: (d: DadosSessao) => Promise<SessaoResumo>
  sessaoDeLinks: (nome: string, nota: string | null, linkIds: number[]) => Promise<SessaoResumo>
  sessaoItens: (id: number) => Promise<ItemSessao[]>
  sessaoAtualizar: (id: number, patch: { name?: string; note?: string | null; arquivada?: boolean }) => Promise<SessaoResumo>
  sessaoExcluir: (id: number) => Promise<void>
  sessaoParaLinks: (id: number, itemIds: number[], finalidade?: Finalidade) => Promise<{ criados: number; existentes: number; linkIds: number[] }>
  sessaoParaColecao: (id: number, itemIds: number[], colecaoId: number) => Promise<{ criados: number; adicionados: number }>
  enriquecerEstimar: (ids: number[]) => Promise<{ quantidade: number; internos: number; motor: string; modelo: string | null; effort: string | null }>
  enriquecer: (ids: number[]) => Promise<JobIa>
  resumoRemover: (id: number) => Promise<void>
  relacionados: (id: number) => Promise<Relacionado[]>
  relacionarIa: (id: number) => Promise<Relacionado[]>
  estudos: () => Promise<EstudoResumo[]>
  estudosDoLink: (id: number) => Promise<number[]>
  estudosDefinir: (id: number, topicIds: number[]) => Promise<number[]>
  estudoVincular: (ids: number[], topicId: number) => Promise<number>
  estudoDesvincular: (id: number, topicId: number) => Promise<void>
  tarefaCriar: (id: number, titulo: string, descricao: string | null) => Promise<{ todoId: number }>
  tarefasDoLink: (id: number) => Promise<Array<{ id: number; title: string; status: string }>>
  consulta: (c: unknown) => Promise<unknown>
  tags: () => Promise<TagLinks[]>
  tagCreate: (nome: string) => Promise<TagLinks>
  tagUpdate: (id: number, patch: { name?: string; color?: string | null }) => Promise<TagLinks>
  tagDelete: (id: number) => Promise<void>
  tagMergePreview: (origens: number[], destino: number) => Promise<PreviaMesclagem>
  tagMerge: (origens: number[], destino: number, token: string) => Promise<{ links: number }>
  tagSuggest: (opts: { prefixo?: string; selecionadas?: number[]; limite?: number }) => Promise<SugestaoTag[]>
  tagRedundancies: () => Promise<RedundanciaTag[]>
  categories: () => Promise<CategoriaLinks[]>
  categoryCreate: (d: CategoriaInput) => Promise<CategoriaLinks>
  categoryCreateMany: (lista: CategoriaInput[]) => Promise<CategoriaLinks[]>
  categoryUpdate: (id: number, patch: Partial<CategoriaInput>) => Promise<CategoriaLinks>
  categoryReorder: (ids: number[]) => Promise<CategoriaLinks[]>
  categoryPreview: (origem: number, destino: number | null) => Promise<PreviaMesclagem>
  categoryDelete: (id: number, escolha?: { destinoId: number | null; token: string }) => Promise<{ links: number }>
  bulkPreview: (ids: number[], op: OperacaoLote) => Promise<PreviaLote>
  bulkApply: (ids: number[], op: OperacaoLote, token: string) => Promise<ResultadoLote>
  importPreview: (texto: string, formato?: FormatoImportacao) => Promise<PreviaImportacao>
  importPreviewItens: (itens: Array<{ url: string; titulo?: string | null; grupo?: string | null }>) => Promise<PreviaImportacao>
  importCorrigir: (previaId: string, i: number, url: string) => Promise<PreviaImportacao>
  importAplicar: (previaId: string, decisoes: DecisoesImportacao) => Promise<ResultadoImportacao | PreviaMudou>
  importDescartar: (previaId: string) => Promise<void>
  exportar: (p: { escopo: 'tudo' | 'ids' | 'filtros'; ids?: number[]; filtros?: FiltrosLinks; modo: 'integral' | 'compartilhar' }) => Promise<{ arquivo: ArquivoJson; omitidos: number }>
  /** "Buscar título" (só por botão; nunca grava; links internos são recusados). */
  buscarTitulo: (alvo: { id?: number; url?: string }) => Promise<ResultadoTitulo>
  buscarTitulos: (ids: number[]) => Promise<ResultadoTitulo[]>
  /** IA (LK-307): só por pedido explícito. */
  iaEstimar: (ids: number[]) => Promise<EstimativaIa>
  iaIniciar: (ids: number[]) => Promise<JobIa>
  iaCancelar: (jobId: string) => Promise<JobIa | null>
  iaJob: (jobId: string) => Promise<JobIa | null>
  iaPropostas: () => Promise<PropostaIa[]>
  iaAprovar: (id: number, valores: AprovacaoProposta, opcoes?: { forcar?: boolean }) => Promise<LinkV2>
  iaRejeitar: (ids: number[]) => Promise<void>
}

export type ResultadoTitulo =
  | { ok: true; id?: number; titulo: string | null; site: string | null; urlFinal: string; atualizadoEm?: string }
  | { ok: false; id?: number; motivo: string }

export type LinksWindowApi = LinksApi & {
  /** `links:changed`: algo mudou (nesta ou em outra janela/aparelho). */
  onChanged: (cb: () => void) => () => void
  /** `links:ia`: progresso de uma classificação pedida (só contagens). */
  onIa: (cb: (j: JobIa) => void) => () => void
}

export const LINKS_METHODS: (keyof LinksApi)[] = [
  'list', 'ids', 'get', 'getMany', 'counts', 'add', 'edit', 'remove', 'archive', 'mark', 'opened',
  'paraHoje', 'recorrenciaResolver', 'recorrenciaAdiar', 'consumoConcluir', 'fila', 'filaAdicionar', 'filaRemover', 'filaReordenar',
  'radar', 'radarAdiar', 'filtrosSalvos', 'filtroSalvoCriar', 'filtroSalvoAtualizar', 'filtroSalvoExcluir', 'filtrosSalvosReordenar',
  'colecoes', 'colecaoCriar', 'colecaoAtualizar', 'colecaoExcluir', 'colecoesReordenar', 'colecaoMembros', 'colecaoAdicionar', 'colecaoRemover',
  'colecaoReordenarMembros', 'colecoesDoLink', 'colecaoDosMarcados', 'sessoes', 'sessaoCriar', 'sessaoDeLinks', 'sessaoItens', 'sessaoAtualizar',
  'sessaoExcluir', 'sessaoParaLinks', 'sessaoParaColecao',
  'enriquecerEstimar', 'enriquecer', 'resumoRemover', 'relacionados', 'relacionarIa', 'estudos', 'estudosDoLink', 'estudosDefinir',
  'estudoVincular', 'estudoDesvincular', 'tarefaCriar', 'tarefasDoLink', 'consulta',
  'tags', 'tagCreate', 'tagUpdate', 'tagDelete', 'tagMergePreview', 'tagMerge', 'tagSuggest', 'tagRedundancies',
  'categories', 'categoryCreate', 'categoryCreateMany', 'categoryUpdate', 'categoryReorder', 'categoryPreview', 'categoryDelete',
  'bulkPreview', 'bulkApply',
  'importPreview', 'importPreviewItens', 'importCorrigir', 'importAplicar', 'importDescartar', 'exportar', 'buscarTitulo', 'buscarTitulos',
  'iaEstimar', 'iaIniciar', 'iaCancelar', 'iaJob', 'iaPropostas', 'iaAprovar', 'iaRejeitar'
]
