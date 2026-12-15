import { normalizeAnswer } from '../../../shared/estudos'
import { mdParaContexto } from '../../../shared/aulaRica'
import { insertCard } from '../repo'
import { all, exec, nowIso, one, read, StudyError, tx } from '../sql'
import { unidadesEmOrdem, type Curriculo } from './contrato'
import { associacoes, condicaoDaTentativa, projetar, type Condicao, type Modalidade, type RefCriterio } from './estado'
import { iniciarV2, type InicioV2 } from './executor'
import { parsePratica, PARSER_PRATICA_VERSAO, type PraticaParseada } from './pratica'
import { contextoCurricular, dadosExecucaoUnidade, especificacaoAula, recorteEstado, unidadesDeRetomada, type PerfilV2 } from './recortes'
import * as repo from './repo'
import { validarSaidaAvaliacao, validarSaidaExecucao, type SaidaAvaliacao, type SaidaExecucao } from './validadores'
import { type Conexao } from '../../database/sql'

/**
 * F5 (prática + avaliação) e F7 (workshop) do v2. Regras da revisão F1–F4:
 *  - a prática nasce da versão EXATA da aula aberta e fica presa a ela (ponteiro por versão de aula);
 *  - gabarito, pista e guia nunca vão no payload inicial; saem só por ação explícita (evento);
 *  - a condição da tentativa é do SERVIDOR (pista → com-apoio; solução vista → solucao-visivel;
 *    segunda resposta no mesmo item → com-apoio), nunca do modelo nem do cliente;
 *  - exercício só mede critério da unidade com associação explícita confirmada pelo estudante;
 *    sem ela, a avaliação é formativa e não promove domínio;
 *  - avaliação inválida não perde a tentativa nem cria evento; reavaliação substitui (supersedes);
 *  - cartões viram sugestões (aprovação explícita), deduplicados, sem tocar no SRS existente;
 *  - workshop: tarefas liberadas em sequência pelo servidor (a etapa k só depois da k−1).
 */
const MIN = 60_000

function ctxTopico(db: Conexao, topicId: number): { perfil: PerfilV2; ativa: repo.CurriculoRow; curriculo: Curriculo; mapa: ReturnType<typeof repo.mapaDaVersao> } {
  repo.exigirTopicoV2(db, topicId)
  const st = repo.estadoTopico(db, topicId)
  if (!st.activeCurriculumId) throw new StudyError('Aprove um currículo antes de estudar as unidades.')
  const ativa = repo.versao(db, st.activeCurriculumId)
  return { perfil: repo.perfilVigente(db, topicId).perfil, ativa, curriculo: JSON.parse(ativa.content) as Curriculo, mapa: repo.mapaDaVersao(db, ativa.id) }
}

/** Artefatos cuja revisão técnica mais recente está BLOQUEADA (as evidências apoiadas neles ficam suspensas). */
export function artefatosSuspensos(db: Conexao, topicId: number): Set<string> {
  const out = new Set<string>()
  const ultimas = new Map<string, string>()
  for (const r of all<{ content: string }>(db, "SELECT content FROM study_v2_artifacts WHERE topicId = ? AND kind = 'revisao-tecnica' ORDER BY id", [topicId])) {
    const j = JSON.parse(r.content) as { versaoId: string; veredito: string }
    ultimas.set(j.versaoId, j.veredito)
  }
  for (const [uid, v] of ultimas) if (v === 'bloqueado') out.add(uid)
  return out
}

function noDaUnidade(db: Conexao, topicId: number, unitUid: string): number | null {
  return one<{ id: number }>(db, 'SELECT id FROM study_nodes WHERE topicId = ? AND v2EntityUid = ?', [topicId, unitUid])?.id ?? null
}

function praticaDe(a: repo.ArtifactRow): PraticaParseada {
  const r = parsePratica(a.content)
  if (!r.ok) throw new StudyError(`Prática inválida para o parser ${PARSER_PRATICA_VERSAO}: ${r.erros.join('; ')}`)
  return r.pratica
}

/** A aula (artefato) que originou a prática: a prática guarda a versão da aula em `unitUid`. */
function aulaDaPratica(db: Conexao, pratica: repo.ArtifactRow): repo.ArtifactRow {
  const a = one<repo.ArtifactRow>(db, "SELECT * FROM study_v2_artifacts WHERE uid = ? AND kind = 'aula'", [pratica.unitUid])
  if (!a) throw new StudyError('Aula de origem da prática não encontrada.')
  return a
}

function categoriaId(db: Conexao, nome: string | null): number | null {
  if (!nome?.trim()) return null
  const n = nome.trim()
  const k = one<{ id: number }>(db, 'SELECT id FROM study_card_categories WHERE lower(name) = lower(?)', [n])
  if (k) return k.id
  const max = one<{ m: number }>(db, 'SELECT COALESCE(MAX(sortOrder), 0) AS m FROM study_card_categories')?.m ?? 0
  return exec(db, 'INSERT INTO study_card_categories (name, sortOrder, createdAt) VALUES (?, ?, ?)', [n, max + 10, nowIso()])
}

// ── F5: gerar prática ────────────────────────────────────────────────────────

