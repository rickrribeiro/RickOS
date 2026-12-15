import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Núcleo de Estudos (Estudo livre): tópicos, roteiro (nós), anotações, flashcards, tentativas de quiz e
 * exportação/importação de um tópico. Movido de server/database/queries.ts sem mudança de comportamento (Fase 5,
 * Onda 4; diferencial em __tests__/diferencial-topicos.test.ts). Biblioteca, fila de revisão e SRS por direção
 * ficam em repo.ts.
 */

function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

function lastInsertId(db: Conexao): number {
  return db.ultimoId
}

// ══════════════════════════════════════════════════════════════════════════════
// Estudos (Learning OS): topics, roadmap nodes, notes, flashcards
// ══════════════════════════════════════════════════════════════════════════════

export interface DbStudyTopic {
  id: number
  name: string
  category: string | null
  status: string
  targetDate: string | null
  priority: number
  color: string
  createdAt: string
}
export interface DbStudyNode {
  id: number
  topicId: number
  parentId: number | null
  title: string
  description: string | null
  status: string
  orderIndex: number
  estimatedHours: number | null
  completedAt: string | null
  createdAt: string
}
export interface DbStudyNote {
  id: number
  topicId: number
  nodeId: number | null
  content: string
  updatedAt: string
}
export interface DbStudyFlashcard {
  id: number
  topicId: number
  nodeId: number | null
  front: string
  back: string
  easeFactor: number
  intervalDays: number
  repetitions: number
  nextReviewAt: string | null
  lastReviewedAt: string | null
  createdAt: string
}

// ── Topics ──
export async function getStudyTopics(): Promise<DbStudyTopic[]> {
  const db = await conexao()
  return getAll<DbStudyTopic>(db, 'SELECT * FROM study_topics ORDER BY priority DESC, name ASC')
}
export async function createStudyTopic(
  name: string,
  category: string | null,
  status: string,
  targetDate: string | null,
  priority: number,
  color: string
): Promise<DbStudyTopic> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO study_topics (name, category, status, targetDate, priority, color, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [name, category, status, targetDate, priority, color, new Date().toISOString()]
  )
  return getOne<DbStudyTopic>(db, 'SELECT * FROM study_topics WHERE id = ?', [lastInsertId(db)])!
}
export async function updateStudyTopic(
  id: number,
  name: string,
  category: string | null,
  status: string,
  targetDate: string | null,
  priority: number,
  color: string
): Promise<DbStudyTopic> {
  const db = await conexao()
  run(
    db,
    'UPDATE study_topics SET name = ?, category = ?, status = ?, targetDate = ?, priority = ?, color = ? WHERE id = ?',
    [name, category, status, targetDate, priority, color, id]
  )
  return getOne<DbStudyTopic>(db, 'SELECT * FROM study_topics WHERE id = ?', [id])!
}
export async function deleteStudyTopic(id: number): Promise<void> {
  return tx((db) => {
    // Estudos v2: limpeza explícita (o PRAGMA foreign_keys do sql.js não sobrevive ao export do
    // gravação, então a cascata não é garantida; sobras com uid impediriam restaurar a cópia do tópico)
    for (const t of ['study_v2_events', 'study_v2_attempts', 'study_v2_current', 'study_v2_artifacts', 'study_v2_findings', 'study_v2_reviews', 'study_v2_curriculum_map', 'study_v2_entities', 'study_v2_topic_state', 'study_v2_curricula', 'study_v2_profiles', 'study_v2_runs']) {
      try {
        run(db, `DELETE FROM ${t} WHERE topicId = ?`, [id])
      } catch { /* tabela ainda não existe */ }
    }
    run(db, 'DELETE FROM study_topics WHERE id = ?', [id]) // children cascade (FKs on)
  })
}

