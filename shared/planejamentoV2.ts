import type { Curriculo, Unidade } from './estudosV2'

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
  /** emendas versionadas aplicadas sobre a expansão gerada (ver server/estudos/v2/planejamento/emenda.ts) */
  emendas?: EmendaFase[]
}

/**
 * Emenda versionada de uma fase: ajuste LOCALIZADO e aprovado sobre uma versão EXATA da expansão, sem IA e sem
 * mudar o contrato da fase. Só insere workshops (que aplicam e retomam conhecimento já disponível) e, quando
 * declarado, acrescenta um vínculo formal de ordem de estudo com uma unidade de fase anterior.
 */
export interface EmendaFase {
  /** identificador estável: a mesma emenda nunca é aplicada duas vezes */
  id: string
  faseId: string
  /** versão exata da expansão-base (parte e sha do conteúdo) */
  base: { parteUid: string; conteudoSha: string }
  achados: string[]
  motivo: string
  insercoes: { depoisDe: string; antesDe: string[]; unidade: UnidadePlanejada }[]
  vinculos: { unidade: string; requer: { fase: string; unidade: string }; motivo: string }[]
  lacunas: string[]
}

export interface Problema {
  nivel: 'erro' | 'aviso'
  regra: string
  onde: string
  mensagem: string
}

export const erros = (ps: Problema[]): Problema[] => ps.filter((p) => p.nivel === 'erro')
export type ProblemaPlano = Problema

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

export interface CoberturaDerivada {
  nota: string
  ensino: { conhecimento: string; unidades: string[] }[]
  aplicacao: { conhecimento: string; unidades: string[] }[]
  apresentacao: { conhecimento: string; unidades: string[] }[]
  retomada: { conhecimento: string; unidades: string[] }[]
  /** realização PREVISTA dos marcos práticos (não é evidência de execução) */
  marcos: { marco: string; unidades: string[] }[]
  naoCobertos: { conhecimento: string; prioridade: string; tratamento: string; declarado: boolean; justificativa: string | null }[]
  dependenciasNaoSatisfeitas: { unidade: string; conhecimento: string; motivo: string }[]
}

export interface AchadoAssociado {
  id: string
  categoria: string
  severidade: string
  unidades: { unidade: string; fase: string | null; idLocal: string | null }[]
  fases: string[]
  conhecimentos: string[]
  mapa: boolean
  foraDoManifesto: string[]
  encaminhamento: 'regenerar-fase' | 'revisar-mapa' | 'editar-unidade'
}

export type SituacaoFase = 'regenerar' | 'compativel' | 'revalidar' | 'aguarda-fornecedor' | 'dependencia-quebrada'

export interface ImpactoPlano {
  fases: { faseId: string; situacao: SituacaoFase; motivos: string[] }[]
  composicao: 'inexistente' | 'vigente' | 'refazer'
  motivosComposicao: string[]
}

export type ClasseProposta = 'bloqueante' | 'melhoria' | 'complementar'
export type DecisaoProposta = 'resolvida' | 'rejeitada'

/** Proposta de revisão do mapa de uma fase, com a classificação determinística e a decisão humana (se houver). */
export interface PropostaClassificada {
  chave: string
  faseId: string
  parteId: number
  parteUid: string
  indice: number
  tipo: string
  conhecimentos: string[]
  descricao: string
  justificativa: string
  classe: ClasseProposta
  /** só para bloqueante: lacuna da fase ou conhecimento fora do inventário (triagem). */
  bloqueio: 'lacuna' | 'triagem' | null
  motivo: string
  decisao: { decisao: DecisaoProposta; nota: string | null; em: string } | null
}

export type StatusEtapaPlano = 'pendente' | 'em-andamento' | 'concluida' | 'invalida' | 'falhou' | 'cancelada' | 'bloqueada' | 'invalidada'

export interface EstadoPlanoV2 {
  habilitado: boolean
  plano: { uid: string; status: string; criadoEm: string; cancelado: boolean; curriculumId: number | null; plannerPromptId: string; designerPromptId: string } | null
  mapa: { uid: string; seq: number; status: string; origem: string; sha: string; conteudo: MapaPlanner | null; problemas: Problema[]; aprovado: boolean; aprovadoEm: string | null; versoes: { uid: string; seq: number; status: string; origem: string; criadoEm: string }[] } | null
  fases: {
    faseId: string
    titulo: string
    etapa: StatusEtapaPlano
    situacao: ImpactoPlano['fases'][number]['situacao'] | null
    motivos: string[]
    erro: string | null
    parte: { uid: string; seq: number; status: string; origem: string; sha: string; problemas: Problema[]; unidades: { id: string; titulo: string; tipo: string; prioridade: string }[]; cobertura: CoberturaDerivada | null; propostas: PropostaClassificada[]; pendencias: string[]; naoCobertos: ExpansaoFase['naoCobertos'] } | null
    versoes: number
  }[]
  composicao: { uid: string; status: string; sha: string; problemas: Problema[]; unidades: number; situacao: ImpactoPlano['composicao'] } | null
  proposta: { curriculumId: number; status: string; versao: number; revisada: boolean; aprovada: boolean } | null
  achados: AchadoAssociado[]
  /** Propostas de revisão do mapa: o que ainda bloqueia a composição e o que só aguarda decisão. */
  propostas: { total: number; bloqueantes: number; pendentes: number }
  /** Por que a sequência automática parou antes de publicar (null: não parou ou ainda não chegou lá). */
  bloqueio: string | null
  etapas: { etapa: string; status: StatusEtapaPlano }[]
  progresso: { concluidas: number; total: number }
  emAndamento: { runId: number; etapa: string; desde: string }[]
}
