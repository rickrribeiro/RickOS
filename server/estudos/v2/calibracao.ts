import crypto from 'crypto'
import { LIMITE_CALIBRACAO, portaoCalibracao, type CalibracaoDoPerfil, type EsclarecimentoBriefing, type EstadoCalibracaoV2, type EvidenciaCalibracao, type FaseCalibracao, type StatusCalibracao } from '../../../shared/calibracaoInicial'
import { canonico, type DadosV2 } from '../../../shared/prompts/estudos/v2/base'
import { all, exec, nowIso, one, read, StudyError, tx } from '../sql'
import { cancelarV2, iniciarV2, type RunV2 } from './executor'
import type { PerfilV2 } from './recortes'
import { novoUid } from './identidade'
import * as repo from './repo'
import { planoPublico, validarSaidaCalibracao, type RespostaSonda, type SaidaCalibracao } from './validadores'
import { restricoesParaIA } from '../../../shared/granularidade'
import { type Conexao } from '../../database/sql'

/**
 * Calibração inicial (Initial Calibration V1), ANTES do currículo — INTEGRACAO-E-GATES.md §C2.
 *
 * • Sessão só em eventos (`calibracao-*`), sem artefato curricular, sem critério sintético, sem migração.
 * • `planejar` (ação explícita) → `suficiente` (vira proposta) ou `sondar` (1–5 sondas).
 * • Respostas imutáveis por sonda (a última vale; histórico preservado). Todas puladas/indisponíveis →
 *   NENHUMA chamada de interpretação: proposta do sistema com ausências e hipóteses não confirmadas.
 * • `interpretar` só com respostas efetivamente dadas; cerca = sessão + perfil-base + plano + snapshot.
 * • O resultado é PROPOSTA: só a confirmação do estudante grava nova versão do perfil (origem
 *   `calibracao`), sem tocar nas declarações nem em currículos. Nada vai ao Learning State.
 * • O guia privado das sondas (`oQueDiscrimina`, `indicadoresInterpretacao`) nunca sai para o cliente.
 * • Falha/cancelamento não impede gerar o currículo a partir do briefing.
 */

const sha = (v: unknown): string => crypto.createHash('sha256').update(JSON.stringify(canonico(v))).digest('hex')
const hoje = (): string => nowIso().slice(0, 10)
const TIMEOUT = 600_000

interface Sessao {
  uid: string
  perfilVersao: number
  criadaEm: string
  plano: { saida: SaidaCalibracao; runId: number; hash: string } | null
  /** Última resposta por sonda (histórico fica nos eventos). */
  respostas: Map<string, RespostaSonda>
  resultado: { uid: string; origem: 'planejar' | 'interpretar' | 'sistema'; status: Exclude<StatusCalibracao, 'nao-necessaria'>; saida: SaidaCalibracao; respostasHash: string | null; avisos: string[] } | null
  confirmada: boolean
  descartada: boolean
}

type Ev = { uid: string; type: string; payload: string; createdAt: string }

function sessoes(db: Conexao, topicId: number): Sessao[] {
  const evs = all<Ev>(db, "SELECT uid, type, payload, createdAt FROM study_v2_events WHERE topicId = ? AND type LIKE 'calibracao-%' ORDER BY id", [topicId])
  const out = new Map<string, Sessao>()
  for (const e of evs) {
    const p = JSON.parse(e.payload)
    if (e.type === 'calibracao-sessao') {
      out.set(p.sessaoUid, { uid: p.sessaoUid, perfilVersao: p.perfilVersao, criadaEm: e.createdAt, plano: null, respostas: new Map(), resultado: null, confirmada: false, descartada: false })
      continue
    }
    const s = out.get(p.sessaoUid)
    if (!s) continue
    if (e.type === 'calibracao-plano') s.plano = { saida: p.saida, runId: p.runId, hash: p.planoHash }
    else if (e.type === 'calibracao-resposta') s.respostas.set(p.sondaId, { sondaId: p.sondaId, status: p.status, resposta: p.resposta })
    else if (e.type === 'calibracao-resultado') s.resultado = { uid: e.uid, origem: p.origem, status: p.status, saida: p.saida, respostasHash: p.respostasHash, avisos: p.avisos ?? [] }
    else if (e.type === 'calibracao-confirmada') s.confirmada = true
    else if (e.type === 'calibracao-descartada') s.descartada = true
  }
  return [...out.values()]
}