// ── Roadmap nodes ──
export async function getStudyNodes(topicId: number): Promise<DbStudyNode[]> {
  const db = await conexao()
  return getAll<DbStudyNode>(db, 'SELECT * FROM study_nodes WHERE topicId = ? ORDER BY orderIndex ASC, id ASC', [topicId])
}
export async function getAllStudyNodes(): Promise<DbStudyNode[]> {
  const db = await conexao()
  return getAll<DbStudyNode>(db, 'SELECT * FROM study_nodes')
}
export async function getAllStudyNotes(): Promise<DbStudyNote[]> {
  const db = await conexao()
  return getAll<DbStudyNote>(db, 'SELECT * FROM study_notes')
}
export async function createStudyNode(
  topicId: number,
  parentId: number | null,
  title: string,
  description: string | null,
  estimatedHours: number | null
): Promise<DbStudyNode> {
  const db = await conexao()
  // append at the end of its sibling group
  const siblings = getAll<{ n: number }>(
    db,
    'SELECT COALESCE(MAX(orderIndex), -1) + 1 AS n FROM study_nodes WHERE topicId = ? AND IFNULL(parentId, -1) = IFNULL(?, -1)',
    [topicId, parentId]
  )
  const orderIndex = siblings[0]?.n ?? 0
  run(
    db,
    'INSERT INTO study_nodes (topicId, parentId, title, description, status, orderIndex, estimatedHours, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [topicId, parentId, title, description, 'todo', orderIndex, estimatedHours, new Date().toISOString()]
  )
  return getOne<DbStudyNode>(db, 'SELECT * FROM study_nodes WHERE id = ?', [lastInsertId(db)])!
}
export async function updateStudyNode(
  id: number,
  title: string,
  description: string | null,
  status: string,
  estimatedHours: number | null
): Promise<DbStudyNode> {
  const db = await conexao()
  const completedAt = status === 'done' ? new Date().toISOString() : null
  run(
    db,
    'UPDATE study_nodes SET title = ?, description = ?, status = ?, estimatedHours = ?, completedAt = ? WHERE id = ?',
    [title, description, status, estimatedHours, completedAt, id]
  )
  return getOne<DbStudyNode>(db, 'SELECT * FROM study_nodes WHERE id = ?', [id])!
}
export async function deleteStudyNode(id: number): Promise<void> {
  return tx((db) => {
    // delete the whole subtree (self-ref FK cascade isn't reliable in sql.js)
    const all = getAll<DbStudyNode>(db, 'SELECT id, parentId FROM study_nodes')
    const toDelete = new Set<number>([id])
    let grew = true
    while (grew) {
      grew = false
      for (const n of all) {
        if (n.parentId != null && toDelete.has(n.parentId) && !toDelete.has(n.id)) {
          toDelete.add(n.id)
          grew = true
        }
      }
    }
    for (const nid of toDelete) run(db, 'DELETE FROM study_nodes WHERE id = ?', [nid])
  })
}
/**
 * Move a node to a new parent + position (drag-and-drop). Rewrites the target
 * sibling group's orderIndex sequentially. No-op if it would create a cycle
 * (dropping a node into its own subtree).
 */
export async function reorderStudyNode(id: number, newParentId: number | null, newIndex: number): Promise<void> {
  return tx((db) => {
    const n = getOne<DbStudyNode>(db, 'SELECT * FROM study_nodes WHERE id = ?', [id])
    if (!n) return
    // guard against cycles: newParent must not be the node or any descendant
    if (newParentId != null) {
      const all = getAll<DbStudyNode>(db, 'SELECT id, parentId FROM study_nodes WHERE topicId = ?', [n.topicId])
      const desc = new Set<number>([id])
      let grew = true
      while (grew) {
        grew = false
        for (const x of all) {
          if (x.parentId != null && desc.has(x.parentId) && !desc.has(x.id)) {
            desc.add(x.id)
            grew = true
          }
        }
      }
      if (desc.has(newParentId)) return
    }
    // sibling group in the destination, excluding the moved node
    const siblings = getAll<DbStudyNode>(
      db,
      'SELECT * FROM study_nodes WHERE topicId = ? AND IFNULL(parentId, -1) = IFNULL(?, -1) AND id <> ? ORDER BY orderIndex ASC, id ASC',
      [n.topicId, newParentId, id]
    )
    const clamped = Math.max(0, Math.min(newIndex, siblings.length))
    siblings.splice(clamped, 0, n)
    run(db, 'UPDATE study_nodes SET parentId = ? WHERE id = ?', [newParentId, id])
    siblings.forEach((s, i) => run(db, 'UPDATE study_nodes SET orderIndex = ? WHERE id = ?', [i, s.id]))
  })
}

