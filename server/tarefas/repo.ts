import type { Todo, TodoListFilters, TodoListResult } from '../../shared/tarefas'
import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

export type { TodoListFilters, TodoListResult }

/**
 * Persistência de TODO e Inbox (tabela `todos`, dona do módulo `tarefas`; status 'inbox' = Inbox). Movido de
 * server/database/queries.ts sem mudança de comportamento (Fase 5, Onda 1). A menção a projeto no título só LÊ
 * `projects` (dono: projetos).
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

/** Linha de `todos` (tipo público em shared/tarefas.ts). */
export type DbTodo = Todo

// ── Todos (Inbox + TODO share this table) ──────────────────────────────────────

export async function getTodos(status?: string): Promise<DbTodo[]> {
  const db = await conexao()
  if (status) {
    return getAll<DbTodo>(
      db,
      'SELECT * FROM todos WHERE status = ? ORDER BY priority DESC, createdAt DESC',
      [status]
    )
  }
  return getAll<DbTodo>(db, 'SELECT * FROM todos ORDER BY priority DESC, createdAt DESC')
}

/** Página TODO: filtros, ordenação e paginação das concluídas, tudo no SQL (o Inbox fica de fora). */
export async function listTodos(f: TodoListFilters = {}): Promise<TodoListResult> {
  const db = await conexao()
  const where: string[] = ["status != 'inbox'"]
  const params: (string | number)[] = []
  if (f.status && f.status !== 'all') {
    where.push('status = ?')
    params.push(f.status)
  }
  if (f.projectId != null) {
    where.push('projectId = ?')
    params.push(f.projectId)
  }
  if (f.type && f.type !== 'all') {
    where.push("COALESCE(type, 'projeto') = ?")
    params.push(f.type)
  }
  if (f.recurring === 'yes') where.push("(recurrence IS NOT NULL AND recurrence != '')")
  else if (f.recurring === 'no') where.push("(recurrence IS NULL OR recurrence = '')")
  const q = (f.search ?? '').trim().toLowerCase()
  if (q) {
    // escapa os curingas do LIKE para buscar o texto literal
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    where.push("(ulower(title) LIKE ? ESCAPE '\\' OR ulower(COALESCE(notes, '')) LIKE ? ESCAPE '\\')")
    params.push(like, like)
  }
  const base = where.join(' AND ')
  // recorrente concluída só volta para a lista quando chega a data da próxima vez
  const today = /^\d{4}-\d{2}-\d{2}$/.test(f.today ?? '') ? f.today! : new Date().toISOString().slice(0, 10)
  const upcoming = "(recurrence IS NOT NULL AND recurrence != '' AND dueDate IS NOT NULL AND dueDate > ?)"
  const upcomingRecurring =
    getOne<{ n: number }>(db, `SELECT COUNT(*) AS n FROM todos WHERE ${base} AND status != 'done' AND ${upcoming}`, [
      ...params,
      today
    ])?.n ?? 0
  const open = getAll<DbTodo>(
    db,
    `SELECT * FROM todos WHERE ${base} AND status != 'done'${f.showUpcomingRecurring ? '' : ` AND NOT ${upcoming}`}
     ORDER BY priority DESC, dueDate IS NULL, dueDate ASC, createdAt DESC`,
    f.showUpcomingRecurring ? params : [...params, today]
  )
  const limit = Math.max(0, Math.floor(f.doneLimit ?? 15))
  const done = getAll<DbTodo>(
    db,
    `SELECT * FROM todos WHERE ${base} AND status = 'done'
     ORDER BY (recurrence IS NULL OR recurrence = ''), COALESCE(doneAt, createdAt) DESC, id DESC LIMIT ?`,
    [...params, limit]
  )
  const doneTotal =
    getOne<{ n: number }>(db, `SELECT COUNT(*) AS n FROM todos WHERE ${base} AND status = 'done'`, params)?.n ?? 0
  const doneRecurring =
    getOne<{ n: number }>(
      db,
      `SELECT COUNT(*) AS n FROM todos WHERE ${base} AND status = 'done' AND recurrence IS NOT NULL AND recurrence != ''`,
      params
    )?.n ?? 0
  return { open, done, doneTotal, doneRecurring, upcomingRecurring }
}

