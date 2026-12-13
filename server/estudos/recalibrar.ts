import { tt } from '../i18n'
import { SCHEMA_RECALIBRAR } from '../../shared/prompts/estudos/pedagogia/schemas'
import type { ParamsTutor } from '../../shared/prompts/estudos/masterclass'
import type { RecalAjuste, RecalibracaoView, RunRow, StartMode } from '../../shared/estudos'
import { assinatura, briefingDoPlano, cabecalhoTopico, idiomaDe, secaoPontoDePartida } from './contexto'
import { treeOrder, updateTopic, type NodeRow, type TopicRow } from './repo'
import { all, exec, nowIso, one, read, StudyError, tx } from './sql'
import { startRun, textoAbertura } from './tutor'
import { type Conexao } from '../database/sql'

/**
 * "Ficou avançado demais" → nova sequência inicial para o roteiro APROVADO (prompt F).
 *  - gerar = 1 chamada; a proposta fica pendente (study_suggestions kind 'recalibracao'), fora do mapa;
 *  - ver o que muda = leitura (zero chamadas);
 *  - aplicar = só com a minha aprovação: a parte de entrada entra ANTES do roteiro atual, os itens
 *    existentes ficam (ou são adiados); remover só vale para item vazio. Nada é duplicado: o plano é o
 *    mesmo, com o ponto de partida atualizado, e a nova primeira aula nasce com a abertura proposta.
 */

interface PlanoRow {
  id: number
  topicId: number
  request: string
  content: string
}

function planoAprovado(db: Conexao, topicId: number): PlanoRow {
  const p = one<PlanoRow>(db, "SELECT id, topicId, request, content FROM study_plans WHERE topicId = ? AND status = 'approved' ORDER BY approvedAt DESC LIMIT 1", [topicId])
  if (!p) throw new StudyError(tt('estudos.semRoteiroAprovado'))
  return p
}

/** O que cada item já tem: nada disso pode ser perdido numa recalibração. */
function conteudoDosNos(db: Conexao, topicId: number): Map<number, { nota: boolean; aula: boolean; progresso: boolean; cartoes: boolean }> {
  const m = new Map<number, { nota: boolean; aula: boolean; progresso: boolean; cartoes: boolean }>()
  const nodes = all<NodeRow>(db, 'SELECT * FROM study_nodes WHERE topicId = ?', [topicId])
  const notas = new Set(all<{ nodeId: number }>(db, "SELECT nodeId FROM study_notes WHERE topicId = ? AND nodeId IS NOT NULL AND TRIM(content) <> ''", [topicId]).map((r) => r.nodeId))
  const aulas = new Set(
    all<{ nodeId: number }>(db, 'SELECT DISTINCT l.nodeId FROM study_lessons l JOIN study_lesson_turns t ON t.lessonId = l.id WHERE l.topicId = ? AND l.nodeId IS NOT NULL', [topicId]).map((r) => r.nodeId)
  )
  const cartoes = new Set(all<{ nodeId: number }>(db, 'SELECT DISTINCT nodeId FROM study_flashcards WHERE topicId = ? AND nodeId IS NOT NULL', [topicId]).map((r) => r.nodeId))
  for (const n of nodes) m.set(n.id, { nota: notas.has(n.id), aula: aulas.has(n.id), progresso: n.status !== 'todo', cartoes: cartoes.has(n.id) })
  return m
}

const temConteudo = (c: { nota: boolean; aula: boolean; progresso: boolean; cartoes: boolean } | undefined): boolean => !!c && (c.nota || c.aula || c.progresso || c.cartoes)

/** Mapa com IDs e o que cada item tem (nota, aula, progresso): o tutor não propõe perder isso. */
function mapaComConteudo(db: Conexao, topicId: number): string {
  const nodes = all<NodeRow>(db, 'SELECT * FROM study_nodes WHERE topicId = ?', [topicId])
  const c = conteudoDosNos(db, topicId)
  const by = new Map(nodes.map((n) => [n.id, n]))
  const depth = (n: NodeRow): number => {
    let d = 0
    let x: NodeRow | undefined = n
    while (x?.parentId != null && by.has(x.parentId) && d < 20) {
      x = by.get(x.parentId)
      d++
    }
    return d
  }
  const ordem = treeOrder(nodes)
  if (!ordem.length) return '(mapa vazio)'
  return ordem
    .map((n) => {
      const k = c.get(n.id)
      const marcas = [n.status === 'done' ? 'concluído' : n.status === 'doing' ? 'em andamento' : '', k?.nota ? 'tem nota' : '', k?.aula ? 'tem aula' : '', k?.cartoes ? 'tem cartões' : '']
        .filter(Boolean)
        .join(', ')
      return `${'  '.repeat(depth(n))}- [id ${n.id}] ${n.title}${marcas ? ` (${marcas})` : ''}`
    })
    .join('\n')
}

