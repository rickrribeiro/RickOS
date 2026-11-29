import type { Database } from 'sql.js'
import { inicioPorEnsino } from '../../../shared/calibracaoInicial'
import { all, exec, nowIso, one, read, StudyError, tx } from '../sql'
import { unidadesEmOrdem, type Curriculo, type Revisao } from './contrato'
import { diffCurriculos, identidadeDerivada, identidadePrimeiraVersao, type EntradaMapa } from './identidade'
import { projetar, type Projecao } from './estado'
import { dadosArquiteto, dadosAula, dadosCorrecao, dadosExecucaoUnidade, dadosRevisor, estadoResumido, unidadesDeRetomada, type AchadoAceito, type PerfilV2 } from './recortes'
import * as repo from './repo'
import { iniciarV2, montarSemExecutar, VERSOES_PROMPT_V2, versaoRevisorPara, type InicioV2, type VersaoArquiteto, type VersaoAula, type VersaoRevisor } from './executor'
import { artefatosSuspensos } from './fluxoPratica'
import { parteVisivel, validarSaidaArquiteto, validarSaidaAula, validarSaidaCorrecao, validarSaidaExecucao, validarSaidaRevisor, type SaidaCorrecao, type SaidaExecucao } from './validadores'
import type { Manifesto } from './planejamento/compor'
import { tt } from '../../i18n'
import { verificarCapacidade, type VerificacaoCapacidade } from '../../ia/capacidade'
import { PROMPT_ID_IMPORTACAO, type ProvenienciaAulaV2 } from '../../../shared/autoriaExterna'

/**
 * Serviços do fluxo v2 (piloto opt-in): currículo → revisão automática → achados → correção por
 * PROPOSTA de nova versão → diff → aprovação explícita; diagnóstico e aula sob demanda, versionados,
 * com cache; tentativas e eventos. Nada aqui altera notas, cartões ou o currículo sem uma ação
 * explícita do estudante, e nenhuma chamada recebe Memória Pessoal.
 */
const MIN = 60_000

export function perfilEVersaoAtiva(db: Database, topicId: number): { perfil: { id: number; perfil: PerfilV2 }; ativa: repo.CurriculoRow | null; mapa: EntradaMapa[]; curriculo: Curriculo | null } {
  repo.exigirTopicoV2(db, topicId)
  const perfil = repo.perfilVigente(db, topicId)
  const st = repo.estadoTopico(db, topicId)
  const ativa = st.activeCurriculumId ? repo.versao(db, st.activeCurriculumId) : null
  return { perfil, ativa, mapa: ativa ? repo.mapaDaVersao(db, ativa.id) : [], curriculo: ativa ? (JSON.parse(ativa.content) as Curriculo) : null }
}

export function projecaoDoTopico(db: Database, topicId: number): Projecao | null {
  const st = repo.estadoTopico(db, topicId)
  if (!st.activeCurriculumId) return null
  return projetar(repo.eventosDoTopico(db, topicId), repo.criteriosVigentes(db, st.activeCurriculumId), { artefatosSuspensos: artefatosSuspensos(db, topicId) })
}

// ── Tópico ───────────────────────────────────────────────────────────────────

export async function criarTopico(d: { nome: string; perfil: PerfilV2; arquitetoPerfil?: 'sol' | 'astra' }): Promise<number> {
  return tx((db) => repo.criarTopicoV2(db, d))
}

export async function atualizarTopico(topicId: number, d: { nome: string; perfil: PerfilV2; arquitetoPerfil: 'sol' | 'astra' }): Promise<{ perfilMudou: boolean }> {
  return tx((db) => repo.atualizarTopicoV2(db, topicId, d))
}

// ── F3: currículo ────────────────────────────────────────────────────────────

/** Gera uma PROPOSTA de currículo (Architect V1.1 por padrão; V1.2/V1.3 quando escolhidas). A revisão automática roda em seguida. */
export async function gerarCurriculo(topicId: number, o: { forcarNova?: boolean; versaoPrompt?: VersaoArquiteto } = {}): Promise<InicioV2> {
  const vp = VERSOES_PROMPT_V2.arquiteto[o.versaoPrompt ?? '1.1']
  const ctx = await read((db) => {
    const x = perfilEVersaoAtiva(db, topicId)
    const st = repo.estadoTopico(db, topicId)
    const t = repo.exigirTopicoV2(db, topicId)
    return { ...x, st, uid: t.uid, proj: projecaoDoTopico(db, topicId) }
  })
  const dados = dadosArquiteto(ctx.perfil.perfil, estadoResumido(ctx.curriculo, ctx.mapa, ctx.proj))
  return iniciarV2({
    operacao: 'arquiteto',
    chamada: vp.chamada,
    topicId,
    requestKey: `arquiteto:${ctx.uid}`,
    alvo: null,
    dados,
    contrato: 'curriculum-architect.v1',
    promptId: vp.promptId,
    timeoutMs: 45 * MIN,
    forcarNova: o.forcarNova,
    // alternativa experimental por tópico (objetivos curtos): astra no lugar de sol
    modelo: ctx.st.architectProfile === 'astra' ? 'gpt-6.2-astra' : undefined,
    cache: (db, h) => one<{ uid: string }>(db, "SELECT c.uid FROM study_v2_curricula c JOIN study_v2_runs r ON r.id = c.runId WHERE c.topicId = ? AND r.inputHash = ? AND c.status = 'proposto' ORDER BY c.id DESC LIMIT 1", [topicId, h])?.uid ?? null,
    alvoValido: () => true,
    materializar: (db, parsed, _bruta, run) => {
      const v = validarSaidaArquiteto(parsed)
      if (!v.ok || !v.curriculo) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const nova = repo.registrarVersao(db, { topicId, origin: 'arquiteto', baseId: null, content: JSON.stringify(v.curriculo, null, 2), mapa: identidadePrimeiraVersao(v.curriculo), runId: run.id, profileId: ctx.perfil.id, identityNotes: { avisos: v.avisos } })
      return { resultUid: nova.uid, avisos: v.avisos }
    },
    depois: async ({ resultUid }) => {
      if (resultUid) await revisarPorUid(resultUid)
    }
  })
}

