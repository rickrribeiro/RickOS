import { all, exec, nowIso, one, read, StudyError, tx } from '../sql'
import type { Curriculo } from './contrato'
import { eventosEfetivos, projetar, type EventoAprendizagem } from './estado'
import { iniciarV2, type InicioV2 } from './executor'
import { abrirMaterial, artefatosSuspensos } from './fluxoPratica'
import { parsePratica } from './pratica'
import { contextoCurricular, especificacaoAula, recorteEstado, type PerfilV2 } from './recortes'
import * as repo from './repo'
import { mdParaContexto } from '../../../shared/aulaRica'
import { sanearSaidaTutor, validarSaidaRevisaoTecnica, type SaidaRevisaoTecnica, type SaidaTutor } from './validadores'
import { type Conexao } from '../../database/sql'

/**
 * F8: Technical Reviewer (revisão factual/técnica/pedagógica de uma versão EXATA de aula ou prática,
 * sob demanda; nenhuma correção automática) e Interactive Tutor (conversa por unidade e versão da
 * aula; contexto só do estudo; em exercício, só o material visível e a tentativa; solução apenas
 * depois de revelação registrada; pista pelo tutor marca a tentativa como com apoio).
 */
const MIN = 60_000

function ctx(db: Conexao, topicId: number): { perfil: PerfilV2; ativa: repo.CurriculoRow; curriculo: Curriculo; mapa: ReturnType<typeof repo.mapaDaVersao> } {
  repo.exigirTopicoV2(db, topicId)
  const st = repo.estadoTopico(db, topicId)
  if (!st.activeCurriculumId) throw new StudyError('Aprove um currículo antes.')
  const ativa = repo.versao(db, st.activeCurriculumId)
  return { perfil: repo.perfilVigente(db, topicId).perfil, ativa, curriculo: JSON.parse(ativa.content) as Curriculo, mapa: repo.mapaDaVersao(db, ativa.id) }
}

/** Aula como as chamadas de IA a leem: study-blocks descritos em texto (sem blocos = Markdown intacto). */
const mdDaAula = (a: repo.ArtifactRow): string => mdParaContexto((JSON.parse(a.content) as { conteudoMarkdown: string }).conteudoMarkdown)

// ── Technical Reviewer ───────────────────────────────────────────────────────

export async function revisarTecnicamente(topicId: number, artifactId: number, o: { forcarNova?: boolean } = {}): Promise<InicioV2> {
  const c = await read((db) => {
    const x = ctx(db, topicId)
    const a = repo.artefato(db, artifactId)
    if (a.topicId !== topicId || (a.kind !== 'aula' && a.kind !== 'pratica')) throw new StudyError('A revisão técnica vale para uma versão de aula ou de prática.')
    const aula = a.kind === 'pratica' ? one<repo.ArtifactRow>(db, "SELECT * FROM study_v2_artifacts WHERE uid = ? AND kind = 'aula'", [a.unitUid]) : null
    if (a.kind === 'pratica' && !aula) throw new StudyError('A prática precisa da aula de origem.')
    const unitUid = aula ? aula.unitUid : a.unitUid
    const { u } = repo.unidadePorUid(x.curriculo, x.mapa, unitUid)
    return { ...x, a, aula, u }
  })
  const artefatoMd = c.a.kind === 'aula' ? mdDaAula(c.a) : c.a.content
  const itens = c.a.kind === 'pratica' ? (() => {
    const p = parsePratica(c.a.content)
    return p.ok ? [...p.pratica.exercicios.map((e) => e.id), ...p.pratica.cartoes.map((k) => k.id)] : []
  })() : []
  const aulaRef = c.aula ? { uid: c.aula.uid, markdown: mdDaAula(c.aula) } : null
  const dados = {
    idioma_explicacao: c.perfil.idiomaExplicacao,
    tipo_estudo: c.perfil.tipoEstudo,
    idioma_alvo: c.perfil.idiomaAlvo,
    artefato: { versaoId: c.a.uid, tipo: c.a.kind, itens, markdown: artefatoMd },
    aula_referencia: aulaRef ? { versaoId: aulaRef.uid, markdown: aulaRef.markdown } : null,
    especificacao_unidade: especificacaoAula(c.u),
    contexto_curricular: contextoCurricular(c.curriculo, c.u.id, { numero: c.ativa.version, aprovadaEm: c.ativa.approvedAt }),
    fontes_disponiveis: c.perfil.fontes
  }
  return iniciarV2({
    operacao: 'revisaoTecnica',
    topicId,
    requestKey: `revisaoTecnica:${c.a.uid}`,
    alvo: c.a.uid,
    dados,
    contrato: 'technical-reviewer.v1',
    promptId: 'technical-reviewer.v1',
    timeoutMs: 30 * MIN,
    forcarNova: o.forcarNova,
    cache: (db, h) => one<{ uid: string }>(db, "SELECT uid FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'revisao-tecnica' AND inputHash = ? ORDER BY version DESC LIMIT 1", [c.a.uid, h])?.uid ?? null,
    alvoValido: () => true,
    materializar: (db, parsed, bruta, run) => {
      const v = validarSaidaRevisaoTecnica(parsed, { versaoId: c.a.uid, tipo: c.a.kind as 'aula' | 'pratica', artefato: artefatoMd, aulaReferencia: aulaRef, itens, temFontes: c.perfil.fontes.length > 0 })
      if (!v.ok) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const s = parsed as SaidaRevisaoTecnica
      const r = repo.registrarArtefato(db, { topicId, curriculumId: c.ativa.id, unitLocalId: c.a.unitLocalId, unitUid: c.a.uid, kind: 'revisao-tecnica', content: bruta.trim(), inputHash: run.inputHash, promptId: 'technical-reviewer.v1', runId: run.id })
      // achados → sugestões PENDENTES de correção (nada é aplicado; versão e hash do material registrados)
      for (const f of s.achados)
        exec(db, "INSERT INTO study_suggestions (topicId, nodeId, kind, fingerprint, payload, status, createdAt) VALUES (?, NULL, 'v2-correcao-tecnica', ?, ?, 'pending', ?)", [
          topicId,
          `v2-rt:${c.a.uid}:${f.id}:${run.id}`,
          JSON.stringify({ artefatoUid: c.a.uid, artefatoSha: c.a.contentSha256, tipo: c.a.kind, revisaoUid: r.artefato.uid, achado: f }),
          nowIso()
        ])
      return { resultUid: r.artefato.uid, avisos: v.avisos }
    }
  })
}

