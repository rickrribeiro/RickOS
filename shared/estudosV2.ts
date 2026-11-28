import type { CalibracaoDoPerfil, EsclarecimentoBriefing, EvidenciaCalibracao, NivelEspecifico } from './calibracaoInicial'
import type { ProvenienciaAulaV2 } from './autoriaExterna'
/**
 * Tipos do Learning Engine v2 compartilhados entre servidor e front: contratos externos
 * curriculum-architect.v1 (Curriculo/Unidade) e curriculum-reviewer.v1 (Revisao), e as visões que
 * as RPCs `estudos:v2*` devolvem. A validação fica no servidor (server/estudos/v2/).
 */
export interface Unidade {
  id: string
  titulo: string
  tipo: 'aula' | 'workshop' | 'diagnostico'
  prioridade: 'essencial' | 'opcional'
  perguntaCentral: string
  objetivos: string[]
  conceitos: string[]
  relacoes: string
  limitesEscopo: string
  exemplo: string
  atividade: string
  perguntaDiagnostica: string
  criteriosDominio: string[]
  competencias: string[]
  preRequisitos: string[]
  preRequisitosExternos: string[]
}

export interface Curriculo {
  titulo: string
  objetivoInterpretado: string
  calibracao: { pontoDePartida: string; conhecimentosAdjacentes: string[]; evidenciasUtilizadas: string[]; hipoteses: { hipotese: string; base: string; consequencia: string }[]; estrategia: string }
  competencias: { id: string; descricao: string; prioridade: 'essencial' | 'opcional'; evidenciaDominio: string }[]
  fases: { id: string; titulo: string; resultado: string; unidades: Unidade[] }[]
  entregaFinal: { descricao: string; criterios: string[]; competencias: string[] }
  decisoesEmAberto: string[]
  lacunasEVerificacoes: { descricao: string; impacto: string }[]
}

export interface Evidencia {
  tipo: 'literal' | 'ausencia'
  caminho: string
  trechoLiteral: string
  descricao: string
}

export interface Revisao {
  veredito: 'aprovavel' | 'revisar' | 'bloqueado'
  justificativa: string
  cobertura: { requisito: string; prioridade: 'essencial' | 'opcional'; situacao: 'suficiente' | 'parcial' | 'ausente' | 'incerto'; unidades: string[]; justificativa: string }[]
  achados: { id: string; categoria: string; severidade: 'bloqueante' | 'importante' | 'menor'; evidencias: Evidencia[]; impacto: string; proposta: string; unidadesAfetadas: string[]; comoVerificar: string }[]
  pontosFortes: { descricao: string; evidencia: Evidencia }[]
  incertezas: string[]
}


export type StatusVersao = 'proposto' | 'aprovado' | 'substituido' | 'descartado'

export interface VersaoResumo {
  id: number
  uid: string
  version: number
  status: StatusVersao
  origin: 'arquiteto' | 'correcao' | 'edicao' | 'importado' | 'planejamento'
  reason: string | null
  baseId: number | null
  createdAt: string
  approvedAt: string | null
  approvedUnreviewed: boolean
  revisionMeta: { mudancas?: { achadosAceitosIds: string[]; caminhos: string[]; descricao: string; justificativa: string; comoVerificar: string }[]; pendencias?: { achadoId: string | null; motivo: string; decisaoNecessaria: string }[] } | null
  identityNotes: { avisos?: string[] } | null
}

export interface AchadoV2 {
  id: number
  findingId: string
  category: string | null
  severity: string | null
  status: 'pendente' | 'aceito' | 'recusado' | 'incorporado' | 'aplicado' | 'expirado'
  studentNote: string | null
  proposalId: number | null
  payload: Revisao['achados'][number]
}

export interface PropostaV2 extends VersaoResumo {
  conteudo: Curriculo
  revisao: { id: number; uid: string; verdict: string; conteudo: Revisao; avisos: string[] } | null
  achados: AchadoV2[]
  revisaoDesatualizada: boolean
}