const ultimaSessao = (db: Conexao, topicId: number): Sessao | null => sessoes(db, topicId).at(-1) ?? null
const terminal = (s: Sessao): boolean => s.confirmada || s.descartada

function ultimoRun(db: Conexao, chave: string): RunV2 | null {
  return one<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE requestKey = ? ORDER BY id DESC LIMIT 1', [chave]) ?? null
}

/** Snapshot efetivamente enviado: uma resposta final por sonda do plano (sem resposta = pulada). */
function snapshot(s: Sessao): RespostaSonda[] {
  return (s.plano?.saida.sondas ?? []).map((x) => s.respostas.get(x.id) ?? { sondaId: x.id, status: 'pulada', resposta: null })
}

/** Dados do prompt: só briefing confirmado + controle do servidor (operação, plano, respostas). */
export function dadosCalibracao(p: PerfilV2, operacao: 'planejar' | 'interpretar', plano: SaidaCalibracao | null, respostas: RespostaSonda[]): DadosV2 {
  const { calibracao: _c, ...perfil } = p.perfil
  return {
    operacao,
    idioma_explicacao: p.idiomaExplicacao,
    tipo_estudo: p.tipoEstudo,
    idioma_alvo: p.idiomaAlvo,
    pedido_original: p.pedidoOriginal,
    objetivo_formacao: p.objetivoFormacao,
    perfil_estudante: perfil,
    restricoes_e_preferencias: restricoesParaIA(p.restricoes),
    evidencias_anteriores: [],
    plano_sondagem: plano,
    respostas_sondagem: respostas.map((r) => ({
      sondaId: r.sondaId,
      status: r.status,
      resposta: r.status === 'respondida' ? r.resposta : null,
      modalidade: 'texto',
      condicao: 'resposta digitada no app; uso de consulta ou ajuda não é observado',
      recursosDisponiveis: ['texto'],
      recursosIndisponiveis: ['áudio', 'execução de ferramentas']
    }))
  }
}

function contexto(db: Conexao, topicId: number): { perfil: ReturnType<typeof repo.perfilVigente>; uid: string } {
  const t = repo.exigirTopicoV2(db, topicId)
  return { perfil: repo.perfilVigente(db, topicId), uid: t.uid ?? String(topicId) }
}

function evento(db: Conexao, topicId: number, chave: string, payload: Parameters<typeof repo.registrarEvento>[2]['payload'], origem: 'estudante' | 'sistema' = 'sistema'): string {
  return repo.registrarEvento(db, topicId, { idempotencyKey: chave, origem, payload }).uid
}

// ── Ações ────────────────────────────────────────────────────────────────────

/** Ação explícita "Calibrar": abre (ou retoma) a sessão e chama `planejar`. */
export async function iniciarCalibracao(topicId: number): Promise<void> {
  const prep = await tx((db) => {
    const { perfil } = contexto(db, topicId)
    const s = ultimaSessao(db, topicId)
    const viva = s && !terminal(s) && s.perfilVersao === perfil.version
    if (viva && (s.plano || ultimoRun(db, `calibracao:planejar:${s.uid}`)?.status === 'running')) return null // já em andamento: retoma
    const sessaoUid = viva ? s.uid : novoUid('cs')
    if (!viva) {
      if (s && !terminal(s)) evento(db, topicId, `cal-desc:${s.uid}`, { tipo: 'calibracao-descartada', sessaoUid: s.uid, motivo: 'briefing alterado ou nova calibração' })
      evento(db, topicId, `cal-sessao:${sessaoUid}`, { tipo: 'calibracao-sessao', sessaoUid, perfilVersao: perfil.version }, 'estudante')
    }
    return { sessaoUid, perfil }
  })
  if (!prep) return
  const { sessaoUid, perfil } = prep
  await iniciarV2({
    operacao: 'calibracao',
    topicId,
    requestKey: `calibracao:planejar:${sessaoUid}`,
    alvo: `${sessaoUid}|perfil-v${perfil.version}`,
    dados: dadosCalibracao(perfil.perfil, 'planejar', null, []),
    contrato: 'initial-calibration.v1',
    promptId: 'initial-calibration.v1',
    timeoutMs: TIMEOUT,
    alvoValido: (db) => {
      const s = ultimaSessao(db, topicId)
      return !!s && s.uid === sessaoUid && !terminal(s) && !s.plano && repo.perfilVigente(db, topicId).version === perfil.version
    },
    materializar: (db, parsed, _bruta, run) => {
      const v = validarSaidaCalibracao(parsed, { operacao: 'planejar', tipoEstudo: perfil.perfil.tipoEstudo })
      if (!v.saida) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const planoHash = sha(v.saida)
      const uid = evento(db, topicId, `cal-plano:${sessaoUid}:${run.id}`, { tipo: 'calibracao-plano', sessaoUid, runId: run.id, planoHash, saida: v.saida })
      if (v.saida.status === 'suficiente')
        evento(db, topicId, `cal-res:${sessaoUid}:${run.id}`, { tipo: 'calibracao-resultado', sessaoUid, runId: run.id, origem: 'planejar', status: 'suficiente', respostasHash: null, saida: v.saida, avisos: v.avisos })
      return { resultUid: uid, avisos: v.avisos }
    }
  })
}