export async function startRecalibrar(topicId: number, pedido: string, ponto?: { startMode?: StartMode | null; startText?: string | null }): Promise<RunRow> {
  // o ponto de partida que eu informar agora fica salvo no tópico (vale para roteiros e aulas)
  if (ponto && ('startMode' in ponto || 'startText' in ponto)) await updateTopic(topicId, { startMode: ponto.startMode ?? null, startText: ponto.startText ?? null })
  const { t, contexto, plano } = await read((db) => {
    const t = one<TopicRow>(db, 'SELECT * FROM study_topics WHERE id = ?', [topicId])
    if (!t) throw new StudyError(tt('estudos.topicoNaoEncontrado'))
    const plano = planoAprovado(db, topicId)
    const contexto = [
      cabecalhoTopico(t),
      secaoPontoDePartida(t),
      `## Briefing do roteiro aprovado\n${briefingDoPlano({ ...plano, status: 'approved' })}`,
      `## Mapa atual (com IDs e o que cada item já tem)\n${mapaComConteudo(db, topicId)}`
    ].join('\n\n')
    return { t, contexto, plano }
  })
  const texto = (pedido ?? '').trim() || 'Ficou avançado demais para o que consigo fazer hoje.'
  const params: ParamsTutor = { ...idiomaDe(t), contexto, pedido: texto }
  return startRun({
    operation: 'recalibrar',
    chamada: 'estudos.recalibrar',
    topicId,
    nodeId: null,
    requestKey: `recalibrar:${topicId}`,
    params,
    signature: assinatura(texto, contexto),
    schema: SCHEMA_RECALIBRAR,
    timeoutMs: 15 * 60_000,
    apply: (db, parsed, run, isLatest) => {
      const p = parsed as { entrada?: { modulos?: unknown[] }; ajustes?: unknown[]; abertura?: unknown }
      if (!p || !Array.isArray(p.entrada?.modulos) || !Array.isArray(p.ajustes)) throw Object.assign(new Error(tt('estudos.respostaInvalida')), { invalid: true })
      if (!isLatest) return
      exec(db, "UPDATE study_suggestions SET status = 'superseded', decidedAt = ? WHERE topicId = ? AND kind = 'recalibracao' AND status = 'pending'", [nowIso(), topicId])
      exec(db, "INSERT INTO study_suggestions (topicId, nodeId, kind, fingerprint, payload, status, runId, baseSignature, createdAt) VALUES (?, NULL, 'recalibracao', ?, ?, 'pending', ?, ?, ?)", [
        topicId,
        `recalibracao:${run.id}`,
        JSON.stringify({ ...(parsed as object), planId: plano.id, pedido: texto }),
        run.id,
        assinatura(mapaComConteudo(db, topicId)),
        nowIso()
      ])
    }
  })
}

interface Proposta {
  diagnostico: string
  pontoDePartida: Record<string, unknown>
  entrada: { titulo: string; porque: string; modulos: { titulo: string; minutos?: number | null; perguntaCentral?: string; [k: string]: unknown }[] }
  ajustes: { id: number; acao: 'manter' | 'adiar' | 'remover'; motivo: string }[]
  abertura: { titulo?: string; situacao?: string; aula?: string; primeiroPasso?: string; pergunta?: string }
  planId: number
  pedido: string
}