export async function gerarPratica(topicId: number, aulaArtifactId: number, o: { forcarNova?: boolean; pedido?: string | null } = {}): Promise<InicioV2> {
  const ctx = await read((db) => {
    const c = ctxTopico(db, topicId)
    const aula = repo.artefato(db, aulaArtifactId)
    if (aula.kind !== 'aula' || aula.topicId !== topicId) throw new StudyError('A prática nasce de uma versão de aula deste estudo.')
    const { u } = repo.unidadePorUid(c.curriculo, c.mapa, aula.unitUid)
    const no = noDaUnidade(db, topicId, aula.unitUid)
    const nota = no ? one<{ content: string }>(db, 'SELECT content FROM study_notes WHERE nodeId = ?', [no])?.content ?? null : null
    const cartoes = all<{ front: string; categoria: string | null }>(db, 'SELECT f.front, k.name AS categoria FROM study_flashcards f LEFT JOIN study_card_categories k ON k.id = f.categoryId WHERE f.topicId = ? ORDER BY f.id', [topicId])
    return { ...c, aula, u, nota, cartoes, proj: projecao(db, topicId) }
  })
  const md = mdParaContexto((JSON.parse(ctx.aula.content) as { conteudoMarkdown: string }).conteudoMarkdown)
  const dados = {
    idioma_explicacao: ctx.perfil.idiomaExplicacao,
    tipo_estudo: ctx.perfil.tipoEstudo,
    idioma_alvo: ctx.perfil.idiomaAlvo,
    perfil_estudante: ctx.perfil.perfil,
    objetivo_formacao: ctx.perfil.objetivoFormacao,
    contexto_curricular: contextoCurricular(ctx.curriculo, ctx.u.id, { numero: ctx.ativa.version, aprovadaEm: ctx.ativa.approvedAt }),
    especificacao_modulo: especificacaoAula(ctx.u),
    aula_referencia: md,
    notas_autorais: ctx.nota?.trim() ? ctx.nota : null,
    estado_aprendizagem: recorteEstado(ctx.curriculo, ctx.u.id, ctx.mapa, ctx.proj),
    cartoes_existentes: ctx.cartoes.map((c) => ({ frente: c.front, categoria: c.categoria })),
    pedido_estudante: o.pedido?.trim() ? o.pedido.trim() : null,
    fontes_disponiveis: ctx.perfil.fontes
  }
  return iniciarV2({
    operacao: 'pratica',
    topicId,
    requestKey: `pratica:${ctx.aula.uid}`,
    alvo: ctx.aula.uid,
    dados,
    contrato: null,
    promptId: 'material-pratica.v1',
    timeoutMs: 30 * MIN,
    forcarNova: o.forcarNova,
    cache: (db, h) => one<{ uid: string }>(db, "SELECT uid FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'pratica' AND inputHash = ? ORDER BY version DESC LIMIT 1", [ctx.aula.uid, h])?.uid ?? null,
    alvoValido: (db) => !!one(db, 'SELECT 1 FROM study_v2_artifacts WHERE id = ?', [aulaArtifactId]),
    materializar: (db, _parsed, bruta, run) => {
      const r = parsePratica(bruta)
      if (!r.ok) return { invalida: { erros: r.erros, avisos: r.avisos } }
      const { artefato, virouAtual } = repo.registrarArtefato(db, { topicId, curriculumId: ctx.ativa.id, unitLocalId: ctx.aula.unitLocalId, unitUid: ctx.aula.uid, kind: 'pratica', content: bruta.trim(), inputHash: run.inputHash, promptId: 'material-pratica.v1', runId: run.id })
      // cartões → sugestões (dedupe pela frente normalizada; nunca sobrescreve cartão existente)
      const existentes = new Set(all<{ front: string }>(db, 'SELECT front FROM study_flashcards WHERE topicId = ?', [topicId]).map((c) => normalizeAnswer(c.front)))
      const no = noDaUnidade(db, topicId, ctx.aula.unitUid)
      const avisos = [...r.avisos]
      for (const c of r.pratica.cartoes) {
        if (existentes.has(normalizeAnswer(c.frente))) {
          avisos.push(`cartão ${c.id} já existe (mesma frente): não duplicado`)
          continue
        }
        existentes.add(normalizeAnswer(c.frente))
        const back = c.contexto ? `${c.verso}\n\n${c.contexto}` : c.verso
        const cardId = insertCard(db, { topicId, nodeId: no, front: c.frente, back, example: c.exemplo, reading: c.leitura, language: ctx.perfil.idiomaAlvo ?? undefined, categoryId: categoriaId(db, c.categoria), status: 'suggested' } as never)
        repo.registrarEvento(db, topicId, { idempotencyKey: `cartao:${artefato.uid}:${c.id}`, origem: 'sistema', payload: { tipo: 'cartao-sugerido', artefatoUid: artefato.uid, itemId: c.id, cardId } })
      }
      return { resultUid: artefato.uid, avisos, extra: { virouAtual, exercicios: r.pratica.exercicios.length, cartoes: r.pratica.cartoes.length, parser: PARSER_PRATICA_VERSAO } }
    }
  })
}

function projecao(db: Conexao, topicId: number): ReturnType<typeof projetar> | null {
  const st = repo.estadoTopico(db, topicId)
  if (!st.activeCurriculumId) return null
  return projetar(repo.eventosDoTopico(db, topicId), repo.criteriosVigentes(db, st.activeCurriculumId), { artefatosSuspensos: artefatosSuspensos(db, topicId) })
}

// ── Leitura protegida (prática, diagnóstico, workshop) ───────────────────────

