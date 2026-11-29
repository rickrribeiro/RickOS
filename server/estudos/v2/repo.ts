import crypto from 'crypto'
import type { Database } from 'sql.js'
import { PROMPT_ID_IMPORTACAO, type ProvenienciaAulaV2 } from '../../../shared/autoriaExterna'
import { all, exec, nowIso, one, StudyError } from '../sql'
import { tt } from '../../i18n'
import { unidadesEmOrdem, type Curriculo } from './contrato'
import { criteriosDoCurriculo, novoUid, type EntradaMapa } from './identidade'
import { validarEvento, type CriterioVigente, type EventoAprendizagem, type PayloadEvento } from './estado'
import type { PerfilV2 } from './recortes'

/**
 * Persistência do v2 (sql.js, funções SÍNCRONAS: quem chama envolve em `tx()` para que cada
 * operação seja atômica). Conteúdo de versão/artefato é imutável; status e ponteiros são
 * metadados. Unicidade garantida por constraint: um currículo ativo por tópico
 * (study_v2_topic_state.topicId UNIQUE), uma versão atual por (unidade estável, tipo)
 * (study_v2_current UNIQUE), idempotência de eventos e tentativas (idempotencyKey UNIQUE).
 */
export const sha256 = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

export interface CurriculoRow {
  id: number
  uid: string
  topicId: number
  version: number
  baseId: number | null
  status: 'proposto' | 'aprovado' | 'substituido' | 'descartado'
  origin: 'arquiteto' | 'correcao' | 'edicao' | 'importado' | 'planejamento'
  reason: string | null
  content: string
  contentSha256: string
  revisionMeta: string | null
  identityNotes: string | null
  runId: number | null
  profileId: number | null
  approvedUnreviewed: number
  createdAt: string
  approvedAt: string | null
  decidedAt: string | null
}

export interface ReviewRow {
  id: number
  uid: string
  topicId: number
  curriculumId: number
  baseSha256: string
  verdict: string
  content: string
  validation: string | null
  runId: number | null
  createdAt: string
}

export interface FindingRow {
  id: number
  topicId: number
  reviewId: number
  curriculumId: number
  findingId: string
  baseSha256: string
  category: string | null
  severity: string | null
  payload: string
  status: 'pendente' | 'aceito' | 'recusado' | 'incorporado' | 'aplicado' | 'expirado'
  studentNote: string | null
  proposalId: number | null
  decidedAt: string | null
}

export interface ArtifactRow {
  id: number
  uid: string
  topicId: number
  curriculumId: number
  unitLocalId: string
  unitUid: string
  kind: 'diagnostico' | 'aula' | 'workshop' | 'pratica' | 'revisao-tecnica'
  version: number
  content: string
  contentSha256: string
  inputHash: string
  promptId: string | null
  runId: number | null
  createdAt: string
}

export interface TopicStateRow {
  id: number
  topicId: number
  activeCurriculumId: number | null
  architectProfile: 'sol' | 'astra'
  autoReviewEdits: number
  updatedAt: string
}

// ── Tópico e perfil ──────────────────────────────────────────────────────────

export function exigirTopicoV2(db: Database, topicId: number): { id: number; name: string; engine: string | null; uid: string | null } {
  const t = one<{ id: number; name: string; engine: string | null; uid: string | null }>(db, 'SELECT id, name, engine, uid FROM study_topics WHERE id = ?', [topicId])
  if (!t) throw new StudyError('Tópico não encontrado.')
  if (t.engine !== 'v2') throw new StudyError('Este tópico usa o fluxo atual (v1); o motor v2 é escolhido na criação.')
  return t
}