export interface RevisaoTecnicaVisivel {
  status: 'nao-revisado' | 'em-revisao' | 'aprovavel' | 'revisar' | 'bloqueado'
  revisaoUid: string | null
  justificativa: string | null
  achados: { id: string; categoria: string; severidade: string; impacto: string; correcaoProposta: string; comoVerificar: string; evidencias: { origem: string; ancora: string; tipo: string; trecho: string | null }[] }[]
  incertezas: string[]
  pontosFortes: string[]
}

/** Status e achados da revisão técnica de uma versão. Em prática, trechos do material reservado só aparecem se a solução do item já foi revelada. */
export async function revisaoTecnicaDe(artifactId: number): Promise<RevisaoTecnicaVisivel> {
  return read((db) => {
    const a = repo.artefato(db, artifactId)
    const rodando = one(db, "SELECT 1 FROM study_v2_runs WHERE requestKey = ? AND status = 'running'", [`revisaoTecnica:${a.uid}`])
    const r = one<{ uid: string; content: string }>(db, "SELECT uid, content FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'revisao-tecnica' ORDER BY version DESC LIMIT 1", [a.uid])
    if (!r) return { status: rodando ? 'em-revisao' : 'nao-revisado', revisaoUid: null, justificativa: null, achados: [], incertezas: [], pontosFortes: [] }
    const s = JSON.parse(r.content) as SaidaRevisaoTecnica
    const reveladas = new Set(eventosEfetivos(repo.eventosDoTopico(db, a.topicId)).filter((e) => e.payload.tipo === 'solucao-revelada' && e.payload.artefatoUid === a.uid).map((e) => (e.payload as { tarefaId: string }).tarefaId))
    const podeTrecho = (ancora: string): boolean => a.kind !== 'pratica' || [...reveladas].some((id) => ancora.includes(id))
    return {
      status: rodando ? 'em-revisao' : s.veredito,
      revisaoUid: r.uid,
      justificativa: s.justificativa,
      achados: s.achados.map((f) => ({ id: f.id, categoria: f.categoria, severidade: f.severidade, impacto: f.impacto, correcaoProposta: f.correcaoProposta, comoVerificar: f.comoVerificar, evidencias: f.evidencias.map((e) => ({ origem: e.origem, ancora: e.ancora, tipo: e.tipo, trecho: podeTrecho(e.ancora) ? e.trecho : null })) })),
      incertezas: s.incertezas,
      pontosFortes: s.pontosFortes.map((p) => p.descricao)
    }
  })
}

// ── Interactive Tutor ────────────────────────────────────────────────────────