export interface UnidadePainelV2 {
  uid: string
  localId: string
  titulo: string
  tipo: 'aula' | 'workshop' | 'diagnostico'
  prioridade: string
  fase: string
  perguntaCentral: string
  preRequisitos: string[]
  concluida: boolean
  aberta: boolean
  materialAtual: { id: number; kind: string; version: number } | null
  versoes: number
  criterios: { uid: string; localId: string; texto: string; situacao: string; autonomia: string | null }[]
  tentado: boolean
  pratica: { id: number; version: number; tentativas: number } | null
  revisaoTecnica: 'nao-revisado' | 'em-revisao' | 'aprovavel' | 'revisar' | 'bloqueado'
  /** Pulada pelo estudante (sem penalidade; não é conclusão nem domínio). */
  pulada: boolean
}

export interface RunV2View {
  id: number
  operation: 'arquiteto' | 'revisor' | 'correcao' | 'diagnostico' | 'aula' | 'pratica' | 'avaliacao' | 'workshop' | 'revisaoTecnica' | 'tutor' | 'calibracao'
  /** Chave lógica: 'aula:<uid da unidade>', 'revisor:<uid da versão>'… */
  requestKey: string
  status: 'running' | 'ok' | 'invalid' | 'error' | 'timeout' | 'canceled' | 'descartada'
  error: string | null
  validation: string | null
  resultUid: string | null
  startedAt: string
  finishedAt: string | null
  durationMs: number | null
  model: string | null
  effort: string | null
}

export interface PerfilV2View {
  idiomaExplicacao: string
  tipoEstudo: 'engenharia' | 'idioma' | 'outro'
  idiomaAlvo: string | null
  pedidoOriginal: string
  objetivoFormacao: string
  perfil: {
    declarado: { conhecimentoEspecifico: string; conhecimentosAdjacentes: string[]; /** escolha estruturada opcional; ausente/null = não informado */ nivelEspecifico?: NivelEspecifico | null; /** respostas a incertezas de planejamento (declarações) */ esclarecimentos?: EsclarecimentoBriefing[] }
    /** strings = legado; objetos = observações da calibração inicial (nunca domínio) */
    evidencias: (string | EvidenciaCalibracao)[]
    hipoteses: string[]
    /** informação ou modalidade não verificada (não é incapacidade) */
    ausencias?: string[]
    /** estado factual da calibração inicial (metadado do sistema) */
    calibracao?: CalibracaoDoPerfil | null
  }
  restricoes: { declaradas: string[]; decisoesReservadas: string[]; preferencias?: import('./granularidade').PreferenciasEstudo | null }
  fontes: string[]
}

export interface PainelV2 {
  topico: { id: number; nome: string; uid: string | null }
  perfil: PerfilV2View
  arquitetoPerfil: 'sol' | 'astra'
  ativa: (VersaoResumo & { conteudo: Curriculo }) | null
  historico: VersaoResumo[]
  propostas: PropostaV2[]
  unidades: UnidadePainelV2[]
  progresso: { unidadesAbertas: string[]; concluidasManualmente: string[]; criteriosAplicaveis: number; criteriosAtende: number; criteriosAtendeIndependente: number; criteriosNaoVerificaveis: number; criteriosRequerRetomada: number } | null
  retomadas: string[]
  continuar: { unidadeUid: string | null; motivo: string; acao: 'abrir-aula' | 'gerar-aula' | 'praticar' | 'fazer-diagnostico' | 'fazer-workshop' | 'nenhuma'; texto: string; avisos: string[] }
  runs: RunV2View[]
}

export interface TarefaVisivelV2 {
  id: string
  modalidade: string
  enunciadoMarkdown: string
  recursos: string[]
  requisitosExternos: string[]
  criterios: string[]
  tentativas: { uid: string; answer: string; condition: string; createdAt: string }[]
  liberado: { apoios: string[]; guiaAvaliadorMarkdown: string } | null
}