export interface ItemVisivel {
  id: string
  titulo: string
  modalidade: string
  enunciadoMarkdown: string
  recursos: string[]
  requisitosExternos: string[]
  competenciaDescrita: string | null
  temPista: boolean
  /** Pista: só depois de pedida (o pedido registra apoio). */
  pista: string | null
  /** Solução/gabarito (prática) ou guia do avaliador (diagnóstico/workshop): só depois de revelada. */
  solucao: string | null
  /** Apoios do diagnóstico/workshop: só depois de uma tentativa. */
  apoios: string[] | null
  indisponivel: boolean
  /** Etapa ainda bloqueada (workshop sequencial): nada do conteúdo é enviado. */
  bloqueada: boolean
  criteriosMedidos: { uid: string; localId: string; texto: string }[]
  criteriosDisponiveis: { uid: string; localId: string; texto: string }[]
  associacaoEditavel: boolean
  tentativas: { uid: string; answer: string; condition: string; createdAt: string; feedback: { markdown: string; resultados: { criterio: string; resultado: string; formativo: boolean; feedbackMarkdown: string }[]; incertezas: string[] } | null; avaliando: boolean }[]
  proximaCondicao: Condicao
}

export interface MaterialProtegido {
  id: number
  uid: string
  kind: repo.ArtifactRow['kind']
  version: number
  atual: boolean
  unitUid: string
  unitLocalId: string
  aulaUid: string | null
  apresentacaoMarkdown: string
  entregaMarkdown: string | null
  pendencias: string[]
  orientacoesMarkdown: string | null
  itens: ItemVisivel[]
  cartoes: { id: number; front: string; back: string; categoria: string | null; reading: string | null; example: string | null; status: string }[]
  semCartoesMotivo: string | null
  sequencial: boolean
  sequenciaAviso: string | null
}