export interface MensagemTutor {
  uid: string
  papel: 'estudante' | 'tutor'
  texto: string
  trecho: string | null
  modo: string
  tarefaId: string | null
  criadoEm: string
  requerRevelacao: boolean
  foraDoEscopo: boolean
  sugestoes: SaidaTutor['sugestoes']
  diagnostico: SaidaTutor['diagnostico']
}

function conversa(eventos: EventoAprendizagem[], unitUid: string, aulaUid: string): MensagemTutor[] {
  return eventosEfetivos(eventos)
    .filter((e) => e.payload.tipo === 'tutor-mensagem' && e.payload.unidadeUid === unitUid && e.payload.artefatoUid === aulaUid)
    .map((e) => {
      const p = e.payload as Extract<EventoAprendizagem['payload'], { tipo: 'tutor-mensagem' }>
      const x = (p.extra ?? {}) as Partial<SaidaTutor>
      return { uid: e.uid, papel: p.papel, texto: p.texto, trecho: p.trecho, modo: p.modo, tarefaId: p.tarefaId, criadoEm: e.criadoEm, requerRevelacao: !!x.requerRevelacao, foraDoEscopo: !!x.foraDoEscopo, sugestoes: x.sugestoes ?? [], diagnostico: x.diagnostico ?? [] }
    })
}

export async function conversaTutor(aulaArtifactId: number): Promise<{ aulaUid: string; versao: number; mensagens: MensagemTutor[]; outrasVersoes: { id: number; version: number; mensagens: number }[] }> {
  return read((db) => {
    const a = repo.artefato(db, aulaArtifactId)
    if (a.kind !== 'aula') throw new StudyError('O tutor conversa sobre uma versão de aula.')
    const ev = repo.eventosDoTopico(db, a.topicId)
    const outras = all<{ id: number; uid: string; version: number }>(db, "SELECT id, uid, version FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'aula' AND id <> ? ORDER BY version DESC", [a.unitUid, a.id]).map((o) => ({ id: o.id, version: o.version, mensagens: conversa(ev, a.unitUid, o.uid).length })).filter((o) => o.mensagens > 0)
    return { aulaUid: a.uid, versao: a.version, mensagens: conversa(ev, a.unitUid, a.uid), outrasVersoes: outras }
  })
}

/**
 * Pergunta ao tutor. Leitura livre: recebe a aula efetivamente aberta (versão exata), o trecho
 * selecionado, a especificação da unidade, o recorte do estado e o histórico desta unidade/versão.
 * Exercício (pista/feedback): recebe só o enunciado VISÍVEL e as tentativas; o gabarito vai apenas
 * se a solução já foi revelada (evento do servidor). Pedir pista registra apoio no item.
 */