/** Proposta pendente + o que muda no mapa atual (zero chamadas). */
export async function getRecalibracao(topicId: number): Promise<RecalibracaoView | null> {
  return read((db) => {
    const s = one<{ id: number; payload: string; createdAt: string; baseSignature: string | null }>(
      db,
      "SELECT id, payload, createdAt, baseSignature FROM study_suggestions WHERE topicId = ? AND kind = 'recalibracao' AND status = 'pending' ORDER BY id DESC LIMIT 1",
      [topicId]
    )
    if (!s) return null
    const p = JSON.parse(s.payload) as Proposta
    const nodes = new Map(all<NodeRow>(db, 'SELECT * FROM study_nodes WHERE topicId = ?', [topicId]).map((n) => [n.id, n]))
    const cont = conteudoDosNos(db, topicId)
    const ajustes: RecalAjuste[] = p.ajustes
      .filter((a) => nodes.has(a.id))
      .map((a) => {
        const protegido = temConteudo(cont.get(a.id)) || [...nodes.values()].some((n) => n.parentId === a.id)
        // remover item com nota/aula/progresso/filhos nunca: vira adiar
        const acao = a.acao === 'remover' && protegido ? 'adiar' : a.acao
        return { id: a.id, titulo: nodes.get(a.id)!.title, acao, sugerida: a.acao, motivo: a.motivo, protegido }
      })
    return {
      id: s.id,
      createdAt: s.createdAt,
      mapaMudou: s.baseSignature !== assinatura(mapaComConteudo(db, topicId)),
      diagnostico: p.diagnostico,
      pedido: p.pedido,
      pontoDePartida: p.pontoDePartida as RecalibracaoView['pontoDePartida'],
      entrada: { titulo: p.entrada.titulo, porque: p.entrada.porque, modulos: p.entrada.modulos.map((m) => ({ titulo: m.titulo, minutos: m.minutos ?? null, perguntaCentral: m.perguntaCentral ?? '' })) },
      ajustes,
      intactos: [...nodes.values()].filter((n) => !ajustes.some((a) => a.id === n.id)).length,
      aberturaMd: textoAbertura(p.abertura)
    }
  })
}

function descricaoModulo(m: Record<string, unknown>): string | null {
  const l: string[] = []
  const s = (k: string): string => (typeof m[k] === 'string' ? String(m[k]).trim() : '')
  if (m.opcional) l.push('_(aprofundamento opcional)_')
  if (s('perguntaCentral')) l.push(`**Pergunta central:** ${s('perguntaCentral')}`)
  if (Array.isArray(m.conceitos) && m.conceitos.length) l.push(`**Conceitos:** ${(m.conceitos as unknown[]).map(String).join('; ')}`)
  if (s('relacoes')) l.push(`**Relações:** ${s('relacoes')}`)
  if (s('exemplo')) l.push(`**Exemplo:** ${s('exemplo')}`)
  if (s('atividade')) l.push(`**Atividade:** ${s('atividade')}`)
  if (s('perguntaDiagnostica')) l.push(`**Pergunta diagnóstica:** ${s('perguntaDiagnostica')}`)
  if (s('criterioAvanco')) l.push(`**Para avançar:** ${s('criterioAvanco')}`)
  return l.join('\n') || null
}

/**
 * Aplica a proposta (com as minhas escolhas por item). Uma transação: falhou → nada muda.
 * Não duplica a árvore: insere só a parte de entrada; itens existentes ficam onde estão, são adiados
 * (vão para o fim entre os irmãos) ou, se vazios, removidos.
 */
