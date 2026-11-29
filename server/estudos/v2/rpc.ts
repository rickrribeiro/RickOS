import { broadcast } from '../../events'
import { exec, nowIso, StudyError, tx } from '../sql'
import * as fluxo from './fluxo'
import * as fp from './fluxoPratica'
import * as f8 from './fluxoF8'
import { cancelarV2, runV2 } from './executor'
import type { PerfilV2 } from './recortes'
import * as cal from './calibracao'
import * as autoria from './autoriaExterna'
import * as plano from './planejamento/servico'
import { cartoesPorUnidade } from './revisao'
import { MAX_AULA_IMPORTADA } from '../../../shared/autoriaExterna'
import type { NivelEspecifico } from '../../../shared/calibracaoInicial'
import { GRANULARIDADES, preferenciasNormalizadas, type Granularidade, type PreferenciasEstudo } from '../../../shared/granularidade'

/**
 * Canais `estudos:v2*` (Learning Engine v2, piloto opt-in por tópico). Abrir, ler, decidir achados,
 * aprovar e registrar tentativa NÃO chamam IA; gerar currículo/revisão/correção/diagnóstico/aula
 * são ações explícitas que rodam em segundo plano (resultado pelo SSE `estudos:v2ia`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

const changed = (topicId: number | null): void => broadcast('estudos:updated', { kind: 'v2', topicId })
const id = (v: unknown): number => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new StudyError('Identificador inválido.')
  return n
}
const texto = (v: unknown, max = 4000): string => String(v ?? '').slice(0, max)
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => texto(x, 1000).trim()).filter(Boolean).slice(0, 50) : [])

const respostasEsclarecimento = (v: unknown): { incertezaId: string; resposta: string }[] =>
  (Array.isArray(v) ? v : []).slice(0, 20).map((x) => ({ incertezaId: texto((x as Record<string, unknown>)?.incertezaId, 40), resposta: texto((x as Record<string, unknown>)?.resposta, 1000) }))

const NIVEIS: NivelEspecifico[] = ['nenhum', 'basico', 'intermediario', 'avancado']

/** Preferência de granularidade: só entra no perfil quando informada (ausente = perfil idêntico ao de antes). */
function comPreferencias(input: Record<string, unknown>): { preferencias?: PreferenciasEstudo } {
  const p = preferenciasNormalizadas({ granularidade: GRANULARIDADES.includes(input.granularidade as Granularidade) ? (input.granularidade as Granularidade) : null, descricao: input.preferenciaDescricao == null ? null : texto(input.preferenciaDescricao, 1000) })
  return p ? { preferencias: p } : {}
}

function perfilDe(input: Record<string, unknown>): PerfilV2 {
  const tipo = input.tipoEstudo === 'idioma' || input.tipoEstudo === 'outro' ? input.tipoEstudo : 'engenharia'
  return {
    idiomaExplicacao: texto(input.idiomaExplicacao, 40).trim() || 'pt-BR',
    tipoEstudo: tipo,
    idiomaAlvo: tipo === 'idioma' ? texto(input.idiomaAlvo, 60).trim() || null : null,
    pedidoOriginal: texto(input.pedidoOriginal).trim(),
    objetivoFormacao: texto(input.objetivoFormacao).trim(),
    perfil: { declarado: { conhecimentoEspecifico: texto(input.conhecimentoEspecifico).trim(), conhecimentosAdjacentes: lista(input.conhecimentosAdjacentes), nivelEspecifico: NIVEIS.includes(input.nivelEspecifico as NivelEspecifico) ? (input.nivelEspecifico as NivelEspecifico) : null }, evidencias: [], hipoteses: [] },
    restricoes: { declaradas: lista(input.restricoes), decisoesReservadas: lista(input.decisoesReservadas), ...comPreferencias(input) },
    fontes: []
  }
}

