import type { Curriculo, Unidade } from '../contrato'

/**
 * Planejamento curricular hierárquico (Planner → Phase Designer → composição determinística).
 * Tipos dos contratos PROPOSTOS `curriculum-planner.v1` e `phase-designer.v1`
 * (docs/studies/planejamento-hierarquico/contratos/*.v1.proposta.schema.json). Nada aqui chama IA nem
 * está ligado ao produto: os prompts novos ainda não foram aprovados nem ativados.
 */
export type Tratamento = 'aprofundar' | 'aplicar' | 'apresentar'
export type PrioridadeConhecimento = 'essencial' | 'recomendado' | 'opcional'
export type Autonomia = 'guiada' | 'assistida' | 'independente'
export type NaturezaEvidencia = 'execucao-real' | 'simulacao' | 'analise' | 'explicacao' | 'producao'

export interface ConhecimentoMapa {
  id: string
  nome: string
  descricao: string
  familia: string
  natureza: 'conceito' | 'mecanismo' | 'procedimento' | 'ferramenta' | 'decisao' | 'pratica'
  competencias: string[]
  fase: string
  tratamento: Tratamento
  prioridade: PrioridadeConhecimento
  /** conhecimentos necessários antes de exercitar este (obrigatório quando tratamento = aplicar) */
  base: string[]
  observacao: string
}

export interface MarcoPratico {
  id: string
  descricao: string
  autonomia: Autonomia
  evidencia: NaturezaEvidencia
  integra: string[]
  recursos: string
}

export interface FaseMapa {
  id: string
  titulo: string
  resultado: string
  escopo: string
  dependeDe: string[]
  competencias: string[]
  recebe: string[]
  reservadoParaDepois: { conhecimento: string; fase: string; motivo: string }[]
  marcosPraticos: MarcoPratico[]
  limites: string
  recursos: string
}

export interface MapaPlanner {
  titulo: string
  objetivoInterpretado: string
  calibracao: Curriculo['calibracao']
  competencias: Curriculo['competencias']
  cenarioCumulativo: { descricao: string; evolucao: { fase: string; incremento: string }[] }
  inventario: ConhecimentoMapa[]
  fases: FaseMapa[]
  entregaFinal: Curriculo['entregaFinal']
  decisoesEmAberto: string[]
  lacunasEVerificacoes: Curriculo['lacunasEVerificacoes']
}

export interface VinculosUnidade {
  ensina: string[]
  retoma: string[]
  apresenta: string[]
  aplica: string[]
}

export interface UnidadePlanejada extends Unidade {
  conhecimentos: VinculosUnidade
  requisitosDeOutrasFases: string[]
  /** IDs dos marcos práticos do contrato da fase que a unidade realiza (previsão, não evidência) */
  marcos: string[]
  pratica: { autonomia: Autonomia; evidencia: NaturezaEvidencia }
}

export interface EntregaFase {
  conhecimento: string
  unidades: string[]
  garante: string
}

export interface ExpansaoFase {
  faseId: string
  unidades: UnidadePlanejada[]
  entregas: EntregaFase[]
  naoCobertos: { conhecimento: string; justificativa: string }[]
  propostasDeRevisaoDoMapa: { tipo: string; conhecimentos: string[]; descricao: string; justificativa: string }[]
  pendencias: string[]
}

export interface Problema {
  nivel: 'erro' | 'aviso'
  regra: string
  onde: string
  mensagem: string
}

export const erros = (ps: Problema[]): Problema[] => ps.filter((p) => p.nivel === 'erro')

/** Contrato da fase entregue ao Phase Designer: derivado do mapa, sem texto livre novo. */
export interface ContratoDaFase {
  id: string
  titulo: string
  resultado: string
  escopo: string
  limites: string
  recursos: string
  dependeDe: string[]
  tratamentos: Record<Tratamento, string>
  competencias: Curriculo['competencias']
  entrega: ConhecimentoMapa[]
  recebe: ConhecimentoMapa[]
  reservadoParaDepois: { conhecimento: string; nome: string; fase: string; motivo: string }[]
  marcosPraticos: MarcoPratico[]
  cenarioCumulativo: { descricao: string; incrementoDestaFase: string }
}
