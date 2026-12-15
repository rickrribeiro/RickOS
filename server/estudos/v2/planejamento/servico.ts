import crypto from 'crypto'
import { planejamentoHabilitado } from '../../../database/schemaPlanejamento'
import { tt } from '../../../i18n'
import { contratoExterno } from '../../../../shared/prompts/estudos/v2/base'
import { all, exec, nowIso, one, read, StudyError, tx } from '../../sql'
import { validarEstrutura, type Revisao, type SchemaJson } from '../contrato'
import { cancelarV2, iniciarV2, type InicioV2, type RunV2 } from '../executor'
import { capacidadeParaRevisao, origemPlanejamento, perfilEVersaoAtiva, projecaoDoTopico, revisar } from '../fluxo'
import { identidadePrimeiraVersao } from '../identidade'
import { dadosArquiteto, estadoResumido } from '../recortes'
import * as repo from '../repo'
import { associarAchados } from './achados'
import type { AchadoAssociado } from './tipos'
import { comporCurriculo, VERSAO_COMPOSICAO, type Manifesto } from './compor'
import { aplicarEmenda } from './emenda'
import { validarExpansao } from './expansao'
import { analisarImpacto } from './impacto'
import { contratoDaFase, ehUltimaFase, mapaCompacto, marcosDoMapa, shaCanonico, shaContrato, validarMapa } from './mapa'
import { bloqueiaComposicao, classificarPropostas } from './propostas'
import type { DecisaoProposta, EmendaFase, EstadoPlanoV2, ExpansaoFase, MapaPlanner, Problema, PropostaClassificada, StatusEtapaPlano } from './tipos'
import { type Conexao } from '../../../database/sql'

/**
 * Planejamento detalhado por fases no PRODUTO (Estudo guiado), atrás de `RICKOS_PLANEJAMENTO_HIERARQUICO=1`.
 *
 * As chamadas de IA (Curriculum Planner V1, Phase Designer V1) passam pelo executor do v2 (`iniciarV2`):
 * requestKey por etapa, cache por inputHash, dedupe, cerca (execução mais nova ou alvo inválido →
 * `descartada`, nunca sobrescreve), cancelamento que descarta resposta tardia e recuperação no boot
 * (`running` → erro). O resultado só vira PARTE (imutável) dentro da transação de materialização.
 * Composição e publicação são determinísticas, sem IA. O currículo composto entra como PROPOSTA comum
 * (origin `planejamento`): Reviewer V1.1 e aprovação final pelo estudante seguem o fluxo existente.
 * Nada aqui toca Memória Pessoal.
 */
const MIN = 60_000
export const PROMPT_PLANNER = 'curriculum-planner.v1'
export const PROMPT_DESIGNER = 'phase-designer.v1'
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
const uid = (p: string): string => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`

/**
 * Teto do currículo (caracteres do JSON) para a revisão INTEGRAL pelo Reviewer V1.1. Acima disso o plano não
 * publica nem revisa por conta própria: a limitação é documentada antes de qualquer alternativa (revisão
 * por partes, outro motor). Ajustável por RICKOS_REVISOR_MAX_CARACTERES.
 */
export const limiteRevisor = (): number => Number(process.env.RICKOS_REVISOR_MAX_CARACTERES) || 1_200_000

export function exigirHabilitado(): void {
  if (!planejamentoHabilitado()) throw new StudyError(tt('estudos.plano.indisponivel'))
}

interface PlanoRow {
  id: number
  uid: string
  topicId: number
  strategy: string
  status: 'ativo' | 'publicado' | 'cancelado' | 'arquivado'
  plannerPromptId: string
  designerPromptId: string
  profileId: number | null
  inputSha256: string
  mapApprovedSha256: string | null
  mapApprovedAt: string | null
  canceledAt: string | null
  curriculumId: number | null
  createdAt: string
  updatedAt: string
}

interface ParteRow {
  id: number
  uid: string
  planId: number
  kind: 'mapa' | 'fase' | 'composicao'
  phaseId: string
  seq: number
  status: 'vigente' | 'invalida' | 'substituida' | 'invalidada'
  origin: 'ia' | 'cache' | 'edicao' | 'composicao'
  promptId: string | null
  inputHash: string | null
  contractSha256: string | null
  content: string
  contentSha256: string
  problems: string
  runId: number | null
  reusesUid: string | null
  basedOnUid: string | null
  createdAt: string
}

const plano = (db: Conexao, planUid: string): PlanoRow => {
  const p = one<PlanoRow>(db, 'SELECT * FROM study_v2_plans WHERE uid = ?', [planUid])
  if (!p) throw new StudyError(tt('estudos.plano.inexistente'))
  return p
}
const planoAtivo = (db: Conexao, topicId: number): PlanoRow | null => one<PlanoRow>(db, "SELECT * FROM study_v2_plans WHERE topicId = ? AND status = 'ativo'", [topicId])

/** Parte corrente de (plano, tipo, fase): a mais nova ainda vigente ou inválida (as outras estão arquivadas). */
const parteAtual = (db: Conexao, planId: number, kind: ParteRow['kind'], phaseId = ''): ParteRow | null =>
  one<ParteRow>(db, "SELECT * FROM study_v2_plan_parts WHERE planId = ? AND kind = ? AND phaseId = ? AND status IN ('vigente', 'invalida') ORDER BY seq DESC LIMIT 1", [planId, kind, phaseId])

/** Grava uma parte nova (imutável) e arquiva a anterior corrente do mesmo (tipo, fase). */
function gravarParte(db: Conexao, d: Omit<ParteRow, 'id' | 'uid' | 'seq' | 'createdAt' | 'contentSha256' | 'problems'> & { problemas: Problema[] }): ParteRow {
  const anteriores = all<ParteRow>(db, "SELECT * FROM study_v2_plan_parts WHERE planId = ? AND kind = ? AND phaseId = ? AND status IN ('vigente', 'invalida')", [d.planId, d.kind, d.phaseId])
  for (const a of anteriores) exec(db, "UPDATE study_v2_plan_parts SET status = 'substituida' WHERE id = ?", [a.id])
  const seq = (one<{ n: number }>(db, 'SELECT COALESCE(MAX(seq), 0) AS n FROM study_v2_plan_parts WHERE planId = ? AND kind = ? AND phaseId = ?', [d.planId, d.kind, d.phaseId])?.n ?? 0) + 1
  const u = uid('pp')
  exec(
    db,
    `INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, promptId, inputHash, contractSha256, content, contentSha256, problems, runId, reusesUid, basedOnUid, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [u, d.planId, d.kind, d.phaseId, seq, d.status, d.origin, d.promptId, d.inputHash, d.contractSha256, d.content, sha(d.content), JSON.stringify(d.problemas), d.runId, d.reusesUid, d.basedOnUid, nowIso()]
  )
  exec(db, 'UPDATE study_v2_plans SET updatedAt = ? WHERE id = ?', [nowIso(), d.planId])
  return one<ParteRow>(db, 'SELECT * FROM study_v2_plan_parts WHERE uid = ?', [u])!
}