export interface ArtefatoVisivelV2 {
  id: number
  uid: string
  kind: 'diagnostico' | 'aula' | 'workshop' | 'pratica'
  version: number
  unitUid: string
  unitLocalId: string
  createdAt: string
  atual: boolean
  markdown: string | null
  proveniencia: ProvenienciaAulaV2 | null
  execucao: { tipo: string; unidadeId: string; apresentacaoMarkdown: string; entregaMarkdown: string; pendencias: string[]; tarefas: TarefaVisivelV2[]; orientacoesAposTentativaMarkdown: string | null } | null
}

export type InicioV2View = { tipo: 'cache'; resultUid: string } | { tipo: 'execucao'; run: RunV2View; reaproveitada: boolean }

export interface DiffV2 {
  unidades: { idBase: string | null; idNova: string | null; relacao: string; titulo: string; campos: string[] }[]
  competencias: { idBase: string | null; idNova: string | null; relacao: string; descricao: string }[]
  entregaFinal: boolean
  ordemMudou: boolean
  outros: string[]
}

export interface ItemVisivelV2 {
  id: string
  titulo: string
  modalidade: string
  enunciadoMarkdown: string
  recursos: string[]
  requisitosExternos: string[]
  competenciaDescrita: string | null
  temPista: boolean
  pista: string | null
  solucao: string | null
  apoios: string[] | null
  indisponivel: boolean
  bloqueada: boolean
  criteriosMedidos: { uid: string; localId: string; texto: string }[]
  criteriosDisponiveis: { uid: string; localId: string; texto: string }[]
  associacaoEditavel: boolean
  tentativas: { uid: string; answer: string; condition: string; createdAt: string; feedback: { markdown: string; resultados: { criterio: string; resultado: string; formativo: boolean; feedbackMarkdown: string }[]; incertezas: string[] } | null; avaliando: boolean }[]
  proximaCondicao: 'independente' | 'com-apoio' | 'solucao-visivel'
}

export interface MaterialV2 {
  id: number
  uid: string
  kind: 'diagnostico' | 'aula' | 'workshop' | 'pratica'
  version: number
  atual: boolean
  unitUid: string
  unitLocalId: string
  aulaUid: string | null
  apresentacaoMarkdown: string
  entregaMarkdown: string | null
  pendencias: string[]
  orientacoesMarkdown: string | null
  itens: ItemVisivelV2[]
  cartoes: { id: number; front: string; back: string; categoria: string | null; reading: string | null; example: string | null; status: string }[]
  semCartoesMotivo: string | null
  sequencial: boolean
  sequenciaAviso: string | null
}

export interface RevisaoTecnicaV2 {
  status: 'nao-revisado' | 'em-revisao' | 'aprovavel' | 'revisar' | 'bloqueado'
  revisaoUid: string | null
  justificativa: string | null
  achados: { id: string; categoria: string; severidade: string; impacto: string; correcaoProposta: string; comoVerificar: string; evidencias: { origem: string; ancora: string; tipo: string; trecho: string | null }[] }[]
  incertezas: string[]
  pontosFortes: string[]
}

export interface MensagemTutorV2 {
  uid: string
  papel: 'estudante' | 'tutor'
  texto: string
  trecho: string | null
  modo: string
  tarefaId: string | null
  criadoEm: string
  requerRevelacao: boolean
  foraDoEscopo: boolean
  sugestoes: { tipo: string; conteudo: string; criterio: string | null }[]
  diagnostico: { dificuldade: string; competencia: string | null; criterio: string | null; evidencia: { origem: string; referenciaId: string | null; trecho: string }; proveniencia: string }[]
}

export interface ConversaTutorV2 {
  aulaUid: string
  versao: number
  mensagens: MensagemTutorV2[]
  outrasVersoes: { id: number; version: number; mensagens: number }[]
}