export async function createTodo(
  title: string,
  notes: string | null,
  status: string,
  source: string,
  priority = 0,
  dueDate: string | null = null,
  projectId: number | null = null,
  aiGenerated = 0,
  recurrence: string | null = null,
  type = 'projeto'
): Promise<DbTodo> {
  const db = await conexao()
  const createdAt = new Date().toISOString()
  if (projectId == null) {
    // "[projeto] título" ou "título #projeto" → vincula ao projeto e limpa o marcador
    const hit = detectProjectMention(db, title)
    if (hit) {
      projectId = hit.projectId
      title = hit.title
    }
  }
  run(
    db,
    'INSERT INTO todos (title, notes, status, priority, dueDate, projectId, source, aiGenerated, recurrence, type, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [title, notes, status, priority, dueDate, projectId, source, aiGenerated, recurrence, type, createdAt]
  )
  const id = lastInsertId(db)
  return getOne<DbTodo>(db, 'SELECT * FROM todos WHERE id = ?', [id])!
}

/** Campos de uma tarefa criada por outro módulo dentro da transação dele. */
export interface NovaTarefa {
  title: string
  notes: string | null
  status: string
  priority: number
  dueDate: string | null
  source: string
  aiGenerated: number
  type: string
}

/**
 * Insere uma tarefa NA transação de quem chama e devolve o id. Para operações multi-domínio cujo dono é outro módulo
 * (ex.: chats cria a tarefa e o vínculo com a conversa num tudo-ou-nada). Só o INSERT, como esses donos sempre
 * fizeram: sem projeto e sem a detecção de "[Projeto]" / "#projeto" de createTodo.
 */
export function inserirTarefaNaTransacao(db: Conexao, t: NovaTarefa): number {
  run(
    db,
    'INSERT INTO todos (title, notes, status, priority, dueDate, source, aiGenerated, type, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [t.title, t.notes, t.status, t.priority, t.dueDate, t.source, t.aiGenerated, t.type, new Date().toISOString()]
  )
  return lastInsertId(db)
}

/**
 * Escritas em `todos` que outros donos fazem dentro da PRÓPRIA transação (Projetos: próxima ação e vínculos), com o
 * mesmo SQL que eles usavam. Recebem a conexão de quem chama; não abrem transação nem gravam fora dela.
 */
export function inserirTarefaDeProjetoNaTransacao(db: Conexao, titulo: string, projectId: number): number {
  run(
    db,
    'INSERT INTO todos (title, notes, status, priority, dueDate, projectId, source, aiGenerated, recurrence, type, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [titulo, null, 'todo', 0, null, projectId, 'projeto', 0, null, 'projeto', new Date().toISOString()]
  )
  return lastInsertId(db)
}

/** Conclui a tarefa e gera a próxima ocorrência, se recorrente (como concluir pela lista). */
export function concluirTarefaNaTransacao(db: Conexao, id: number, quando: string): void {
  run(db, "UPDATE todos SET status = 'done', doneAt = ? WHERE id = ?", [quando, id])
  spawnRecurrenceIfNeeded(db, id)
}

export function vincularTarefaNaTransacao(db: Conexao, id: number, projectId: number | null, milestoneId: number | null): void {
  run(db, 'UPDATE todos SET projectId = ?, milestoneId = ? WHERE id = ?', [projectId, milestoneId, id])
}

/** Fusão de projetos (Projetos, na transação dela): os itens do projeto `de` passam a `para`. */
export function reatribuirProjetoNaTransacao(db: Conexao, de: number, para: number): void {
  run(db, 'UPDATE todos SET projectId = ? WHERE projectId = ?', [para, de])
}

export function definirMarcoDaTarefaNaTransacao(db: Conexao, id: number, milestoneId: number | null): void {
  run(db, 'UPDATE todos SET milestoneId = ? WHERE id = ?', [milestoneId, id])
}