/** Cria um tópico v2 numa transação só (tópico + perfil + estado). O v1 continua o padrão. */
export function criarTopicoV2(db: Database, d: { nome: string; perfil: PerfilV2; arquitetoPerfil?: 'sol' | 'astra'; cor?: string }): number {
  const nome = d.nome.trim()
  if (!nome) throw new StudyError('Dê um nome ao estudo.')
  if (!d.perfil.pedidoOriginal.trim() || !d.perfil.objetivoFormacao.trim()) throw new StudyError('Informe o pedido e o objetivo.')
  const agora = nowIso()
  const id = exec(
    db,
    `INSERT INTO study_topics (name, status, color, createdAt, kind, targetLanguage, explanationLanguage, goal, startMode, startText, uid, engine)
     VALUES (?, 'studying', ?, ?, ?, ?, ?, ?, ?, ?, lower(hex(randomblob(8))), 'v2')`,
    [nome, d.cor || '#6366f1', agora, d.perfil.tipoEstudo === 'idioma' ? 'language' : 'general', d.perfil.idiomaAlvo, d.perfil.idiomaExplicacao, d.perfil.objetivoFormacao, d.perfil.perfil.declarado.conhecimentoEspecifico.trim() ? 'text' : null, d.perfil.perfil.declarado.conhecimentoEspecifico || null]
  )
  exec(db, 'INSERT INTO study_v2_profiles (topicId, version, content, origin, createdAt) VALUES (?, 1, ?, ?, ?)', [id, JSON.stringify(d.perfil), 'criacao', agora])
  exec(db, 'INSERT INTO study_v2_topic_state (topicId, architectProfile, updatedAt) VALUES (?, ?, ?)', [id, d.arquitetoPerfil === 'astra' ? 'astra' : 'sol', agora])
  return id
}

/**
 * Edita um tópico v2: nome e metadados do tópico, perfil do Architect e, se os campos DECLARADOS mudaram,
 * uma nova versão do perfil (origem `atualizacao`) que preserva evidências e hipóteses. Nada é gerado de novo:
 * a nova versão só vale para as próximas gerações.
 */
export function atualizarTopicoV2(db: Database, topicId: number, d: { nome: string; perfil: PerfilV2; arquitetoPerfil: 'sol' | 'astra' }): { perfilMudou: boolean } {
  exigirTopicoV2(db, topicId)
  const nome = d.nome.trim()
  if (!nome) throw new StudyError('Dê um nome ao estudo.')
  if (!d.perfil.pedidoOriginal.trim() || !d.perfil.objetivoFormacao.trim()) throw new StudyError('Informe o pedido e o objetivo.')
  const agora = nowIso()
  const atual = perfilVigente(db, topicId)
  const novo: PerfilV2 = {
    ...d.perfil,
    perfil: { declarado: { ...d.perfil.perfil.declarado, ...(atual.perfil.perfil.declarado.esclarecimentos?.length ? { esclarecimentos: atual.perfil.perfil.declarado.esclarecimentos } : {}) }, evidencias: atual.perfil.perfil.evidencias ?? [], hipoteses: atual.perfil.perfil.hipoteses ?? [], ...(atual.perfil.perfil.ausencias ? { ausencias: atual.perfil.perfil.ausencias } : {}), ...(atual.perfil.perfil.calibracao ? { calibracao: atual.perfil.perfil.calibracao } : {}) },
    fontes: atual.perfil.fontes ?? []
  }
  const perfilMudou = JSON.stringify(novo) !== JSON.stringify(atual.perfil)
  if (perfilMudou) exec(db, 'INSERT INTO study_v2_profiles (topicId, version, content, origin, createdAt) VALUES (?, ?, ?, ?, ?)', [topicId, atual.version + 1, JSON.stringify(novo), 'atualizacao', agora])
  const decl = novo.perfil.declarado.conhecimentoEspecifico.trim()
  exec(db, 'UPDATE study_topics SET name = ?, kind = ?, targetLanguage = ?, explanationLanguage = ?, goal = ?, startMode = ?, startText = ? WHERE id = ?', [nome, novo.tipoEstudo === 'idioma' ? 'language' : 'general', novo.idiomaAlvo, novo.idiomaExplicacao, novo.objetivoFormacao, decl ? 'text' : null, decl || null, topicId])
  exec(db, 'UPDATE study_v2_topic_state SET architectProfile = ?, updatedAt = ? WHERE topicId = ?', [d.arquitetoPerfil === 'astra' ? 'astra' : 'sol', agora, topicId])
  return { perfilMudou }
}