async function revisarPorUid(uid: string): Promise<void> {
  const v = await read((db) => one<{ id: number }>(db, 'SELECT id FROM study_v2_curricula WHERE uid = ?', [uid]))
  if (v) await revisar(v.id)
}

/**
 * promptId do Architect que originou a linhagem da proposta (sobe pelas correções/edições até a versão
 * gerada pelo Architect). Sem Architect na linhagem (importado), null.
 */
/** Versão (ou ancestral) composta pelo planejamento: devolve o meta do plano. */
export function origemPlanejamento(db: Database, curriculumId: number): { planUid: string; manifesto: Manifesto; versaoComposta: number } | null {
  const vistos = new Set<number>()
  let id: number | null = curriculumId
  while (id != null && !vistos.has(id)) {
    vistos.add(id)
    const v: { id: number; origin: string; baseId: number | null; revisionMeta: string | null } | null = one<{ id: number; origin: string; baseId: number | null; revisionMeta: string | null }>(db, 'SELECT id, origin, baseId, revisionMeta FROM study_v2_curricula WHERE id = ?', [id])
    if (!v) return null
    if (v.origin === 'planejamento') {
      const meta = JSON.parse(v.revisionMeta ?? '{}') as { planejamento?: { planUid: string; manifesto: Manifesto } }
      return meta.planejamento ? { planUid: meta.planejamento.planUid, manifesto: meta.planejamento.manifesto, versaoComposta: v.id } : null
    }
    id = v.baseId
  }
  return null
}


export function promptIdDoArquiteto(db: Database, curriculumId: number): string | null {
  const vistos = new Set<number>()
  let id: number | null = curriculumId
  while (id != null && !vistos.has(id)) {
    vistos.add(id)
    const v = repo.versao(db, id)
    if (v.origin === 'planejamento') return 'curriculum-planner.v1'
    if (v.origin === 'arquiteto') return v.runId ? (one<{ promptId: string | null }>(db, 'SELECT promptId FROM study_v2_runs WHERE id = ?', [v.runId])?.promptId ?? null) : null
    id = v.baseId
  }
  return null
}

/**
 * O Reviewer receberia o currículo INTEIRO? Monta a chamada exatamente como a revisão faria (prompt
 * sobrescrito, motor e modelo de Configurações → IA) e compara com a capacidade efetiva do modelo, com
 * reserva para raciocínio, resposta e instruções do próprio motor. Nunca trunca: quem chama decide parar.
 */
export async function capacidadeParaRevisao(topicId: number, conteudo: string, versao: VersaoRevisor = '1.1'): Promise<VerificacaoCapacidade & { motor: string; modelo: string; caracteres: number }> {
  const ctx = await read((db) => ({ ...perfilEVersaoAtiva(db, topicId), proj: projecaoDoTopico(db, topicId) }))
  const vr = VERSOES_PROMPT_V2.revisor[versao]
  const m = await montarSemExecutar(vr.chamada, dadosRevisor(ctx.perfil.perfil, estadoResumido(ctx.curriculo, ctx.mapa, ctx.proj), conteudo))
  const reserva = Number(process.env.RICKOS_REVISOR_RESERVA_TOKENS) || 96_000
  return { ...verificarCapacidade(m.motor, m.modelo, m.entrada, reserva), motor: m.motor, modelo: m.modelo, caracteres: m.entrada.length }
}

/**
 * Revisão da versão EXATA. Achados viram pendências. Reviewer V1 por padrão; o V1.1 acompanha as propostas
 * do Architect V1.3 (ou quando escolhido).
 */
export async function revisar(curriculumId: number, o: { forcarNova?: boolean; versaoPrompt?: VersaoRevisor } = {}): Promise<InicioV2> {
  const ctx = await read((db) => {
    const v = repo.versao(db, curriculumId)
    const x = perfilEVersaoAtiva(db, v.topicId)
    return { v, ...x, proj: projecaoDoTopico(db, v.topicId), arquitetoPromptId: promptIdDoArquiteto(db, curriculumId) }
  })
  if (ctx.v.status !== 'proposto') throw new StudyError('Só uma proposta é revisada.')
  const vr = VERSOES_PROMPT_V2.revisor[versaoRevisorPara(ctx.arquitetoPromptId, o.versaoPrompt)]
  const revisado = JSON.parse(ctx.v.content) as Curriculo
  return iniciarV2({
    operacao: 'revisor',
    chamada: vr.chamada,
    topicId: ctx.v.topicId,
    requestKey: `revisor:${ctx.v.uid}`,
    alvo: `${ctx.v.uid}@${ctx.v.contentSha256}`,
    dados: dadosRevisor(ctx.perfil.perfil, estadoResumido(ctx.curriculo, ctx.mapa, ctx.proj), ctx.v.content),
    contrato: 'curriculum-reviewer.v1',
    promptId: vr.promptId,
    timeoutMs: 45 * MIN,
    forcarNova: o.forcarNova,
    cache: (db, h) => one<{ uid: string }>(db, 'SELECT rv.uid FROM study_v2_reviews rv JOIN study_v2_runs r ON r.id = rv.runId WHERE rv.curriculumId = ? AND r.inputHash = ? ORDER BY rv.id DESC LIMIT 1', [curriculumId, h])?.uid ?? null,
    alvoValido: (db) => {
      const cur = repo.versao(db, curriculumId)
      return cur.status === 'proposto' && cur.contentSha256 === ctx.v.contentSha256
    },
    materializar: (db, parsed, _b, run) => {
      const r = validarSaidaRevisor(parsed, revisado)
      if (!r.ok || !r.revisao) return { invalida: { erros: r.erros, avisos: r.avisos } }
      const rev = r.revisao as Revisao
      const row = repo.registrarRevisao(db, { topicId: ctx.v.topicId, curriculumId, verdict: rev.veredito, content: JSON.stringify(rev), validation: { avisos: r.avisos }, runId: run.id, achados: rev.achados.map((a) => ({ id: a.id, categoria: a.categoria, severidade: a.severidade })) })
      return { resultUid: row.uid, avisos: r.avisos }
    }
  })
}