export async function updateTodo(
  id: number,
  title: string,
  notes: string | null,
  status: string,
  priority: number,
  dueDate: string | null,
  projectId: number | null,
  recurrence?: string | null,
  type?: string | null
): Promise<DbTodo> {
  const db = await conexao()
  const prev = getOne<DbTodo>(db, 'SELECT status FROM todos WHERE id = ?', [id])
  // Build the SET clause dynamically so callers can omit recurrence/type (undefined = keep).
  const cols = ['title = ?', 'notes = ?', 'status = ?', 'priority = ?', 'dueDate = ?', 'projectId = ?']
  const params: (string | number | null)[] = [title, notes, status, priority, dueDate, projectId]
  if (recurrence !== undefined) {
    cols.push('recurrence = ?')
    params.push(recurrence)
  }
  if (type !== undefined) {
    cols.push('type = ?')
    params.push(type)
  }
  if (status === 'done' && prev?.status !== 'done') {
    cols.push('doneAt = ?')
    params.push(new Date().toISOString())
  } else if (status !== 'done' && prev?.status === 'done') {
    cols.push('doneAt = NULL')
  }
  params.push(id)
  // concluir e criar a próxima instância de uma recorrente é uma operação só (sem recorrência perdida numa queda)
  return tx((c) => {
    run(c, `UPDATE todos SET ${cols.join(', ')} WHERE id = ?`, params)
    // On transition INTO done, spawn the next instance of a recurring todo (once).
    if (status === 'done' && prev?.status !== 'done') spawnRecurrenceIfNeeded(c, id)
    return getOne<DbTodo>(c, 'SELECT * FROM todos WHERE id = ?', [id])!
  })
}

/** Compute the next due date (YYYY-MM-DD) from a recurrence rule. */
function nextDueDate(rec: { type: string; n?: number; day?: number }, fromDue: string | null): string {
  const today = new Date()
  const base = fromDue ? new Date(`${fromDue}T12:00:00`) : new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12)
  const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (rec.type === 'everyNDays') {
    base.setDate(base.getDate() + (rec.n && rec.n > 0 ? rec.n : 1))
    return iso(base)
  }
  if (rec.type === 'afterCompletion') {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12)
    d.setDate(d.getDate() + (rec.n && rec.n > 0 ? rec.n : 1))
    return iso(d)
  }
  // dayOfMonth: next occurrence of day X (next month from today)
  const day = rec.day && rec.day >= 1 && rec.day <= 31 ? rec.day : 1
  const d = new Date(today.getFullYear(), today.getMonth() + 1, day, 12)
  return iso(d)
}

/** If the just-completed todo has a recurrence rule, create the next open instance. */
export function spawnRecurrenceIfNeeded(db: Conexao, id: number): void {
  const t = getOne<DbTodo>(db, 'SELECT * FROM todos WHERE id = ?', [id])
  if (!t || !t.recurrence) return
  // avoid duplicating: only spawn once per completion (the source becomes 'recurring')
  let rec: { type: string; n?: number; day?: number }
  try {
    rec = JSON.parse(t.recurrence)
  } catch {
    return
  }
  if (!rec || !rec.type) return
  const nextDue = nextDueDate(rec, t.dueDate)
  run(
    db,
    'INSERT INTO todos (title, notes, status, priority, dueDate, projectId, source, aiGenerated, recurrence, type, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [t.title, t.notes, 'todo', t.priority, nextDue, t.projectId, 'recurring', 0, t.recurrence, t.type, new Date().toISOString()]
  )
}

export async function deleteTodo(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM todos WHERE id = ?', [id])
}

/** Normaliza p/ comparar nomes: minúsculas, sem acento, só letras/dígitos. */
export function normName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** "[RickOS] corrigir bug" ou "corrigir bug #rickos" → projeto + título limpo. */
function detectProjectMention(db: Conexao, title: string): { projectId: number; title: string } | null {
  const projects = getAll<{ id: number; name: string }>(db, 'SELECT id, name FROM projects')
  if (!projects.length) return null
  const find = (raw: string): number | null => {
    const k = normName(raw)
    if (!k) return null
    const exact = projects.find((p) => normName(p.name) === k)
    return exact ? exact.id : null
  }
  const bracket = title.match(/^\s*\[([^\]]+)\]\s*/)
  if (bracket) {
    const id = find(bracket[1])
    if (id) return { projectId: id, title: title.slice(bracket[0].length).trim() || title }
  }
  const hashRe = /(^|\s)#([\p{L}\p{N}_\-/.]+)/gu
  let m: RegExpExecArray | null
  while ((m = hashRe.exec(title))) {
    const id = find(m[2])
    if (id) {
      const clean = (title.slice(0, m.index) + m[1] + title.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trim()
      return { projectId: id, title: clean || title }
    }
  }
  return null
}