/** Resposta (ou pular / sem recurso) de uma sonda. Imutável: uma nova resposta não apaga a anterior. */
export async function responderSonda(topicId: number, sessaoUid: string, sondaId: string, status: RespostaSonda['status'], resposta: string | null): Promise<void> {
  await tx((db) => {
    const s = exigirSessaoAberta(db, topicId, sessaoUid)
    if (!s.plano || s.plano.saida.status !== 'sondar') throw new StudyError('Esta calibração não tem sondas abertas.')
    if (s.resultado) throw new StudyError('As respostas já foram enviadas.')
    if (!s.plano.saida.sondas.some((x) => x.id === sondaId)) throw new StudyError('Sonda inexistente.')
    const texto = (resposta ?? '').trim().slice(0, 4000)
    const st = status === 'respondida' && !texto ? 'pulada' : status // vazio não é resposta
    evento(db, topicId, `cal-resp:${sessaoUid}:${sondaId}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`, { tipo: 'calibracao-resposta', sessaoUid, planoHash: s.plano.hash, sondaId, status: st, resposta: st === 'respondida' ? texto : null, recursos: ['texto'] }, 'estudante')
  })
}

/** Envia as respostas: interpreta (1 chamada) só se houver resposta de verdade. */
export async function enviarRespostas(topicId: number, sessaoUid: string): Promise<void> {
  const prep = await tx((db) => {
    const s = exigirSessaoAberta(db, topicId, sessaoUid)
    if (!s.plano || s.plano.saida.status !== 'sondar') throw new StudyError('Esta calibração não tem sondas abertas.')
    if (s.resultado) throw new StudyError('As respostas já foram enviadas.')
    const snap = snapshot(s)
    const respostasHash = sha(snap)
    if (!snap.some((r) => r.status === 'respondida' && (r.resposta ?? '').trim())) {
      const plano = s.plano.saida
      const status = snap.every((r) => r.status === 'indisponivel') ? 'indisponivel' : 'pulada'
      const saida: SaidaCalibracao = {
        operacao: 'interpretar',
        status: 'interpretado',
        pontoDePartida: plano.pontoDePartida,
        incertezas: plano.incertezas,
        sondas: [],
        evidencias: [],
        hipotesesDeTrabalho: plano.hipotesesDeTrabalho.map((h) => `${h} (hipótese de trabalho, não confirmada)`),
        ausencias: [...plano.ausencias, status === 'indisponivel' ? 'Sondagem sem recurso disponível: ponto de partida não verificado.' : 'Sondagem pulada pelo estudante: ponto de partida não verificado.']
      }
      evento(db, topicId, `cal-res:${sessaoUid}:sistema`, { tipo: 'calibracao-resultado', sessaoUid, runId: null, origem: 'sistema', status, respostasHash, saida, avisos: [] })
      return null
    }
    return { snap, respostasHash, plano: s.plano, perfil: repo.perfilVigente(db, topicId) }
  })
  if (!prep) return
  const { snap, respostasHash, plano, perfil } = prep
  await iniciarV2({
    operacao: 'calibracao',
    topicId,
    requestKey: `calibracao:interpretar:${sessaoUid}`,
    alvo: `${sessaoUid}|${plano.hash}|${respostasHash}`,
    dados: dadosCalibracao(perfil.perfil, 'interpretar', plano.saida, snap),
    contrato: 'initial-calibration.v1',
    promptId: 'initial-calibration.v1',
    timeoutMs: TIMEOUT,
    alvoValido: (db) => {
      const s = ultimaSessao(db, topicId)
      return !!s && s.uid === sessaoUid && !terminal(s) && !s.resultado && s.plano?.hash === plano.hash && sha(snapshot(s)) === respostasHash && repo.perfilVigente(db, topicId).version === perfil.version
    },
    materializar: (db, parsed, _bruta, run) => {
      const v = validarSaidaCalibracao(parsed, { operacao: 'interpretar', tipoEstudo: perfil.perfil.tipoEstudo, plano: plano.saida, respostas: snap })
      if (!v.saida) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const uid = evento(db, topicId, `cal-res:${sessaoUid}:${run.id}`, { tipo: 'calibracao-resultado', sessaoUid, runId: run.id, origem: 'interpretar', status: 'interpretado', respostasHash, saida: v.saida, avisos: v.avisos })
      return { resultUid: uid, avisos: v.avisos }
    }
  })
}