export async function decidirAchado(findingId: number, decisao: 'aceito' | 'recusado' | 'pendente', nota: string | null): Promise<repo.FindingRow> {
  return tx((db) => repo.decidirAchado(db, findingId, decisao, nota))
}

/**
 * Correção: com os achados ACEITOS, pede uma PROPOSTA de nova versão (curriculum-revision V1).
 * A proposta tem revisão automática própria; nada é aprovado aqui.
 */
export async function corrigir(curriculumId: number): Promise<InicioV2> {
  const ctx = await read((db) => {
    const v = repo.versao(db, curriculumId)
    const x = perfilEVersaoAtiva(db, v.topicId)
    const aceitos = repo.achados(db, curriculumId).filter((f) => f.status === 'aceito')
    return { v, ...x, aceitos, mapaBase: repo.mapaDaVersao(db, curriculumId), proj: projecaoDoTopico(db, v.topicId) }
  })
  if (ctx.v.status !== 'proposto') throw new StudyError('Só uma proposta recebe correção (a versão aprovada muda por uma proposta nova).')
  // correção hierárquica ainda não existe: reescrever o currículo inteiro o desligaria do plano
  if (await read((db) => origemPlanejamento(db, curriculumId))) throw new StudyError(tt('estudos.plano.correcaoBloqueada'))
  if (!ctx.aceitos.length) throw new StudyError('Aceite pelo menos um achado antes de pedir a correção.')
  const aceitos: AchadoAceito[] = ctx.aceitos.map((f) => {
    const p = JSON.parse(f.payload) as Revisao['achados'][number]
    return { id: f.findingId, categoria: p.categoria, severidade: p.severidade, impacto: p.impacto, proposta: p.proposta, unidadesAfetadas: p.unidadesAfetadas, comoVerificar: p.comoVerificar, instrucaoDoEstudante: f.studentNote }
  })
  const base = JSON.parse(ctx.v.content) as Curriculo
  return iniciarV2({
    operacao: 'correcao',
    topicId: ctx.v.topicId,
    requestKey: `correcao:${ctx.v.uid}`,
    alvo: `${ctx.v.uid}@${ctx.v.contentSha256}`,
    dados: dadosCorrecao(ctx.perfil.perfil, estadoResumido(ctx.curriculo, ctx.mapa, ctx.proj), ctx.v.uid, ctx.v.content, aceitos),
    contrato: 'curriculum-revision.v1',
    promptId: 'curriculum-revision.v1',
    timeoutMs: 45 * MIN,
    alvoValido: (db) => {
      const cur = repo.versao(db, curriculumId)
      const aindaAceitos = repo.achados(db, curriculumId).filter((f) => f.status === 'aceito').map((f) => f.findingId).sort()
      return cur.status === 'proposto' && cur.contentSha256 === ctx.v.contentSha256 && JSON.stringify(aindaAceitos) === JSON.stringify(aceitos.map((a) => a.id).sort())
    },
    materializar: (db, parsed, _b, run) => {
      const r = validarSaidaCorrecao(parsed, { versaoBaseId: ctx.v.uid, base: { curriculo: base, mapa: ctx.mapaBase }, aceitos: aceitos.map((a) => a.id) })
      if (!r.ok) return { invalida: { erros: r.erros, avisos: r.avisos } }
      const s = parsed as SaidaCorrecao
      if (s.status === 'impedido' || !s.curriculo || !r.identidade) return { resultUid: null, avisos: r.avisos, extra: { impedido: true, pendencias: s.pendencias } }
      const nova = repo.registrarVersao(db, {
        topicId: ctx.v.topicId,
        origin: 'correcao',
        baseId: curriculumId,
        content: JSON.stringify(s.curriculo, null, 2),
        mapa: r.identidade.mapa,
        runId: run.id,
        profileId: ctx.perfil.id,
        revisionMeta: { mudancas: s.mudancas, mapeamentoProposto: s.mapeamento, pendencias: s.pendencias },
        identityNotes: { avisos: r.avisos },
        reason: `correção com ${aceitos.length} achado(s) aceito(s)`
      })
      exec(db, "UPDATE study_v2_findings SET status = 'incorporado', proposalId = ? WHERE curriculumId = ? AND status = 'aceito'", [nova.id, curriculumId])
      return { resultUid: nova.uid, avisos: r.avisos }
    },
    depois: async ({ resultUid }) => {
      if (resultUid) await revisarPorUid(resultUid)
    }
  })
}

/**
 * Edição manual: cria um RASCUNHO derivado (nova proposta) depois de validado; a revisão anterior
 * fica desatualizada. Revisão automática só se o estudante configurou (autoReviewEdits).
 */