export function registerEstudosV2Rpc(handle: Handle): void {
  // recuperação de execuções interrompidas: recuperarEstudosNoBoot (startServer), não no import
  handle('estudos:v2Topicos', () => fluxo.topicosV2())
  handle('estudos:v2CriarTopico', async (_e, input: Record<string, unknown>) => {
    const topicId = await fluxo.criarTopico({ nome: texto(input?.nome, 200), perfil: perfilDe(input ?? {}), arquitetoPerfil: input?.arquitetoPerfil === 'astra' ? 'astra' : 'sol' })
    broadcast('estudos:updated', { kind: 'topics', topicId })
    return topicId
  })
  handle('estudos:v2AtualizarTopico', async (_e, topicId: number, input: Record<string, unknown>) => {
    const r = await fluxo.atualizarTopico(id(topicId), { nome: texto(input?.nome, 200), perfil: perfilDe(input ?? {}), arquitetoPerfil: input?.arquitetoPerfil === 'astra' ? 'astra' : 'sol' })
    broadcast('estudos:updated', { kind: 'topics', topicId: id(topicId) })
    changed(id(topicId))
    return r
  })
  // calibração inicial (antes do currículo): ações explícitas; o resultado é proposta até confirmar
  handle('estudos:v2Calibracao', (_e, topicId: number) => cal.estadoCalibracao(id(topicId)))
  handle('estudos:v2CalibrarIniciar', async (_e, topicId: number) => {
    await cal.iniciarCalibracao(id(topicId))
    changed(id(topicId))
  })
  handle('estudos:v2CalibrarResponder', async (_e, topicId: number, sessaoUid: string, sondaId: string, status: string, resposta: string | null) => {
    if (!['respondida', 'pulada', 'indisponivel'].includes(status)) throw new StudyError('Status de resposta inválido.')
    await cal.responderSonda(id(topicId), texto(sessaoUid, 80), texto(sondaId, 40), status as 'respondida' | 'pulada' | 'indisponivel', resposta == null ? null : texto(resposta, 4000))
    changed(id(topicId))
  })
  handle('estudos:v2CalibrarEnviar', async (_e, topicId: number, sessaoUid: string) => {
    await cal.enviarRespostas(id(topicId), texto(sessaoUid, 80))
    changed(id(topicId))
  })
  handle('estudos:v2CalibrarConfirmar', async (_e, topicId: number, sessaoUid: string, respostas?: unknown) => {
    const r = await cal.confirmarCalibracao(id(topicId), texto(sessaoUid, 80), respostasEsclarecimento(respostas))
    changed(id(topicId))
    return r
  })
  handle('estudos:v2CalibrarDescartar', async (_e, topicId: number, sessaoUid: string) => {
    await cal.descartarCalibracao(id(topicId), texto(sessaoUid, 80))
    changed(id(topicId))
  })
  handle('estudos:v2Esclarecer', async (_e, topicId: number, respostas: unknown) => {
    const r = await cal.esclarecerIncertezas(id(topicId), respostasEsclarecimento(respostas))
    changed(id(topicId))
    return r
  })
  handle('estudos:v2SemCalibracao', async (_e, topicId: number, motivo: string) => {
    await cal.semCalibracao(id(topicId), motivo === 'nao-necessaria' ? 'nao-necessaria' : 'pulada')
    changed(id(topicId))
  })
  handle('estudos:v2PularUnidade', async (_e, topicId: number, unidadeUid: string, pulada: boolean) => {
    await fluxo.pularUnidade(id(topicId), texto(unidadeUid, 80), !!pulada)
    changed(id(topicId))
  })
  handle('estudos:v2SetArquitetoPerfil', async (_e, topicId: number, perfil: string) => {
    await tx((db) => exec(db, 'UPDATE study_v2_topic_state SET architectProfile = ?, updatedAt = ? WHERE topicId = ?', [perfil === 'astra' ? 'astra' : 'sol', nowIso(), id(topicId)]))
    changed(id(topicId))
  })
  handle('estudos:v2Painel', (_e, topicId: number) => fluxo.painel(id(topicId)))
  handle('estudos:v2CartoesPorUnidade', (_e, topicId: number) => cartoesPorUnidade(id(topicId)))
  handle('estudos:v2GerarCurriculo', (_e, topicId: number, forcarNova?: boolean, versaoPrompt?: string) => fluxo.gerarCurriculo(id(topicId), { forcarNova: !!forcarNova, versaoPrompt: versaoPrompt === '1.2' || versaoPrompt === '1.3' ? versaoPrompt : '1.1' }))
  handle('estudos:v2Revisar', (_e, curriculumId: number, forcarNova?: boolean, versaoPrompt?: string) => fluxo.revisar(id(curriculumId), { forcarNova: !!forcarNova, versaoPrompt: versaoPrompt === '1.0' || versaoPrompt === '1.1' ? versaoPrompt : undefined }))
  handle('estudos:v2DecidirAchado', async (_e, findingId: number, decisao: string, nota?: string | null) => {
    if (!['aceito', 'recusado', 'pendente'].includes(decisao)) throw new StudyError('Decisão inválida.')
    const f = await fluxo.decidirAchado(id(findingId), decisao as 'aceito' | 'recusado' | 'pendente', nota == null ? null : texto(nota, 2000))
    changed(f.topicId)
    return f
  })
  handle('estudos:v2Corrigir', (_e, curriculumId: number) => fluxo.corrigir(id(curriculumId)))
  // Planejamento detalhado por fases (só com RICKOS_PLANEJAMENTO_HIERARQUICO=1; sem a flag, estado = indisponível)
  const uidPlano = (v: unknown): string => {
    const s = texto(v, 80)
    if (!/^pl_[a-z0-9]+$/.test(s)) throw new StudyError('Identificador inválido.')
    return s
  }
  const hash = (v: unknown): string => {
    const s = texto(v, 80)
    if (!/^[a-f0-9]{64}$/.test(s)) throw new StudyError('Identificador inválido.')
    return s
  }
  const fasesLista = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.map((x) => texto(x, 20)).filter((x) => /^[A-Za-z0-9_-]+$/.test(x)).slice(0, 60) : undefined)
  const comPlano = async <T>(topicId: unknown, fn: () => Promise<T>): Promise<T> => {
    const r = await fn()
    changed(id(topicId))
    return r
  }
  handle('estudos:v2Plano', (_e, topicId: number) => plano.estado(id(topicId)))
  handle('estudos:v2PlanoCriar', (_e, topicId: number) => comPlano(topicId, () => plano.criarPlano(id(topicId))))
  handle('estudos:v2PlanoGerarMapa', (_e, topicId: number, planUid: string, forcarNova?: boolean) => comPlano(topicId, () => plano.gerarMapa(uidPlano(planUid), { forcarNova: !!forcarNova })))
  handle('estudos:v2PlanoEditarMapa', (_e, topicId: number, planUid: string, conteudo: string, baseSha: string) => comPlano(topicId, () => plano.editarMapa(uidPlano(planUid), texto(conteudo, 2_000_000), hash(baseSha))))
  handle('estudos:v2PlanoAprovarMapa', (_e, topicId: number, planUid: string, sha: string) => comPlano(topicId, () => plano.aprovarMapa(uidPlano(planUid), hash(sha))))
  handle('estudos:v2PlanoExpandir', (_e, topicId: number, planUid: string, fases?: string[], forcar?: boolean) => comPlano(topicId, () => plano.expandir(uidPlano(planUid), { fases: fasesLista(fases), forcar: !!forcar })))
  handle('estudos:v2PlanoCancelar', (_e, topicId: number, planUid: string) => comPlano(topicId, () => plano.cancelar(uidPlano(planUid))))
  handle('estudos:v2PlanoCompor', (_e, topicId: number, planUid: string) => comPlano(topicId, () => plano.compor(uidPlano(planUid))))
  handle('estudos:v2PlanoPublicar', (_e, topicId: number, planUid: string, sha: string) => comPlano(topicId, () => plano.publicar(uidPlano(planUid), hash(sha))))
  handle('estudos:v2PlanoDecidirProposta', (_e, topicId: number, planUid: string, parteUid: string, chave: string, decisao: unknown, nota?: unknown) =>
    comPlano(topicId, () => {
      const u = texto(parteUid, 80)
      const k = texto(chave, 40)
      if (!/^pp_[a-z0-9]+$/.test(u) || !/^[a-f0-9]{16}:\d{1,3}$/.test(k)) throw new StudyError('Identificador inválido.')
      if (decisao != null && decisao !== 'resolvida' && decisao !== 'rejeitada') throw new StudyError('Decisão inválida.')
      return plano.decidirProposta(uidPlano(planUid), u, k, decisao ?? null, nota == null || nota === '' ? null : texto(nota, 2000))
    })
  )
  handle('estudos:v2PlanoEmendarFase', (_e, topicId: number, planUid: string, conteudo: string) =>
    comPlano(topicId, () => {
      let e: unknown
      try {
        e = JSON.parse(texto(conteudo, 500_000))
      } catch {
        throw new StudyError('Emenda inválida: JSON malformado.')
      }
      const x = e as Record<string, unknown>
      const b = x?.base as Record<string, unknown> | undefined
      const listas = ['achados', 'insercoes', 'vinculos', 'lacunas'].every((k) => Array.isArray(x?.[k]))
      if (!x || typeof x.id !== 'string' || typeof x.faseId !== 'string' || typeof x.motivo !== 'string' || !listas || !b || typeof b.parteUid !== 'string' || typeof b.conteudoSha !== 'string' || !/^[a-f0-9]{64}$/.test(b.conteudoSha)) throw new StudyError('Emenda inválida: formato inesperado.')
      return plano.emendarFase(uidPlano(planUid), e as Parameters<typeof plano.emendarFase>[1])
    })
  )
  handle('estudos:v2PlanoArquivar', (_e, topicId: number, planUid: string) => comPlano(topicId, () => plano.arquivarPlano(uidPlano(planUid))))
  handle('estudos:v2Editar', async (_e, curriculumId: number, conteudo: unknown, motivo?: string | null) => {
    const v = await fluxo.editarCurriculo(id(curriculumId), conteudo, motivo == null ? null : texto(motivo, 500))
    changed(v.topicId)
    return v.id
  })
  handle('estudos:v2Aprovar', async (_e, topicId: number, curriculumId: number, ativoEsperado: number | null, semRevisao?: boolean, confirmacao?: { uid?: unknown; versao?: unknown } | null) => {
    const conf = confirmacao ? { uid: texto(confirmacao.uid, 80), versao: Number(confirmacao.versao) } : undefined
    const v = await fluxo.aprovar(id(topicId), id(curriculumId), ativoEsperado == null ? null : id(ativoEsperado), !!semRevisao, conf)
    broadcast('estudos:updated', { kind: 'nodes', topicId: v.topicId })
    changed(v.topicId)
    return v.id
  })
  handle('estudos:v2Descartar', async (_e, curriculumId: number) => {
    await fluxo.descartar(id(curriculumId))
    changed(null)
  })
  handle('estudos:v2Diff', (_e, curriculumId: number) => fluxo.diff(id(curriculumId)))
  handle('estudos:v2GerarDiagnostico', (_e, topicId: number, unitUid: string, opts?: { forcarNova?: boolean; pedido?: string | null }) => fluxo.gerarDiagnostico(id(topicId), texto(unitUid, 64), { forcarNova: !!opts?.forcarNova, pedido: opts?.pedido == null ? null : texto(opts.pedido, 2000) }))
  handle('estudos:v2GerarAula', (_e, topicId: number, unitUid: string, opts?: { forcarNova?: boolean; pedido?: string | null; versaoPrompt?: string }) => fluxo.gerarAula(id(topicId), texto(unitUid, 64), { forcarNova: !!opts?.forcarNova, pedido: opts?.pedido == null ? null : texto(opts.pedido, 2000), versaoPrompt: opts?.versaoPrompt === '1.1' ? '1.1' : '1.0' }))
  handle('estudos:v2Abrir', (_e, artifactId: number) => fluxo.abrirArtefato(id(artifactId)))
  handle('estudos:v2Versoes', (_e, unitUid: string, kind: string) => fluxo.versoesDaUnidade(texto(unitUid, 64), (['diagnostico', 'aula', 'workshop', 'pratica'].includes(kind) ? kind : 'aula') as 'aula'))
  // ── Autoria externa (sem IA): copiar o briefing da aula e importar a aula gerada fora ──
  handle('estudos:v2ExportarAula', (_e, topicId: number, unitUid: string, opts?: { versao?: string; pedido?: string | null }) =>
    autoria.exportarBriefingAula(id(topicId), texto(unitUid, 64), { versao: opts?.versao === '1.0' ? '1.0' : '1.1', pedido: opts?.pedido == null ? null : texto(opts.pedido, 2000) })
  )
  handle('estudos:v2ImportarAula', async (_e, input: { topicId: number; unitUid: string; markdown: string; origemDeclarada?: string | null; curriculoIdEsperado: number; briefing?: { promptId: string; sha256: string } | null }) => {
    const b = input?.briefing && typeof input.briefing.sha256 === 'string' && /^[0-9a-f]{64}$/.test(input.briefing.sha256) ? { promptId: texto(input.briefing.promptId, 64), sha256: input.briefing.sha256 } : null
    const r = await autoria.importarAulaExterna({ topicId: id(input?.topicId), unitUid: texto(input?.unitUid, 64), markdown: String(input?.markdown ?? '').slice(0, MAX_AULA_IMPORTADA + 1), origemDeclarada: input?.origemDeclarada == null ? null : texto(input.origemDeclarada, 200), curriculoIdEsperado: id(input?.curriculoIdEsperado), briefing: b })
    changed(input.topicId)
    return r
  })
  handle('estudos:v2Selecionar', async (_e, artifactId: number) => {
    await fluxo.selecionarVersao(id(artifactId))
    changed(null)
  })
  // ── F5/F7: prática, workshop, tentativas e avaliação (gabarito só por ação explícita) ──
  handle('estudos:v2Material', (_e, artifactId: number) => fp.abrirMaterial(id(artifactId)))
  handle('estudos:v2GerarPratica', (_e, topicId: number, aulaArtifactId: number, opts?: { forcarNova?: boolean; pedido?: string | null }) => fp.gerarPratica(id(topicId), id(aulaArtifactId), { forcarNova: !!opts?.forcarNova, pedido: opts?.pedido == null ? null : texto(opts.pedido, 2000) }))
  handle('estudos:v2GerarWorkshop', (_e, topicId: number, unitUid: string, opts?: { forcarNova?: boolean; pedido?: string | null }) => fp.gerarWorkshop(id(topicId), texto(unitUid, 64), { forcarNova: !!opts?.forcarNova, pedido: opts?.pedido == null ? null : texto(opts.pedido, 2000) }))
  handle('estudos:v2VersoesPratica', (_e, aulaUid: string) => fp.versoesDaPratica(texto(aulaUid, 64)))
  handle('estudos:v2Responder', async (_e, input: { artifactId: number; itemId: string; answer: string; idempotencyKey: string; autoavaliacao?: string | null }) => {
    const auto = ['consegui', 'parcial', 'nao-consegui', 'pulei'].includes(input?.autoavaliacao ?? '') ? (input.autoavaliacao as 'consegui') : null
    const r = await fp.responder({ artifactId: id(input?.artifactId), itemId: texto(input?.itemId, 100), answer: texto(input?.answer, 20000), idempotencyKey: texto(input?.idempotencyKey, 120), autoavaliacao: auto })
    changed(null)
    return r
  })
  handle('estudos:v2Pista', (_e, artifactId: number, itemId: string) => fp.pedirPista(id(artifactId), texto(itemId, 100)))
  handle('estudos:v2Revelar', (_e, artifactId: number, itemId: string) => fp.revelarSolucao(id(artifactId), texto(itemId, 100)))
  handle('estudos:v2Indisponivel', (_e, artifactId: number, itemId: string, motivo: string) => fp.marcarIndisponivel(id(artifactId), texto(itemId, 100), motivo === 'desistencia' ? 'desistencia' : 'recurso'))
  handle('estudos:v2Associar', (_e, artifactId: number, itemId: string, criterioUid: string, ativa: boolean) => fp.associarCriterio(id(artifactId), texto(itemId, 100), texto(criterioUid, 64), !!ativa))
  handle('estudos:v2Avaliar', (_e, tentativaUid: string, forcarNova?: boolean) => fp.avaliarTentativa(texto(tentativaUid, 64), { forcarNova: !!forcarNova }))
  handle('estudos:v2AprovarCartoes', async (_e, ids: number[]) => {
    await fp.aprovarCartoes((Array.isArray(ids) ? ids : []).map(id))
    changed(null)
  })
  handle('estudos:v2RecusarCartoes', async (_e, ids: number[]) => {
    await fp.recusarCartoes((Array.isArray(ids) ? ids : []).map(id))
    changed(null)
  })
  // ── F8: Technical Reviewer (sob demanda) e Interactive Tutor ──
  handle('estudos:v2RevisarTecnicamente', (_e, topicId: number, artifactId: number, forcarNova?: boolean) => f8.revisarTecnicamente(id(topicId), id(artifactId), { forcarNova: !!forcarNova }))
  handle('estudos:v2RevisaoTecnica', (_e, artifactId: number) => f8.revisaoTecnicaDe(id(artifactId)))
  handle('estudos:v2ConversaTutor', (_e, aulaArtifactId: number) => f8.conversaTutor(id(aulaArtifactId)))
  handle('estudos:v2PerguntarTutor', (_e, input: { topicId: number; aulaArtifactId: number; pergunta: string; trecho?: string | null; modo?: string; atividade?: { artifactId: number; itemId: string } | null; idempotencyKey: string }) => {
    const modo = ['leitura', 'explicacao', 'pista', 'feedback'].includes(input?.modo ?? '') ? (input.modo as 'leitura') : 'leitura'
    const atv = input?.atividade ? { artifactId: id(input.atividade.artifactId), itemId: texto(input.atividade.itemId, 100) } : null
    return f8.perguntarTutor({ topicId: id(input?.topicId), aulaArtifactId: id(input?.aulaArtifactId), pergunta: texto(input?.pergunta, 4000), trecho: input?.trecho == null ? null : texto(input.trecho, 4000), modo, atividade: atv, idempotencyKey: texto(input?.idempotencyKey, 120) })
  })
  handle('estudos:v2Concluir', async (_e, topicId: number, unitUid: string, concluida: boolean) => {
    await fluxo.concluirUnidade(id(topicId), texto(unitUid, 64), !!concluida)
    broadcast('estudos:updated', { kind: 'nodes', topicId: id(topicId) })
  })
  handle('estudos:v2Cancelar', (_e, runId: number) => cancelarV2(id(runId)))
  handle('estudos:v2Run', (_e, runId: number) => runV2(id(runId)))
}