const invalidarComposicao = (db: Conexao, planId: number): void => void exec(db, "UPDATE study_v2_plan_parts SET status = 'invalidada' WHERE planId = ? AND kind = 'composicao' AND status = 'vigente'", [planId])

const schema = (id: 'curriculum-planner.v1' | 'phase-designer.v1'): SchemaJson => contratoExterno(id) as SchemaJson
const problemas = (estrutura: string[], semantica: () => Problema[]): Problema[] => (estrutura.length ? estrutura.map((m): Problema => ({ nivel: 'erro', regra: 'schema', onde: '', mensagem: m })) : semantica())
const temErro = (ps: Problema[]): boolean => ps.some((p) => p.nivel === 'erro')

function mapaDoPlano(db: Conexao, p: PlanoRow): { parte: ParteRow; mapa: MapaPlanner } | null {
  const parte = parteAtual(db, p.id, 'mapa')
  return parte && parte.status === 'vigente' ? { parte, mapa: JSON.parse(parte.content) as MapaPlanner } : null
}

function mapaAprovado(db: Conexao, p: PlanoRow): { parte: ParteRow; mapa: MapaPlanner } {
  const m = mapaDoPlano(db, p)
  if (!m) throw new StudyError(tt('estudos.plano.mapaInvalido'))
  if (p.mapApprovedSha256 !== m.parte.contentSha256) throw new StudyError(tt('estudos.plano.mapaNaoAprovado'))
  return m
}

function dadosBase(db: Conexao, topicId: number): { dados: Record<string, unknown>; profileId: number } {
  const x = perfilEVersaoAtiva(db, topicId)
  return { profileId: x.perfil.id, dados: dadosArquiteto(x.perfil.perfil, estadoResumido(x.curriculo, x.mapa, projecaoDoTopico(db, topicId))) }
}

// ── plano ──────────────────────────────────────────────────────────────────────