export async function editarCurriculo(curriculumId: number, conteudo: unknown, motivo: string | null): Promise<repo.CurriculoRow> {
  const r = await tx((db) => {
    const base = repo.versao(db, curriculumId)
    if (base.status !== 'proposto' && base.status !== 'aprovado') throw new StudyError('Esta versão não pode mais ser editada.')
    const v = validarSaidaArquiteto(conteudo)
    if (!v.ok || !v.curriculo) throw new StudyError(`Edição inválida: ${v.erros.slice(0, 5).join(' · ')}`)
    const ident = identidadeDerivada({ curriculo: JSON.parse(base.content) as Curriculo, mapa: repo.mapaDaVersao(db, curriculumId) }, v.curriculo, 'edicao-manual')
    if (ident.erros.length) throw new StudyError(`Edição inválida: ${ident.erros.join(' · ')}`)
    const nova = repo.registrarVersao(db, { topicId: base.topicId, origin: 'edicao', baseId: base.id, content: JSON.stringify(v.curriculo, null, 2), mapa: ident.mapa, profileId: base.profileId, identityNotes: { avisos: [...v.avisos, ...ident.avisos] }, reason: motivo?.trim() || 'edição manual' })
    if (base.status === 'proposto') repo.descartarVersao(db, base.id)
    return { nova, auto: repo.estadoTopico(db, base.topicId).autoReviewEdits === 1 }
  })
  if (r.auto) await revisar(r.nova.id)
  return r.nova
}

/**
 * Importa um currículo já existente (ex.: currículo congelado e avaliado externamente) como
 * PROPOSTA (origem `importado`), validado como uma saída do arquiteto. Não aprova nada.
 */
export async function importarCurriculo(topicId: number, conteudo: string, motivo: string): Promise<repo.CurriculoRow> {
  return tx((db) => {
    repo.exigirTopicoV2(db, topicId)
    let json: unknown
    try {
      json = JSON.parse(conteudo)
    } catch {
      throw new StudyError('Currículo importado não é JSON.')
    }
    const v = validarSaidaArquiteto(json)
    if (!v.ok || !v.curriculo) throw new StudyError(`Currículo importado inválido: ${v.erros.slice(0, 5).join(' · ')}`)
    return repo.registrarVersao(db, { topicId, origin: 'importado', baseId: null, content: conteudo, mapa: identidadePrimeiraVersao(v.curriculo), profileId: repo.perfilVigente(db, topicId).id, identityNotes: { avisos: v.avisos }, reason: motivo })
  })
}

export async function aprovar(topicId: number, curriculumId: number, ativoEsperado: number | null, semRevisao: boolean, confirmacao?: { uid: string; versao: number }): Promise<repo.CurriculoRow> {
  return tx((db) => repo.aprovarVersao(db, topicId, curriculumId, ativoEsperado, { semRevisao, confirmacao }))
}

export async function descartar(curriculumId: number): Promise<void> {
  await tx((db) => repo.descartarVersao(db, curriculumId))
}

export async function diff(curriculumId: number): Promise<ReturnType<typeof diffCurriculos> | null> {
  return read((db) => {
    const v = repo.versao(db, curriculumId)
    if (!v.baseId) return null
    const b = repo.versao(db, v.baseId)
    return diffCurriculos({ curriculo: JSON.parse(b.content) as Curriculo, mapa: repo.mapaDaVersao(db, b.id) }, { curriculo: JSON.parse(v.content) as Curriculo, mapa: repo.mapaDaVersao(db, v.id) })
  })
}

// ── F4: diagnóstico e aula ───────────────────────────────────────────────────

export function contextoUnidade(db: Database, topicId: number, unitUid: string): { ativa: repo.CurriculoRow; curriculo: Curriculo; mapa: EntradaMapa[]; perfil: PerfilV2; localId: string; tipo: string; proj: Projecao | null } {
  const x = perfilEVersaoAtiva(db, topicId)
  if (!x.ativa || !x.curriculo) throw new StudyError('Aprove um currículo antes de estudar as unidades.')
  const { u, localId } = repo.unidadePorUid(x.curriculo, x.mapa, unitUid)
  return { ativa: x.ativa, curriculo: x.curriculo, mapa: x.mapa, perfil: x.perfil.perfil, localId, tipo: u.tipo, proj: projecaoDoTopico(db, topicId) }
}

const cacheArtefato = (unitUid: string, kind: repo.ArtifactRow['kind']) => (db: Database, h: string): string | null => one<{ uid: string }>(db, 'SELECT uid FROM study_v2_artifacts WHERE unitUid = ? AND kind = ? AND inputHash = ? ORDER BY version DESC LIMIT 1', [unitUid, kind, h])?.uid ?? null

/** Diagnostic Designer: tarefas da unidade de diagnóstico (parte visível + guia privado). */
export async function gerarDiagnostico(topicId: number, unitUid: string, o: { forcarNova?: boolean; pedido?: string | null } = {}): Promise<InicioV2> {
  const ctx = await read((db) => contextoUnidade(db, topicId, unitUid))
  if (ctx.tipo !== 'diagnostico') throw new StudyError('Esta unidade não é de diagnóstico.')
  const versao = { numero: ctx.ativa.version, aprovadaEm: ctx.ativa.approvedAt }
  const { dados, referencias } = dadosExecucaoUnidade(ctx.perfil, ctx.curriculo, ctx.localId, ctx.mapa, ctx.proj, versao, [], o.pedido ?? null)
  return iniciarV2({
    operacao: 'diagnostico',
    topicId,
    requestKey: `diagnostico:${unitUid}`,
    alvo: ctx.ativa.uid,
    dados,
    contrato: 'unit-execution.v1',
    promptId: 'diagnostic-designer.v1',
    timeoutMs: 20 * MIN,
    forcarNova: o.forcarNova,
    cache: cacheArtefato(unitUid, 'diagnostico'),
    alvoValido: (db) => repo.estadoTopico(db, topicId).activeCurriculumId === ctx.ativa.id,
    materializar: (db, parsed, bruta, run) => {
      const v = validarSaidaExecucao(parsed, { tipo: 'diagnostico', unidadeId: ctx.localId, referencias })
      if (!v.ok) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const r = repo.registrarArtefato(db, { topicId, curriculumId: ctx.ativa.id, unitLocalId: ctx.localId, unitUid, kind: 'diagnostico', content: bruta.trim(), inputHash: run.inputHash, promptId: 'diagnostic-designer.v1', runId: run.id })
      return { resultUid: r.artefato.uid, avisos: v.avisos, extra: { virouAtual: r.virouAtual } }
    }
  })
}

