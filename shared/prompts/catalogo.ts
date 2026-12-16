/**
 * Registro de TODAS as chamadas de IA do rickOS (definições criadas com `definirChamada`).
 * Alimenta o gateway (server/ia/gateway.ts) e Configurações → IA → "Onde a IA é usada".
 *
 * 🚨 Chamada nova = definição em shared/prompts/<módulo>/ + entrada aqui + nome em
 * `settings.iaChamada.<id>` (3 idiomas) + MANIFESTO do guardrail (server/ia/__tests__).
 */
import type { Chamada, DefinicaoChamada } from './definicao'
import { assistenteChecklistViagem, assistentePlanejarSemana, assistentePriorizar, assistenteResumoSemanal, assistenteRevisarInbox, assistenteRoteiroViagem } from './assistente/acoesRapidas'
import { assistenteLivre } from './assistente/livre'
import { automacoesAgendado } from './automacoes/agendado'
import { braindumpOrganizar } from './braindump/organizar'
import { crmRetomarContato } from './crm/retomarContato'
import { financasSugerirRegras } from './financas/sugerirRegras'
import { estudosFlashcards } from './estudos/flashcards'
import { estudosQuiz } from './estudos/quiz'
import { estudosMasterclass } from './estudos/masterclass'
import { estudosAula } from './estudos/aula'
import { estudosPacoteNo } from './estudos/pacoteNo'
import { estudosSecaoNo } from './estudos/secaoNo'
import { estudosRevisaoEditorial } from './estudos/revisaoEditorial'
import { estudosSubtopicos } from './estudos/subtopicos'
import { estudosRecalibrar } from './estudos/recalibrar'
import { estudosLaboratorio } from './estudos/laboratorio'
import { iaChatgptPoc } from './ia/chatgptPoc'
import { estudosV2ArquitetoV13 } from './estudos/v2/arquitetoV13'
import { estudosV2Planner } from './estudos/v2/planner'
import { estudosV2PhaseDesigner } from './estudos/v2/phaseDesigner'
import { estudosV2RevisorV11 } from './estudos/v2/revisorV11'
import { estudosV2Correcao } from './estudos/v2/correcao'
import { estudosV2Diagnostico } from './estudos/v2/diagnostico'
import { estudosV2AulaV11 } from './estudos/v2/aulaV11'
import { estudosV2Pratica } from './estudos/v2/pratica'
import { estudosV2Avaliacao } from './estudos/v2/avaliacao'
import { estudosV2Workshop } from './estudos/v2/workshop'
import { estudosV2RevisaoTecnica } from './estudos/v2/revisaoTecnica'
import { estudosV2Tutor } from './estudos/v2/tutor'
import { estudosV2Calibracao } from './estudos/v2/calibracao'
import { githubCriarIssue } from './github/criarIssue'
import { homeBriefing } from './home/briefingMatinal'
import { homeRevisaoSemanal } from './home/revisaoSemanal'
import { inboxClassificar } from './inbox/classificarProjetos'
import { inboxOcr } from './inbox/ocrImagem'
import { memoriaAnalise } from './memoria/analise'
import { memoriaEntrevista } from './memoria/entrevista'
import { memoriaExtracaoAgente, memoriaExtracaoTexto } from './memoria/extracao'
import { memoriaLacunas } from './memoria/lacunas'
import { memoriaBriefingEstudo } from './memoria/briefingEstudo'
import { mensagensResumo } from './mensagens/resumo'
import { mensagensSugerir } from './mensagens/sugerirRespostas'
import { noticiasResumo } from './noticias/resumoCategoria'
import { noticiasRadar } from './noticias/radar'
import { entretenimentoRadar } from './entretenimento/radar'
import { linksClassificar } from './links/classificar'
import { linksEnriquecer } from './links/enriquecer'
import { linksRelacionar } from './links/relacionar'
import { passagensAnaliseOfertas } from './passagens/analiseOfertas'
import { passagensSkyscanner } from './passagens/consultaSkyscanner'
import { passagensCriarMonitor } from './passagens/criarMonitor'
import { passagensImportarAlerta } from './passagens/importarAlerta'
import { projetosChangelog } from './projetos/changelog'
import { projetosContinuarBranch } from './projetos/continuarBranch'
import { projetosDelegacao } from './projetos/delegacao'
import { projetosDelegarRoadmap } from './projetos/delegarRoadmap'
import { projetosMontarDelegacao } from './projetos/montarPromptDelegacao'
import { projetosOndePareiProjeto } from './projetos/ondePareiProjeto'
import { projetosOndePareiSessao } from './projetos/ondePareiSessao'
import { projetosOndePareiTimer } from './projetos/ondePareiTimer'
import { projetosPlano } from './projetos/plano'
import { projetosProgresso } from './projetos/resumoProgresso'
import { projetosProximaAcao } from './projetos/proximaAcao'
import { projetosRetrospectiva } from './projetos/retrospectiva'
import { promptRunnerMensagemCommit } from './promptRunner/mensagemCommit'
import { promptRunnerConversa } from './promptRunner/sistemaConversa'
import { viagensHospedagem } from './viagens/analiseHospedagem'

export type { ConfigIa, MotorIa, ModuloIa, PromptMontado, PromptSobrescrito } from './definicao'