/** Swap orderIndex with the previous/next sibling (same topic + parent). */
export async function moveStudyNode(id: number, dir: 'up' | 'down'): Promise<void> {
  return tx((db) => {
    const node = getOne<DbStudyNode>(db, 'SELECT * FROM study_nodes WHERE id = ?', [id])
    if (!node) return
    const siblings = getAll<DbStudyNode>(
      db,
      'SELECT * FROM study_nodes WHERE topicId = ? AND IFNULL(parentId, -1) = IFNULL(?, -1) ORDER BY orderIndex ASC, id ASC',
      [node.topicId, node.parentId]
    )
    const idx = siblings.findIndex((s) => s.id === id)
    const swapWith = dir === 'up' ? siblings[idx - 1] : siblings[idx + 1]
    if (!swapWith) return
    run(db, 'UPDATE study_nodes SET orderIndex = ? WHERE id = ?', [swapWith.orderIndex, node.id])
    run(db, 'UPDATE study_nodes SET orderIndex = ? WHERE id = ?', [node.orderIndex, swapWith.id])
  })
}

// ── Notes (one per node; nodeId null = topic-level) ──
function studyNoteSync(db: Conexao, topicId: number, nodeId: number | null): DbStudyNote | null {
  return nodeId == null
    ? getOne<DbStudyNote>(db, 'SELECT * FROM study_notes WHERE topicId = ? AND nodeId IS NULL', [topicId])
    : getOne<DbStudyNote>(db, 'SELECT * FROM study_notes WHERE nodeId = ?', [nodeId])
}
export async function getStudyNote(topicId: number, nodeId: number | null): Promise<DbStudyNote | null> {
  return studyNoteSync(await conexao(), topicId, nodeId)
}
export async function saveStudyNote(topicId: number, nodeId: number | null, content: string): Promise<DbStudyNote> {
  // ler e gravar na mesma transação: dois salvamentos simultâneos não criam duas notas para o mesmo nó
  return tx((db) => {
    const existing = studyNoteSync(db, topicId, nodeId)
    const now = new Date().toISOString()
    if (existing) {
      run(db, 'UPDATE study_notes SET content = ?, updatedAt = ? WHERE id = ?', [content, now, existing.id])
      return getOne<DbStudyNote>(db, 'SELECT * FROM study_notes WHERE id = ?', [existing.id])!
    }
    run(db, 'INSERT INTO study_notes (topicId, nodeId, content, updatedAt) VALUES (?, ?, ?, ?)', [topicId, nodeId, content, now])
    return getOne<DbStudyNote>(db, 'SELECT * FROM study_notes WHERE id = ?', [lastInsertId(db)])!
  })
}

// ── Flashcards ──
export async function getStudyFlashcards(topicId?: number): Promise<DbStudyFlashcard[]> {
  const db = await conexao()
  return topicId == null
    ? getAll<DbStudyFlashcard>(db, 'SELECT * FROM study_flashcards ORDER BY id DESC')
    : getAll<DbStudyFlashcard>(db, 'SELECT * FROM study_flashcards WHERE topicId = ? ORDER BY id DESC', [topicId])
}
/**
 * Itens de revisão vencidos hoje (uma linha por DIREÇÃO do cartão), com os filtros padrão da
 * fila diária: só tópicos Ativos (e arquivados marcados "revisar quando arquivado") e o limite
 * de novos. Home/briefing e a regra `due_flashcards` usam o total.
 */
