import type {
  DetalheObra,
  EventoHistorico,
  FiltroHistorico,
  Franquia,
  FranquiaInput,
  Lancamento,
  LancamentoInput,
  ObraInput,
  ObraResumo,
  PaginaHistorico,
  Passo,
  Progresso,
  ResultadoProgresso
} from '../../../shared/entretenimento'
import type { Estatisticas } from '../../../shared/entretenimentoHistorico'
import type { EscopoRadar, EstadoRadar, NovidadeRadar, PlanoRadar } from '../../../shared/entretenimentoRadar'
import type { AcaoLinha, EdicaoLinha, PreviaImportacao } from '../../../shared/entretenimentoImportacao'

/** `window.api.ent`: canais `ent:<método>` (server/entretenimento/rpc.ts). Nenhum chama IA. */
export interface EntApi {
  listar(): Promise<ObraResumo[]>
  obter(id: number): Promise<DetalheObra>
  franquias(): Promise<Franquia[]>
  historico(filtro?: FiltroHistorico): Promise<EventoHistorico[]>
  /** Página do histórico (cursor) com os mesmos filtros. */
  paginaHistorico(filtro?: FiltroHistorico): Promise<PaginaHistorico>
  /** Estatísticas do mesmo filtro, só de consumo registrado. */
  estatisticas(filtro?: FiltroHistorico): Promise<Estatisticas>
  criar(input: ObraInput, reqId?: string): Promise<ObraResumo>
  atualizar(id: number, patch: Partial<Omit<ObraInput, 'tipo' | 'progresso'>>): Promise<ObraResumo>
  excluir(id: number): Promise<void>
  /** `reqId`: mesmo id = mesma gravação (duplo clique, reenvio). */
  progresso(id: number, progresso: Partial<Progresso>, opts?: { correcao?: boolean }, reqId?: string): Promise<ResultadoProgresso>
  avancar(id: number, passo: Passo, reqId?: string): Promise<ResultadoProgresso>
  desfazer(token: string): Promise<ObraResumo>
  novoCiclo(id: number, reqId?: string): Promise<ObraResumo>
  /** Corrige as datas conhecidas de um ciclo (ISO); não é consumo. */
  editarCiclo(cicloId: number, datas: { iniciadoEm?: string; terminadoEm?: string }): Promise<ObraResumo>
  criarFranquia(input: FranquiaInput, reqId?: string): Promise<Franquia>
  atualizarFranquia(id: number, patch: Partial<FranquiaInput>): Promise<Franquia>
  excluirFranquia(id: number): Promise<void>
  /** Bytes da imagem em base64 (já reduzida no cliente); devolve o nome do arquivo. */
  definirCapa(alvo: 'obra' | 'franquia', id: number, base64: string): Promise<string>
  removerCapa(alvo: 'obra' | 'franquia', id: number): Promise<void>
  /** Radar: só `verificar` chama o Gemini (sempre por clique). O resto lê dados locais. */
  radarEstado(): Promise<EstadoRadar>
  radarPlano(escopo: EscopoRadar): Promise<PlanoRadar>
  verificar(escopo: EscopoRadar, reqId?: string): Promise<PlanoRadar & { execucao: string }>
  novidades(filtro?: { dispensadas?: boolean }): Promise<NovidadeRadar[]>
  marcarNovidade(id: number, status: 'nova' | 'vista' | 'dispensada'): Promise<void>
  adicionarRelacionada(id: number, input: ObraInput, reqId?: string): Promise<ObraResumo>
  /** Importação CSV: prévia só lê; importar grava (transação + backup) após confirmação. */
  importarPrevia(texto: string, edicoes?: Record<number, EdicaoLinha>, acoes?: Record<number, AcaoLinha>): Promise<PreviaImportacao>
  importar(texto: string, edicoes: Record<number, EdicaoLinha>, acoes: Record<number, AcaoLinha>, reqId?: string): Promise<{ criadas: number; atualizadas: number; ignoradas: number; franquiasCriadas: number; backup: string | null }>
  registrarLancamento(obraId: number, input: LancamentoInput): Promise<Lancamento>
  excluirLancamento(id: number): Promise<void>
}

export type EntWindowApi = EntApi & {
  onUpdated: (cb: (p: { kind: string; obraId: number | null }) => void) => () => void
}

export const ENT_METHODS: (keyof EntApi)[] = [
  'listar',
  'obter',
  'franquias',
  'historico',
  'paginaHistorico',
  'estatisticas',
  'criar',
  'atualizar',
  'excluir',
  'progresso',
  'avancar',
  'desfazer',
  'novoCiclo',
  'editarCiclo',
  'criarFranquia',
  'atualizarFranquia',
  'excluirFranquia',
  'definirCapa',
  'removerCapa',
  'radarEstado',
  'radarPlano',
  'verificar',
  'novidades',
  'marcarNovidade',
  'adicionarRelacionada',
  'importarPrevia',
  'importar',
  'registrarLancamento',
  'excluirLancamento'
]

/** URL de uma capa local (mesma origem no desktop e na web). */
export const urlDaCapa = (nome: string | null | undefined): string | null => (nome ? `/api/ent/capa/${encodeURIComponent(nome)}` : null)
