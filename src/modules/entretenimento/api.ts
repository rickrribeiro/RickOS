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
  Passo,
  Progresso
} from '../../../shared/entretenimento'

/** `window.api.ent`: canais `ent:<método>` (server/entretenimento/rpc.ts). Nenhum chama IA. */
export interface EntApi {
  listar(): Promise<ObraResumo[]>
  obter(id: number): Promise<DetalheObra>
  franquias(): Promise<Franquia[]>
  historico(filtro?: FiltroHistorico): Promise<EventoHistorico[]>
  criar(input: ObraInput): Promise<ObraResumo>
  atualizar(id: number, patch: Partial<Omit<ObraInput, 'tipo' | 'progresso'>>): Promise<ObraResumo>
  excluir(id: number): Promise<void>
  progresso(id: number, progresso: Partial<Progresso>, opts?: { correcao?: boolean }): Promise<ObraResumo>
  avancar(id: number, passo: Passo): Promise<ObraResumo>
  novoCiclo(id: number): Promise<ObraResumo>
  criarFranquia(input: FranquiaInput): Promise<Franquia>
  atualizarFranquia(id: number, patch: Partial<FranquiaInput>): Promise<Franquia>
  excluirFranquia(id: number): Promise<void>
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
  'criar',
  'atualizar',
  'excluir',
  'progresso',
  'avancar',
  'novoCiclo',
  'criarFranquia',
  'atualizarFranquia',
  'excluirFranquia',
  'registrarLancamento',
  'excluirLancamento'
]