export function estadoTopico(db: Database, topicId: number): TopicStateRow {
  const s = one<TopicStateRow>(db, 'SELECT * FROM study_v2_topic_state WHERE topicId = ?', [topicId])
  if (!s) throw new StudyError('Estado do tópico v2 ausente.')
  return s
}

export function perfilVigente(db: Database, topicId: number): { id: number; version: number; perfil: PerfilV2 } {
  const r = one<{ id: number; version: number; content: string }>(db, 'SELECT id, version, content FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC LIMIT 1', [topicId])
  if (!r) throw new StudyError('Perfil do estudante ausente.')
  return { id: r.id, version: r.version, perfil: JSON.parse(r.content) as PerfilV2 }
}

// ── Versões do currículo e identidade ────────────────────────────────────────

export function versao(db: Database, id: number): CurriculoRow {
  const r = one<CurriculoRow>(db, 'SELECT * FROM study_v2_curricula WHERE id = ?', [id])
  if (!r) throw new StudyError('Versão do currículo não encontrada.')
  return r
}

export function versoes(db: Database, topicId: number): CurriculoRow[] {
  return all<CurriculoRow>(db, 'SELECT * FROM study_v2_curricula WHERE topicId = ? ORDER BY version DESC', [topicId])
}

export function mapaDaVersao(db: Database, curriculumId: number): EntradaMapa[] {
  return all<{ kind: EntradaMapa['tipo']; localId: string; entityUid: string; relation: EntradaMapa['relacao']; fingerprint: string; derivedFrom: string | null }>(
    db,
    `SELECT m.kind, m.localId, m.entityUid, m.relation, m.fingerprint, e.derivedFrom FROM study_v2_curriculum_map m LEFT JOIN study_v2_entities e ON e.uid = m.entityUid WHERE m.curriculumId = ? ORDER BY m.id`,
    [curriculumId]
  ).map((r) => ({ tipo: r.kind, localId: r.localId, uid: r.entityUid, relacao: r.relation, fingerprint: r.fingerprint, derivadoDe: r.derivedFrom ? (JSON.parse(r.derivedFrom) as string[]) : [] }))
}