/** Confirmação explícita: grava a nova versão do perfil (declarações intactas). */
export async function confirmarCalibracao(topicId: number, sessaoUid: string, respostas: { incertezaId: string; resposta: string }[] = []): Promise<{ perfilVersao: number }> {
  return tx((db) => {
    const s = exigirSessaoAberta(db, topicId, sessaoUid)
    if (!s.resultado) throw new StudyError('Ainda não há resultado para confirmar.')
    const atual = repo.perfilVigente(db, topicId)
    const data = hoje()
    // incertezas respondidas viram declarações e saem das residuais; as não respondidas ficam explícitas
    const esc = esclarecimentos(s.resultado.saida.incertezas, respostas, sessaoUid, data)
    const r = { ...s.resultado.saida, incertezas: s.resultado.saida.incertezas.filter((i) => !esc.some((e) => e.incertezaId === i.id)) }
    const novas: EvidenciaCalibracao[] = r.evidencias.map((e) => ({ origem: 'calibracao-inicial', sessaoUid, sondaId: e.sondaId, area: e.area, observacao: e.observacao, trechoLiteral: e.trechoLiteral, natureza: e.natureza, forca: e.forca, modalidade: 'texto', limites: e.limites, impactoNoCurriculo: e.impactoNoCurriculo, data }))
    const anteriores = atual.perfil.perfil.evidencias.filter((e) => typeof e === 'string' || e.origem !== 'calibracao-inicial')
    const calibracao: CalibracaoDoPerfil = {
      status: s.resultado.status,
      sessaoUid,
      data,
      motivo: s.resultado.origem === 'sistema' ? 'nenhuma sonda respondida (sem chamada de interpretação)' : s.resultado.origem === 'planejar' ? 'briefing suficiente para começar (sem sondagem)' : 'respostas às sondas interpretadas',
      pontoDePartida: r.pontoDePartida,
      incertezasResiduais: r.incertezas,
      limite: LIMITE_CALIBRACAO
    }
    const declarado = esc.length ? { ...atual.perfil.perfil.declarado, esclarecimentos: [...(atual.perfil.perfil.declarado.esclarecimentos ?? []), ...esc] } : atual.perfil.perfil.declarado
    const novo: PerfilV2 = { ...atual.perfil, perfil: { ...atual.perfil.perfil, declarado, evidencias: [...anteriores, ...novas], hipoteses: r.hipotesesDeTrabalho, ausencias: r.ausencias, calibracao } }
    const versao = gravarPerfil(db, topicId, atual.version, novo)
    evento(db, topicId, `cal-conf:${sessaoUid}`, { tipo: 'calibracao-confirmada', sessaoUid, resultadoUid: s.resultado.uid, perfilVersao: versao }, 'estudante')
    return { perfilVersao: versao }
  })
}