/** Lesson Author: aula completa sob demanda (só unidades do tipo aula). */
export async function gerarAula(topicId: number, unitUid: string, o: { forcarNova?: boolean; pedido?: string | null; versaoPrompt?: VersaoAula } = {}): Promise<InicioV2> {
  const vp = VERSOES_PROMPT_V2.aula[o.versaoPrompt ?? '1.0']
  const ctx = await read((db) => contextoUnidade(db, topicId, unitUid))
  if (ctx.tipo !== 'aula') throw new StudyError('O Lesson Author só gera unidades do tipo aula (workshop e diagnóstico têm fluxo próprio).')
  const dados = dadosAula(ctx.perfil, ctx.curriculo, ctx.localId, ctx.mapa, ctx.proj, { numero: ctx.ativa.version, aprovadaEm: ctx.ativa.approvedAt }, o.pedido ?? null)
  return iniciarV2({
    operacao: 'aula',
    chamada: vp.chamada,
    topicId,
    requestKey: `aula:${unitUid}`,
    alvo: ctx.ativa.uid,
    dados,
    contrato: 'json-markdown',
    promptId: vp.promptId,
    timeoutMs: 30 * MIN,
    forcarNova: o.forcarNova,
    cache: cacheArtefato(unitUid, 'aula'),
    alvoValido: (db) => repo.estadoTopico(db, topicId).activeCurriculumId === ctx.ativa.id,
    materializar: (db, parsed, bruta, run) => {
      const v = validarSaidaAula(parsed)
      if (!v.ok) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const r = repo.registrarArtefato(db, { topicId, curriculumId: ctx.ativa.id, unitLocalId: ctx.localId, unitUid, kind: 'aula', content: bruta.trim(), inputHash: run.inputHash, promptId: vp.promptId, runId: run.id })
      return { resultUid: r.artefato.uid, avisos: v.avisos, extra: { virouAtual: r.virouAtual } }
    }
  })
}

export interface ArtefatoVisivel {
  id: number
  uid: string
  kind: repo.ArtifactRow['kind']
  version: number
  unitUid: string
  unitLocalId: string
  createdAt: string
  atual: boolean
  /** Aula: Markdown. */
  markdown: string | null
  /** Aula: gerada (prompt) ou importada (origem declarada, briefing). */
  proveniencia: ProvenienciaAulaV2 | null
  /** Diagnóstico/workshop: só a parte visível; o reservado de cada tarefa só depois de uma tentativa dela. */
  execucao: (ReturnType<typeof parteVisivel> & { tarefas: (ReturnType<typeof parteVisivel>['tarefas'][number] & { tentativas: { uid: string; answer: string; condition: string; createdAt: string }[]; liberado: { apoios: string[]; guiaAvaliadorMarkdown: string } | null })[]; orientacoesAposTentativaMarkdown: string | null }) | null
}

/** Leitura do material: NUNCA devolve guia, apoios ou orientações antes de uma tentativa da tarefa. */
export async function abrirArtefato(artifactId: number, registrarAbertura = true): Promise<ArtefatoVisivel> {
  return tx((db) => {
    const a = repo.artefato(db, artifactId)
    const atual = repo.artefatoAtual(db, a.unitUid, a.kind)?.id === a.id
    if (registrarAbertura) repo.registrarEvento(db, a.topicId, { idempotencyKey: `aberto:${a.uid}`, origem: 'estudante', payload: { tipo: 'artefato-aberto', artefatoUid: a.uid, unidadeUid: a.unitUid, tipoArtefato: a.kind } })
    const base = { id: a.id, uid: a.uid, kind: a.kind, version: a.version, unitUid: a.unitUid, unitLocalId: a.unitLocalId, createdAt: a.createdAt, atual }
    if (a.kind === 'aula') return { ...base, markdown: (JSON.parse(a.content) as { conteudoMarkdown: string }).conteudoMarkdown, proveniencia: repo.provenienciaDe(db, a), execucao: null }
    const s = JSON.parse(a.content) as SaidaExecucao
    const tts = repo.tentativas(db, a.id)
    const vis = parteVisivel(s)
    const tarefas = vis.tarefas.map((t) => {
      const minhas = tts.filter((x) => x.taskId === t.id)
      const orig = s.tarefas.find((x) => x.id === t.id)!
      return { ...t, tentativas: minhas.map((x) => ({ uid: x.uid, answer: x.answer, condition: x.condition, createdAt: x.createdAt })), liberado: minhas.length ? { apoios: orig.apoiosAposTentativa, guiaAvaliadorMarkdown: orig.guiaAvaliadorMarkdown } : null }
    })
    const todas = tarefas.every((t) => t.tentativas.length)
    return { ...base, markdown: null, proveniencia: null, execucao: { ...vis, tarefas, orientacoesAposTentativaMarkdown: todas ? s.orientacoesAposTentativaMarkdown : null } }
  })
}