/** id → definição (a ordem é a da tela). */
export const DEFINICOES = {
  'assistente.livre': assistenteLivre,
  'assistente.priorizar': assistentePriorizar,
  'assistente.revisarInbox': assistenteRevisarInbox,
  'assistente.planejarSemana': assistentePlanejarSemana,
  'assistente.roteiroViagem': assistenteRoteiroViagem,
  'assistente.resumoSemanal': assistenteResumoSemanal,
  'assistente.checklistViagem': assistenteChecklistViagem,
  'promptRunner.conversa': promptRunnerConversa,
  'promptRunner.mensagemCommit': promptRunnerMensagemCommit,
  'automacoes.agendado': automacoesAgendado,
  'home.briefing': homeBriefing,
  'home.revisaoSemanal': homeRevisaoSemanal,
  'inbox.ocr': inboxOcr,
  'inbox.classificar': inboxClassificar,
  'braindump.organizar': braindumpOrganizar,
  'estudos.flashcards': estudosFlashcards,
  'estudos.quiz': estudosQuiz,
  'estudos.masterclass': estudosMasterclass,
  'estudos.aula': estudosAula,
  'estudos.pacoteNo': estudosPacoteNo,
  'estudos.secaoNo': estudosSecaoNo,
  'estudos.revisaoEditorial': estudosRevisaoEditorial,
  'estudos.subtopicos': estudosSubtopicos,
  'estudos.recalibrar': estudosRecalibrar,
  'estudos.laboratorio': estudosLaboratorio,
  'ia.chatgptPoc': iaChatgptPoc,
  'estudos.v2.arquitetoV13': estudosV2ArquitetoV13,
  'estudos.v2.planner': estudosV2Planner,
  'estudos.v2.phaseDesigner': estudosV2PhaseDesigner,
  'estudos.v2.revisorV11': estudosV2RevisorV11,
  'estudos.v2.correcao': estudosV2Correcao,
  'estudos.v2.diagnostico': estudosV2Diagnostico,
  'estudos.v2.aulaV11': estudosV2AulaV11,
  'estudos.v2.pratica': estudosV2Pratica,
  'estudos.v2.avaliacao': estudosV2Avaliacao,
  'estudos.v2.workshop': estudosV2Workshop,
  'estudos.v2.revisaoTecnica': estudosV2RevisaoTecnica,
  'estudos.v2.tutor': estudosV2Tutor,
  'estudos.v2.calibracao': estudosV2Calibracao,
  'projetos.plano': projetosPlano,
  'projetos.proximaAcao': projetosProximaAcao,
  'projetos.ondePareiProjeto': projetosOndePareiProjeto,
  'projetos.ondePareiTimer': projetosOndePareiTimer,
  'projetos.ondePareiSessao': projetosOndePareiSessao,
  'projetos.retrospectiva': projetosRetrospectiva,
  'projetos.progresso': projetosProgresso,
  'projetos.changelog': projetosChangelog,
  'projetos.delegacao': projetosDelegacao,
  'projetos.montarDelegacao': projetosMontarDelegacao,
  'projetos.delegarRoadmap': projetosDelegarRoadmap,
  'projetos.continuarBranch': projetosContinuarBranch,
  'github.criarIssue': githubCriarIssue,
  'mensagens.sugerir': mensagensSugerir,
  'mensagens.resumo': mensagensResumo,
  'memoria.extracaoTexto': memoriaExtracaoTexto,
  'memoria.extracaoAgente': memoriaExtracaoAgente,
  'memoria.analise': memoriaAnalise,
  'memoria.lacunas': memoriaLacunas,
  'memoria.briefingEstudo': memoriaBriefingEstudo,
  'memoria.entrevista': memoriaEntrevista,
  'passagens.criarMonitor': passagensCriarMonitor,
  'passagens.importarAlerta': passagensImportarAlerta,
  'passagens.analiseOfertas': passagensAnaliseOfertas,
  'passagens.skyscanner': passagensSkyscanner,
  'viagens.hospedagem': viagensHospedagem,
  'crm.retomarContato': crmRetomarContato,
  'financas.sugerirRegras': financasSugerirRegras,
  'noticias.resumo': noticiasResumo,
  'noticias.radar': noticiasRadar,
  'entretenimento.radar': entretenimentoRadar,
  'links.classificar': linksClassificar,
  'links.enriquecer': linksEnriquecer,
  'links.relacionar': linksRelacionar
} as const

export type IdChamadaIa = keyof typeof DEFINICOES

/** Parâmetros (dados do chamador) de uma chamada. */
export type ParamsDe<K extends IdChamadaIa> = K extends IdChamadaIa ? ((typeof DEFINICOES)[K] extends DefinicaoChamada<infer P> ? P : never) : never

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ChamadaIa = Chamada<any> & { id: IdChamadaIa }

export const CATALOGO_IA: ChamadaIa[] = Object.values(DEFINICOES) as ChamadaIa[]

export function definicao<K extends IdChamadaIa>(id: K): Chamada<ParamsDe<K>> {
  const d = DEFINICOES[id] as unknown as Chamada<ParamsDe<K>> | undefined
  if (!d) throw new Error(`Chamada de IA desconhecida: ${id}`)
  return d
}

export function ehIdChamada(id: string): id is IdChamadaIa {
  return Object.prototype.hasOwnProperty.call(DEFINICOES, id)
}

/** Prompt de exemplo (system prompt primeiro, quando existe). */
export function exemploMontado(c: ChamadaIa, sobrescrito?: { template: string | null; sistema: string | null } | null): string {
  const m = c.montar(c.exemplo, sobrescrito)
  return m.sistema ? `━━ SYSTEM PROMPT ━━\n${m.sistema}\n\n━━ PROMPT ━━\n${m.prompt}` : m.prompt
}