export async function getDueFlashcards(_nowISO: string): Promise<DbStudyFlashcard[]> {
  const { getReviewQueue } = await import('../estudos/repo')
  const q = await getReviewQueue({})
  return q.items.map((i) => ({
    ...(i.card as unknown as DbStudyFlashcard),
    easeFactor: i.state.easeFactor,
    intervalDays: i.state.intervalDays,
    repetitions: i.state.repetitions,
    nextReviewAt: i.state.nextReviewAt,
    lastReviewedAt: i.state.lastReviewedAt
  }))
}
export async function createStudyFlashcard(
  topicId: number,
  nodeId: number | null,
  front: string,
  back: string
): Promise<DbStudyFlashcard> {
  return tx((db) => {
    run(
      db,
      'INSERT INTO study_flashcards (topicId, nodeId, front, back, createdAt) VALUES (?, ?, ?, ?, ?)',
      [topicId, nodeId, front, back, new Date().toISOString()]
    )
    const cardId = lastInsertId(db)
    run(db, "INSERT OR IGNORE INTO study_card_states (cardId, direction) VALUES (?, 'forward')", [cardId])
    return getOne<DbStudyFlashcard>(db, 'SELECT * FROM study_flashcards WHERE id = ?', [cardId])!
  })
}
export async function updateStudyFlashcard(id: number, front: string, back: string): Promise<DbStudyFlashcard> {
  const db = await conexao()
  run(db, 'UPDATE study_flashcards SET front = ?, back = ? WHERE id = ?', [front, back, id])
  return getOne<DbStudyFlashcard>(db, 'SELECT * FROM study_flashcards WHERE id = ?', [id])!
}
export async function deleteStudyFlashcard(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM study_flashcards WHERE id = ?', [id])
}
/** Persist the SRS schedule computed in the renderer, and log the review. */
export async function reviewStudyFlashcard(
  id: number,
  easeFactor: number,
  intervalDays: number,
  repetitions: number,
  nextReviewAt: string,
  lastReviewedAt: string,
  rating?: string | null
): Promise<DbStudyFlashcard> {
  return tx((db) => {
    run(
      db,
      'UPDATE study_flashcards SET easeFactor = ?, intervalDays = ?, repetitions = ?, nextReviewAt = ?, lastReviewedAt = ? WHERE id = ?',
      [easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, id]
    )
    const card = getOne<DbStudyFlashcard>(db, 'SELECT * FROM study_flashcards WHERE id = ?', [id])!
    // canal legado: agenda a direção forward (a mesma que as colunas do cartão espelham)
    run(
      db,
      "UPDATE study_card_states SET easeFactor = ?, intervalDays = ?, repetitions = ?, nextReviewAt = ?, lastReviewedAt = ?, introducedAt = COALESCE(introducedAt, ?) WHERE cardId = ? AND direction = 'forward'",
      [easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, lastReviewedAt, id]
    )
    run(
      db,
      "INSERT INTO study_review_log (flashcardId, topicId, rating, reviewedAt, direction) VALUES (?, ?, ?, ?, 'forward')",
      [id, card.topicId, rating ?? null, lastReviewedAt]
    )
    return card
  })
}

/** Contagem de flashcards revisados por dia (chave local YYYY-MM-DD) num intervalo [startISO, endISO). */
export async function getStudyReviewCountsByDay(startISO: string, endISO: string): Promise<{ date: string; count: number }[]> {
  const db = await conexao()
  const rows = getAll<{ reviewedAt: string }>(
    db,
    'SELECT reviewedAt FROM study_review_log WHERE reviewedAt >= ? AND reviewedAt < ?',
    [startISO, endISO]
  )
  const pad = (n: number): string => String(n).padStart(2, '0')
  const counts: Record<string, number> = {}
  for (const r of rows) {
    const d = new Date(r.reviewedAt)
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    counts[key] = (counts[key] ?? 0) + 1
  }
  return Object.entries(counts).map(([date, count]) => ({ date, count }))
}

// ── Quiz attempts ──
export interface DbStudyQuizAttempt {
  id: number
  topicId: number
  score: number
  total: number
  durationMs: number | null
  createdAt: string
}
export async function getStudyQuizAttempts(topicId: number): Promise<DbStudyQuizAttempt[]> {
  const db = await conexao()
  return getAll<DbStudyQuizAttempt>(db, 'SELECT * FROM study_quiz_attempts WHERE topicId = ? ORDER BY createdAt DESC LIMIT 20', [topicId])
}
export async function createStudyQuizAttempt(topicId: number, score: number, total: number, durationMs: number | null): Promise<DbStudyQuizAttempt> {
  const db = await conexao()
  run(db, 'INSERT INTO study_quiz_attempts (topicId, score, total, durationMs, createdAt) VALUES (?, ?, ?, ?, ?)', [topicId, score, total, durationMs, new Date().toISOString()])
  return getOne<DbStudyQuizAttempt>(db, 'SELECT * FROM study_quiz_attempts WHERE id = ?', [lastInsertId(db)])!
}