export async function selecionarVersao(artifactId: number): Promise<void> {
  await tx((db) => repo.selecionarArtefato(db, artifactId))
}

/** Conclusão manual (camada pessoal): evento + status do nó. Não demonstra domínio. */
export async function concluirUnidade(topicId: number, unitUid: string, concluida: boolean): Promise<void> {
  await tx((db) => {
    repo.exigirTopicoV2(db, topicId)
    const n = (one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_events WHERE topicId = ? AND type = 'conclusao-manual'", [topicId])?.n ?? 0) + 1
    repo.registrarEvento(db, topicId, { idempotencyKey: `conclusao:${unitUid}:${n}`, origem: 'estudante', payload: { tipo: 'conclusao-manual', unidadeUid: unitUid, concluida } })
    exec(db, 'UPDATE study_nodes SET status = ?, completedAt = ? WHERE topicId = ? AND v2EntityUid = ?', [concluida ? 'done' : 'todo', concluida ? nowIso() : null, topicId, unitUid])
  })
}

// ── Painel e "Continuar" ─────────────────────────────────────────────────────

export interface UnidadePainel {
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
  /** Diagnóstico/workshop: tarefas já respondidas ou puladas (o "Continuar" não repete). */
  tentado: boolean
  /** Aula: prática atual da versão atual da aula. */
  pratica: { id: number; version: number; tentativas: number } | null
  /** Status da revisão técnica do material atual (F8). */
  revisaoTecnica: 'nao-revisado' | 'em-revisao' | 'aprovavel' | 'revisar' | 'bloqueado'
  /** Pulada pelo estudante (sem penalidade; não é conclusão nem domínio). */
  pulada: boolean
}

export interface Recomendacao {
  unidadeUid: string | null
  motivo: 'diagnostico-na-ordem' | 'proximo-ensino' | 'retomada-sugerida' | 'pratica-pendente' | 'workshop-pendente' | 'curriculo-pendente' | 'concluido'
  /** Próxima ação concreta na unidade recomendada. */
  acao: 'abrir-aula' | 'gerar-aula' | 'praticar' | 'fazer-diagnostico' | 'fazer-workshop' | 'nenhuma'
  texto: string
  avisos: string[]
}

/**
 * "Continuar" com motivo e próxima ação concreta. Regras (revisão F1–F4 + calibração inicial C1):
 *  - diagnóstico já tentado NÃO volta como destino; a dificuldade aponta a AULA de retomada;
 *  - aula aberta sem prática respondida → praticar; depois, a próxima unidade;
 *  - a próxima unidade segue a ORDEM do currículo: nenhum diagnóstico de fase futura é antecipado;
 *  - diagnóstico geral inicial (antes de qualquer aula/workshop) não é recomendado quando a formação
 *    começa pelo ensino (iniciante/básico declarado, ou calibração feita/pulada) — continua visível
 *    e opcional; um diagnóstico localizado entra quando é o próximo na ordem, com opção de pular;
 *  - unidade pulada não volta ao "Continuar" (pular ≠ concluir, ≠ domínio, ≠ falha);
 *  - pré-requisito não concluído é sinalizado, nunca trava a leitura nem dispensa unidades.
 */
export function recomendar(unidades: UnidadePainel[], retomadas: { unidadeUid: string; aulas: string[] }[], temCurriculo: boolean, opts: { inicioPorEnsino?: boolean } = {}): Recomendacao {
  const acaoDe = (u: UnidadePainel): Recomendacao['acao'] => (u.tipo === 'diagnostico' ? 'fazer-diagnostico' : u.tipo === 'workshop' ? 'fazer-workshop' : u.materialAtual ? 'abrir-aula' : 'gerar-aula')
  if (!temCurriculo) return { unidadeUid: null, motivo: 'curriculo-pendente', acao: 'nenhuma', texto: 'Gere e aprove um currículo para começar.', avisos: [] }
  for (const r of retomadas) {
    // destino de retomada é sempre uma AULA (nunca o próprio diagnóstico)
    const alvo = r.aulas.map((uid) => unidades.find((u) => u.uid === uid)).find((u) => u && u.tipo === 'aula' && !u.concluida)
    const origem = unidades.find((u) => u.uid === r.unidadeUid)
    if (alvo) return { unidadeUid: alvo.uid, motivo: 'retomada-sugerida', acao: acaoDe(alvo), texto: `Estudar ${alvo.localId} · ${alvo.titulo}: retoma a dificuldade registrada em ${origem?.localId ?? 'uma tarefa'}.`, avisos: origem?.tipo === 'diagnostico' ? [`Depois da aula, você pode refazer a sondagem de ${origem.localId} com itens inéditos.`] : [] }
  }
  const praticar = unidades.find((u) => u.tipo === 'aula' && u.aberta && !u.concluida && (!u.pratica || u.pratica.tentativas === 0))
  if (praticar) return { unidadeUid: praticar.uid, motivo: 'pratica-pendente', acao: 'praticar', texto: `Praticar ${praticar.localId} · ${praticar.titulo}: a aula foi lida, falta aplicar.`, avisos: [] }
  const primeiraNaoDiag = unidades.findIndex((u) => u.tipo !== 'diagnostico')
  const inicial = (u: UnidadePainel): boolean => u.tipo === 'diagnostico' && (primeiraNaoDiag < 0 || unidades.indexOf(u) < primeiraNaoDiag)
  const dispensavel = (u: UnidadePainel): boolean => u.concluida || u.pulada || (u.tipo === 'diagnostico' && (u.tentado || (inicial(u) && !!opts.inicioPorEnsino)))
  const prox = unidades.find((u) => !dispensavel(u))
  const diagInicialOpcional = opts.inicioPorEnsino ? unidades.find((u) => inicial(u) && !u.concluida && !u.pulada && !u.tentado) : undefined
  if (prox?.tipo === 'diagnostico')
    return {
      unidadeUid: prox.uid,
      motivo: 'diagnostico-na-ordem',
      acao: 'fazer-diagnostico',
      texto: `Sondagem ${prox.localId} · ${prox.titulo}: é a próxima etapa desta fase. É opcional: você pode pular e seguir para o ensino.`,
      avisos: []
    }
  if (!prox) return { unidadeUid: null, motivo: 'concluido', acao: 'nenhuma', texto: 'Todas as unidades foram marcadas como concluídas. Conclusão manual não é domínio demonstrado: veja os critérios.', avisos: [] }
  const faltando = prox.preRequisitos.filter((p) => !unidades.find((u) => u.localId === p)?.concluida)
  return {
    unidadeUid: prox.uid,
    motivo: prox.tipo === 'workshop' ? 'workshop-pendente' : 'proximo-ensino',
    acao: acaoDe(prox),
    texto: `${prox.tipo === 'workshop' ? 'Aplicar no workshop' : 'Estudar'} ${prox.localId} · ${prox.titulo}`,
    avisos: [
      ...(faltando.length ? [`Pré-requisito ainda não concluído: ${faltando.join(', ')} (não impede a leitura).`] : []),
      ...(diagInicialOpcional ? [`A sondagem ${diagInicialOpcional.localId} é opcional: dá para abri-la quando quiser.`] : [])
    ]
  }
}

export async function painel(topicId: number): Promise<unknown> {
  return read((db) => {
    const t = repo.exigirTopicoV2(db, topicId)
    const st = repo.estadoTopico(db, topicId)
    const perfil = repo.perfilVigente(db, topicId)
    const lista = repo.versoes(db, topicId)
    const ativa = st.activeCurriculumId ? lista.find((v) => v.id === st.activeCurriculumId) ?? null : null
    const proj = projecaoDoTopico(db, topicId)
    const runs = all<Record<string, unknown>>(db, 'SELECT id, operation, requestKey, status, error, validation, resultUid, startedAt, finishedAt, durationMs, model, effort FROM study_v2_runs WHERE topicId = ? ORDER BY id DESC LIMIT 20', [topicId])
    const propostas = lista
      .filter((v) => v.status === 'proposto')
      .map((v) => {
        const revs = repo.revisoes(db, v.id)
        const atualizada = revs.find((r) => r.baseSha256 === v.contentSha256) ?? null
        return { ...resumoVersao(v), conteudo: JSON.parse(v.content) as Curriculo, revisao: atualizada ? { id: atualizada.id, uid: atualizada.uid, verdict: atualizada.verdict, conteudo: JSON.parse(atualizada.content) as Revisao, avisos: (JSON.parse(atualizada.validation ?? 'null') as { avisos?: string[] } | null)?.avisos ?? [] } : null, achados: repo.achados(db, v.id).map((f) => ({ ...f, payload: JSON.parse(f.payload) })), revisaoDesatualizada: !atualizada && revs.length > 0 }
      })
    let unidades: UnidadePainel[] = []
    if (ativa) {
      const c = JSON.parse(ativa.content) as Curriculo
      const mapa = repo.mapaDaVersao(db, ativa.id)
      const crits = repo.criteriosVigentes(db, ativa.id)
      const puladas = new Map<string, boolean>()
      for (const r of all<{ payload: string }>(db, "SELECT payload FROM study_v2_events WHERE topicId = ? AND type = 'unidade-pulada' ORDER BY id", [topicId])) {
        const p = JSON.parse(r.payload) as { unidadeUid: string; pulada: boolean }
        puladas.set(p.unidadeUid, p.pulada)
      }
      unidades = unidadesEmOrdem(c).map(({ u, fase }) => {
        const uid = mapa.find((e) => e.tipo === 'unidade' && e.localId === u.id)!.uid
        const kind = u.tipo === 'aula' ? 'aula' : u.tipo
        const atual = repo.artefatoAtual(db, uid, kind as repo.ArtifactRow['kind'])
        return {
          uid,
          localId: u.id,
          titulo: u.titulo,
          tipo: u.tipo,
          prioridade: u.prioridade,
          fase: c.fases.find((f) => f.id === fase)?.titulo ?? fase,
          perguntaCentral: u.perguntaCentral,
          preRequisitos: u.preRequisitos,
          concluida: !!proj?.progresso.concluidasManualmente.includes(uid),
          aberta: !!proj?.progresso.unidadesAbertas.includes(uid),
          materialAtual: atual ? { id: atual.id, kind: atual.kind, version: atual.version } : null,
          versoes: repo.versoesDoArtefato(db, uid, kind as repo.ArtifactRow['kind']).length,
          criterios: crits.filter((x) => x.donoUid === uid).map((x) => ({ uid: x.uid, localId: x.localId, texto: u.criteriosDominio[Number(x.localId.split('/c')[1]) - 1] ?? '', situacao: proj?.criterios[x.uid]?.situacao ?? 'nao-avaliado', autonomia: proj?.criterios[x.uid]?.autonomia ?? null })),
          tentado: !!atual && (u.tipo === 'diagnostico' || u.tipo === 'workshop') && (one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_v2_attempts WHERE artifactId = ?', [atual.id])!.n > 0 || one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_events WHERE type = 'tarefa-indisponivel' AND payload LIKE ?", [`%${atual.uid}%`])!.n > 0),
          pratica: (() => {
            if (u.tipo !== 'aula' || !atual) return null
            const p = one<{ id: number; version: number }>(db, "SELECT a.id, a.version FROM study_v2_current c JOIN study_v2_artifacts a ON a.id = c.artifactId WHERE c.unitUid = ? AND c.kind = 'pratica'", [atual.uid])
            return p ? { ...p, tentativas: one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_v2_attempts WHERE artifactId = ?', [p.id])!.n } : null
          })(),
          revisaoTecnica: statusRevisaoTecnica(db, topicId, atual?.uid ?? null),
          pulada: puladas.get(uid) ?? false
        }
      })
    }
    const retomadasPend = all<{ payload: string }>(db, "SELECT payload FROM study_suggestions WHERE topicId = ? AND kind = 'v2-retomada' AND status = 'pending' ORDER BY id", [topicId]).map((r) => JSON.parse(r.payload) as { unidadeUid: string; unidadesRetomada?: string[] })
    const retomadas = retomadasPend.map((r) => r.unidadeUid)
    return {
      topico: { id: t.id, nome: t.name, uid: t.uid },
      perfil: perfil.perfil,
      arquitetoPerfil: st.architectProfile,
      ativa: ativa ? { ...resumoVersao(ativa), conteudo: JSON.parse(ativa.content) as Curriculo } : null,
      historico: lista.map(resumoVersao),
      propostas,
      unidades,
      progresso: proj?.progresso ?? null,
      retomadas,
      continuar: recomendar(
        unidades,
        retomadasPend.map((r) => {
          if (r.unidadesRetomada?.length) return { unidadeUid: r.unidadeUid, aulas: r.unidadesRetomada }
          // sugestão sem a lista (anterior à F5): deriva as aulas de retomada pelo currículo ativo
          const origem = unidades.find((u) => u.uid === r.unidadeUid)
          if (!origem || !ativa) return { unidadeUid: r.unidadeUid, aulas: [] }
          if (origem.tipo === 'aula') return { unidadeUid: r.unidadeUid, aulas: [origem.uid] }
          const locais = unidadesDeRetomada(JSON.parse(ativa.content) as Curriculo, origem.localId).map((u) => u.id)
          return { unidadeUid: r.unidadeUid, aulas: unidades.filter((u) => locais.includes(u.localId)).map((u) => u.uid) }
        }),
        !!ativa,
        { inicioPorEnsino: inicioPorEnsino({ nivelEspecifico: perfil.perfil.perfil.declarado.nivelEspecifico, calibracao: perfil.perfil.perfil.calibracao }) }
      ),
      runs
    }
  })
}

/** Status da revisão técnica (F8) da versão exata de um material. */
export function statusRevisaoTecnica(db: Database, topicId: number, artefatoUid: string | null): UnidadePainel['revisaoTecnica'] {
  if (!artefatoUid) return 'nao-revisado'
  if (one(db, "SELECT 1 FROM study_v2_runs WHERE topicId = ? AND requestKey = ? AND status = 'running'", [topicId, `revisaoTecnica:${artefatoUid}`])) return 'em-revisao'
  const r = all<{ content: string }>(db, "SELECT content FROM study_v2_artifacts WHERE topicId = ? AND kind = 'revisao-tecnica' AND unitUid = ? ORDER BY id DESC LIMIT 1", [topicId, artefatoUid])[0]
  return r ? ((JSON.parse(r.content) as { veredito: UnidadePainel['revisaoTecnica'] }).veredito) : 'nao-revisado'
}

function resumoVersao(v: repo.CurriculoRow): { id: number; uid: string; version: number; status: string; origin: string; reason: string | null; baseId: number | null; createdAt: string; approvedAt: string | null; approvedUnreviewed: boolean; revisionMeta: unknown; identityNotes: unknown } {
  return { id: v.id, uid: v.uid, version: v.version, status: v.status, origin: v.origin, reason: v.reason, baseId: v.baseId, createdAt: v.createdAt, approvedAt: v.approvedAt, approvedUnreviewed: !!v.approvedUnreviewed, revisionMeta: v.revisionMeta ? JSON.parse(v.revisionMeta) : null, identityNotes: v.identityNotes ? JSON.parse(v.identityNotes) : null }
}

export async function versoesDaUnidade(unitUid: string, kind: repo.ArtifactRow['kind']): Promise<{ id: number; version: number; createdAt: string; atual: boolean; promptId: string | null; importada: boolean }[]> {
  return read((db) => {
    const atual = repo.artefatoAtual(db, unitUid, kind)?.id
    return repo.versoesDoArtefato(db, unitUid, kind).map((a) => ({ id: a.id, version: a.version, createdAt: a.createdAt, atual: a.id === atual, promptId: a.promptId, importada: a.promptId === PROMPT_ID_IMPORTACAO }))
  })
}

export async function topicosV2(): Promise<{ id: number; name: string }[]> {
  return read((db) => all<{ id: number; name: string }>(db, "SELECT id, name FROM study_topics WHERE engine = 'v2' ORDER BY id DESC"))
}

/** Pular (ou voltar a considerar) uma unidade. Só para o "Continuar": não conclui, não avalia, não muda o currículo. */
export async function pularUnidade(topicId: number, unidadeUid: string, pulada: boolean): Promise<void> {
  await tx((db) => {
    const st = repo.estadoTopico(db, topicId)
    if (!st.activeCurriculumId || !repo.mapaDaVersao(db, st.activeCurriculumId).some((e) => e.tipo === 'unidade' && e.uid === unidadeUid)) throw new StudyError('Unidade fora do currículo ativo.')
    repo.registrarEvento(db, topicId, { idempotencyKey: `pular:${unidadeUid}:${pulada ? 1 : 0}:${Date.now()}`, origem: 'estudante', payload: { tipo: 'unidade-pulada', unidadeUid, pulada } })
  })
}