export async function aplicarRecalibracao(suggestionId: number, escolhas: Record<number, 'manter' | 'adiar' | 'remover'> = {}): Promise<{ nodeIds: number[]; lessonId: number | null }> {
  const view = await read((db) => one<{ topicId: number }>(db, "SELECT topicId FROM study_suggestions WHERE id = ? AND kind = 'recalibracao' AND status = 'pending'", [suggestionId]))
  if (!view) throw new StudyError(tt('estudos.sugestaoNaoEncontrada'))
  const atual = await getRecalibracao(view.topicId)
  if (!atual || atual.id !== suggestionId) throw new StudyError(tt('estudos.sugestaoNaoEncontrada'))
  return tx((db) => {
    const s = one<{ payload: string }>(db, 'SELECT payload FROM study_suggestions WHERE id = ?', [suggestionId])!
    const p = JSON.parse(s.payload) as Proposta
    const topicId = view.topicId
    const plano = one<PlanoRow & { status: string }>(db, 'SELECT id, topicId, request, content, status FROM study_plans WHERE id = ?', [p.planId])
    if (!plano || plano.status !== 'approved') throw new StudyError(tt('estudos.semRoteiroAprovado'))
    const now = nowIso()
    const cont = conteudoDosNos(db, topicId)
    const nodes = new Map(all<NodeRow>(db, 'SELECT * FROM study_nodes WHERE topicId = ?', [topicId]).map((n) => [n.id, n]))
    // 1. ajustes nos existentes
    for (const a of atual.ajustes) {
      const acao = escolhas[a.id] ?? a.acao
      const n = nodes.get(a.id)
      if (!n || acao === 'manter') continue
      if (acao === 'remover' && !a.protegido && !temConteudo(cont.get(a.id))) {
        exec(db, 'DELETE FROM study_lessons WHERE nodeId = ?', [a.id])
        exec(db, 'DELETE FROM study_nodes WHERE id = ?', [a.id])
        continue
      }
      // adiar (ou remover protegido): vai para o fim entre os irmãos, com tudo o que tem
      const max = one<{ m: number }>(db, 'SELECT COALESCE(MAX(orderIndex), 0) AS m FROM study_nodes WHERE topicId = ? AND IFNULL(parentId, -1) = IFNULL(?, -1)', [topicId, n.parentId])!.m
      exec(db, 'UPDATE study_nodes SET orderIndex = ? WHERE id = ?', [max + 1, a.id])
    }
    // 2. parte de entrada ANTES da primeira raiz do roteiro (os meus itens anteriores ficam onde estão)
    const raizes = all<{ id: number; orderIndex: number; planId: number | null }>(db, 'SELECT id, orderIndex, planId FROM study_nodes WHERE topicId = ? AND parentId IS NULL ORDER BY orderIndex, id', [topicId])
    const primeira = raizes.find((r) => r.planId === plano.id)
    const pos = primeira ? primeira.orderIndex : (raizes.at(-1)?.orderIndex ?? -1) + 1
    exec(db, 'UPDATE study_nodes SET orderIndex = orderIndex + 1 WHERE topicId = ? AND parentId IS NULL AND orderIndex >= ?', [topicId, pos])
    const ins = (parentId: number | null, title: string, description: string | null, order: number, minutes: number | null): number =>
      exec(db, "INSERT INTO study_nodes (topicId, parentId, title, description, status, orderIndex, estimatedHours, createdAt, origin, planId) VALUES (?, ?, ?, ?, 'todo', ?, ?, ?, 'plan', ?)", [
        topicId,
        parentId,
        title.trim().slice(0, 300),
        description,
        order,
        minutes && minutes > 0 ? Math.round((minutes / 60) * 100) / 100 : null,
        now,
        plano.id
      ])
    const parte = ins(null, p.entrada.titulo || 'Entrada', p.entrada.porque || null, pos, null)
    const nodeIds = [parte]
    let primeiroModulo: { id: number; title: string } | null = null
    p.entrada.modulos.forEach((m, i) => {
      if (!m.titulo?.trim()) return
      const id = ins(parte, m.titulo, descricaoModulo(m), i, typeof m.minutos === 'number' ? m.minutos : null)
      nodeIds.push(id)
      primeiroModulo ??= { id, title: m.titulo }
    })
    // 3. o plano continua o mesmo, com o ponto de partida novo e o histórico da recalibração
    let c: Record<string, unknown> = {}
    try {
      c = JSON.parse(plano.content)
    } catch { /* conteúdo antigo */ }
    const historico = Array.isArray(c.recalibracoes) ? (c.recalibracoes as unknown[]) : []
    c.pontoDePartida = p.pontoDePartida
    c.recalibracoes = [...historico, { em: now, pedido: p.pedido, diagnostico: p.diagnostico, entrada: p.entrada.titulo }]
    exec(db, 'UPDATE study_plans SET content = ? WHERE id = ?', [JSON.stringify(c), plano.id])
    // 4. nova primeira aula com a abertura proposta (sem nova chamada)
    let lessonId: number | null = null
    const fm = primeiroModulo as { id: number; title: string } | null
    if (fm && (p.abertura?.aula || p.abertura?.situacao)) {
      lessonId = exec(db, 'INSERT INTO study_lessons (topicId, nodeId, planId, title, openQuestion, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [topicId, fm.id, plano.id, fm.title, p.abertura.pergunta || null, now, now])
      exec(db, "INSERT INTO study_lesson_turns (lessonId, role, content, payload, createdAt) VALUES (?, 'tutor', ?, ?, ?)", [
        lessonId,
        textoAbertura(p.abertura),
        JSON.stringify({ tipo: 'explicacao', doPlano: true, perguntaAberta: p.abertura.pergunta ?? null }),
        now
      ])
    }
    exec(db, "UPDATE study_suggestions SET status = 'accepted', decidedAt = ? WHERE id = ?", [now, suggestionId])
    return { nodeIds, lessonId }
  })
}

export async function descartarRecalibracao(suggestionId: number): Promise<void> {
  await tx((db) => exec(db, "UPDATE study_suggestions SET status = 'rejected', decidedAt = ? WHERE id = ? AND kind = 'recalibracao' AND status = 'pending'", [nowIso(), suggestionId]))
}