// ── Export bundle (all rows for one topic) ──
export interface StudyBundle {
  topic: DbStudyTopic
  nodes: DbStudyNode[]
  notes: DbStudyNote[]
  flashcards: DbStudyFlashcard[]
}
export async function getStudyBundle(topicId: number): Promise<StudyBundle | null> {
  const db = await conexao()
  const topic = getOne<DbStudyTopic>(db, 'SELECT * FROM study_topics WHERE id = ?', [topicId])
  if (!topic) return null
  return {
    topic,
    nodes: getAll<DbStudyNode>(db, 'SELECT * FROM study_nodes WHERE topicId = ? ORDER BY orderIndex ASC, id ASC', [topicId]),
    notes: getAll<DbStudyNote>(db, 'SELECT * FROM study_notes WHERE topicId = ?', [topicId]),
    flashcards: getAll<DbStudyFlashcard>(db, 'SELECT * FROM study_flashcards WHERE topicId = ?', [topicId])
  }
}
/** Recreate a topic from a bundle, assigning fresh ids and remapping parent/node refs. */
export async function importStudyBundle(bundle: StudyBundle): Promise<number> {
  return tx((db) => {
    const now = new Date().toISOString()
    const t = bundle.topic
    run(
      db,
      'INSERT INTO study_topics (name, category, status, targetDate, priority, color, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [t.name, t.category, t.status ?? 'studying', t.targetDate, t.priority ?? 0, t.color ?? '#6366f1', now]
    )
    const newTopicId = lastInsertId(db)

    // nodes: insert respecting parent order so parents exist first; remap ids
    const nodeIdMap = new Map<number, number>()
    const remaining = [...(bundle.nodes ?? [])]
    let guard = remaining.length + 5
    while (remaining.length && guard-- > 0) {
      for (let i = 0; i < remaining.length; ) {
        const n = remaining[i]
        const parentReady = n.parentId == null || nodeIdMap.has(n.parentId)
        if (!parentReady) {
          i++
          continue
        }
        run(
          db,
          'INSERT INTO study_nodes (topicId, parentId, title, description, status, orderIndex, estimatedHours, completedAt, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [newTopicId, n.parentId == null ? null : nodeIdMap.get(n.parentId) ?? null, n.title, n.description ?? null, n.status ?? 'todo', n.orderIndex ?? 0, n.estimatedHours ?? null, n.completedAt ?? null, n.createdAt ?? now]
        )
        nodeIdMap.set(n.id, lastInsertId(db))
        remaining.splice(i, 1)
      }
    }

    for (const note of bundle.notes ?? []) {
      const mappedNode = note.nodeId == null ? null : nodeIdMap.get(note.nodeId) ?? null
      run(db, 'INSERT INTO study_notes (topicId, nodeId, content, updatedAt) VALUES (?, ?, ?, ?)', [newTopicId, mappedNode, note.content ?? '', note.updatedAt ?? now])
    }
    for (const fc of bundle.flashcards ?? []) {
      const mappedNode = fc.nodeId == null ? null : nodeIdMap.get(fc.nodeId) ?? null
      run(
        db,
        'INSERT INTO study_flashcards (topicId, nodeId, front, back, easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [newTopicId, mappedNode, fc.front, fc.back, fc.easeFactor ?? 2.5, fc.intervalDays ?? 0, fc.repetitions ?? 0, fc.nextReviewAt ?? null, fc.lastReviewedAt ?? null, fc.createdAt ?? now]
      )
      run(
        db,
        "INSERT OR IGNORE INTO study_card_states (cardId, direction, easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, introducedAt) VALUES (?, 'forward', ?, ?, ?, ?, ?, ?)",
        [lastInsertId(db), fc.easeFactor ?? 2.5, fc.intervalDays ?? 0, fc.repetitions ?? 0, fc.nextReviewAt ?? null, fc.lastReviewedAt ?? null, fc.lastReviewedAt ?? null]
      )
    }
    return newTopicId
  })
}