/** Registra uma versão NOVA (status proposto) com o mapa de identidade já confirmado. */
export function registrarVersao(
  db: Database,
  d: { topicId: number; origin: CurriculoRow['origin']; baseId: number | null; content: string; mapa: EntradaMapa[]; revisionMeta?: unknown; identityNotes?: unknown; runId?: number | null; profileId: number | null; reason?: string | null }
): CurriculoRow {
  const n = (one<{ n: number }>(db, 'SELECT COALESCE(MAX(version), 0) AS n FROM study_v2_curricula WHERE topicId = ?', [d.topicId])?.n ?? 0) + 1
  const agora = nowIso()
  const id = exec(
    db,
    `INSERT INTO study_v2_curricula (uid, topicId, version, baseId, status, origin, reason, content, contentSha256, revisionMeta, identityNotes, runId, profileId, createdAt)
     VALUES (?, ?, ?, ?, 'proposto', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [novoUid('cv'), d.topicId, n, d.baseId, d.origin, d.reason ?? null, d.content, sha256(d.content), d.revisionMeta == null ? null : JSON.stringify(d.revisionMeta), d.identityNotes == null ? null : JSON.stringify(d.identityNotes), d.runId ?? null, d.profileId, agora]
  )
  for (const e of d.mapa) {
    if (!one(db, 'SELECT 1 FROM study_v2_entities WHERE uid = ?', [e.uid])) exec(db, 'INSERT INTO study_v2_entities (uid, topicId, kind, derivedFrom, createdAt) VALUES (?, ?, ?, ?, ?)', [e.uid, d.topicId, e.tipo, e.derivadoDe.length ? JSON.stringify(e.derivadoDe) : null, agora])
    exec(db, 'INSERT INTO study_v2_curriculum_map (topicId, curriculumId, kind, localId, entityUid, relation, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?)', [d.topicId, id, e.tipo, e.localId, e.uid, e.relacao, e.fingerprint])
  }
  return versao(db, id)
}

export function descartarVersao(db: Database, id: number): void {
  const v = versao(db, id)
  if (v.status !== 'proposto') throw new StudyError('Só uma proposta pode ser descartada.')
  exec(db, "UPDATE study_v2_curricula SET status = 'descartado', decidedAt = ? WHERE id = ?", [nowIso(), id])
  exec(db, "UPDATE study_v2_findings SET status = 'expirado', decidedAt = COALESCE(decidedAt, ?) WHERE curriculumId = ? AND status IN ('pendente', 'aceito')", [nowIso(), id])
}

// ── Revisões e achados ───────────────────────────────────────────────────────

export function registrarRevisao(db: Database, d: { topicId: number; curriculumId: number; verdict: string; content: string; validation: unknown; runId: number | null; achados: { id: string; categoria: string; severidade: string }[] }): ReviewRow {
  const v = versao(db, d.curriculumId)
  // revisão nova da mesma versão: achados ainda pendentes da revisão anterior expiram
  exec(db, "UPDATE study_v2_findings SET status = 'expirado', decidedAt = ? WHERE curriculumId = ? AND status = 'pendente'", [nowIso(), d.curriculumId])
  const id = exec(db, 'INSERT INTO study_v2_reviews (uid, topicId, curriculumId, baseSha256, verdict, content, validation, runId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [novoUid('rv'), d.topicId, d.curriculumId, v.contentSha256, d.verdict, d.content, JSON.stringify(d.validation ?? null), d.runId, nowIso()])
  const parsed = JSON.parse(d.content) as { achados: { id: string }[] }
  for (const a of d.achados) {
    const payload = parsed.achados.find((x) => x.id === a.id) ?? a
    exec(db, 'INSERT INTO study_v2_findings (topicId, reviewId, curriculumId, findingId, baseSha256, category, severity, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [d.topicId, id, d.curriculumId, a.id, v.contentSha256, a.categoria, a.severidade, JSON.stringify(payload)])
  }
  return one<ReviewRow>(db, 'SELECT * FROM study_v2_reviews WHERE id = ?', [id])!
}

export function revisoes(db: Database, curriculumId: number): ReviewRow[] {
  return all<ReviewRow>(db, 'SELECT * FROM study_v2_reviews WHERE curriculumId = ? ORDER BY id DESC', [curriculumId])
}

export function achados(db: Database, curriculumId: number): FindingRow[] {
  return all<FindingRow>(db, 'SELECT * FROM study_v2_findings WHERE curriculumId = ? ORDER BY id', [curriculumId])
}

/** Aceitar/recusar um achado. Só vale para a proposta CORRENTE (base com o mesmo hash, ainda proposta). */
export function decidirAchado(db: Database, findingId: number, decisao: 'aceito' | 'recusado' | 'pendente', nota: string | null): FindingRow {
  const f = one<FindingRow>(db, 'SELECT * FROM study_v2_findings WHERE id = ?', [findingId])
  if (!f) throw new StudyError('Achado não encontrado.')
  const v = versao(db, f.curriculumId)
  if (v.status !== 'proposto' || v.contentSha256 !== f.baseSha256 || !['pendente', 'aceito', 'recusado'].includes(f.status)) {
    if (f.status === 'pendente' || f.status === 'aceito') exec(db, "UPDATE study_v2_findings SET status = 'expirado', decidedAt = ? WHERE id = ?", [nowIso(), findingId])
    throw new StudyError('Este achado é de uma versão que não é mais a proposta corrente (expirado).')
  }
  exec(db, 'UPDATE study_v2_findings SET status = ?, studentNote = ?, decidedAt = ? WHERE id = ?', [decisao, nota?.trim() || null, decisao === 'pendente' ? null : nowIso(), findingId])
  return one<FindingRow>(db, 'SELECT * FROM study_v2_findings WHERE id = ?', [findingId])!
}

// ── Aprovação e projeção na árvore ───────────────────────────────────────────

/**
 * Aprova uma proposta em transação, comparando o currículo ativo esperado (concorrência): se
 * outra versão foi aprovada no meio, recusa. A versão anterior vira `substituido` (continua
 * acessível); achados incorporados nesta proposta viram `aplicado`; pendências de outras
 * propostas expiram. Projeta as unidades na árvore sem apagar nota, cartão nem histórico.
 */
export function aprovarVersao(db: Database, topicId: number, curriculumId: number, ativoEsperado: number | null, opts: { semRevisao?: boolean; confirmacao?: { uid: string; versao: number } } = {}): CurriculoRow {
  const v = versao(db, curriculumId)
  if (v.topicId !== topicId) throw new StudyError('Versão de outro tópico.')
  // confirmação explícita presa à versão exata exibida: id, uid e número da versão precisam coincidir
  if (opts.confirmacao && (opts.confirmacao.uid !== v.uid || opts.confirmacao.versao !== v.version)) throw new StudyError(tt('estudos.v2.aprovacaoDivergente', { versao: String(opts.confirmacao.versao) }))
  if (v.status !== 'proposto') throw new StudyError('Só uma proposta pode ser aprovada.')
  const st = estadoTopico(db, topicId)
  if ((st.activeCurriculumId ?? null) !== (ativoEsperado ?? null)) throw new StudyError('Outra versão foi aprovada enquanto você revisava. Recarregue e compare de novo.')
  if (v.baseId != null && st.activeCurriculumId != null && v.baseId !== st.activeCurriculumId) {
    // proposta derivada de uma versão que não é a ativa (ex.: correção de outra proposta) é permitida só se a base for a proposta de origem
    const base = versao(db, v.baseId)
    if (base.status === 'aprovado' && base.id !== st.activeCurriculumId) throw new StudyError('A base desta proposta não é a versão ativa.')
  }
  const revisada = one(db, 'SELECT 1 FROM study_v2_reviews WHERE curriculumId = ? AND baseSha256 = ?', [curriculumId, v.contentSha256])
  if (!revisada && !opts.semRevisao) throw new StudyError('Esta versão ainda não foi revisada. Aprove explicitamente como não revisada, se quiser seguir.')
  const agora = nowIso()
  if (st.activeCurriculumId) exec(db, "UPDATE study_v2_curricula SET status = 'substituido', decidedAt = ? WHERE id = ?", [agora, st.activeCurriculumId])
  exec(db, "UPDATE study_v2_curricula SET status = 'aprovado', approvedAt = ?, decidedAt = ?, approvedUnreviewed = ? WHERE id = ?", [agora, agora, revisada ? 0 : 1, curriculumId])
  exec(db, 'UPDATE study_v2_topic_state SET activeCurriculumId = ?, updatedAt = ? WHERE topicId = ?', [curriculumId, agora, topicId])
  exec(db, "UPDATE study_v2_findings SET status = 'aplicado', decidedAt = ? WHERE proposalId = ? AND status = 'incorporado'", [agora, curriculumId])
  exec(db, "UPDATE study_v2_findings SET status = 'expirado', decidedAt = ? WHERE topicId = ? AND curriculumId <> ? AND status IN ('pendente', 'aceito')", [agora, topicId, curriculumId])
  exec(db, "UPDATE study_v2_curricula SET status = 'descartado', decidedAt = ? WHERE topicId = ? AND status = 'proposto' AND id <> ?", [agora, topicId, curriculumId])
  projetarArvore(db, topicId, curriculumId)
  return versao(db, curriculumId)
}

const resumoUnidade = (u: Curriculo['fases'][number]['unidades'][number]): string =>
  [`**${u.tipo === 'aula' ? 'Aula' : u.tipo === 'workshop' ? 'Workshop' : 'Diagnóstico'}** · ${u.prioridade}`, '', `_${u.perguntaCentral}_`, '', ...u.objetivos.map((o) => `- ${o}`)].join('\n')

/**
 * Árvore = projeção da versão aprovada. Fases viram nós-pai (identidade pelo título), unidades viram
 * filhos (identidade pelo uid estável). Unidade que saiu do currículo: nó ARQUIVADO (nota e cartões
 * ficam). Status pessoal (todo/doing/done), notas e nós manuais não são tocados.
 */
export function projetarArvore(db: Database, topicId: number, curriculumId: number): void {
  const v = versao(db, curriculumId)
  const c = JSON.parse(v.content) as Curriculo
  const mapa = mapaDaVersao(db, curriculumId)
  const uidDe = new Map(mapa.filter((e) => e.tipo === 'unidade').map((e) => [e.localId, e.uid]))
  const agora = nowIso()
  const vivos = new Set<string>()
  let ordemFase = 1000
  for (const f of c.fases) {
    const chaveFase = `fase:${crypto.createHash('sha256').update(f.titulo.trim().toLowerCase()).digest('hex').slice(0, 12)}`
    vivos.add(chaveFase)
    let fase = one<{ id: number }>(db, 'SELECT id FROM study_nodes WHERE topicId = ? AND v2EntityUid = ?', [topicId, chaveFase])
    if (fase) exec(db, 'UPDATE study_nodes SET title = ?, description = ?, orderIndex = ?, parentId = NULL, v2CurriculumId = ?, v2Archived = 0 WHERE id = ?', [`${f.titulo}`, f.resultado, ordemFase, curriculumId, fase.id])
    else fase = { id: exec(db, "INSERT INTO study_nodes (topicId, parentId, title, description, status, orderIndex, createdAt, origin, v2EntityUid, v2CurriculumId) VALUES (?, NULL, ?, ?, 'todo', ?, ?, 'v2', ?, ?)", [topicId, f.titulo, f.resultado, ordemFase, agora, chaveFase, curriculumId]) }
    ordemFase += 10
    f.unidades.forEach((u, i) => {
      const uid = uidDe.get(u.id)
      if (!uid) throw new StudyError(`Unidade ${u.id} sem identidade estável.`)
      vivos.add(uid)
      const titulo = `${u.id} · ${u.titulo}`
      const no = one<{ id: number }>(db, 'SELECT id FROM study_nodes WHERE topicId = ? AND v2EntityUid = ?', [topicId, uid])
      if (no) exec(db, 'UPDATE study_nodes SET title = ?, description = ?, orderIndex = ?, parentId = ?, v2CurriculumId = ?, v2Archived = 0 WHERE id = ?', [titulo, resumoUnidade(u), i, fase!.id, curriculumId, no.id])
      else exec(db, "INSERT INTO study_nodes (topicId, parentId, title, description, status, orderIndex, createdAt, origin, v2EntityUid, v2CurriculumId) VALUES (?, ?, ?, ?, 'todo', ?, ?, 'v2', ?, ?)", [topicId, fase!.id, titulo, resumoUnidade(u), i, agora, uid, curriculumId])
    })
  }
  for (const n of all<{ id: number; v2EntityUid: string }>(db, 'SELECT id, v2EntityUid FROM study_nodes WHERE topicId = ? AND v2EntityUid IS NOT NULL', [topicId]))
    if (!vivos.has(n.v2EntityUid)) exec(db, 'UPDATE study_nodes SET v2Archived = 1 WHERE id = ?', [n.id])
}

// ── Artefatos (diagnóstico, aula, workshop, prática) ─────────────────────────

/** Grava uma versão nova do artefato. A primeira geração vira a atual; regenerações esperam seleção explícita. */
export function registrarArtefato(db: Database, d: { topicId: number; curriculumId: number; unitLocalId: string; unitUid: string; kind: ArtifactRow['kind']; content: string; inputHash: string; promptId: string; runId: number | null }): { artefato: ArtifactRow; virouAtual: boolean } {
  const n = (one<{ n: number }>(db, 'SELECT COALESCE(MAX(version), 0) AS n FROM study_v2_artifacts WHERE unitUid = ? AND kind = ?', [d.unitUid, d.kind])?.n ?? 0) + 1
  const id = exec(db, 'INSERT INTO study_v2_artifacts (uid, topicId, curriculumId, unitLocalId, unitUid, kind, version, content, contentSha256, inputHash, promptId, runId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    novoUid('ar'),
    d.topicId,
    d.curriculumId,
    d.unitLocalId,
    d.unitUid,
    d.kind,
    n,
    d.content,
    sha256(d.content),
    d.inputHash,
    d.promptId,
    d.runId,
    nowIso()
  ])
  const atual = one(db, 'SELECT 1 FROM study_v2_current WHERE unitUid = ? AND kind = ?', [d.unitUid, d.kind])
  if (!atual) exec(db, 'INSERT INTO study_v2_current (topicId, unitUid, kind, artifactId, updatedAt) VALUES (?, ?, ?, ?, ?)', [d.topicId, d.unitUid, d.kind, id, nowIso()])
  return { artefato: one<ArtifactRow>(db, 'SELECT * FROM study_v2_artifacts WHERE id = ?', [id])!, virouAtual: !atual }
}

export function artefato(db: Database, id: number): ArtifactRow {
  const a = one<ArtifactRow>(db, 'SELECT * FROM study_v2_artifacts WHERE id = ?', [id])
  if (!a) throw new StudyError('Material não encontrado.')
  return a
}

export function artefatoAtual(db: Database, unitUid: string, kind: ArtifactRow['kind']): ArtifactRow | null {
  return one<ArtifactRow>(db, 'SELECT a.* FROM study_v2_current c JOIN study_v2_artifacts a ON a.id = c.artifactId WHERE c.unitUid = ? AND c.kind = ?', [unitUid, kind])
}

export function versoesDoArtefato(db: Database, unitUid: string, kind: ArtifactRow['kind']): ArtifactRow[] {
  return all<ArtifactRow>(db, 'SELECT * FROM study_v2_artifacts WHERE unitUid = ? AND kind = ? ORDER BY version DESC', [unitUid, kind])
}

/** Escolha explícita do estudante: qual versão é a atual. */
export function selecionarArtefato(db: Database, artifactId: number): void {
  const a = artefato(db, artifactId)
  exec(db, 'INSERT INTO study_v2_current (topicId, unitUid, kind, artifactId, updatedAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(unitUid, kind) DO UPDATE SET artifactId = excluded.artifactId, updatedAt = excluded.updatedAt', [a.topicId, a.unitUid, a.kind, a.id, nowIso()])
}

// ── Tentativas e eventos ─────────────────────────────────────────────────────

export function registrarTentativa(db: Database, d: { topicId: number; artifactId: number; taskId: string; idempotencyKey: string; answer: string; condition: string; modality: string; execution: string }): { uid: string; nova: boolean } {
  const ja = one<{ uid: string }>(db, 'SELECT uid FROM study_v2_attempts WHERE idempotencyKey = ?', [d.idempotencyKey])
  if (ja) return { uid: ja.uid, nova: false }
  if (!d.answer.trim()) throw new StudyError('Escreva a sua resposta (ou registre que não conseguiu).')
  const uid = novoUid('tt')
  exec(db, 'INSERT INTO study_v2_attempts (uid, topicId, artifactId, taskId, idempotencyKey, answer, condition, modality, execution, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [uid, d.topicId, d.artifactId, d.taskId, d.idempotencyKey, d.answer, d.condition, d.modality, d.execution, nowIso()])
  return { uid, nova: true }
}

export function tentativas(db: Database, artifactId: number): { uid: string; taskId: string; answer: string; condition: string; modality: string; execution: string; createdAt: string }[] {
  return all(db, 'SELECT uid, taskId, answer, condition, modality, execution, createdAt FROM study_v2_attempts WHERE artifactId = ? ORDER BY id', [artifactId])
}

/** Grava um evento (append-only, idempotente pela chave). Payload inválido é recusado. */
export function registrarEvento(db: Database, topicId: number, e: { idempotencyKey: string; origem: EventoAprendizagem['origem']; supersedesUid?: string | null; payload: PayloadEvento }): { uid: string; nova: boolean } {
  const erros = validarEvento({ idempotencyKey: e.idempotencyKey, origem: e.origem, supersedesUid: e.supersedesUid ?? null, payload: e.payload })
  if (erros.length) throw new StudyError(`Evento inválido: ${erros.join('; ')}`)
  const ja = one<{ uid: string }>(db, 'SELECT uid FROM study_v2_events WHERE idempotencyKey = ?', [e.idempotencyKey])
  if (ja) return { uid: ja.uid, nova: false }
  const uid = novoUid('ev')
  exec(db, 'INSERT INTO study_v2_events (uid, topicId, idempotencyKey, type, origin, supersedesUid, payload, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [uid, topicId, e.idempotencyKey, e.payload.tipo, e.origem, e.supersedesUid ?? null, JSON.stringify(e.payload), nowIso()])
  return { uid, nova: true }
}

export function eventosDoTopico(db: Database, topicId: number): EventoAprendizagem[] {
  return all<{ uid: string; idempotencyKey: string; origin: EventoAprendizagem['origem']; supersedesUid: string | null; payload: string; createdAt: string }>(db, 'SELECT uid, idempotencyKey, origin, supersedesUid, payload, createdAt FROM study_v2_events WHERE topicId = ? ORDER BY id', [topicId]).map((r) => ({
    uid: r.uid,
    idempotencyKey: r.idempotencyKey,
    origem: r.origin,
    supersedesUid: r.supersedesUid,
    criadoEm: r.createdAt,
    payload: JSON.parse(r.payload) as PayloadEvento
  }))
}

/** Critérios da versão com identidade estável e dono (para a projeção). */
export function criteriosVigentes(db: Database, curriculumId: number): CriterioVigente[] {
  const v = versao(db, curriculumId)
  const c = JSON.parse(v.content) as Curriculo
  const mapa = mapaDaVersao(db, curriculumId)
  const uidDe = (tipo: string, local: string): string | null => mapa.find((e) => e.tipo === tipo && e.localId === local)?.uid ?? null
  return criteriosDoCurriculo(c).map((cr) => ({
    uid: uidDe('criterio', cr.localId)!,
    fingerprint: cr.fingerprint,
    localId: cr.localId,
    donoTipo: cr.donoTipo,
    donoUid: cr.donoTipo === 'final' ? null : uidDe(cr.donoTipo === 'unidade' ? 'unidade' : 'competencia', cr.dono)
  }))
}

export function unidadePorUid(c: Curriculo, mapa: EntradaMapa[], unitUid: string): { u: Curriculo['fases'][number]['unidades'][number]; localId: string } {
  const local = mapa.find((e) => e.tipo === 'unidade' && e.uid === unitUid)?.localId
  const u = local ? unidadesEmOrdem(c).find((x) => x.u.id === local)?.u : undefined
  if (!u || !local) throw new StudyError('Unidade não está na versão ativa do currículo.')
  return { u, localId: local }
}

// ── Proveniência da aula (gerada × importada) ────────────────────────────────

/** Proveniência de uma versão de aula: gerada (promptId do artefato) ou importada (evento). */
export function provenienciaDe(db: Database, a: ArtifactRow): ProvenienciaAulaV2 {
  if (a.promptId !== PROMPT_ID_IMPORTACAO) return { origem: 'gerada', promptId: a.promptId, origemDeclarada: null, briefing: null, sha256: a.contentSha256 }
  const ev = one<{ payload: string }>(db, "SELECT payload FROM study_v2_events WHERE topicId = ? AND type = 'aula-importada' AND idempotencyKey = ?", [a.topicId, `aula-importada:${a.uid}`])
  const p = ev ? (JSON.parse(ev.payload) as { origemDeclarada: string | null; briefing: { promptId: string; sha256: string } | null }) : null
  return { origem: 'importada', promptId: a.promptId, origemDeclarada: p?.origemDeclarada ?? null, briefing: p?.briefing ?? null, sha256: a.contentSha256 }
}