const MARCAS_PLAN = /(will be created|will be destroyed|must be replaced|will be updated in-place|Plan:\s*\d+ to add|to add, \d+ to change|# \S+ (?:will|must) be)/i

/** Monta a visão protegida: nada reservado sai antes da ação que o libera. */
export async function abrirMaterial(artifactId: number): Promise<MaterialProtegido> {
  return tx((db) => {
    const a = repo.artefato(db, artifactId)
    if (!['pratica', 'diagnostico', 'workshop'].includes(a.kind)) throw new StudyError('Material sem itens.')
    const eventos = repo.eventosDoTopico(db, a.topicId)
    const tts = repo.tentativas(db, a.id)
    const feedbacks = eventos.filter((e) => e.payload.tipo === 'feedback')
    const runsAvaliando = new Set(all<{ requestKey: string }>(db, "SELECT requestKey FROM study_v2_runs WHERE topicId = ? AND operation = 'avaliacao' AND status = 'running'", [a.topicId]).map((r) => r.requestKey))
    const marcado = (tipo: string, tarefaId: string): boolean => eventos.some((e) => e.payload.tipo === tipo && (e.payload as { artefatoUid: string }).artefatoUid === a.uid && (e.payload as { tarefaId: string }).tarefaId === tarefaId)
    const ctx = ctxTopico(db, a.topicId)
    const crits = repo.criteriosVigentes(db, ctx.ativa.id)
    const unitUid = a.kind === 'pratica' ? aulaDaPratica(db, a).unitUid : a.unitUid
    const { u } = repo.unidadePorUid(ctx.curriculo, ctx.mapa, unitUid)
    const disponiveis = crits.filter((c) => c.donoUid === unitUid).map((c) => ({ uid: c.uid, localId: c.localId, texto: u.criteriosDominio[Number(c.localId.split('/c')[1]) - 1] ?? '' }))
    const assoc = a.kind === 'pratica' ? associacoes(eventos, a.uid) : new Map<string, RefCriterio[]>()
    const tentativasDo = (id: string): ItemVisivel['tentativas'] =>
      tts
        .filter((t) => t.taskId === id)
        .map((t) => {
          const fb = feedbacks.filter((e) => (e.payload as { tentativaUid: string }).tentativaUid === t.uid).pop()
          const p = fb?.payload as { feedbackMarkdown: string; resultados: { criterio: string; resultado: string; formativo: boolean; feedbackMarkdown: string }[]; incertezas: string[] } | undefined
          return { uid: t.uid, answer: t.answer, condition: t.condition, createdAt: t.createdAt, feedback: p ? { markdown: p.feedbackMarkdown, resultados: p.resultados, incertezas: p.incertezas } : null, avaliando: runsAvaliando.has(`avaliacao:${t.uid}`) }
        })
    const atual = (a.kind === 'pratica' ? one<{ artifactId: number }>(db, "SELECT artifactId FROM study_v2_current WHERE unitUid = ? AND kind = 'pratica'", [a.unitUid]) : repo.artefatoAtual(db, a.unitUid, a.kind) ? { artifactId: repo.artefatoAtual(db, a.unitUid, a.kind)!.id } : null)?.artifactId === a.id
    if (a.kind === 'pratica') {
      const p = praticaDe(a)
      const cardIds = eventos.filter((e) => e.payload.tipo === 'cartao-sugerido' && e.payload.artefatoUid === a.uid).map((e) => (e.payload as { cardId: number }).cardId)
      const cartoes = cardIds.length ? all<MaterialProtegido['cartoes'][number]>(db, `SELECT f.id, f.front, f.back, k.name AS categoria, f.reading, f.example, f.status FROM study_flashcards f LEFT JOIN study_card_categories k ON k.id = f.categoryId WHERE f.id IN (${cardIds.map(() => '?').join(',')}) ORDER BY f.id`, cardIds) : []
      return {
        id: a.id,
        uid: a.uid,
        kind: a.kind,
        version: a.version,
        atual,
        unitUid,
        unitLocalId: a.unitLocalId,
        aulaUid: a.unitUid,
        apresentacaoMarkdown: p.preparacaoMarkdown,
        entregaMarkdown: null,
        pendencias: p.lacunasMarkdown ? [p.lacunasMarkdown] : [],
        orientacoesMarkdown: null,
        sequencial: false,
        sequenciaAviso: null,
        semCartoesMotivo: p.semCartoesMotivo,
        cartoes,
        itens: p.exercicios.map((e) => {
          const medidos = (assoc.get(e.id) ?? []).map((r) => disponiveis.find((d) => d.uid === r.uid)).filter((x): x is NonNullable<typeof x> => !!x)
          return {
            id: e.id,
            titulo: e.titulo,
            modalidade: 'texto',
            enunciadoMarkdown: e.enunciadoMarkdown,
            recursos: [],
            requisitosExternos: [],
            competenciaDescrita: e.competenciaDescrita,
            temPista: !!e.pistaMarkdown,
            pista: marcado('pista', e.id) ? e.pistaMarkdown : null,
            solucao: marcado('solucao-revelada', e.id) ? e.gabaritoMarkdown : null,
            apoios: null,
            indisponivel: marcado('tarefa-indisponivel', e.id),
            bloqueada: false,
            criteriosMedidos: medidos,
            criteriosDisponiveis: disponiveis,
            associacaoEditavel: !tts.some((t) => t.taskId === e.id),
            tentativas: tentativasDo(e.id),
            proximaCondicao: condicaoDaTentativa(eventos, a.uid, e.id)
          }
        })
      }
    }
    const s = JSON.parse(a.content) as SaidaExecucao
    const sequencial = a.kind === 'workshop'
    const concluida = (id: string): boolean => tts.some((t) => t.taskId === id) || marcado('tarefa-indisponivel', id)
    const primeiraAberta = s.tarefas.findIndex((t) => !concluida(t.id))
    const todas = s.tarefas.every((t) => concluida(t.id))
    const t0 = s.tarefas[0]
    const sequenciaAviso = sequencial && t0 && MARCAS_PLAN.test(`${t0.enunciadoMarkdown}\n${t0.recursos.join('\n')}\n${s.apresentacaoMarkdown}`) ? 'A primeira etapa já mostra saída de plan: a sequência previsão → plan não está garantida neste material (gere uma nova versão).' : null
    return {
      id: a.id,
      uid: a.uid,
      kind: a.kind,
      version: a.version,
      atual,
      unitUid,
      unitLocalId: a.unitLocalId,
      aulaUid: null,
      apresentacaoMarkdown: s.apresentacaoMarkdown,
      entregaMarkdown: s.entregaMarkdown,
      pendencias: s.pendencias,
      orientacoesMarkdown: todas ? s.orientacoesAposTentativaMarkdown : null,
      sequencial,
      sequenciaAviso,
      semCartoesMotivo: null,
      cartoes: [],
      itens: s.tarefas.map((t, i) => {
        const bloqueada = sequencial && primeiraAberta >= 0 && i > primeiraAberta
        const tentou = tts.some((x) => x.taskId === t.id)
        return {
          id: t.id,
          titulo: '',
          modalidade: t.modalidade,
          enunciadoMarkdown: bloqueada ? '' : t.enunciadoMarkdown,
          recursos: bloqueada ? [] : t.recursos,
          requisitosExternos: bloqueada ? [] : t.requisitosExternos,
          competenciaDescrita: null,
          temPista: false,
          pista: null,
          solucao: !bloqueada && marcado('solucao-revelada', t.id) ? t.guiaAvaliadorMarkdown : null,
          apoios: !bloqueada && tentou ? t.apoiosAposTentativa : null,
          indisponivel: marcado('tarefa-indisponivel', t.id),
          bloqueada,
          criteriosMedidos: bloqueada ? [] : t.criterios.map((c) => disponiveis.find((d) => d.uid === c.referencia) ?? { uid: c.referencia, localId: '?', texto: '' }),
          criteriosDisponiveis: [],
          associacaoEditavel: false,
          tentativas: bloqueada ? [] : tentativasDo(t.id),
          proximaCondicao: condicaoDaTentativa(eventos, a.uid, t.id)
        }
      })
    }
  })
}

function itemDoMaterial(db: Conexao, a: repo.ArtifactRow, itemId: string): { modalidade: Modalidade; criterios: RefCriterio[]; enunciado: string; guia: string; pista: string | null; recursos: string[]; requisitos: string[]; indicadores: Record<string, { indicadores: string[]; evidenciaMinima: string; limites: string }> } {
  const eventos = repo.eventosDoTopico(db, a.topicId)
  const fp = (uid: string): string | null => one<{ fingerprint: string }>(db, "SELECT fingerprint FROM study_v2_curriculum_map WHERE entityUid = ? AND kind = 'criterio' ORDER BY id DESC LIMIT 1", [uid])?.fingerprint ?? null
  if (a.kind === 'pratica') {
    const e = praticaDe(a).exercicios.find((x) => x.id === itemId)
    if (!e) throw new StudyError('Exercício inexistente.')
    return { modalidade: 'texto', criterios: associacoes(eventos, a.uid).get(itemId) ?? [], enunciado: e.enunciadoMarkdown, guia: e.gabaritoMarkdown, pista: e.pistaMarkdown, recursos: [], requisitos: [], indicadores: {} }
  }
  const s = JSON.parse(a.content) as SaidaExecucao
  const t = s.tarefas.find((x) => x.id === itemId)
  if (!t) throw new StudyError('Tarefa inexistente.')
  return {
    modalidade: t.modalidade,
    criterios: t.criterios.map((c) => ({ uid: c.referencia, fingerprint: fp(c.referencia) ?? '' })).filter((c) => c.fingerprint),
    enunciado: t.enunciadoMarkdown,
    guia: t.guiaAvaliadorMarkdown,
    pista: null,
    recursos: t.recursos,
    requisitos: t.requisitosExternos,
    indicadores: Object.fromEntries(t.criterios.map((c) => [c.referencia, { indicadores: c.indicadores, evidenciaMinima: c.evidenciaMinima, limites: c.limites }]))
  }
}

function exigirLiberado(db: Conexao, a: repo.ArtifactRow, itemId: string): void {
  if (a.kind !== 'workshop') return
  const s = JSON.parse(a.content) as SaidaExecucao
  const i = s.tarefas.findIndex((t) => t.id === itemId)
  const eventos = repo.eventosDoTopico(db, a.topicId)
  const tts = repo.tentativas(db, a.id)
  for (const t of s.tarefas.slice(0, Math.max(0, i))) {
    const ok = tts.some((x) => x.taskId === t.id) || eventos.some((e) => e.payload.tipo === 'tarefa-indisponivel' && e.payload.artefatoUid === a.uid && e.payload.tarefaId === t.id)
    if (!ok) throw new StudyError('Conclua a etapa anterior do workshop primeiro (previsão antes do plan).')
  }
}

// ── Ações do estudante ───────────────────────────────────────────────────────

export async function pedirPista(artifactId: number, itemId: string): Promise<MaterialProtegido> {
  await tx((db) => {
    const a = repo.artefato(db, artifactId)
    exigirLiberado(db, a, itemId)
    const it = itemDoMaterial(db, a, itemId)
    if (!it.pista) throw new StudyError('Este item não tem pista.')
    repo.registrarEvento(db, a.topicId, { idempotencyKey: `pista:${a.uid}:${itemId}`, origem: 'estudante', payload: { tipo: 'pista', artefatoUid: a.uid, tarefaId: itemId, origem: 'material' } })
  })
  return abrirMaterial(artifactId)
}

/** Revelar solução/guia: ação explícita (o cliente confirma). Daqui em diante, tentativas = solucao-visivel. */
export async function revelarSolucao(artifactId: number, itemId: string): Promise<MaterialProtegido> {
  await tx((db) => {
    const a = repo.artefato(db, artifactId)
    exigirLiberado(db, a, itemId)
    itemDoMaterial(db, a, itemId)
    repo.registrarEvento(db, a.topicId, { idempotencyKey: `solucao:${a.uid}:${itemId}`, origem: 'estudante', payload: { tipo: 'solucao-revelada', artefatoUid: a.uid, tarefaId: itemId } })
  })
  return abrirMaterial(artifactId)
}

export async function marcarIndisponivel(artifactId: number, itemId: string, motivo: 'recurso' | 'desistencia'): Promise<MaterialProtegido> {
  await tx((db) => {
    const a = repo.artefato(db, artifactId)
    exigirLiberado(db, a, itemId)
    itemDoMaterial(db, a, itemId)
    repo.registrarEvento(db, a.topicId, { idempotencyKey: `indisponivel:${a.uid}:${itemId}`, origem: 'estudante', payload: { tipo: 'tarefa-indisponivel', artefatoUid: a.uid, tarefaId: itemId, motivo } })
  })
  return abrirMaterial(artifactId)
}

/** Associação exercício ↔ critério real da unidade, confirmada pelo estudante (antes da primeira tentativa). */
export async function associarCriterio(artifactId: number, itemId: string, criterioUid: string, ativa: boolean): Promise<MaterialProtegido> {
  await tx((db) => {
    const a = repo.artefato(db, artifactId)
    if (a.kind !== 'pratica') throw new StudyError('Associação só em exercícios de prática.')
    itemDoMaterial(db, a, itemId)
    if (repo.tentativas(db, a.id).some((t) => t.taskId === itemId)) throw new StudyError('Defina o que o exercício mede antes de responder.')
    const ctx = ctxTopico(db, a.topicId)
    const unitUid = aulaDaPratica(db, a).unitUid
    const c = repo.criteriosVigentes(db, ctx.ativa.id).find((x) => x.uid === criterioUid && x.donoUid === unitUid)
    if (!c) throw new StudyError('Critério não pertence a esta unidade na versão ativa.')
    const n = (one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_events WHERE type = 'associacao-criterio' AND topicId = ?", [a.topicId])?.n ?? 0) + 1
    repo.registrarEvento(db, a.topicId, { idempotencyKey: `assoc:${a.uid}:${itemId}:${criterioUid}:${n}`, origem: 'estudante', payload: { tipo: 'associacao-criterio', artefatoUid: a.uid, tarefaId: itemId, criterio: { uid: c.uid, fingerprint: c.fingerprint }, ativa } })
  })
  return abrirMaterial(artifactId)
}

/**
 * Resposta a um item (prática, diagnóstico ou workshop): tentativa IMUTÁVEL com a condição decidida
 * pelo servidor. Autoavaliação opcional é DECLARADA (nunca promove). Dificuldade declarada gera
 * sugestão de retomada apontando a aula pertinente (não o próprio diagnóstico).
 */
export async function responder(d: { artifactId: number; itemId: string; answer: string; idempotencyKey: string; autoavaliacao: 'consegui' | 'parcial' | 'nao-consegui' | 'pulei' | null }): Promise<{ material: MaterialProtegido; tentativaUid: string }> {
  const uid = await tx((db) => {
    const a = repo.artefato(db, d.artifactId)
    exigirLiberado(db, a, d.itemId)
    const it = itemDoMaterial(db, a, d.itemId)
    const eventos = repo.eventosDoTopico(db, a.topicId)
    const condicao = condicaoDaTentativa(eventos, a.uid, d.itemId)
    const execucao = it.modalidade === 'execucao' ? 'declarada' : 'nao-se-aplica'
    const tent = repo.registrarTentativa(db, { topicId: a.topicId, artifactId: a.id, taskId: d.itemId, idempotencyKey: d.idempotencyKey, answer: d.answer, condition: condicao, modality: it.modalidade, execution: execucao })
    if (!tent.nova) return tent.uid
    const unitUid = a.kind === 'pratica' ? aulaDaPratica(db, a).unitUid : a.unitUid
    repo.registrarEvento(db, a.topicId, { idempotencyKey: `tentativa:${tent.uid}`, origem: 'estudante', payload: { tipo: 'tentativa', tentativaUid: tent.uid, artefatoUid: a.uid, tarefaId: d.itemId, unidadeUid: unitUid, criterios: it.criterios, condicao, modalidade: it.modalidade, execucao } })
    if (d.autoavaliacao) {
      for (const c of it.criterios) repo.registrarEvento(db, a.topicId, { idempotencyKey: `auto:${tent.uid}:${c.uid}`, origem: 'estudante', payload: { tipo: 'autoavaliacao', tentativaUid: tent.uid, criterio: c, resultado: d.autoavaliacao, observacao: '' } })
      if (d.autoavaliacao === 'nao-consegui' || d.autoavaliacao === 'parcial') sugerirRetomada(db, a.topicId, unitUid, { tarefa: d.itemId, criterios: it.criterios.map((c) => c.uid), motivo: 'O estudante registrou dificuldade nesta tarefa.', origem: a.kind })
    }
    return tent.uid
  })
  return { material: await abrirMaterial(d.artifactId), tentativaUid: uid }
}

/** Sugestão de retomada (pendente, deduplicada), apontando as aulas pertinentes da versão ativa. */
export function sugerirRetomada(db: Conexao, topicId: number, unitUid: string, info: { tarefa: string | null; criterios: string[]; motivo: string; origem: string }): void {
  const fingerprint = `v2-retomada:${unitUid}:${info.tarefa ?? info.criterios.join(',')}`
  if (one(db, "SELECT 1 FROM study_suggestions WHERE topicId = ? AND fingerprint = ? AND status = 'pending'", [topicId, fingerprint])) return
  const ctx = ctxTopico(db, topicId)
  const { u, localId } = repo.unidadePorUid(ctx.curriculo, ctx.mapa, unitUid)
  const aulas = u.tipo === 'aula' ? [{ localId, titulo: u.titulo }] : unidadesDeRetomada(ctx.curriculo, localId).map((x) => ({ localId: x.id, titulo: x.titulo }))
  const uids = aulas.map((x) => ctx.mapa.find((e) => e.tipo === 'unidade' && e.localId === x.localId)?.uid).filter(Boolean)
  exec(db, "INSERT INTO study_suggestions (topicId, nodeId, kind, fingerprint, payload, status, createdAt) VALUES (?, ?, 'v2-retomada', ?, ?, 'pending', ?)", [
    topicId,
    noDaUnidade(db, topicId, unitUid),
    fingerprint,
    JSON.stringify({ unidadeUid: unitUid, unidadesRetomada: uids, aulasRetomada: aulas, tarefa: info.tarefa, criterios: info.criterios, origem: info.origem, motivo: `${info.motivo} Sugestão: retomar ${aulas.map((a) => a.localId).join(', ') || 'a própria unidade'}; nada foi alterado no currículo.` }),
    nowIso()
  ])
}

// ── F5: Learning Assessor ────────────────────────────────────────────────────

/** Avalia UMA tentativa (explícito). Reavaliação substitui as avaliações anteriores da mesma tentativa. */
export async function avaliarTentativa(tentativaUid: string, o: { forcarNova?: boolean } = {}): Promise<InicioV2> {
  const ctx = await read((db) => {
    const t = one<{ uid: string; artifactId: number; taskId: string; answer: string; condition: Condicao; modality: Modalidade; topicId: number }>(db, 'SELECT uid, artifactId, taskId, answer, condition, modality, topicId FROM study_v2_attempts WHERE uid = ?', [tentativaUid])
    if (!t) throw new StudyError('Tentativa não encontrada.')
    const a = repo.artefato(db, t.artifactId)
    const it = itemDoMaterial(db, a, t.taskId)
    const c = ctxTopico(db, t.topicId)
    const crits = repo.criteriosVigentes(db, c.ativa.id)
    const unitUid = a.kind === 'pratica' ? aulaDaPratica(db, a).unitUid : a.unitUid
    const { u } = repo.unidadePorUid(c.curriculo, c.mapa, unitUid)
    const textoCrit = (uid: string): string => {
      const v = crits.find((x) => x.uid === uid)
      if (!v) return ''
      if (v.donoTipo === 'unidade') return unidadesEmOrdem(c.curriculo).find((x) => x.u.id === v.localId.split('/c')[0])?.u.criteriosDominio[Number(v.localId.split('/c')[1]) - 1] ?? ''
      if (v.donoTipo === 'final') return c.curriculo.entregaFinal.criterios[Number(v.localId.split('/c')[1]) - 1] ?? ''
      return c.curriculo.competencias.find((k) => `${k.id}/dominio` === v.localId)?.evidenciaDominio ?? ''
    }
    const eventos = repo.eventosDoTopico(db, t.topicId)
    const pistaUsada = eventos.some((e) => e.payload.tipo === 'pista' && e.payload.artefatoUid === a.uid && e.payload.tarefaId === t.taskId)
    const aula = a.kind === 'pratica' ? aulaDaPratica(db, a) : null
    return { t, a, it, unitUid, u, textoCrit, pistaUsada, aula, crits }
  })
  const formativo = `fm-${ctx.t.taskId}`
  const reais = ctx.it.criterios.filter((c) => ctx.crits.some((x) => x.uid === c.uid && x.fingerprint === c.fingerprint))
  const criterios = [
    ...reais.map((c) => ({ referencia: c.uid, criterio: ctx.textoCrit(c.uid), ...(ctx.it.indicadores[c.uid] ?? {}) })),
    ...(ctx.a.kind === 'pratica' ? [{ referencia: formativo, criterio: 'Critérios observáveis de sucesso descritos no gabarito comentado deste exercício (avaliação formativa: não mede um critério de domínio da unidade).' }] : [])
  ]
  if (!criterios.length) throw new StudyError('Esta tarefa não tem critério verificável associado.')
  const referencias = criterios.map((c) => c.referencia)
  const dados = {
    idioma_explicacao: 'pt-BR',
    tipo_estudo: 'engenharia',
    idioma_alvo: null as string | null,
    tentativa_id: ctx.t.uid,
    tarefa: { enunciado: ctx.it.enunciado, recursos: ctx.it.recursos, requisitosExternos: ctx.it.requisitos, apoiosUsados: ctx.pistaUsada ? ['pista do material pedida antes da resposta'] : [], condicao: ctx.t.condition, modalidade: ctx.t.modality },
    guia_avaliador: ctx.it.guia,
    criterios,
    artefatos_resposta: [{ id: 'resposta', modalidade: ctx.t.modality, origem: 'texto digitado pelo estudante no rickOS', condicao: ctx.t.condition, conteudo: ctx.t.answer, limitacoes: ctx.t.modality === 'texto' ? [] : ['resposta registrada como texto: não comprova áudio, fala ou execução observada'] }],
    aula_referencia: ctx.aula ? mdParaContexto((JSON.parse(ctx.aula.content) as { conteudoMarkdown: string }).conteudoMarkdown) : null
  }
  const perfil = await read((db) => repo.perfilVigente(db, ctx.t.topicId).perfil)
  dados.idioma_explicacao = perfil.idiomaExplicacao
  dados.tipo_estudo = perfil.tipoEstudo
  dados.idioma_alvo = perfil.idiomaAlvo
  return iniciarV2({
    operacao: 'avaliacao',
    topicId: ctx.t.topicId,
    requestKey: `avaliacao:${ctx.t.uid}`,
    alvo: ctx.t.uid,
    dados,
    contrato: 'learning-assessor.v1',
    promptId: 'learning-assessor.v1',
    timeoutMs: 15 * MIN,
    forcarNova: o.forcarNova,
    cache: (db, h) => (one(db, "SELECT 1 FROM study_v2_runs WHERE requestKey = ? AND inputHash = ? AND status = 'ok'", [`avaliacao:${ctx.t.uid}`, h]) ? ctx.t.uid : null),
    alvoValido: () => true,
    materializar: (db, parsed, _b, run) => {
      const v = validarSaidaAvaliacao(parsed, { tentativaId: ctx.t.uid, referencias, artefatos: { resposta: ctx.t.answer } })
      if (!v.ok) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const s = parsed as SaidaAvaliacao
      const eventos = repo.eventosDoTopico(db, ctx.t.topicId)
      for (const r of s.resultados) {
        const real = reais.find((c) => c.uid === r.criterioRef)
        if (!real) continue // formativo: só feedback, nunca evento de domínio
        const anterior = eventos.filter((e) => e.payload.tipo === 'avaliacao' && e.payload.tentativaUid === ctx.t.uid && e.payload.criterio.uid === real.uid).pop()
        repo.registrarEvento(db, ctx.t.topicId, {
          idempotencyKey: `avaliacao:${ctx.t.uid}:${real.uid}:${run.id}`,
          origem: 'avaliador-ia',
          supersedesUid: anterior?.uid ?? null,
          // condição, modalidade e proveniência vêm do SERVIDOR (tentativa registrada), não do modelo
          payload: { tipo: 'avaliacao', tentativaUid: ctx.t.uid, criterio: real, resultado: r.resultado, condicao: ctx.t.condition, avaliador: { tipo: 'ia', versao: 'learning-assessor.v1' }, evidencias: r.evidencias.map((e) => ({ artefatoId: e.artefatoId, trechoLiteral: e.trechoLiteral })), limites: r.limites, artefatoUid: ctx.a.uid, tarefaId: ctx.t.taskId, modalidade: ctx.t.modality }
        })
      }
      repo.registrarEvento(db, ctx.t.topicId, {
        idempotencyKey: `feedback:${ctx.t.uid}:${run.id}`,
        origem: 'avaliador-ia',
        payload: { tipo: 'feedback', tentativaUid: ctx.t.uid, runId: run.id, feedbackMarkdown: s.feedbackMarkdown, resultados: s.resultados.map((r) => ({ criterio: r.criterioRef, resultado: r.resultado, formativo: r.criterioRef === formativo, feedbackMarkdown: r.feedbackMarkdown })), incertezas: s.incertezas, saida: s }
      })
      for (const sg of s.sugestoes) if (sg.tipo === 'retomada') sugerirRetomada(db, ctx.t.topicId, ctx.unitUid, { tarefa: ctx.t.taskId, criterios: sg.criterios, motivo: sg.descricao, origem: 'avaliacao' })
      return { resultUid: ctx.t.uid, avisos: v.avisos }
    }
  })
}

// ── F7: workshop ─────────────────────────────────────────────────────────────

export async function gerarWorkshop(topicId: number, unitUid: string, o: { forcarNova?: boolean; pedido?: string | null } = {}): Promise<InicioV2> {
  const ctx = await read((db) => {
    const c = ctxTopico(db, topicId)
    const { u, localId } = repo.unidadePorUid(c.curriculo, c.mapa, unitUid)
    if (u.tipo !== 'workshop') throw new StudyError('Esta unidade não é um workshop.')
    // artefatos anteriores: versões ATUAIS das aulas pré-requisito (referência + recorte de títulos)
    const anteriores = u.preRequisitos
      .map((pid) => {
        const uid = c.mapa.find((e) => e.tipo === 'unidade' && e.localId === pid)?.uid
        const a = uid ? repo.artefatoAtual(db, uid, 'aula') : null
        if (!a) return null
        const md = (JSON.parse(a.content) as { conteudoMarkdown: string }).conteudoMarkdown
        return { unidade: pid, tipo: 'aula', versaoId: a.uid, resumo: md.split('\n').filter((l) => /^#{1,3}\s/.test(l)).slice(0, 20).join('\n') }
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
    return { ...c, u, localId, anteriores, proj: projecao(db, topicId) }
  })
  const { dados, referencias } = dadosExecucaoUnidade(ctx.perfil, ctx.curriculo, ctx.localId, ctx.mapa, ctx.proj, { numero: ctx.ativa.version, aprovadaEm: ctx.ativa.approvedAt }, ctx.anteriores, o.pedido ?? null)
  return iniciarV2({
    operacao: 'workshop',
    topicId,
    requestKey: `workshop:${unitUid}`,
    alvo: ctx.ativa.uid,
    dados,
    contrato: 'unit-execution.v1',
    promptId: 'workshop-designer.v1',
    timeoutMs: 30 * MIN,
    forcarNova: o.forcarNova,
    cache: (db, h) => one<{ uid: string }>(db, "SELECT uid FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'workshop' AND inputHash = ? ORDER BY version DESC LIMIT 1", [unitUid, h])?.uid ?? null,
    alvoValido: (db) => repo.estadoTopico(db, topicId).activeCurriculumId === ctx.ativa.id,
    materializar: (db, parsed, bruta, run) => {
      const v = validarSaidaExecucao(parsed, { tipo: 'workshop', unidadeId: ctx.localId, referencias })
      if (!v.ok) return { invalida: { erros: v.erros, avisos: v.avisos } }
      const s = parsed as SaidaExecucao
      const avisos = [...v.avisos]
      if (s.tarefas[0] && MARCAS_PLAN.test(`${s.tarefas[0].enunciadoMarkdown}\n${s.tarefas[0].recursos.join('\n')}`)) avisos.push('primeira etapa contém saída de plan: sequência previsão → plan não garantida')
      const r = repo.registrarArtefato(db, { topicId, curriculumId: ctx.ativa.id, unitLocalId: ctx.localId, unitUid, kind: 'workshop', content: bruta.trim(), inputHash: run.inputHash, promptId: 'workshop-designer.v1', runId: run.id })
      return { resultUid: r.artefato.uid, avisos, extra: { virouAtual: r.virouAtual, etapas: s.tarefas.length } }
    }
  })
}

export async function aprovarCartoes(cardIds: number[]): Promise<void> {
  await tx((db) => {
    for (const id of cardIds) exec(db, "UPDATE study_flashcards SET status = 'active' WHERE id = ? AND status = 'suggested'", [id])
  })
}

export async function recusarCartoes(cardIds: number[]): Promise<void> {
  await tx((db) => {
    for (const id of cardIds) exec(db, "DELETE FROM study_flashcards WHERE id = ? AND status = 'suggested'", [id])
  })
}

export async function versoesDaPratica(aulaUid: string): Promise<{ id: number; version: number; createdAt: string; atual: boolean }[]> {
  return read((db) => {
    const atual = one<{ artifactId: number }>(db, "SELECT artifactId FROM study_v2_current WHERE unitUid = ? AND kind = 'pratica'", [aulaUid])?.artifactId
    return all<{ id: number; version: number; createdAt: string }>(db, "SELECT id, version, createdAt FROM study_v2_artifacts WHERE unitUid = ? AND kind = 'pratica' ORDER BY version DESC", [aulaUid]).map((a) => ({ ...a, atual: a.id === atual }))
  })
}
