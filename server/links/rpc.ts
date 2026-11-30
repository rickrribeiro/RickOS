/**
 * Canais `links:*` (Links V2). IA SÓ nos canais links:ia* (pedido explícito, LK-307). Rede só em
 * links:buscarTitulo(s), por botão (LK-306)
 * (testado em __tests__/semIa.test.ts e fetchSeguro.test.ts). Os seis canais legados continuam, passando pelo repositório V2.
 */
import type { DadosLink, FiltrosLinks, OperacaoLote, OrdemLinks, PatchLink } from '../../shared/links/tipos'
import * as repo from './repo'
import * as importacao from './importacao'
import * as metadados from './metadados'
import * as ia from './ia'
import { exportar, type PedidoExportacao } from './exportacao'
import * as rotina from './rotina'
import * as colecoes from './colecoes'
import * as sessoes from './sessoes'
import * as enriquecimento from './enriquecimento'
import * as integracoes from './integracoes'
import { consultar, type Consulta } from './consultas'
import type { AprovacaoProposta } from '../../shared/links/tipos'
import type { FormatoImportacao } from '../../shared/links/importacao'
import type { DadosColecao, DadosSessao, DecisoesImportacao } from '../../shared/links/tipos'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

export function registerLinksRpc(handle: Handle): void {
  // ── legados (contrato antigo; a página nova usa os de baixo) ──
  handle('links:getAll', () => repo.legadoListar())
  handle('links:create', (_, title: string, url: string, tags?: string) => repo.legadoCriar(title, url, tags))
  handle('links:update', (_, id: number, title: string, url: string, tags?: string) => repo.legadoAtualizar(id, title, url, tags))
  handle('links:setChecked', (_, id: number, checked: number) => repo.definirMarcado(id, checked === 1))
  handle('links:markOpened', (_, id: number) => repo.registrarAberturas([id]))
  handle('links:delete', (_, id: number) => repo.excluir(id))

  // ── V2 ──
  handle('links:list', (_, filtros: FiltrosLinks, ordem: OrdemLinks, limite: number, offset: number) => repo.listar(filtros, ordem, limite, offset))
  handle('links:ids', (_, filtros: FiltrosLinks, ordem: OrdemLinks) => repo.idsQueCasam(filtros, ordem))
  handle('links:exportar', (_, pedido: PedidoExportacao) => exportar(pedido))
  handle('links:get', (_, id: number) => repo.obter(id))
  handle('links:getMany', (_, ids: number[]) => repo.obterVarios(ids))
  handle('links:counts', () => repo.contagens())
  handle('links:add', (_, dados: DadosLink) => repo.criar(dados))
  handle('links:edit', (_, id: number, patch: PatchLink, cond?: repo.Condicao) => repo.atualizar(id, patch, cond))
  handle('links:remove', (_, id: number) => repo.excluir(id))
  handle('links:archive', (_, id: number, arquivado: boolean, cond?: repo.Condicao) => repo.arquivar(id, arquivado === true, cond))
  handle('links:mark', (_, id: number, marcado: boolean) => repo.definirMarcado(id, marcado === true))
  handle('links:opened', (_, ids: number[], hoje?: string) => repo.registrarAberturas(ids, hoje))

  handle('links:tags', () => repo.listarTags())
  handle('links:tagCreate', (_, nome: string) => repo.criarTag(nome))
  handle('links:tagUpdate', (_, id: number, patch: { name?: string; color?: string | null }) => repo.atualizarTag(id, patch ?? {}))
  handle('links:tagDelete', (_, id: number) => repo.excluirTag(id))
  handle('links:tagMergePreview', (_, origens: number[], destino: number) => repo.previaMesclarTags(origens, destino))
  handle('links:tagMerge', (_, origens: number[], destino: number, token: string) => repo.mesclarTags(origens, destino, token))
  handle('links:tagSuggest', (_, opts: { prefixo?: string; selecionadas?: number[]; limite?: number }) => repo.sugerirTags(opts ?? {}))
  handle('links:tagRedundancies', () => repo.redundanciasTags())

  handle('links:categories', () => repo.listarCategorias())
  handle('links:categoryCreate', (_, d: { name: string; color?: string; icon?: string | null }) => repo.criarCategoria(d))
  handle('links:categoryCreateMany', (_, lista: Array<{ name: string; color?: string; icon?: string | null }>) => repo.criarCategorias(lista))
  handle('links:categoryUpdate', (_, id: number, patch: { name?: string; color?: string; icon?: string | null }) => repo.atualizarCategoria(id, patch ?? {}))
  handle('links:categoryReorder', (_, ids: number[]) => repo.reordenarCategorias(ids))
  handle('links:categoryPreview', (_, origem: number, destino: number | null) => repo.previaCategoria(origem, destino))
  handle('links:categoryDelete', (_, id: number, escolha?: { destinoId: number | null; token: string }) => repo.excluirCategoria(id, escolha))

  handle('links:bulkPreview', (_, ids: number[], op: OperacaoLote) => repo.previaLote(ids, op))
  handle('links:bulkApply', (_, ids: number[], op: OperacaoLote, token: string) => repo.aplicarLote(ids, op, token))

  // L4 — rotina (sem IA, sem rede; "hoje" vem do aparelho) e filtros salvos (L2b)
  handle('links:paraHoje', (_, hoje: string) => rotina.paraHoje(hoje))
  handle('links:recorrenciaResolver', (_, id: number, acao: 'concluir' | 'pular', hoje: string) => rotina.resolverRecorrencia(id, acao, hoje))
  handle('links:recorrenciaAdiar', (_, id: number, ate: string | null, hoje: string) => rotina.adiarRecorrencia(id, ate, hoje))
  handle('links:consumoConcluir', (_, id: number, destino: string) => rotina.concluirConsumo(id, destino))
  handle('links:fila', () => rotina.listarFila())
  handle('links:filaAdicionar', (_, ids: number[]) => rotina.adicionarFila(ids))
  handle('links:filaRemover', (_, ids: number[]) => rotina.removerFila(ids))
  handle('links:filaReordenar', (_, ids: number[]) => rotina.reordenarFila(ids))
  handle('links:radar', (_, hoje: string, limiares?: unknown) => rotina.radar(hoje, limiares))
  handle('links:radarAdiar', (_, linkId: number, regra: string, ate: string, hoje: string) => rotina.adiarRadar(linkId, regra, ate, hoje))
  handle('links:filtrosSalvos', () => rotina.listarFiltros())
  handle('links:filtroSalvoCriar', (_, nome: string, query: unknown, fixar?: boolean) => rotina.criarFiltro(nome, query, fixar))
  handle('links:filtroSalvoAtualizar', (_, id: number, patch: { name?: string; pinned?: boolean; query?: unknown }) => rotina.atualizarFiltro(id, patch ?? {}))
  handle('links:filtroSalvoExcluir', (_, id: number) => rotina.excluirFiltro(id))
  handle('links:filtrosSalvosReordenar', (_, ids: number[]) => rotina.reordenarFiltros(ids))

  // L5 — coleções (grupos manuais) e sessões (snapshots de navegação); sem IA, sem rede
  handle('links:colecoes', () => colecoes.listarColecoes())
  handle('links:colecaoCriar', (_, d: DadosColecao, linkIds?: number[]) => colecoes.criarColecao(d, linkIds ?? []))
  handle('links:colecaoAtualizar', (_, id: number, patch: Partial<DadosColecao>) => colecoes.atualizarColecao(id, patch ?? {}))
  handle('links:colecaoExcluir', (_, id: number) => colecoes.excluirColecao(id))
  handle('links:colecoesReordenar', (_, ids: number[]) => colecoes.reordenarColecoes(ids))
  handle('links:colecaoMembros', (_, id: number) => colecoes.membros(id))
  handle('links:colecaoAdicionar', (_, id: number, linkIds: number[]) => colecoes.adicionarMembros(id, linkIds))
  handle('links:colecaoRemover', (_, id: number, linkIds: number[]) => colecoes.removerMembros(id, linkIds))
  handle('links:colecaoReordenarMembros', (_, id: number, linkIds: number[]) => colecoes.reordenarMembros(id, linkIds))
  handle('links:colecoesDoLink', (_, linkId: number) => colecoes.colecoesDoLink(linkId))
  handle('links:colecaoDosMarcados', (_, d: DadosColecao) => colecoes.colecaoDosMarcados(d))
  handle('links:sessoes', (_, arquivadas?: boolean) => sessoes.listarSessoes(arquivadas === true))
  handle('links:sessaoCriar', (_, d: DadosSessao) => sessoes.criarSessao(d))
  handle('links:sessaoDeLinks', (_, nome: string, nota: string | null, linkIds: number[]) => sessoes.sessaoDeLinks(nome, nota, linkIds))
  handle('links:sessaoItens', (_, id: number) => sessoes.itensDaSessao(id))
  handle('links:sessaoAtualizar', (_, id: number, patch: { name?: string; note?: string | null; arquivada?: boolean }) => sessoes.atualizarSessao(id, patch ?? {}))
  handle('links:sessaoExcluir', (_, id: number) => sessoes.excluirSessao(id))
  handle('links:sessaoParaLinks', (_, id: number, itemIds: number[], finalidade?: string) => sessoes.itensParaLinks(id, itemIds, finalidade ?? 'inbox'))
  handle('links:sessaoParaColecao', (_, id: number, itemIds: number[], colecaoId: number) => sessoes.itensParaColecao(id, itemIds, colecaoId))

  // L7 — enriquecimento e relacionados (IA só por pedido explícito; relacionados por regras não usam IA)
  handle('links:enriquecerEstimar', (_, ids: number[]) => enriquecimento.estimarEnriquecimento(ids))
  handle('links:enriquecer', (_, ids: number[]) => enriquecimento.enriquecer(ids))
  handle('links:resumoRemover', (_, id: number) => enriquecimento.removerResumo(id))
  handle('links:relacionados', (_, id: number) => enriquecimento.relacionados(id))
  handle('links:relacionarIa', (_, id: number) => enriquecimento.relacionarComIa(id))

  // L8 — Estudos, Inbox geral e consultas determinísticas (contratos para o Jarvis)
  handle('links:estudos', () => integracoes.listarEstudos())
  handle('links:estudosDoLink', (_, id: number) => integracoes.estudosDoLink(id))
  handle('links:estudosDefinir', (_, id: number, topicIds: number[]) => integracoes.definirEstudos(id, topicIds))
  handle('links:estudoVincular', (_, ids: number[], topicId: number) => integracoes.vincularEstudo(ids, topicId))
  handle('links:estudoDesvincular', (_, id: number, topicId: number) => integracoes.desvincularEstudo(id, topicId))
  handle('links:tarefaCriar', (_, id: number, titulo: string, descricao: string | null) => integracoes.criarTarefa(id, titulo, descricao))
  handle('links:tarefasDoLink', (_, id: number) => integracoes.tarefasDoLink(id))
  handle('links:consulta', (_, c: Consulta) => consultar(c))

  // importação (LK-303): prévia só em memória; confirmação transacional e idempotente por reqId
  handle('links:importPreview', (_, texto: string, formato?: FormatoImportacao) => importacao.previaDeTexto(texto, formato))
  handle('links:importPreviewItens', (_, itens: Array<{ url: string; titulo?: string | null; grupo?: string | null }>) => importacao.previaDeItens(itens, 'safari'))
  handle('links:importCorrigir', (_, previaId: string, i: number, url: string) => importacao.corrigirItem(previaId, i, url))
  handle('links:importAplicar', (_, previaId: string, decisoes: DecisoesImportacao) => importacao.aplicar(previaId, decisoes))
  handle('links:importDescartar', (_, previaId: string) => importacao.descartarPrevia(previaId))

  // "Buscar título" (LK-306): rede só aqui, só por botão, nunca para links internos; não grava nada
  handle('links:buscarTitulo', (_, alvo: { id?: number; url?: string }) => metadados.buscarTitulo(alvo))
  handle('links:buscarTitulos', (_, ids: number[]) => metadados.buscarTitulos(ids))

  // IA (LK-307): EXCLUSIVAMENTE por pedido explícito, escopo fixado no clique; resultado vira proposta
  handle('links:iaEstimar', (_, ids: number[]) => ia.estimar(ids))
  handle('links:iaIniciar', (_, ids: number[]) => ia.iniciar(ids))
  handle('links:iaCancelar', (_, jobId: string) => ia.cancelar(jobId))
  handle('links:iaJob', (_, jobId: string) => ia.estadoJob(jobId))
  handle('links:iaPropostas', () => ia.listarPropostas())
  handle('links:iaAprovar', (_, id: number, valores: AprovacaoProposta, opcoes?: { forcar?: boolean }) => ia.aprovar(id, valores ?? {}, opcoes ?? {}))
  handle('links:iaRejeitar', (_, ids: number[]) => ia.rejeitar(ids))
}