/** Respostas válidas a incertezas conhecidas (vazias são ignoradas: deixar em aberto é escolha válida). */
function esclarecimentos(incertezas: { id: string; descricao: string; impactoNoCurriculo: string }[], respostas: { incertezaId: string; resposta: string }[], sessaoUid: string | null, data: string): EsclarecimentoBriefing[] {
  const out: EsclarecimentoBriefing[] = []
  for (const r of respostas) {
    const texto = String(r.resposta ?? '').trim().slice(0, 1000)
    if (!texto) continue
    const i = incertezas.find((x) => x.id === r.incertezaId)
    if (!i) throw new StudyError('Incerteza inexistente nesta calibração.')
    if (out.some((e) => e.incertezaId === i.id)) continue
    out.push({ origem: 'calibracao-inicial', incertezaId: i.id, sessaoUid, pergunta: i.descricao, impactoNoCurriculo: i.impactoNoCurriculo, resposta: texto, data })
  }
  return out
}

/**
 * Depois de confirmada a calibração: responder incertezas residuais (contexto, aplicação, escopo)
 * SEM nova chamada de IA. A resposta entra como declaração e vale para as próximas gerações; o
 * currículo existente não muda.
 */
export async function esclarecerIncertezas(topicId: number, respostas: { incertezaId: string; resposta: string }[]): Promise<{ perfilVersao: number }> {
  return tx((db) => {
    const atual = repo.perfilVigente(db, topicId)
    const cal = atual.perfil.perfil.calibracao
    if (!cal?.incertezasResiduais.length) throw new StudyError('Não há incertezas abertas na calibração.')
    const esc = esclarecimentos(cal.incertezasResiduais, respostas, cal.sessaoUid, hoje())
    if (!esc.length) throw new StudyError('Escreva uma resposta (ou deixe a incerteza em aberto).')
    const novo: PerfilV2 = {
      ...atual.perfil,
      perfil: {
        ...atual.perfil.perfil,
        declarado: { ...atual.perfil.perfil.declarado, esclarecimentos: [...(atual.perfil.perfil.declarado.esclarecimentos ?? []), ...esc] },
        calibracao: { ...cal, incertezasResiduais: cal.incertezasResiduais.filter((i) => !esc.some((e) => e.incertezaId === i.id)) }
      }
    }
    return { perfilVersao: gravarPerfil(db, topicId, atual.version, novo, 'esclarecimento') }
  })
}

/** Descartar a sessão (resultado não usado; histórico preservado). Cancela execução em curso. */
export async function descartarCalibracao(topicId: number, sessaoUid: string): Promise<void> {
  const runs = await tx((db) => {
    const s = sessoes(db, topicId).find((x) => x.uid === sessaoUid)
    if (!s || terminal(s)) return []
    evento(db, topicId, `cal-desc:${sessaoUid}`, { tipo: 'calibracao-descartada', sessaoUid, motivo: 'descartada pelo estudante' }, 'estudante')
    return all<{ id: number }>(db, "SELECT id FROM study_v2_runs WHERE requestKey IN (?, ?) AND status = 'running'", [`calibracao:planejar:${sessaoUid}`, `calibracao:interpretar:${sessaoUid}`])
  })
  for (const r of runs) await cancelarV2(r.id)
}

/**
 * "Gerar a formação" sem calibrar: registra o estado factual (ensino direto recomendado pelo portão,
 * ou calibração pulada) para Architect e Reviewer receberem o mesmo perfil. Não inventa resultado.
 */