export async function perguntarTutor(d: { topicId: number; aulaArtifactId: number; pergunta: string; trecho: string | null; modo: 'leitura' | 'explicacao' | 'pista' | 'feedback'; atividade: { artifactId: number; itemId: string } | null; idempotencyKey: string }): Promise<InicioV2> {
  if (!d.pergunta.trim()) throw new StudyError('Escreva a sua dúvida.')
  const c = await tx((db) => {
    const x = ctx(db, d.topicId)
    const aula = repo.artefato(db, d.aulaArtifactId)
    if (aula.kind !== 'aula' || aula.topicId !== d.topicId) throw new StudyError('Versão de aula inválida.')
    const { u } = repo.unidadePorUid(x.curriculo, x.mapa, aula.unitUid)
    const eventos = repo.eventosDoTopico(db, d.topicId)
    const hist = conversa(eventos, aula.unitUid, aula.uid)
    // registra a pergunta (histórico) antes de chamar o modelo; idempotente pela chave do cliente
    const msg = repo.registrarEvento(db, d.topicId, { idempotencyKey: `tutor-p:${d.idempotencyKey}`, origem: 'estudante', payload: { tipo: 'tutor-mensagem', unidadeUid: aula.unitUid, artefatoUid: aula.uid, papel: 'estudante', texto: d.pergunta.trim(), trecho: d.trecho?.trim() || null, runId: null, modo: d.modo, tarefaId: d.atividade?.itemId ?? null, extra: null } })
    let atividade: unknown = null
    if (d.atividade) {
      const mat = repo.artefato(db, d.atividade.artifactId)
      if (d.modo === 'pista') repo.registrarEvento(db, d.topicId, { idempotencyKey: `pista-tutor:${mat.uid}:${d.atividade.itemId}`, origem: 'estudante', payload: { tipo: 'pista', artefatoUid: mat.uid, tarefaId: d.atividade.itemId, origem: 'tutor' } })
      atividade = { artifactId: mat.id, itemId: d.atividade.itemId }
    }
    const proj = projetar(eventos, repo.criteriosVigentes(db, x.ativa.id), { artefatosSuspensos: artefatosSuspensos(db, d.topicId) })
    const crits = repo.criteriosVigentes(db, x.ativa.id).filter((k) => k.donoUid === aula.unitUid)
    return { ...x, aula, u, hist, msgUid: msg.uid, atividade, proj, crits }
  })
  let contextoAtividade: unknown = null
  if (c.atividade) {
    const { artifactId, itemId } = c.atividade as { artifactId: number; itemId: string }
    const m = await abrirMaterial(artifactId) // já aplica a política: nada reservado sem liberação
    const it = m.itens.find((i) => i.id === itemId)
    if (!it || it.bloqueada) throw new StudyError('Tarefa indisponível para o tutor.')
    contextoAtividade = {
      modo: d.modo,
      tarefa: { id: it.id, enunciadoMarkdown: it.enunciadoMarkdown, recursos: it.recursos, pistaJaVista: it.pista },
      tentativas: it.tentativas.map((t) => ({ resposta: t.answer, condicao: t.condition, feedback: t.feedback?.markdown ?? null })),
      revelacao: it.solucao ? { autorizada: true, solucaoMarkdown: it.solucao } : { autorizada: false },
      limites: 'Sem revelação registrada, não entregue a solução desta tarefa; pistas usam dados diferentes.'
    }
  }
  const omitidas = Math.max(0, c.hist.length - 12)
  const historico = { mensagens: c.hist.slice(-12).map((h) => ({ id: h.uid, papel: h.papel, texto: h.texto, trecho: h.trecho })), omitidasAnteriores: omitidas }
  const dados = {
    idioma_explicacao: c.perfil.idiomaExplicacao,
    tipo_estudo: c.perfil.tipoEstudo,
    idioma_alvo: c.perfil.idiomaAlvo,
    aula: { versaoId: c.aula.uid, markdown: mdDaAula(c.aula), omissoes: 'nenhuma' },
    trechoSelecionado: d.trecho?.trim() || null,
    especificacao_unidade: { especificacao: especificacaoAula(c.u), competencias: c.u.competencias, criterios: c.crits.map((k) => ({ referencia: k.uid, criterio: c.u.criteriosDominio[Number(k.localId.split('/c')[1]) - 1] ?? '' })) },
    estado_unidade: recorteEstado(c.curriculo, c.u.id, c.mapa, c.proj),
    historico,
    pergunta: d.pergunta.trim(),
    contexto_atividade: contextoAtividade,
    fontes_disponiveis: c.perfil.fontes
  }
  return iniciarV2({
    operacao: 'tutor',
    topicId: d.topicId,
    requestKey: `tutor:${c.msgUid}`,
    alvo: c.aula.uid,
    dados,
    contrato: 'interactive-tutor.v1',
    promptId: 'interactive-tutor.v1',
    timeoutMs: 15 * MIN,
    alvoValido: () => true,
    materializar: (db, parsed, _b, run) => {
      const v = sanearSaidaTutor(parsed, { pergunta: d.pergunta.trim(), historico: historico.mensagens.map((m) => ({ id: m.id, texto: m.texto })), competencias: c.u.competencias, criterios: c.crits.map((k) => k.uid) })
      if (!v.ok || !v.saida) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const s = v.saida
      repo.registrarEvento(db, d.topicId, { idempotencyKey: `tutor-r:${c.msgUid}:${run.id}`, origem: 'sistema', payload: { tipo: 'tutor-mensagem', unidadeUid: c.aula.unitUid, artefatoUid: c.aula.uid, papel: 'tutor', texto: s.resposta_markdown, trecho: null, runId: run.id, modo: d.modo, tarefaId: d.atividade?.itemId ?? null, extra: { requerRevelacao: s.requerRevelacao, foraDoEscopo: s.foraDoEscopo, sugestoes: s.sugestoes, diagnostico: s.diagnostico, avisos: v.avisos } } })
      // sugestões ficam pendentes (nada é aplicado); hipóteses nunca viram avaliação
      for (const [i, g] of s.sugestoes.entries())
        exec(db, "INSERT INTO study_suggestions (topicId, nodeId, kind, fingerprint, payload, status, createdAt) VALUES (?, NULL, ?, ?, ?, 'pending', ?)", [d.topicId, `v2-tutor-${g.tipo}`, `v2-tutor:${c.msgUid}:${i}`, JSON.stringify({ ...g, unidadeUid: c.aula.unitUid, aulaUid: c.aula.uid, mensagemUid: c.msgUid }), nowIso()])
      return { resultUid: c.msgUid, avisos: v.avisos }
    }
  })
}