export async function criarPlano(topicId: number): Promise<string> {
  exigirHabilitado()
  return tx((db) => {
    repo.exigirTopicoV2(db, topicId)
    const ativo = planoAtivo(db, topicId)
    if (ativo) return ativo.uid
    const { dados, profileId } = dadosBase(db, topicId)
    const u = uid('pl')
    exec(db, 'INSERT INTO study_v2_plans (uid, topicId, plannerPromptId, designerPromptId, profileId, inputSha256, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [u, topicId, PROMPT_PLANNER, PROMPT_DESIGNER, profileId, shaCanonico(dados), nowIso(), nowIso()])
    return u
  })
}

/** Arquiva o plano ativo (histórico preservado); o tópico pode começar outro. */
export async function arquivarPlano(planUid: string): Promise<void> {
  exigirHabilitado()
  await cancelar(planUid)
  await tx((db) => exec(db, "UPDATE study_v2_plans SET status = 'arquivado', updatedAt = ? WHERE uid = ? AND status = 'ativo'", [nowIso(), planUid]))
}

// ── 1–2: mapa ──────────────────────────────────────────────────────────────────

export async function gerarMapa(planUid: string, o: { forcarNova?: boolean } = {}): Promise<InicioV2> {
  exigirHabilitado()
  const ctx = await read((db) => {
    const p = plano(db, planUid)
    return { p, ...dadosBase(db, p.topicId) }
  })
  if (ctx.p.status !== 'ativo') throw new StudyError(tt('estudos.plano.inexistente'))
  await tx((db) => exec(db, 'UPDATE study_v2_plans SET canceledAt = NULL WHERE id = ?', [ctx.p.id]))
  const r = await iniciarV2({
    operacao: 'planejador',
    topicId: ctx.p.topicId,
    requestKey: `plano:${planUid}:mapa`,
    alvo: planUid,
    dados: ctx.dados,
    contrato: 'curriculum-planner.v1',
    promptId: PROMPT_PLANNER,
    timeoutMs: 45 * MIN,
    forcarNova: o.forcarNova,
    cache: (db, h) => one<{ uid: string }>(db, "SELECT pp.uid FROM study_v2_plan_parts pp JOIN study_v2_plans p ON p.id = pp.planId WHERE p.topicId = ? AND pp.kind = 'mapa' AND pp.origin = 'ia' AND pp.inputHash = ? ORDER BY pp.id DESC LIMIT 1", [ctx.p.topicId, h])?.uid ?? null,
    alvoValido: (db) => {
      const p = plano(db, planUid)
      return p.status === 'ativo' && !p.canceledAt
    },
    materializar: (db, parsed, _b, run) => {
      const ps = problemas(validarEstrutura(parsed, schema('curriculum-planner.v1')), () => validarMapa(parsed as MapaPlanner))
      const parte = gravarParte(db, { planId: ctx.p.id, kind: 'mapa', phaseId: '', status: temErro(ps) ? 'invalida' : 'vigente', origin: 'ia', promptId: PROMPT_PLANNER, inputHash: run.inputHash, contractSha256: null, content: JSON.stringify(parsed, null, 2), problemas: ps, runId: run.id, reusesUid: null, basedOnUid: null })
      return { resultUid: parte.uid, avisos: ps.filter((x) => x.nivel === 'aviso').map((x) => x.mensagem) }
    }
  })
  if (r.tipo === 'cache') await reaproveitar(ctx.p.id, r.resultUid)
  return r
}

/** Cache de outro plano do mesmo tópico: nova parte com o MESMO conteúdo (origin cache), sem chamada. */
async function reaproveitar(planId: number, parteUid: string): Promise<void> {
  await tx((db) => {
    const src = one<ParteRow>(db, 'SELECT * FROM study_v2_plan_parts WHERE uid = ?', [parteUid])
    if (!src) return
    const atual = parteAtual(db, planId, src.kind, src.phaseId)
    if (atual?.contentSha256 === src.contentSha256 && atual.status === 'vigente') return
    gravarParte(db, { planId, kind: src.kind, phaseId: src.phaseId, status: src.status === 'invalida' ? 'invalida' : 'vigente', origin: 'cache', promptId: src.promptId, inputHash: src.inputHash, contractSha256: src.contractSha256, content: src.content, problemas: JSON.parse(src.problems) as Problema[], runId: null, reusesUid: src.uid, basedOnUid: null })
    if (src.kind === 'fase') invalidarComposicao(db, planId)
  })
}

/** 3: revisão humana do mapa — nova versão (parte), validada; a aprovação anterior deixa de valer. */
export async function editarMapa(planUid: string, conteudo: string, baseSha: string): Promise<{ uid: string; status: string; problemas: Problema[] }> {
  exigirHabilitado()
  let parsed: unknown
  try {
    parsed = JSON.parse(conteudo)
  } catch {
    throw new StudyError(tt('estudos.plano.edicaoInvalida', { erros: 'JSON inválido' }))
  }
  return tx((db) => {
    const p = plano(db, planUid)
    const atual = parteAtual(db, p.id, 'mapa')
    if (!atual || atual.contentSha256 !== baseSha) throw new StudyError(tt('estudos.plano.mapaMudou'))
    const ps = problemas(validarEstrutura(parsed, schema('curriculum-planner.v1')), () => validarMapa(parsed as MapaPlanner))
    const parte = gravarParte(db, { planId: p.id, kind: 'mapa', phaseId: '', status: temErro(ps) ? 'invalida' : 'vigente', origin: 'edicao', promptId: null, inputHash: null, contractSha256: null, content: JSON.stringify(parsed, null, 2), problemas: ps, runId: null, reusesUid: null, basedOnUid: atual.uid })
    return { uid: parte.uid, status: parte.status, problemas: ps }
  })
}

/** 3: aprovação explícita do mapa exibido; invalida (arquiva) só as fases cujo contrato mudou. */
export async function aprovarMapa(planUid: string, shaExibido: string): Promise<{ invalidadas: string[]; vigentes: string[] }> {
  exigirHabilitado()
  return tx((db) => {
    const p = plano(db, planUid)
    const m = mapaDoPlano(db, p)
    if (!m) throw new StudyError(tt('estudos.plano.mapaInvalido'))
    if (m.parte.contentSha256 !== shaExibido) throw new StudyError(tt('estudos.plano.mapaMudou'))
    const invalidadas: string[] = []
    const vigentes: string[] = []
    for (const f of all<ParteRow>(db, "SELECT * FROM study_v2_plan_parts WHERE planId = ? AND kind = 'fase' AND status = 'vigente'", [p.id])) {
      const existe = m.mapa.fases.some((x) => x.id === f.phaseId)
      if (existe && f.contractSha256 === shaContrato(contratoDaFase(m.mapa, f.phaseId))) vigentes.push(f.phaseId)
      else {
        exec(db, "UPDATE study_v2_plan_parts SET status = 'invalidada' WHERE id = ?", [f.id])
        invalidadas.push(f.phaseId)
      }
    }
    if (p.mapApprovedSha256 !== shaExibido) invalidarComposicao(db, p.id)
    exec(db, 'UPDATE study_v2_plans SET mapApprovedSha256 = ?, mapApprovedAt = ?, updatedAt = ? WHERE id = ?', [shaExibido, nowIso(), nowIso(), p.id])
    return { invalidadas, vigentes }
  })
}

// ── propostas de revisão do mapa (classificadas; decisão humana) ────────────────

/** Propostas da parte corrente de uma fase, classificadas e com a decisão registrada (se houver). */
function propostasDaParte(db: Conexao, p: PlanoRow, mapa: MapaPlanner, a: ParteRow): PropostaClassificada[] {
  const exp = JSON.parse(a.content) as ExpansaoFase
  if (!exp.propostasDeRevisaoDoMapa?.length) return []
  const contrato = contratoDaFase(mapa, a.phaseId)
  const v = validarExpansao(exp, contrato, mapa.inventario, marcosDoMapa(mapa), ehUltimaFase(mapa, a.phaseId))
  const decisoes = new Map(all<{ proposalKey: string; decision: DecisaoProposta; note: string | null; createdAt: string }>(db, 'SELECT proposalKey, decision, note, createdAt FROM study_v2_plan_decisions WHERE planId = ? AND partId = ?', [p.id, a.id]).map((d) => [d.proposalKey, d]))
  return classificarPropostas(exp, v, contrato, mapa.inventario, { id: a.id, uid: a.uid, sha: a.contentSha256 }).map((x) => {
    const d = decisoes.get(x.chave)
    return { ...x, decisao: d ? { decisao: d.decision, nota: d.note, em: d.createdAt } : null }
  })
}

/**
 * Decisão humana sobre uma proposta (null desfaz). Não muda o mapa: resolver de fato é editar o mapa
 * (nova versão) e aprová-lo — só as fases cujo contrato mudou são invalidadas. Depois de decidir, a
 * sequência automática é retomada se nada mais bloquear.
 */
export async function decidirProposta(planUid: string, parteUid: string, chave: string, decisao: DecisaoProposta | null, nota: string | null): Promise<{ publicado: boolean; motivo: string | null }> {
  exigirHabilitado()
  await tx((db) => {
    const p = plano(db, planUid)
    const a = one<ParteRow>(db, "SELECT * FROM study_v2_plan_parts WHERE uid = ? AND planId = ? AND kind = 'fase'", [parteUid, p.id])
    if (!a || (a.status !== 'vigente' && a.status !== 'invalida')) throw new StudyError(tt('estudos.plano.propostaInexistente'))
    const m = mapaDoPlano(db, p)
    if (!m || !propostasDaParte(db, p, m.mapa, a).some((x) => x.chave === chave)) throw new StudyError(tt('estudos.plano.propostaInexistente'))
    exec(db, 'DELETE FROM study_v2_plan_decisions WHERE planId = ? AND proposalKey = ?', [p.id, chave])
    if (decisao) exec(db, 'INSERT INTO study_v2_plan_decisions (planId, partId, proposalKey, decision, note, mapSha256, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [p.id, a.id, chave, decisao, nota, m.parte.contentSha256, nowIso()])
    exec(db, 'UPDATE study_v2_plans SET updatedAt = ? WHERE id = ?', [nowIso(), p.id])
  })
  return finalizarSeSaudavel(planUid)
}

// ── 4–5: fases ─────────────────────────────────────────────────────────────────

function vigentesDoPlano(db: Conexao, p: PlanoRow): Record<string, { expansao: ExpansaoFase; contratoSha: string; parte: ParteRow } | undefined> {
  const r: Record<string, { expansao: ExpansaoFase; contratoSha: string; parte: ParteRow }> = {}
  for (const f of all<ParteRow>(db, "SELECT * FROM study_v2_plan_parts WHERE planId = ? AND kind = 'fase' AND status = 'vigente'", [p.id])) r[f.phaseId] = { expansao: JSON.parse(f.content) as ExpansaoFase, contratoSha: f.contractSha256 ?? '', parte: f }
  return r
}

/** Fases a expandir: sem expansão vigente, contrato mudado ou última geração inválida. */
function pendentes(db: Conexao, p: PlanoRow, mapa: MapaPlanner): string[] {
  return mapa.fases
    .filter((f) => {
      const a = parteAtual(db, p.id, 'fase', f.id)
      return !a || a.status === 'invalida' || a.contractSha256 !== shaContrato(contratoDaFase(mapa, f.id))
    })
    .map((f) => f.id)
}

/**
 * Expande fases em sequência (uma execução por vez, encadeada no término da anterior). Sem `fases`:
 * todas as pendentes. `forcar`: nova geração mesmo com expansão vigente (regeneração seletiva). Fases
 * concluídas não são chamadas de novo (retomada); cancelar interrompe a sequência.
 */
export async function expandir(planUid: string, o: { fases?: string[]; forcar?: boolean } = {}): Promise<{ fila: string[]; iniciada: string | null }> {
  exigirHabilitado()
  const ctx = await tx((db) => {
    const p = plano(db, planUid)
    if (p.status !== 'ativo') throw new StudyError(tt('estudos.plano.inexistente'))
    const { mapa } = mapaAprovado(db, p)
    for (const f of o.fases ?? []) if (!mapa.fases.some((x) => x.id === f)) throw new StudyError(tt('estudos.plano.faseInexistente', { fase: f }))
    exec(db, 'UPDATE study_v2_plans SET canceledAt = NULL WHERE id = ?', [p.id])
    return { fila: o.fases ?? pendentes(db, p, mapa) }
  })
  return { fila: ctx.fila, iniciada: await proxima(planUid, ctx.fila, !!o.forcar) }
}

async function proxima(planUid: string, fila: string[], forcar: boolean): Promise<string | null> {
  for (let i = 0; i < fila.length; i++) {
    const faseId = fila[i]
    const resto = fila.slice(i + 1)
    const ctx = await read((db) => {
      const p = plano(db, planUid)
      if (p.status !== 'ativo' || p.canceledAt) return null
      const m = mapaAprovado(db, p)
      const atual = parteAtual(db, p.id, 'fase', faseId)
      const contrato = contratoDaFase(m.mapa, faseId)
      const contratoSha = shaContrato(contrato)
      if (!forcar && atual?.status === 'vigente' && atual.contractSha256 === contratoSha) return { pular: true as const }
      return { pular: false as const, p, m, contrato, contratoSha, ...dadosBase(db, p.topicId) }
    })
    if (!ctx) return null
    if (ctx.pular) continue
    const { p, m, contrato, contratoSha } = ctx
    const r = await iniciarV2({
      operacao: 'fase',
      topicId: p.topicId,
      requestKey: `plano:${planUid}:fase:${faseId}`,
      alvo: `${planUid}@${m.parte.contentSha256}`,
      dados: { ...ctx.dados, mapa_global: mapaCompacto(m.mapa), contrato_fase: contrato },
      contrato: 'phase-designer.v1',
      promptId: PROMPT_DESIGNER,
      timeoutMs: 45 * MIN,
      forcarNova: forcar,
      cache: (db, h) => one<{ uid: string }>(db, "SELECT pp.uid FROM study_v2_plan_parts pp JOIN study_v2_plans p ON p.id = pp.planId WHERE p.topicId = ? AND pp.kind = 'fase' AND pp.phaseId = ? AND pp.origin = 'ia' AND pp.status != 'invalida' AND pp.inputHash = ? ORDER BY pp.id DESC LIMIT 1", [p.topicId, faseId, h])?.uid ?? null,
      // cerca: o mapa aprovado no início continua o aprovado e o plano não foi cancelado
      alvoValido: (db) => {
        const q = plano(db, planUid)
        return q.status === 'ativo' && !q.canceledAt && q.mapApprovedSha256 === m.parte.contentSha256
      },
      materializar: (db, parsed, _b, run) => {
        const ps = problemas(validarEstrutura(parsed, schema('phase-designer.v1')), () => validarExpansao(parsed as ExpansaoFase, contrato, m.mapa.inventario, marcosDoMapa(m.mapa), ehUltimaFase(m.mapa, faseId)).problemas)
        const conteudo = JSON.stringify(parsed, null, 2)
        const anterior = parteAtual(db, p.id, 'fase', faseId)
        const parte = gravarParte(db, { planId: p.id, kind: 'fase', phaseId: faseId, status: temErro(ps) ? 'invalida' : 'vigente', origin: 'ia', promptId: PROMPT_DESIGNER, inputHash: run.inputHash, contractSha256: contratoSha, content: conteudo, problemas: ps, runId: run.id, reusesUid: null, basedOnUid: anterior?.uid ?? null })
        if (anterior?.contentSha256 !== parte.contentSha256) invalidarComposicao(db, p.id)
        return { resultUid: parte.uid, avisos: ps.filter((x) => x.nivel === 'aviso').map((x) => x.mensagem) }
      },
      depois: async () => void (await proxima(planUid, resto, forcar))
    })
    if (r.tipo === 'cache') {
      await reaproveitar(p.id, r.resultUid)
      continue
    }
    return faseId
  }
  await finalizarSeSaudavel(planUid)
  return null
}

/**
 * Emenda versionada de uma fase (sem IA; ver emenda.ts). Exige o mapa aprovado e a versão EXATA da expansão-base
 * vigente; grava uma parte NOVA (origem `edicao`, `basedOnUid` = base) e arquiva a base, que segue imutável.
 * Reexecutar a mesma emenda sobre a parte que ela produziu não aplica de novo (devolve a parte existente);
 * sobre uma fase que mudou desde a aprovação, recusa. As decisões já registradas sobre as propostas da base
 * passam para a parte nova (as propostas não mudam). Não publica nem revisa por conta própria: a composição
 * fica invalidada e a sequência continua pelo fluxo normal (expandir/compor), depois de todas as emendas.
 */
export async function emendarFase(planUid: string, emenda: EmendaFase): Promise<{ uid: string; aplicada: boolean; problemas: Problema[] }> {
  exigirHabilitado()
  return tx((db) => {
    const p = plano(db, planUid)
    if (p.status !== 'ativo') throw new StudyError(tt('estudos.plano.inexistente'))
    const m = mapaAprovado(db, p)
    const faseId = emenda?.faseId
    if (!m.mapa.fases.some((f) => f.id === faseId)) throw new StudyError(tt('estudos.plano.faseInexistente', { fase: String(faseId) }))
    const atual = parteAtual(db, p.id, 'fase', faseId)
    if (!atual || atual.status !== 'vigente' || atual.contractSha256 !== shaContrato(contratoDaFase(m.mapa, faseId))) throw new StudyError(tt('estudos.plano.faseSemExpansao', { fase: faseId }))
    const exp = JSON.parse(atual.content) as ExpansaoFase
    const mesmaBase = (x: EmendaFase): boolean => x.id === emenda.id && x.base.parteUid === emenda.base.parteUid && x.base.conteudoSha === emenda.base.conteudoSha
    // já aplicada (nesta parte ou numa anterior da mesma cadeia): reexecução não aplica de novo
    if ((exp.emendas ?? []).some(mesmaBase)) return { uid: atual.uid, aplicada: false, problemas: [] }
    if (atual.uid !== emenda.base.parteUid || atual.contentSha256 !== emenda.base.conteudoSha) throw new StudyError(tt('estudos.plano.emendaBaseMudou', { fase: faseId, base: `${emenda.base.parteUid}@${emenda.base.conteudoSha.slice(0, 12)}`, atual: `${atual.uid}@${atual.contentSha256.slice(0, 12)}` }))
    const vig = vigentesDoPlano(db, p)
    const faltam = (emenda.vinculos ?? []).filter((v) => !vig[v.requer.fase]?.expansao.unidades.some((u) => u.id === v.requer.unidade)).map((v) => `${v.requer.fase}/${v.requer.unidade} não existe`)
    const r = aplicarEmenda(m.mapa, exp, emenda)
    const erros = [...faltam, ...r.problemas.filter((x) => x.nivel === 'erro').map((x) => `${x.onde}: ${x.mensagem}`)]
    if (!r.expansao || erros.length) throw new StudyError(tt('estudos.plano.emendaInvalida', { erros: erros.join('; ') }))
    const ps = validarExpansao(r.expansao, contratoDaFase(m.mapa, faseId), m.mapa.inventario, marcosDoMapa(m.mapa), ehUltimaFase(m.mapa, faseId)).problemas
    const parte = gravarParte(db, { planId: p.id, kind: 'fase', phaseId: faseId, status: 'vigente', origin: 'edicao', promptId: atual.promptId, inputHash: null, contractSha256: atual.contractSha256, content: JSON.stringify(r.expansao, null, 2), problemas: ps, runId: null, reusesUid: null, basedOnUid: atual.uid })
    for (const d of all<{ proposalKey: string; decision: string; note: string | null; mapSha256: string | null }>(db, 'SELECT proposalKey, decision, note, mapSha256 FROM study_v2_plan_decisions WHERE planId = ? AND partId = ?', [p.id, atual.id])) {
      const indice = d.proposalKey.split(':')[1]
      exec(db, 'INSERT OR REPLACE INTO study_v2_plan_decisions (planId, partId, proposalKey, decision, note, mapSha256, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [p.id, parte.id, `${parte.contentSha256.slice(0, 16)}:${indice}`, d.decision, d.note, d.mapSha256, nowIso()])
    }
    invalidarComposicao(db, p.id)
    return { uid: parte.uid, aplicada: true, problemas: ps }
  })
}

/**
 * Fim da sequência de fases sem intervenção: se TODAS as fases estão vigentes, válidas e sem propostas de
 * revisão do mapa, compõe (determinístico) e publica como proposta — o que dispara o Reviewer V1.1; a aprovação
 * final continua do estudante. Para (e deixa visível no painel) se houver fase pendente, inválida (lacunas
 * essenciais, dependências quebradas, falha de validação), proposta de revisão do mapa que exija decisão
 * humana, ou composição inválida.
 */
/** Por que a sequência automática não pode compor e publicar agora (null: pode). Mesma regra no painel. */
function motivoBloqueio(db: Conexao, planUid: string): string | null {
  const p = plano(db, planUid)
  if (p.status !== 'ativo' || p.canceledAt) return 'plano cancelado ou inativo'
  const m = mapaDoPlano(db, p)
  if (!m || p.mapApprovedSha256 !== m.parte.contentSha256) return 'mapa não aprovado'
  for (const f of m.mapa.fases) {
    const a = parteAtual(db, p.id, 'fase', f.id)
    const contrato = contratoDaFase(m.mapa, f.id)
    if (!a || a.status !== 'vigente' || a.contractSha256 !== shaContrato(contrato)) return `fase ${f.id} sem expansão válida`
    // revalida cobertura e dependências da fase AGORA (não só na materialização): vale depois de qualquer decisão
    const erros = validarExpansao(JSON.parse(a.content) as ExpansaoFase, contrato, m.mapa.inventario, marcosDoMapa(m.mapa), ehUltimaFase(m.mapa, f.id)).problemas.filter((x) => x.nivel === 'erro')
    if (erros.length) return `fase ${f.id} não passa na revalidação: ${erros.slice(0, 3).map((x) => x.mensagem).join('; ')}`
    const b = propostasDaParte(db, p, m.mapa, a).filter(bloqueiaComposicao)
    if (b.length) return `fase ${f.id}: ${b.length} proposta(s) de revisão do mapa bloqueante(s) aguardando decisão (${b.map((x) => x.motivo).join('; ')})`
  }
  if (one(db, "SELECT 1 FROM study_v2_runs WHERE requestKey LIKE ? AND status = 'running'", [`plano:${planUid}:%`])) return 'execução em andamento'
  return null
}

/**
 * Fim da sequência de fases sem intervenção: se TODAS as fases estão vigentes e válidas e nenhuma proposta
 * BLOQUEANTE aguarda decisão, compõe (determinístico) e publica como proposta — o que dispara o Reviewer
 * V1.1; a aprovação final continua do estudante. Propostas não bloqueantes (melhoria, complementar) não
 * param a sequência: seguem visíveis até a decisão humana. Para (e deixa visível no painel) se houver fase
 * pendente ou inválida (lacunas essenciais, dependências quebradas, falha de validação), proposta
 * bloqueante sem decisão, composição inválida ou entrada do Reviewer grande demais para revisão integral.
 */
export async function finalizarSeSaudavel(planUid: string): Promise<{ publicado: boolean; motivo: string | null }> {
  const bloqueio = await read((db) => motivoBloqueio(db, planUid))
  if (bloqueio) return { publicado: false, motivo: bloqueio }
  const c = await compor(planUid)
  if (c.status !== 'vigente') return { publicado: false, motivo: 'composição inválida' }
  try {
    await publicar(planUid, c.sha)
  } catch (e) {
    return { publicado: false, motivo: e instanceof Error ? e.message : String(e) }
  }
  return { publicado: true, motivo: null }
}

/** Cancela as execuções do plano em andamento; respostas tardias são descartadas pelo executor. */
export async function cancelar(planUid: string): Promise<number> {
  exigirHabilitado()
  const runs = await tx((db) => {
    const p = plano(db, planUid)
    exec(db, 'UPDATE study_v2_plans SET canceledAt = ?, updatedAt = ? WHERE id = ?', [nowIso(), nowIso(), p.id])
    return all<{ id: number }>(db, "SELECT id FROM study_v2_runs WHERE requestKey LIKE ? AND status = 'running'", [`plano:${planUid}:%`])
  })
  for (const r of runs) await cancelarV2(r.id)
  return runs.length
}

// ── 6: composição (determinística) e publicação como proposta ──────────────────

export async function compor(planUid: string): Promise<{ uid: string; status: string; sha: string; problemas: Problema[] }> {
  exigirHabilitado()
  return tx((db) => {
    const p = plano(db, planUid)
    const m = mapaAprovado(db, p)
    const vig = vigentesDoPlano(db, p)
    const expansoes: Record<string, ExpansaoFase> = {}
    for (const f of m.mapa.fases) {
      const v = vig[f.id]
      if (!v || v.contratoSha !== shaContrato(contratoDaFase(m.mapa, f.id))) throw new StudyError(tt('estudos.plano.faseSemExpansao', { fase: f.id }))
      expansoes[f.id] = v.expansao
    }
    const entrada = shaCanonico({ versao: VERSAO_COMPOSICAO, mapa: m.parte.contentSha256, fases: Object.fromEntries(m.mapa.fases.map((f) => [f.id, vig[f.id]!.parte.contentSha256])) })
    const atual = parteAtual(db, p.id, 'composicao')
    if (atual && atual.inputHash === entrada) return { uid: atual.uid, status: atual.status, sha: atual.contentSha256, problemas: JSON.parse(atual.problems) as Problema[] }
    const c = comporCurriculo(m.mapa, expansoes)
    const parte = gravarParte(db, { planId: p.id, kind: 'composicao', phaseId: '', status: c.ok ? 'vigente' : 'invalida', origin: 'composicao', promptId: null, inputHash: entrada, contractSha256: null, content: JSON.stringify({ curriculo: c.curriculo, manifesto: c.manifesto }, null, 2), problemas: c.problemas, runId: null, reusesUid: null, basedOnUid: atual?.uid ?? null })
    return { uid: parte.uid, status: parte.status, sha: parte.contentSha256, problemas: c.problemas }
  })
}

/**
 * Publica a composição vigente exibida como PROPOSTA (origin `planejamento`), com o manifesto em
 * revisionMeta. Não aprova nada: a revisão (Reviewer V1.1) e a aprovação final seguem o fluxo atual.
 */
export async function publicar(planUid: string, composicaoSha: string): Promise<{ curriculumId: number }> {
  exigirHabilitado()
  // capacidade EFETIVA do motor do Reviewer para o currículo integral (com instruções e reserva de resposta)
  const pre = await read((db) => {
    const p = plano(db, planUid)
    const comp = parteAtual(db, p.id, 'composicao')
    return comp && comp.status === 'vigente' && comp.contentSha256 === composicaoSha ? { topicId: p.topicId, conteudo: JSON.stringify((JSON.parse(comp.content) as { curriculo: unknown }).curriculo, null, 2) } : null
  })
  if (pre) {
    const cap = await capacidadeParaRevisao(pre.topicId, pre.conteudo)
    if (!cap.cabe) throw new StudyError(tt('estudos.plano.revisorSemCapacidade', { motivo: cap.motivo ?? '' }))
  }
  const id = await tx((db) => {
    const p = plano(db, planUid)
    const comp = parteAtual(db, p.id, 'composicao')
    if (!comp || comp.status !== 'vigente') throw new StudyError(tt('estudos.plano.composicaoInvalida'))
    if (comp.contentSha256 !== composicaoSha) throw new StudyError(tt('estudos.plano.composicaoMudou'))
    const m = mapaAprovado(db, p)
    const { curriculo, manifesto } = JSON.parse(comp.content) as { curriculo: Parameters<typeof identidadePrimeiraVersao>[0]; manifesto: Manifesto }
    // o Reviewer recebe o currículo INTEIRO (nunca truncado); grande demais para revisão integral → não publica
    const tamanho = JSON.stringify(curriculo, null, 2).length
    if (tamanho > limiteRevisor()) throw new StudyError(tt('estudos.plano.revisorGrandeDemais', { tamanho: String(tamanho), limite: String(limiteRevisor()) }))
    const ja = p.curriculumId ? one<{ id: number; revisionMeta: string | null }>(db, 'SELECT id, revisionMeta FROM study_v2_curricula WHERE id = ?', [p.curriculumId]) : null
    if (ja && (JSON.parse(ja.revisionMeta ?? '{}') as { planejamento?: { composicaoUid?: string } }).planejamento?.composicaoUid === comp.uid) return ja.id
    const nova = repo.registrarVersao(db, {
      topicId: p.topicId,
      origin: 'planejamento',
      baseId: null,
      content: JSON.stringify(curriculo, null, 2),
      mapa: identidadePrimeiraVersao(curriculo),
      profileId: p.profileId,
      reason: 'planejamento detalhado por fases',
      revisionMeta: { planejamento: { planUid, composicaoUid: comp.uid, composicaoSha: comp.contentSha256, mapaUid: m.parte.uid, mapaSha: m.parte.contentSha256, plannerPromptId: p.plannerPromptId, designerPromptId: p.designerPromptId, manifesto } }
    })
    exec(db, 'UPDATE study_v2_plans SET curriculumId = ?, updatedAt = ? WHERE id = ?', [nova.id, nowIso(), p.id])
    return nova.id
  })
  try {
    await revisar(id)
  } catch {
    /* a revisão pode ser pedida de novo na tela do currículo */
  }
  return { curriculumId: id }
}

// ── vínculo com o plano (correção, achados) ────────────────────────────────────

// ── estado para a interface ────────────────────────────────────────────────────

export async function estado(topicId: number): Promise<EstadoPlanoV2> {
  const vazio: EstadoPlanoV2 = { habilitado: planejamentoHabilitado(), plano: null, mapa: null, fases: [], composicao: null, proposta: null, achados: [], propostas: { total: 0, bloqueantes: 0, pendentes: 0 }, bloqueio: null, etapas: [], progresso: { concluidas: 0, total: 0 }, emAndamento: [] }
  if (!planejamentoHabilitado()) return vazio
  return read((db) => {
    const p = planoAtivo(db, topicId) ?? one<PlanoRow>(db, 'SELECT * FROM study_v2_plans WHERE topicId = ? ORDER BY id DESC LIMIT 1', [topicId])
    if (!p) return vazio
    const runs = all<RunV2>(db, 'SELECT * FROM study_v2_runs WHERE requestKey LIKE ? ORDER BY id', [`plano:${p.uid}:%`])
    const ultimaRun = new Map<string, RunV2>()
    for (const r of runs) ultimaRun.set(r.requestKey, r)
    const emAndamento = runs.filter((r) => r.status === 'running').map((r) => ({ runId: r.id, etapa: r.requestKey.split(':').slice(2).join(':'), desde: r.startedAt }))
    const statusRun = (chave: string): { etapa: StatusEtapaPlano | null; erro: string | null } => {
      const r = ultimaRun.get(`plano:${p.uid}:${chave}`)
      if (!r) return { etapa: null, erro: null }
      if (r.status === 'running') return { etapa: 'em-andamento', erro: null }
      if (r.status === 'canceled') return { etapa: 'cancelada', erro: null }
      if (r.status === 'error' || r.status === 'timeout' || r.status === 'invalid') return { etapa: 'falhou', erro: r.error }
      return { etapa: null, erro: null }
    }

    const mp = parteAtual(db, p.id, 'mapa')
    const versoesMapa = all<ParteRow>(db, "SELECT * FROM study_v2_plan_parts WHERE planId = ? AND kind = 'mapa' ORDER BY seq", [p.id])
    const mapa = mp && mp.status === 'vigente' ? (JSON.parse(mp.content) as MapaPlanner) : null
    const aprovado = !!mp && mp.status === 'vigente' && p.mapApprovedSha256 === mp.contentSha256
    const vig = vigentesDoPlano(db, p)
    const compRow = parteAtual(db, p.id, 'composicao')
    const manifestoComp = compRow?.status === 'vigente' ? (JSON.parse(compRow.content) as { manifesto: Manifesto }).manifesto : null
    const impacto = mapa ? analisarImpacto(mapa, Object.fromEntries(Object.entries(vig).map(([k, v]) => [k, v && { expansao: v.expansao, contratoSha: v.contratoSha }])), manifestoComp) : null

    const fases: EstadoPlanoV2['fases'] = (mapa?.fases ?? []).map((f) => {
      const a = parteAtual(db, p.id, 'fase', f.id)
      const contratoSha = shaContrato(contratoDaFase(mapa!, f.id))
      const sr = statusRun(`fase:${f.id}`)
      const exp = a ? (JSON.parse(a.content) as ExpansaoFase) : null
      const cobertura = a && exp ? (() => {
        try {
          return validarExpansao(exp, contratoDaFase(mapa!, f.id), mapa!.inventario, marcosDoMapa(mapa!), ehUltimaFase(mapa!, f.id)).cobertura
        } catch {
          return null
        }
      })() : null
      const im = impacto?.fases.find((x) => x.faseId === f.id)
      const etapa: StatusEtapaPlano = !aprovado ? 'bloqueada' : sr.etapa === 'em-andamento' ? 'em-andamento' : a?.status === 'vigente' && a.contractSha256 === contratoSha ? 'concluida' : a?.status === 'invalida' ? 'invalida' : sr.etapa ?? (a ? 'invalidada' : 'pendente')
      return {
        faseId: f.id,
        titulo: f.titulo,
        etapa,
        situacao: im?.situacao ?? null,
        motivos: im?.motivos ?? [],
        erro: sr.erro,
        parte: a && exp ? { uid: a.uid, seq: a.seq, status: a.status, origem: a.origin, sha: a.contentSha256, problemas: JSON.parse(a.problems) as Problema[], unidades: (exp.unidades ?? []).map((u) => ({ id: u.id, titulo: u.titulo, tipo: u.tipo, prioridade: u.prioridade })), cobertura, propostas: propostasDaParte(db, p, mapa!, a), pendencias: exp.pendencias ?? [], naoCobertos: exp.naoCobertos ?? [] } : null,
        versoes: one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_plan_parts WHERE planId = ? AND kind = 'fase' AND phaseId = ?", [p.id, f.id])?.n ?? 0
      }
    })

    const todas = fases.flatMap((f) => f.parte?.propostas ?? [])
    const propostas = { total: todas.length, bloqueantes: todas.filter(bloqueiaComposicao).length, pendentes: todas.filter((x) => !x.decisao).length }
    const prop = p.curriculumId ? one<{ id: number; status: string; version: number }>(db, 'SELECT id, status, version FROM study_v2_curricula WHERE id = ?', [p.curriculumId]) : null
    const revisada = prop ? !!one(db, 'SELECT 1 FROM study_v2_reviews WHERE curriculumId = ?', [prop.id]) : false
    let achados: AchadoAssociado[] = []
    if (prop) {
      const rv = one<{ content: string }>(db, 'SELECT content FROM study_v2_reviews WHERE curriculumId = ? ORDER BY id DESC LIMIT 1', [prop.id])
      const meta = origemPlanejamento(db, prop.id)
      if (rv && meta) achados = associarAchados(JSON.parse(rv.content) as Revisao, meta.manifesto)
    }
    const srMapa = statusRun('mapa')
    const etapas: EstadoPlanoV2['etapas'] = [
      { etapa: 'mapa', status: srMapa.etapa === 'em-andamento' ? 'em-andamento' : mp ? 'concluida' : srMapa.etapa ?? 'pendente' },
      { etapa: 'validacao-mapa', status: !mp ? 'pendente' : mp.status === 'vigente' ? 'concluida' : 'invalida' },
      { etapa: 'aprovacao-mapa', status: aprovado ? 'concluida' : mp?.status === 'vigente' ? 'pendente' : 'bloqueada' },
      ...fases.map((f) => ({ etapa: `fase:${f.faseId}`, status: f.etapa })),
      { etapa: 'composicao', status: compRow ? (compRow.status === 'vigente' ? 'concluida' : 'invalida') : 'pendente' },
      { etapa: 'revisao', status: revisada ? 'concluida' : prop ? 'pendente' : 'bloqueada' },
      { etapa: 'aprovacao-final', status: prop?.status === 'aprovado' ? 'concluida' : 'pendente' }
    ]
    return {
      habilitado: true,
      plano: { uid: p.uid, status: p.status, criadoEm: p.createdAt, cancelado: !!p.canceledAt, curriculumId: p.curriculumId, plannerPromptId: p.plannerPromptId, designerPromptId: p.designerPromptId },
      mapa: mp ? { uid: mp.uid, seq: mp.seq, status: mp.status, origem: mp.origin, sha: mp.contentSha256, conteudo: (JSON.parse(mp.content) as MapaPlanner) ?? null, problemas: JSON.parse(mp.problems) as Problema[], aprovado, aprovadoEm: aprovado ? p.mapApprovedAt : null, versoes: versoesMapa.map((v) => ({ uid: v.uid, seq: v.seq, status: v.status, origem: v.origin, criadoEm: v.createdAt })) } : null,
      fases,
      composicao: compRow ? { uid: compRow.uid, status: compRow.status, sha: compRow.contentSha256, problemas: JSON.parse(compRow.problems) as Problema[], unidades: compRow.status === 'vigente' ? ((JSON.parse(compRow.content) as { curriculo: { fases: { unidades: unknown[] }[] } }).curriculo?.fases ?? []).reduce((n, f) => n + f.unidades.length, 0) : 0, situacao: impacto?.composicao ?? 'inexistente' } : null,
      proposta: prop ? { curriculumId: prop.id, status: prop.status, versao: prop.version, revisada, aprovada: prop.status === 'aprovado' } : null,
      achados,
      propostas,
      bloqueio: aprovado && !prop && p.status === 'ativo' ? motivoBloqueio(db, p.uid) : null,
      etapas,
      progresso: { concluidas: etapas.filter((e) => e.status === 'concluida').length, total: etapas.length },
      emAndamento
    }
  })
}