export async function semCalibracao(topicId: number, motivo: 'nao-necessaria' | 'pulada'): Promise<void> {
  const cancelar = await tx((db) => {
    const atual = repo.perfilVigente(db, topicId)
    if (atual.perfil.perfil.calibracao) return [] // já registrado: nada a fazer
    const s = ultimaSessao(db, topicId)
    if (s && !terminal(s)) evento(db, topicId, `cal-desc:${s.uid}`, { tipo: 'calibracao-descartada', sessaoUid: s.uid, motivo: 'formação gerada sem concluir a calibração' }, 'estudante')
    const semNivel = !atual.perfil.perfil.declarado.nivelEspecifico
    const calibracao: CalibracaoDoPerfil = {
      status: motivo,
      sessaoUid: null,
      data: hoje(),
      motivo: motivo === 'nao-necessaria' ? 'portão: ponto de partida claro pelo briefing (ensino direto)' : 'calibração pulada pelo estudante',
      pontoDePartida: null,
      incertezasResiduais: [],
      limite: LIMITE_CALIBRACAO
    }
    const ausencias = [...(atual.perfil.perfil.ausencias ?? []), ...(semNivel ? ['Nível específico não informado pelo estudante: início conservador, sem presumir conhecimento.'] : [])]
    gravarPerfil(db, topicId, atual.version, { ...atual.perfil, perfil: { ...atual.perfil.perfil, ausencias, calibracao } })
    return s && !terminal(s) ? all<{ id: number }>(db, "SELECT id FROM study_v2_runs WHERE requestKey IN (?, ?) AND status = 'running'", [`calibracao:planejar:${s.uid}`, `calibracao:interpretar:${s.uid}`]) : []
  })
  for (const r of cancelar) await cancelarV2(r.id)
}

function gravarPerfil(db: Conexao, topicId: number, versaoBase: number, perfil: PerfilV2, origem: 'calibracao' | 'esclarecimento' = 'calibracao'): number {
  const atual = repo.perfilVigente(db, topicId)
  if (atual.version !== versaoBase) throw new StudyError('O perfil mudou; reabra a calibração.')
  exec(db, 'INSERT INTO study_v2_profiles (topicId, version, content, origin, createdAt) VALUES (?, ?, ?, ?, ?)', [topicId, versaoBase + 1, JSON.stringify(perfil), origem, nowIso()])
  return versaoBase + 1
}

function exigirSessaoAberta(db: Conexao, topicId: number, sessaoUid: string): Sessao {
  const s = ultimaSessao(db, topicId)
  if (!s || s.uid !== sessaoUid) throw new StudyError('Sessão de calibração inexistente ou substituída.')
  if (terminal(s)) throw new StudyError('Esta calibração já foi encerrada.')
  if (repo.perfilVigente(db, topicId).version !== s.perfilVersao) throw new StudyError('O briefing mudou depois desta calibração; calibre de novo.')
  return s
}

// ── Visão para o cliente (sem guia privado) ──────────────────────────────────

export async function estadoCalibracao(topicId: number): Promise<EstadoCalibracaoV2> {
  return read((db) => {
    const { perfil } = contexto(db, topicId)
    const d = perfil.perfil.perfil
    const portao = portaoCalibracao({ nivelEspecifico: d.declarado.nivelEspecifico, conhecimentoEspecifico: d.declarado.conhecimentoEspecifico, calibracao: d.calibracao })
    const s = ultimaSessao(db, topicId)
    if (!s || terminal(s)) return { portao, calibracao: d.calibracao ?? null, sessao: null }
    const runP = ultimoRun(db, `calibracao:planejar:${s.uid}`)
    const runI = ultimoRun(db, `calibracao:interpretar:${s.uid}`)
    const obsoleta = s.perfilVersao !== perfil.version
    let fase: FaseCalibracao
    let erro: string | null = null
    if (obsoleta) fase = 'obsoleta'
    else if (s.resultado) fase = 'proposta'
    else if (!s.plano) {
      fase = runP?.status === 'running' ? 'planejando' : 'falhou'
      if (fase === 'falhou') erro = runP?.error ?? runP?.status ?? null
    } else if (runI?.status === 'running') fase = 'interpretando'
    else {
      fase = 'sondando'
      if (runI && runI.status !== 'ok') erro = runI.error ?? runI.status
    }
    return {
      portao,
      calibracao: d.calibracao ?? null,
      sessao: {
        uid: s.uid,
        fase,
        erro,
        plano: s.plano ? planoPublico(s.plano.saida) : null,
        respostas: [...s.respostas.values()],
        proposta: s.resultado ? { origem: s.resultado.origem, status: s.resultado.status, saida: planoPublico(s.resultado.saida), avisos: s.resultado.avisos } : null
      }
    }
  })
}
