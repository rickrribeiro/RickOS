import type { FinanceRule, TransactionKind, InvestmentGroupDef } from '../../shared/finance'
import { randomUUID } from 'crypto'
import { escritasIndependentes } from './autocommit'
import { conexao, gravarAgora, tx, type Conexao } from './sql'
import { tt } from '../i18n'

export interface DbTag {
  id: number
  name: string
  color: string
  isProductive: number
  projectId?: number | null
}

export interface DbTask {
  id: number
  title: string
  tagId: number | null
  secondaryTagId: number | null
  startTime: string
  endTime: string | null
  studyNodeId: number | null
  projectId?: number | null
}

export interface DbTaskWithTag extends DbTask {
  projectName?: string | null
  projectColor?: string | null
  tagName: string | null
  tagColor: string | null
  tagIsProductive: number | null
  secondaryTagName: string | null
  secondaryTagColor: string | null
  studyNodeTitle: string | null
  studyTopicId: number | null
  studyTopicName: string | null
  studyTopicColor: string | null
}

export interface DailyStats {
  date: string
  totalMinutes: number
  productiveMinutes: number
  semiProductiveMinutes: number
  productiveErosMinutes: number
  isWorkDay: number
}

export interface DayConfig {
  date: string
  isWorkDay: number
}

export interface TagStats {
  tagId: number | null
  tagName: string | null
  tagColor: string | null
  isProductive: number | null
  totalMinutes: number
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Acesso pela camada comum (./sql.ts). Cada `run` fora de transação grava o arquivo antes de retornar,
// como sempre foi aqui; escritas em grupo usam `tx`.

function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

/** rowid do último INSERT (a camada o guarda: o export do sql.js ao gravar o zeraria). */
function lastInsertId(db: Conexao): number {
  return db.ultimoId
}

// ── Tags ──────────────────────────────────────────────────────────────────────

export async function getAllTags(): Promise<DbTag[]> {
  const db = await conexao()
  return getAll<DbTag>(db, 'SELECT * FROM tags ORDER BY id')
}

export async function createTag(name: string, color: string, isProductive: number): Promise<DbTag> {
  const db = await conexao()
  run(db, 'INSERT INTO tags (name, color, isProductive) VALUES (?, ?, ?)', [
    name,
    color,
    isProductive
  ])
  const id = lastInsertId(db)
  return getOne<DbTag>(db, 'SELECT * FROM tags WHERE id = ?', [id])!
}

export async function updateTag(
  id: number,
  name: string,
  color: string,
  isProductive: number
): Promise<DbTag> {
  const db = await conexao()
  run(db, 'UPDATE tags SET name = ?, color = ?, isProductive = ? WHERE id = ?', [
    name,
    color,
    isProductive,
    id
  ])
  return getOne<DbTag>(db, 'SELECT * FROM tags WHERE id = ?', [id])!
}

export async function deleteTag(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'UPDATE tasks SET tagId = 1 WHERE tagId = ?', [id])
    run(db, 'DELETE FROM tags WHERE id = ?', [id])
  })
}

// ── Tasks ─────────────────────────────────────────────────────────────────────

const TASK_WITH_TAG_SQL = `
  SELECT t.id, t.title, t.tagId, t.secondaryTagId, t.startTime, t.endTime, t.studyNodeId,
         COALESCE(t.projectId, tg.projectId) as projectId, pj.name as projectName, pj.color as projectColor,
         tg.name as tagName, tg.color as tagColor, tg.isProductive as tagIsProductive,
         stg.name as secondaryTagName, stg.color as secondaryTagColor,
         sn.title as studyNodeTitle, st.id as studyTopicId, st.name as studyTopicName, st.color as studyTopicColor
  FROM tasks t
  LEFT JOIN tags tg ON t.tagId = tg.id
  LEFT JOIN tags stg ON t.secondaryTagId = stg.id
  LEFT JOIN study_nodes sn ON t.studyNodeId = sn.id
  LEFT JOIN study_topics st ON sn.topicId = st.id
  LEFT JOIN projects pj ON pj.id = COALESCE(t.projectId, tg.projectId)
`

export async function getTasksForRange(startDate: string, endDate: string): Promise<DbTaskWithTag[]> {
  const db = await conexao()
  return getAll<DbTaskWithTag>(
    db,
    `${TASK_WITH_TAG_SQL}
     WHERE t.startTime >= ? AND t.startTime < ?
     ORDER BY t.startTime ASC`,
    [startDate, endDate]
  )
}

export async function getAllTasks(): Promise<DbTaskWithTag[]> {
  const db = await conexao()
  return getAll<DbTaskWithTag>(
    db,
    `${TASK_WITH_TAG_SQL} ORDER BY t.startTime DESC`
  )
}

export async function getActiveTask(): Promise<DbTaskWithTag | null> {
  const db = await conexao()
  return getOne<DbTaskWithTag>(
    db,
    `${TASK_WITH_TAG_SQL}
     WHERE t.endTime IS NULL
     ORDER BY t.startTime DESC
     LIMIT 1`
  )
}

export async function createTask(
  title: string,
  tagId: number | null,
  secondaryTagId: number | null,
  startTime: string,
  endTime: string | null = null,
  studyNodeId: number | null = null,
  projectId: number | null = null
): Promise<DbTask> {
  const db = await conexao()
  run(db, 'INSERT INTO tasks (title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    title,
    tagId,
    secondaryTagId,
    startTime,
    endTime,
    studyNodeId,
    projectId
  ])
  const id = lastInsertId(db)
  return { id, title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId }
}

/** Total focused minutes per study topic (from tasks linked to a study node). */
export interface StudyTopicHours {
  topicId: number
  topicName: string
  minutes: number
}
export async function getStudyHoursByTopic(): Promise<StudyTopicHours[]> {
  const db = await conexao()
  return getAll<StudyTopicHours>(
    db,
    `SELECT st.id as topicId, st.name as topicName,
            CAST(ROUND(SUM((julianday(COALESCE(t.endTime, 'now')) - julianday(t.startTime)) * 24 * 60)) AS INTEGER) as minutes
     FROM tasks t
     JOIN study_nodes sn ON t.studyNodeId = sn.id
     JOIN study_topics st ON sn.topicId = st.id
     WHERE t.studyNodeId IS NOT NULL
     GROUP BY st.id, st.name
     ORDER BY minutes DESC`
  )
}

export async function updateTask(
  id: number,
  title: string,
  tagId: number | null,
  secondaryTagId: number | null,
  startTime: string,
  endTime: string | null
): Promise<DbTask> {
  const db = await conexao()
  run(
    db,
    'UPDATE tasks SET title = ?, tagId = ?, secondaryTagId = ?, startTime = ?, endTime = ? WHERE id = ?',
    [title, tagId, secondaryTagId, startTime, endTime, id]
  )
  // studyNodeId is preserved (not touched by this UPDATE)
  return getOne<DbTask>(db, 'SELECT id, title, tagId, secondaryTagId, startTime, endTime, studyNodeId FROM tasks WHERE id = ?', [id])!
}

export async function stopTask(id: number, endTime: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE tasks SET endTime = ? WHERE id = ?', [endTime, id])
}

export async function deleteTask(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM tasks WHERE id = ?', [id])
}

export async function stopAllActiveTasks(endTime: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE tasks SET endTime = ? WHERE endTime IS NULL', [endTime])
}

// ── Stats ─────────────────────────────────────────────────────────────────────

/** Format a Date as YYYY-MM-DD using the machine's LOCAL time (matches the renderer's localDateStr) */
function localDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export async function getDailyStats(startDate: string, endDate: string): Promise<DailyStats[]> {
  const db = await conexao()

  // startDate/endDate are UTC ISO instants; buckets are LOCAL calendar days, so
  // grouping has to happen in JS (substr on an ISO string would bucket by UTC day
  // and leak the neighbouring month's days into the range).
  const rows = getAll<{ startTime: string; endTime: string | null; isProductive: number | null }>(
    db,
    `SELECT t.startTime, t.endTime, tg.isProductive
     FROM tasks t
     LEFT JOIN tags tg ON t.tagId = tg.id
     WHERE t.startTime >= ? AND t.startTime < ?`,
    [startDate, endDate]
  )

  const firstDay = localDateKey(new Date(startDate))
  const lastDay = localDateKey(new Date(new Date(endDate).getTime() - 1))

  const byDate = new Map<string, DailyStats>()
  const bucket = (date: string): DailyStats => {
    let entry = byDate.get(date)
    if (!entry) {
      entry = {
        date,
        totalMinutes: 0,
        productiveMinutes: 0,
        semiProductiveMinutes: 0,
        productiveErosMinutes: 0,
        isWorkDay: 0
      }
      byDate.set(date, entry)
    }
    return entry
  }

  for (const row of rows) {
    const date = localDateKey(new Date(row.startTime))
    if (date < firstDay || date > lastDay) continue
    const entry = bucket(date)
    if (!row.endTime) continue
    const minutes = Math.trunc(
      (new Date(row.endTime).getTime() - new Date(row.startTime).getTime()) / 60000
    )
    entry.totalMinutes += minutes
    if (row.isProductive === 1) entry.productiveMinutes += minutes
    else if (row.isProductive === 2) entry.semiProductiveMinutes += minutes
    else if (row.isProductive === 3) entry.productiveErosMinutes += minutes
  }

  const configs = getAll<DayConfig>(
    db,
    'SELECT date, isWorkDay FROM day_configs WHERE date >= ? AND date <= ?',
    [firstDay, lastDay]
  )
  for (const config of configs) {
    bucket(config.date).isWorkDay = config.isWorkDay
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date))
}

export async function getTagStats(startDate: string, endDate: string): Promise<TagStats[]> {
  const db = await conexao()
  return getAll<TagStats>(
    db,
    `SELECT tagId, tagName, tagColor, isProductive, SUM(minutes) as totalMinutes
     FROM (
       SELECT t.tagId, tg.name as tagName, tg.color as tagColor, tg.isProductive,
              CAST((julianday(t.endTime) - julianday(t.startTime)) * 24 * 60 AS INTEGER) as minutes
       FROM tasks t
       JOIN tags tg ON t.tagId = tg.id
       WHERE t.endTime IS NOT NULL AND t.startTime >= ? AND t.startTime < ?
       
       UNION ALL
       
       SELECT t.secondaryTagId as tagId, tg.name as tagName, tg.color as tagColor, tg.isProductive,
              CAST((julianday(t.endTime) - julianday(t.startTime)) * 24 * 60 AS INTEGER) as minutes
       FROM tasks t
       JOIN tags tg ON t.secondaryTagId = tg.id
       WHERE t.endTime IS NOT NULL AND t.startTime >= ? AND t.startTime < ?
     )
     GROUP BY tagId
     ORDER BY totalMinutes DESC`,
    [startDate, endDate, startDate, endDate]
  )
}

// ── Day Configs ──────────────────────────────────────────────────────────────
export async function updateDayConfig(date: string, isWorkDay: number): Promise<void> {
  const db = await conexao()
  run(db, 'INSERT OR REPLACE INTO day_configs (date, isWorkDay) VALUES (?, ?)', [date, isWorkDay])
}

// ══════════════════════════════════════════════════════════════════════════════
// RickOS modules — reference CRUD (Inbox/TODO, Projects, Habits)
// ══════════════════════════════════════════════════════════════════════════════

export interface DbProject {
  id: number
  name: string
  description: string | null
  githubRepoUrl: string | null
  color: string
  archived: number
  claudeCommand: string | null
  localPath: string | null
  stage: string
  businessModel: string | null
  pricing: string | null
  audience: string | null
  status: string
  area: string
  priority: number
  finishLine: string | null
  scope: string | null
  futureIdeas: string | null
  nextAction: string | null
  nextActionAt: string | null
  whereLeftOff: string | null
  whereLeftOffAt: string | null
  blocker: string | null
  blockerNeed: string | null
  pauseReason: string | null
  resumeAt: string | null
  resumeCondition: string | null
  closeReason: string | null
  retrospective: string | null
  closedAt: string | null
  statusChangedAt: string | null
  continuous: number
  triagedAt: string | null
  lastReviewedAt: string | null
  createdAt: string | null
  nextActionSize: string | null
  nextActionTodoId: number | null
  workDays: string | null
  workStart: string | null
  workMinutes: number | null
  calendarEventId: string | null
  calendarAccount: string | null
  /** Tags do timer ao "Trabalhar nisso" (principal e secundária). */
  workTagId: number | null
  workTagId2: number | null
}
export interface DbProjectMilestone {
  id: number
  projectId: number
  title: string
  targetDate: string | null
  doneAt: string | null
  createdAt: string
  cycleId: number | null
  description: string | null
}

export interface DbTodo {
  id: number
  title: string
  notes: string | null
  status: string
  priority: number
  dueDate: string | null
  projectId: number | null
  source: string
  aiGenerated: number
  recurrence: string | null
  type: string
  createdAt: string
  milestoneId?: number | null
  doneAt?: string | null
}

export interface DbHabit {
  id: number
  name: string
  frequency: string
  target: number
  active: number
}

export interface DbHabitEntry {
  habitId: number
  date: string
  completed: number
}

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

export interface TodoListFilters {
  search?: string
  /** 'all' | 'todo' | 'doing' | 'done' */
  status?: string
  projectId?: number | null
  type?: string
  /** 'all' | 'yes' (só recorrentes) | 'no' (sem recorrência) */
  recurring?: string
  /** Mostra as recorrentes em aberto cuja data ainda não chegou (padrão: esconde). */
  showUpcomingRecurring?: boolean
  /** Data local do cliente (YYYY-MM-DD), referência para "ainda não chegou". */
  today?: string
  /** Quantas concluídas devolver (paginação "ver mais"). */
  doneLimit?: number
}

export interface TodoListResult {
  open: DbTodo[]
  done: DbTodo[]
  doneTotal: number
  /** Quantas das concluídas são recorrentes (aparecem primeiro na lista). */
  doneRecurring: number
  /** Recorrentes em aberto com data futura que ficaram fora de `open`. */
  upcomingRecurring: number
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

export async function updateTodo(
  id: number,
  title: string,
  notes: string | null,
  status: string,
  priority: number,
  dueDate: string | null,
  projectId: number | null,
  recurrence?: string | null,
  type?: string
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
  run(db, `UPDATE todos SET ${cols.join(', ')} WHERE id = ?`, params)
  // On transition INTO done, spawn the next instance of a recurring todo (once).
  if (status === 'done' && prev?.status !== 'done') spawnRecurrenceIfNeeded(db, id)
  return getOne<DbTodo>(db, 'SELECT * FROM todos WHERE id = ?', [id])!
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
function spawnRecurrenceIfNeeded(db: Conexao, id: number): void {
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

// ── Projects ────────────────────────────────────────────────────────────────

export async function getProjects(): Promise<DbProject[]> {
  const db = await conexao()
  return getAll<DbProject>(db, 'SELECT * FROM projects ORDER BY archived ASC, name ASC')
}

export async function createProject(
  name: string,
  description: string | null,
  githubRepoUrl: string | null,
  color: string,
  claudeCommand: string | null = null,
  localPath: string | null = null,
  stage = 'ideia',
  businessModel: string | null = null,
  pricing: string | null = null,
  audience: string | null = null
): Promise<DbProject> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO projects (name, description, githubRepoUrl, color, claudeCommand, localPath, stage, businessModel, pricing, audience, status, createdAt, statusChangedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [name, description, githubRepoUrl, color, claudeCommand, localPath, stage, businessModel, pricing, audience, 'incubadora', new Date().toISOString(), new Date().toISOString()]
  )
  const id = lastInsertId(db)
  return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
}

export async function updateProject(
  id: number,
  name: string,
  description: string | null,
  githubRepoUrl: string | null,
  color: string,
  archived: number,
  claudeCommand: string | null = null,
  localPath: string | null = null,
  stage = 'ideia',
  businessModel: string | null = null,
  pricing: string | null = null,
  audience: string | null = null
): Promise<DbProject> {
  const db = await conexao()
  run(
    db,
    'UPDATE projects SET name = ?, description = ?, githubRepoUrl = ?, color = ?, archived = ?, claudeCommand = ?, localPath = ?, stage = ?, businessModel = ?, pricing = ?, audience = ? WHERE id = ?',
    [name, description, githubRepoUrl, color, archived, claudeCommand, localPath, stage, businessModel, pricing, audience, id]
  )
  return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
}

// ── Project repos (projeto workspace com vários repositórios) ──
export interface DbProjectRepo {
  id: number
  projectId: number
  name: string
  path: string
  githubRepoUrl: string | null
  sortOrder: number
}

export async function getProjectRepos(projectId?: number): Promise<DbProjectRepo[]> {
  const db = await conexao()
  return projectId == null
    ? getAll<DbProjectRepo>(db, 'SELECT * FROM project_repos ORDER BY projectId, sortOrder, id')
    : getAll<DbProjectRepo>(db, 'SELECT * FROM project_repos WHERE projectId = ? ORDER BY sortOrder, id', [projectId])
}

/** Substitui a lista de repositórios do projeto (lista vazia = projeto de 1 repo). */
export async function setProjectRepos(
  projectId: number,
  repos: { name: string; path: string; githubRepoUrl: string | null }[]
): Promise<DbProjectRepo[]> {
  await tx((db) => {
    run(db, 'DELETE FROM project_repos WHERE projectId = ?', [projectId])
    repos.forEach((r, i) => {
      run(db, 'INSERT INTO project_repos (projectId, name, path, githubRepoUrl, sortOrder) VALUES (?, ?, ?, ?, ?)', [
        projectId,
        r.name,
        r.path,
        r.githubRepoUrl,
        i
      ])
    })
  })
  return getProjectRepos(projectId)
}

/** Tabelas com `projectId` (tudo o que pertence a um projeto). */
const PROJECT_REF_TABLES = [
  'todos',
  'tasks',
  'tags',
  'project_milestones',
  'project_cycles',
  'project_events',
  'project_notes',
  'project_delegations',
  'ai_conversations',
  'ai_usage'
] as const

/** Quantas linhas de cada tabela apontam para o projeto (para mostrar antes de incorporar). */
export async function projectRefCounts(projectId: number): Promise<Record<string, number>> {
  const db = await conexao()
  const out: Record<string, number> = {}
  for (const t of PROJECT_REF_TABLES) {
    try {
      out[t] = getOne<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t} WHERE projectId = ?`, [projectId])?.n ?? 0
    } catch {
      out[t] = 0 // tabela ausente em banco antigo
    }
  }
  return out
}

/** Campos de texto do projeto que viram nota ao incorporar (nada se perde). */
const ABSORB_TEXT_FIELDS: [keyof DbProject, string][] = [
  ['description', 'Descrição'],
  ['nextAction', 'Próxima ação'],
  ['whereLeftOff', 'Onde parei'],
  ['finishLine', 'Linha de chegada'],
  ['scope', 'Escopo'],
  ['futureIdeas', 'Ideias futuras'],
  ['blocker', 'Bloqueio'],
  ['blockerNeed', 'Para destravar'],
  ['pauseReason', 'Motivo da pausa'],
  ['resumeCondition', 'Retomar quando'],
  ['closeReason', 'Motivo do encerramento'],
  ['retrospective', 'Retrospectiva'],
  ['businessModel', 'Modelo de receita'],
  ['pricing', 'Preço'],
  ['audience', 'Público-alvo']
]

/**
 * Incorpora o projeto `sourceId` em `targetId` (ex.: repo que virou parte de um workspace):
 * move tarefas, horas, tags, marcos, ciclos, histórico, notas, delegações, conversas e uso
 * de IA; os textos do antigo viram uma nota; depois apaga o antigo. Tudo numa transação.
 */
export async function absorbProject(targetId: number, sourceId: number): Promise<void> {
  const db = await conexao()
  if (targetId === sourceId) throw new Error(tt('db.naoDaParaIncorporarUm'))
  const target = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [targetId])
  const source = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [sourceId])
  if (!target || !source) throw new Error(tt('db.projetoNaoEncontrado'))
  const now = new Date().toISOString()
  const texts = ABSORB_TEXT_FIELDS.map(([k, label]) => [label, source[k]] as const).filter(([, v]) => typeof v === 'string' && v.trim())
  await tx((c) => {
    const exec = (sql: string, params: (string | number | null)[]): void => void c.run(sql, params)
    for (const t of PROJECT_REF_TABLES) {
      try {
        exec(`UPDATE ${t} SET projectId = ? WHERE projectId = ?`, [targetId, sourceId])
      } catch {
        // tabela ausente em banco antigo
      }
    }
    // configurações que o destino ainda não tem
    if (!target.claudeCommand && source.claudeCommand) exec('UPDATE projects SET claudeCommand = ? WHERE id = ?', [source.claudeCommand, targetId])
    if (target.workTagId == null && source.workTagId != null)
      exec('UPDATE projects SET workTagId = ?, workTagId2 = ? WHERE id = ?', [source.workTagId, source.workTagId2 ?? null, targetId])
    if (texts.length) {
      exec('INSERT INTO project_notes (projectId, kind, title, body, url, pinned, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)', [
        targetId,
        'nota',
        `Incorporado de ${source.name}`,
        texts.map(([label, v]) => `**${label}:** ${String(v).trim()}`).join('\n\n'),
        source.githubRepoUrl,
        now
      ])
    }
    exec('INSERT INTO project_events (projectId, kind, fromStatus, toStatus, text, createdAt) VALUES (?, ?, NULL, NULL, ?, ?)', [
      targetId,
      'decisao',
      `📦 Incorporou o projeto "${source.name}" (era ${source.status}${source.localPath ? `, ${source.localPath}` : ''})`,
      now
    ])
    exec('DELETE FROM project_repos WHERE projectId = ?', [sourceId])
    exec('DELETE FROM projects WHERE id = ?', [sourceId])
  })
}

/** Move a project between pipeline stages (drag-and-drop). */
export async function setProjectStage(id: number, stage: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE projects SET stage = ? WHERE id = ?', [stage, id])
}

// ── Project milestones ──
export async function getProjectMilestones(): Promise<DbProjectMilestone[]> {
  const db = await conexao()
  return getAll<DbProjectMilestone>(db, 'SELECT * FROM project_milestones ORDER BY doneAt IS NOT NULL, targetDate IS NULL, targetDate ASC, id ASC')
}
export async function createProjectMilestone(projectId: number, title: string, targetDate: string | null): Promise<DbProjectMilestone> {
  const db = await conexao()
  run(db, 'INSERT INTO project_milestones (projectId, title, targetDate, createdAt) VALUES (?, ?, ?, ?)', [projectId, title, targetDate, new Date().toISOString()])
  return getOne<DbProjectMilestone>(db, 'SELECT * FROM project_milestones WHERE id = ?', [lastInsertId(db)])!
}
export async function toggleProjectMilestone(id: number, done: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_milestones SET doneAt = ? WHERE id = ?', [done ? new Date().toISOString() : null, id])
}
export async function deleteProjectMilestone(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM project_milestones WHERE id = ?', [id])
}

export async function deleteProject(id: number): Promise<void> {
  return tx((db) => {
    // o export do sql.js desliga o PRAGMA foreign_keys: o CASCADE não é confiável
    run(db, 'DELETE FROM project_repos WHERE projectId = ?', [id])
    run(db, 'UPDATE agents SET projectId = NULL WHERE projectId = ?', [id]) // agente do projeto vira genérico
    run(db, 'DELETE FROM projects WHERE id = ?', [id])
  })
}

// ── Habits ──────────────────────────────────────────────────────────────────

export async function getHabits(): Promise<DbHabit[]> {
  const db = await conexao()
  return getAll<DbHabit>(db, 'SELECT * FROM habits ORDER BY id ASC')
}

export async function createHabit(
  name: string,
  frequency: string,
  target: number
): Promise<DbHabit> {
  const db = await conexao()
  run(db, 'INSERT INTO habits (name, frequency, target) VALUES (?, ?, ?)', [
    name,
    frequency,
    target
  ])
  const id = lastInsertId(db)
  return getOne<DbHabit>(db, 'SELECT * FROM habits WHERE id = ?', [id])!
}

export async function updateHabit(
  id: number,
  name: string,
  frequency: string,
  target: number,
  active: number
): Promise<DbHabit> {
  const db = await conexao()
  run(db, 'UPDATE habits SET name = ?, frequency = ?, target = ?, active = ? WHERE id = ?', [
    name,
    frequency,
    target,
    active,
    id
  ])
  return getOne<DbHabit>(db, 'SELECT * FROM habits WHERE id = ?', [id])!
}

export async function deleteHabit(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM habits WHERE id = ?', [id])
}

export async function getHabitEntries(date: string): Promise<DbHabitEntry[]> {
  const db = await conexao()
  return getAll<DbHabitEntry>(db, 'SELECT * FROM habit_entries WHERE date = ?', [date])
}

export async function getHabitEntriesForRange(
  startDate: string,
  endDate: string
): Promise<DbHabitEntry[]> {
  const db = await conexao()
  return getAll<DbHabitEntry>(
    db,
    'SELECT * FROM habit_entries WHERE date >= ? AND date <= ? AND completed = 1',
    [startDate, endDate]
  )
}

export async function toggleHabitEntry(
  habitId: number,
  date: string,
  completed: number
): Promise<void> {
  const db = await conexao()
  const completedAt = completed ? new Date().toISOString() : null
  run(
    db,
    `INSERT INTO habit_entries (habitId, date, completed, completedAt) VALUES (?, ?, ?, ?)
     ON CONFLICT(habitId, date) DO UPDATE SET completed = excluded.completed, completedAt = excluded.completedAt`,
    [habitId, date, completed, completedAt]
  )
}

export interface HabitCompletion {
  habitId: number
  name: string
  completedAt: string
}
/** Completions with a recorded time for a given day (for the timeline overlay). */
export async function getHabitCompletionsForDate(date: string): Promise<HabitCompletion[]> {
  const db = await conexao()
  return getAll<HabitCompletion>(
    db,
    `SELECT he.habitId, h.name, he.completedAt
     FROM habit_entries he JOIN habits h ON h.id = he.habitId
     WHERE he.date = ? AND he.completed = 1 AND he.completedAt IS NOT NULL
     ORDER BY he.completedAt ASC`,
    [date]
  )
}

// ── Settings (key-value) ──────────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | null> {
  const db = await conexao()
  const row = getOne<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', [key])
  return row ? row.value : null
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await conexao()
  run(
    db,
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value]
  )
}

/** Várias chaves que formam um estado só (ex.: "última sincronização" + "último erro"): gravam juntas ou nada. */
export async function setSettings(entries: Record<string, string>): Promise<void> {
  await tx((db) => {
    for (const [key, value] of Object.entries(entries))
      run(db, 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value])
  })
}

export async function getAllSettings(): Promise<Record<string, string>> {
  const db = await conexao()
  const rows = getAll<{ key: string; value: string }>(db, 'SELECT key, value FROM settings')
  const out: Record<string, string> = {}
  for (const r of rows) out[r.key] = r.value
  return out
}

// ── GitHub issues (read-only mirror) ────────────────────────────────────────────

export interface DbGithubIssue {
  id: number
  number: number
  title: string
  state: string
  repo: string
  url: string | null
  labels: string | null // JSON array
  milestone: string | null
  updatedAt: string | null
  local: number
  body: string | null
}

export async function getGithubIssues(): Promise<DbGithubIssue[]> {
  const db = await conexao()
  return getAll<DbGithubIssue>(db, 'SELECT * FROM github_issues ORDER BY local DESC, updatedAt DESC')
}

/** Create a local-only issue (negative id so it never collides with GitHub ids). */
export async function createLocalIssue(repo: string, title: string, body: string | null): Promise<DbGithubIssue> {
  const db = await conexao()
  const minRow = getOne<{ m: number | null }>(db, 'SELECT MIN(id) as m FROM github_issues WHERE id < 0')
  const id = (minRow?.m ?? 0) - 1
  run(
    db,
    `INSERT INTO github_issues (id, number, title, state, repo, url, labels, milestone, updatedAt, local, body)
     VALUES (?, 0, ?, 'open', ?, NULL, '[]', NULL, ?, 1, ?)`,
    [id, title, repo, new Date().toISOString(), body]
  )
  return getOne<DbGithubIssue>(db, 'SELECT * FROM github_issues WHERE id = ?', [id])!
}

/** Mark a local issue as existing on GitHub after creation. */
export async function markIssueOnGithub(id: number, url: string, number: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE github_issues SET url = ?, number = ? WHERE id = ?', [url, number, id])
}

export async function deleteGithubIssue(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM github_issues WHERE id = ?', [id])
}

/** Full replace of the GitHub mirror — keeps local (in-app) issues. */
export async function replaceGithubIssues(issues: DbGithubIssue[]): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM github_issues WHERE local = 0')
    for (const i of issues) {
      run(
        db,
        `INSERT INTO github_issues (id, number, title, state, repo, url, labels, milestone, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [i.id, i.number, i.title, i.state, i.repo, i.url, i.labels, i.milestone, i.updatedAt]
      )
    }
  })
}

/** Incremental merge: insert new issues and update changed ones (keyed on GitHub id). */
export async function upsertGithubIssues(issues: DbGithubIssue[]): Promise<void> {
  return tx((db) => {
    for (const i of issues) {
      run(
        db,
        `INSERT OR REPLACE INTO github_issues (id, number, title, state, repo, url, labels, milestone, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [i.id, i.number, i.title, i.state, i.repo, i.url, i.labels, i.milestone, i.updatedAt]
      )
    }
  })
}

// ── Calendar events ─────────────────────────────────────────────────────────────

export interface DbCalendarEvent {
  id: number
  title: string
  startTime: string
  endTime: string | null
  location: string | null
  source: string
}

export async function getUpcomingEvents(fromISO: string, limit: number): Promise<DbCalendarEvent[]> {
  const db = await conexao()
  return getAll<DbCalendarEvent>(
    db,
    'SELECT * FROM calendar_events WHERE startTime >= ? ORDER BY startTime ASC LIMIT ?',
    [fromISO, limit]
  )
}

export async function getEventsForRange(startISO: string, endISO: string): Promise<DbCalendarEvent[]> {
  const db = await conexao()
  // Overlap semantics: any event that intersects [startISO, endISO), so multi-day
  // events show on every day they span (not only the day they start on).
  return getAll<DbCalendarEvent>(
    db,
    'SELECT * FROM calendar_events WHERE startTime < ? AND COALESCE(endTime, startTime) > ? ORDER BY startTime ASC',
    [endISO, startISO]
  )
}

export async function createCalendarEvent(
  title: string,
  startTime: string,
  endTime: string | null,
  location: string | null
): Promise<DbCalendarEvent> {
  const db = await conexao()
  run(
    db,
    "INSERT INTO calendar_events (title, startTime, endTime, location, source) VALUES (?, ?, ?, ?, 'manual')",
    [title, startTime, endTime, location]
  )
  const id = lastInsertId(db)
  return getOne<DbCalendarEvent>(db, 'SELECT * FROM calendar_events WHERE id = ?', [id])!
}

export async function deleteCalendarEvent(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM calendar_events WHERE id = ?', [id])
}

/** Replace all Google-sourced events (leaves manual events untouched). */
export async function replaceGoogleEvents(
  events: { title: string; startTime: string; endTime: string | null; location: string | null }[]
): Promise<void> {
  return tx((db) => {
    run(db, "DELETE FROM calendar_events WHERE source = 'google'")
    for (const e of events) {
      run(
        db,
        "INSERT INTO calendar_events (title, startTime, endTime, location, source) VALUES (?, ?, ?, ?, 'google')",
        [e.title, e.startTime, e.endTime, e.location]
      )
    }
  })
}

// ══════════════════════════════════════════════════════════════════════════════
// Finance (accounts, categories, transactions, budgets, investments)
// ══════════════════════════════════════════════════════════════════════════════

export interface DbAccount {
  id: number
  name: string
  currency: string
  balance: number
  externalId?: string | null
  syncedAt?: string | null
}
export interface DbCategory {
  id: number
  name: string
  type: string
  color: string
  fixedIncome?: number // receita: 1 = fixa (salário), 0 = extra
}
export interface DbTransaction {
  id: number
  accountId: number | null
  categoryId: number | null
  amount: number
  currency: string
  type: string
  description: string | null
  date: string
  ignoredReason?: string | null // não nulo = fora de todos os cálculos
  externalId?: string | null // id da transação no Pluggy
  externalSig?: string | null // como o banco mandou na última importação (detecta mudança do banco)
  pending?: number // 1 = pendente no banco
  investment?: number // 1 = aplicação/resgate de investimento (fora de receitas/gastos)
  transfer?: number // 1 = transferência entre contas próprias (fora de receitas/gastos)
  paymentMethod?: string | null // credito | debito | pix | ted | boleto | transferencia | saque | deposito
  recurring?: number // 1 = recorrente
  installmentNumber?: number | null // parcela n (Pluggy)
  installmentTotal?: number | null // de N
  refundOf?: number | null // estorno: id da compra estornada; -1 = não parear
}
export interface DbBudget {
  id: number
  categoryId: number | null
  month: string
  amount: number
}
export interface DbInvestment {
  id: number
  name: string
  type: string | null
  amount: number
  currency: string
  externalId?: string | null
  externalName?: string | null
  details?: string | null // JSON InvestmentDetails
  groupKey?: string | null // grupo escolhido pelo usuário (null = inferido pelo tipo)
}
export interface DbInvestmentHistory {
  id: number
  investmentId: number
  month: string
  amount: number
  closed: number // 1 = encerrado a partir deste mês
}

// ── Accounts ──
export async function getAccounts(): Promise<DbAccount[]> {
  const db = await conexao()
  return getAll<DbAccount>(db, 'SELECT * FROM accounts ORDER BY name')
}
export async function createAccount(name: string, currency: string, balance: number): Promise<DbAccount> {
  const db = await conexao()
  run(db, 'INSERT INTO accounts (name, currency, balance) VALUES (?, ?, ?)', [name, currency, balance])
  return getOne<DbAccount>(db, 'SELECT * FROM accounts WHERE id = ?', [lastInsertId(db)])!
}
export async function updateAccount(id: number, name: string, currency: string, balance: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE accounts SET name = ?, currency = ?, balance = ? WHERE id = ?', [name, currency, balance, id])
}
export async function deleteAccount(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM accounts WHERE id = ?', [id])
}

// ── Categories ──
export async function getCategories(): Promise<DbCategory[]> {
  const db = await conexao()
  return getAll<DbCategory>(db, 'SELECT * FROM categories ORDER BY type DESC, name')
}
export async function createCategory(name: string, type: string, color: string): Promise<DbCategory> {
  const db = await conexao()
  run(db, 'INSERT INTO categories (name, type, color) VALUES (?, ?, ?)', [name, type, color])
  return getOne<DbCategory>(db, 'SELECT * FROM categories WHERE id = ?', [lastInsertId(db)])!
}
export async function updateCategory(id: number, name: string, color: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE categories SET name = ?, color = ? WHERE id = ?', [name, color, id])
}
export async function setCategoryFixedIncome(id: number, fixed: boolean): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE categories SET fixedIncome = ? WHERE id = ?', [fixed ? 1 : 0, id])
}
/** Exclui a categoria; transações dela ficam sem categoria e as metas e regras dela somem. */
export async function deleteCategory(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM finance_rules WHERE categoryId = ?', [id])
    run(db, 'UPDATE transactions SET categoryId = NULL WHERE categoryId = ?', [id])
    run(db, 'DELETE FROM budgets WHERE categoryId = ?', [id])
    run(db, 'DELETE FROM categories WHERE id = ?', [id])
  })
}

// ── Finance rules (categorização automática) ──
export async function getFinanceRules(): Promise<FinanceRule[]> {
  const db = await conexao()
  return getAll<FinanceRule>(db, 'SELECT id, categoryId, keywords, active, position FROM finance_rules ORDER BY position, id')
}
export async function createFinanceRule(categoryId: number, keywords: string): Promise<void> {
  const db = await conexao()
  const max = getOne<{ m: number | null }>(db, 'SELECT MAX(position) AS m FROM finance_rules')
  run(db, 'INSERT INTO finance_rules (categoryId, keywords, active, position, createdAt) VALUES (?, ?, 1, ?, ?)', [
    categoryId,
    keywords,
    (max?.m ?? -1) + 1,
    new Date().toISOString()
  ])
}
export async function updateFinanceRule(id: number, categoryId: number, keywords: string, active: boolean): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE finance_rules SET categoryId = ?, keywords = ?, active = ? WHERE id = ?', [categoryId, keywords, active ? 1 : 0, id])
}
export async function deleteFinanceRule(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM finance_rules WHERE id = ?', [id])
}
/** Sobe (-1) ou desce (+1) a regra na prioridade, renumerando as posições. */
export async function moveFinanceRule(id: number, dir: -1 | 1): Promise<void> {
  return tx((db) => {
    const rules = getAll<FinanceRule>(db, 'SELECT id, categoryId, keywords, active, position FROM finance_rules ORDER BY position, id')
    const i = rules.findIndex((r) => r.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= rules.length) return
    ;[rules[i], rules[j]] = [rules[j], rules[i]]
    rules.forEach((r, pos) => run(db, 'UPDATE finance_rules SET position = ? WHERE id = ?', [pos, r.id]))
  })
}
// ── Sugestões de regras (IA) ──
export interface DbRuleSuggestionRow {
  id: number
  categoryId: number
  keywords: string
  reason: string | null
  matches: number
  uncategorized: number
  examples: string
  status: string
  createdAt: string
}
export async function getRuleSuggestions(status?: 'pending' | 'rejected'): Promise<DbRuleSuggestionRow[]> {
  const db = await conexao()
  return status
    ? getAll<DbRuleSuggestionRow>(db, 'SELECT * FROM finance_rule_suggestions WHERE status = ? ORDER BY uncategorized DESC, matches DESC, id', [status])
    : getAll<DbRuleSuggestionRow>(db, 'SELECT * FROM finance_rule_suggestions ORDER BY id')
}
export async function insertRuleSuggestion(r: Omit<DbRuleSuggestionRow, 'id' | 'status' | 'createdAt'>): Promise<number> {
  const db = await conexao()
  run(db, 'INSERT INTO finance_rule_suggestions (categoryId, keywords, reason, matches, uncategorized, examples, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    r.categoryId,
    r.keywords,
    r.reason,
    r.matches,
    r.uncategorized,
    r.examples,
    'pending',
    new Date().toISOString()
  ])
  return getOne<{ id: number }>(db, 'SELECT MAX(id) AS id FROM finance_rule_suggestions')?.id ?? 0
}
export async function updateRuleSuggestion(id: number, r: Pick<DbRuleSuggestionRow, 'keywords' | 'reason' | 'matches' | 'uncategorized' | 'examples'>): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE finance_rule_suggestions SET keywords = ?, reason = ?, matches = ?, uncategorized = ?, examples = ? WHERE id = ?', [
    r.keywords,
    r.reason,
    r.matches,
    r.uncategorized,
    r.examples,
    id
  ])
}
export async function getRuleSuggestion(id: number): Promise<DbRuleSuggestionRow | null> {
  const db = await conexao()
  return getOne<DbRuleSuggestionRow>(db, 'SELECT * FROM finance_rule_suggestions WHERE id = ?', [id]) ?? null
}
export async function setRuleSuggestionStatus(id: number, status: 'rejected'): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE finance_rule_suggestions SET status = ? WHERE id = ?', [status, id])
}
export async function deleteRuleSuggestion(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM finance_rule_suggestions WHERE id = ?', [id])
}
/** Aplica categorias vindas das Regras; como em `categorizeNew`, a regra desfaz a marcação automática de transferência. */
export async function setTransactionsCategory(changes: { id: number; categoryId: number }[]): Promise<void> {
  return tx((db) => {
    for (const c of changes) run(db, 'UPDATE transactions SET categoryId = ?, transfer = 0 WHERE id = ?', [c.categoryId, c.id])
  })
}

/**
 * Cria ou atualiza a conta vinda do Open Finance (pelo id do Pluggy) com o saldo atual.
 * O nome só é definido na criação (o usuário pode renomear depois).
 */
export async function upsertExternalAccount(externalId: string, name: string, currency: string, balance: number): Promise<{ id: number; created: boolean }> {
  return tx((db) => {
    const now = new Date().toISOString()
    const cur = getOne<DbAccount>(db, 'SELECT * FROM accounts WHERE externalId = ?', [externalId])
    const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
    const record = (id: number): void =>
      run(
        db,
        'INSERT INTO account_balance_history (accountId, month, balance, syncedAt) VALUES (?, ?, ?, ?) ON CONFLICT(accountId, month) DO UPDATE SET balance = excluded.balance, syncedAt = excluded.syncedAt',
        [id, month, balance, now]
      )
    if (cur) {
      run(db, 'UPDATE accounts SET balance = ?, currency = ?, syncedAt = ? WHERE id = ?', [balance, currency, now, cur.id])
      record(cur.id)
      return { id: cur.id, created: false }
    }
    run(db, 'INSERT INTO accounts (name, currency, balance, externalId, syncedAt) VALUES (?, ?, ?, ?, ?)', [name, currency, balance, externalId, now])
    const id = lastInsertId(db)
    record(id)
    return { id, created: true }
  })
}
export interface DbInvestmentMovement {
  externalId: string
  externalInvestmentId: string
  investmentName: string | null
  investmentKind: string | null
  date: string
  type: string
  movementType: string | null
  amount: number
  netAmount: number | null
  quantity: number | null
}
export async function upsertInvestmentMovements(rows: DbInvestmentMovement[]): Promise<void> {
  return tx((db) => {
    for (const r of rows) {
      run(
        db,
        `INSERT INTO investment_movements (externalId, externalInvestmentId, investmentName, investmentKind, date, type, movementType, amount, netAmount, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(externalId) DO UPDATE SET investmentName = excluded.investmentName, investmentKind = excluded.investmentKind, date = excluded.date,
           type = excluded.type, movementType = excluded.movementType, amount = excluded.amount, netAmount = excluded.netAmount, quantity = excluded.quantity`,
        [r.externalId, r.externalInvestmentId, r.investmentName, r.investmentKind, r.date, r.type, r.movementType, r.amount, r.netAmount, r.quantity]
      )
    }
  })
}
export async function getInvestmentMovements(): Promise<DbInvestmentMovement[]> {
  const db = await conexao()
  return getAll<DbInvestmentMovement>(db, 'SELECT * FROM investment_movements ORDER BY date')
}
/**
 * Saldo separado da conta (dinheiro reservado que o banco não manda pelo Open Finance), por mês.
 * Mês sem registro herda o último valor anterior (ver `reservedAtMonth` no front).
 */
export async function getAccountReservedHistory(): Promise<{ accountId: number; month: string; amount: number; updatedAt: string }[]> {
  const db = await conexao()
  return getAll(db, 'SELECT accountId, month, amount, updatedAt FROM account_reserved_history ORDER BY month')
}
export async function setAccountReserved(accountId: number, month: string, amount: number): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(tt('db.mesInvalido', { month }))
  const db = await conexao()
  run(
    db,
    'INSERT INTO account_reserved_history (accountId, month, amount, updatedAt) VALUES (?, ?, ?, ?) ON CONFLICT(accountId, month) DO UPDATE SET amount = excluded.amount, updatedAt = excluded.updatedAt',
    [accountId, month, amount, new Date().toISOString()]
  )
}
export async function getAccountBalanceHistory(): Promise<{ accountId: number; month: string; balance: number; syncedAt: string }[]> {
  const db = await conexao()
  return getAll(db, 'SELECT accountId, month, balance, syncedAt FROM account_balance_history ORDER BY month')
}
/** Liga à conta as transações que ainda não têm conta. Retorna quantas. */
export async function assignAccountToUnlinked(accountId: number): Promise<number> {
  const db = await conexao()
  const n = getOne<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM transactions WHERE accountId IS NULL')?.n ?? 0
  if (n) run(db, 'UPDATE transactions SET accountId = ? WHERE accountId IS NULL', [accountId])
  return n
}

/**
 * Zera os dados importados do financeiro (transações, investimentos + histórico, contas) para
 * reimportar do Open Finance. Categorias, metas, regras, decisões de recorrência e pendências ficam.
 */
export async function resetFinanceImportedData(): Promise<{ transactions: number; investments: number; accounts: number }> {
  const db = await conexao()
  const count = (t: string): number => getOne<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t}`)?.n ?? 0
  const out = { transactions: count('transactions'), investments: count('investments'), accounts: count('accounts') }
  // uma transação: ou zera tudo, ou nada (antes eram 7 gravações separadas)
  await tx((c) => {
    for (const t of ['transactions', 'investment_history', 'investment_movements', 'investments', 'account_balance_history', 'accounts']) c.run(`DELETE FROM ${t}`)
    c.run("DELETE FROM settings WHERE key = 'finance_default_account'")
  })
  return out
}

// ── Transactions ──
export async function getTransactions(month?: string): Promise<DbTransaction[]> {
  const db = await conexao()
  if (month) {
    return getAll<DbTransaction>(
      db,
      "SELECT * FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date DESC, id DESC",
      [month]
    )
  }
  return getAll<DbTransaction>(db, 'SELECT * FROM transactions ORDER BY date DESC, id DESC')
}
export async function createTransaction(
  accountId: number | null,
  categoryId: number | null,
  amount: number,
  currency: string,
  type: string,
  description: string | null,
  date: string
): Promise<DbTransaction> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO transactions (accountId, categoryId, amount, currency, type, description, date) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [accountId, categoryId, amount, currency, type, description, date]
  )
  return getOne<DbTransaction>(db, 'SELECT * FROM transactions WHERE id = ?', [lastInsertId(db)])!
}
export async function updateTransaction(
  id: number,
  accountId: number | null,
  categoryId: number | null,
  amount: number,
  currency: string,
  type: string,
  description: string | null,
  date: string
): Promise<void> {
  const db = await conexao()
  run(
    db,
    'UPDATE transactions SET accountId = ?, categoryId = ?, amount = ?, currency = ?, type = ?, description = ?, date = ? WHERE id = ?',
    [accountId, categoryId, amount, currency, type, description, date, id]
  )
}
/**
 * Atualiza uma transação importada com o que o banco mandou agora. `fields` traz só o que
 * mudou no banco; categoria e marcação de ignorada (escolhas do usuário) não são tocadas.
 */
export async function applyExternalTransactionUpdate(
  id: number,
  fields: Partial<Pick<DbTransaction, 'amount' | 'description' | 'date' | 'type' | 'paymentMethod' | 'installmentNumber' | 'installmentTotal'>>,
  externalId: string,
  externalSig: string,
  pending: number
): Promise<void> {
  const db = await conexao()
  const sets = ['externalId = ?', 'externalSig = ?', 'pending = ?']
  const vals: (string | number | null)[] = [externalId, externalSig, pending]
  for (const k of ['amount', 'description', 'date', 'type', 'paymentMethod', 'installmentNumber', 'installmentTotal'] as const) {
    if (k in fields) {
      sets.push(`${k} = ?`)
      vals.push(fields[k] ?? null)
    }
  }
  run(db, `UPDATE transactions SET ${sets.join(', ')} WHERE id = ?`, [...vals, id])
}
// ── Recorrência ──
export async function getRecurringOverrides(): Promise<{ key: string; recurring: number }[]> {
  const db = await conexao()
  return getAll<{ key: string; recurring: number }>(db, 'SELECT key, recurring FROM recurring_overrides')
}
/** recurring null = volta para a detecção automática. */
export async function setRecurringOverride(key: string, recurring: boolean | null): Promise<void> {
  const db = await conexao()
  if (recurring == null) run(db, 'DELETE FROM recurring_overrides WHERE key = ?', [key])
  else run(db, 'INSERT INTO recurring_overrides (key, recurring) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET recurring = excluded.recurring', [key, recurring ? 1 : 0])
}
/** Grava o flag `recurring` só nas transações em que ele mudou. Retorna quantas mudaram. */
export async function setTransactionsRecurring(recurringIds: Set<number>): Promise<number> {
  return tx((db) => {
    const rows = getAll<{ id: number; recurring: number }>(db, 'SELECT id, recurring FROM transactions')
    let changed = 0
    for (const r of rows) {
      const want = recurringIds.has(r.id) ? 1 : 0
      if (r.recurring !== want) {
        run(db, 'UPDATE transactions SET recurring = ? WHERE id = ?', [want, r.id])
        changed++
      }
    }
    return changed
  })
}
export async function setTransactionPaymentMethod(id: number, method: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE transactions SET paymentMethod = ? WHERE id = ?', [method, id])
}
/** Só o flag de investimento (manutenção: reclassificação a partir do Open Finance). */
export async function setTransactionInvestmentFlag(id: number, investment: boolean): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE transactions SET investment = ? WHERE id = ?', [investment ? 1 : 0, id])
}
/** Define a natureza: normal, aplicação/resgate de investimento ou transferência entre contas (exclusivas). */
export async function setTransactionKind(id: number, kind: TransactionKind): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE transactions SET investment = ?, transfer = ? WHERE id = ?', [kind === 'investment' ? 1 : 0, kind === 'transfer' ? 1 : 0, id])
}
/** Marca (motivo) ou desmarca (null) a transação como ignorada nos cálculos. */
/**
 * Marca (motivo) ou desmarca (null) a transação como ignorada. Se ela faz parte de um par
 * estorno↔compra, desmarcar desfaz o par inteiro e o estorno não é pareado de novo sozinho.
 */
export async function setTransactionIgnored(id: number, reason: string | null): Promise<void> {
  return tx((db) => {
    if (reason == null) {
      const t = getOne<{ id: number; refundOf: number | null }>(db, 'SELECT id, refundOf FROM transactions WHERE id = ?', [id])
      const refund = t?.refundOf && t.refundOf > 0 ? t : getOne<{ id: number; refundOf: number | null }>(db, 'SELECT id, refundOf FROM transactions WHERE refundOf = ?', [id])
      if (refund && refund.refundOf && refund.refundOf > 0) {
        run(db, 'UPDATE transactions SET ignoredReason = NULL WHERE id IN (?, ?)', [refund.id, refund.refundOf])
        run(db, 'UPDATE transactions SET refundOf = -1 WHERE id = ?', [refund.id])
        return
      }
    } else if (reason) {
      // ignorar um estorno à mão também é uma decisão: não parear depois
      run(db, 'UPDATE transactions SET refundOf = COALESCE(refundOf, -1) WHERE id = ? AND type = ?', [id, 'income'])
    }
    run(db, 'UPDATE transactions SET ignoredReason = ? WHERE id = ?', [reason, id])
  })
}
/** Grava pares estorno→compra: as duas ficam ignoradas (fora dos cálculos). */
export async function applyRefundPairs(pairs: [number, number][], refundReason: string, refundedReason: string): Promise<void> {
  return tx((db) => {
    for (const [refundId, purchaseId] of pairs) {
      run(db, 'UPDATE transactions SET refundOf = ?, ignoredReason = ? WHERE id = ?', [purchaseId, refundReason, refundId])
      run(db, 'UPDATE transactions SET ignoredReason = ? WHERE id = ?', [refundedReason, purchaseId])
    }
  })
}
export async function deleteTransaction(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM transactions WHERE id = ?', [id])
}
export async function bulkInsertTransactions(rows: Omit<DbTransaction, 'id'>[]): Promise<number> {
  return tx((db) => {
    for (const r of rows) {
      run(
        db,
        'INSERT INTO transactions (accountId, categoryId, amount, currency, type, description, date, ignoredReason, externalId, externalSig, pending, investment, transfer, paymentMethod, installmentNumber, installmentTotal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [r.accountId, r.categoryId, r.amount, r.currency, r.type, r.description, r.date, r.ignoredReason ?? null, r.externalId ?? null, r.externalSig ?? null, r.pending ?? 0, r.investment ?? 0, r.transfer ?? 0, r.paymentMethod ?? null, r.installmentNumber ?? null, r.installmentTotal ?? null]
      )
    }
    return rows.length
  })
}

// ── Budgets ──
export async function getBudgets(month: string): Promise<DbBudget[]> {
  const db = await conexao()
  return getAll<DbBudget>(db, 'SELECT * FROM budgets WHERE month = ?', [month])
}
export async function setBudget(categoryId: number, month: string, amount: number): Promise<void> {
  const db = await conexao()
  const existing = getOne<DbBudget>(db, 'SELECT * FROM budgets WHERE categoryId = ? AND month = ?', [categoryId, month])
  if (existing) {
    run(db, 'UPDATE budgets SET amount = ? WHERE id = ?', [amount, existing.id])
  } else {
    run(db, 'INSERT INTO budgets (categoryId, month, amount) VALUES (?, ?, ?)', [categoryId, month, amount])
  }
}

// ── Investments ──
function currentMonthKey(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Sync investments.amount to the value of the investment's most recent month (0 se encerrado). */
function syncInvestmentLatest(db: Conexao, investmentId: number): void {
  const latest = getOne<DbInvestmentHistory>(
    db,
    'SELECT * FROM investment_history WHERE investmentId = ? ORDER BY month DESC LIMIT 1',
    [investmentId]
  )
  if (latest) run(db, 'UPDATE investments SET amount = ? WHERE id = ?', [latest.closed ? 0 : latest.amount, investmentId])
}

export async function getInvestments(): Promise<DbInvestment[]> {
  const db = await conexao()
  return getAll<DbInvestment>(db, 'SELECT * FROM investments ORDER BY name')
}
export async function getInvestmentHistory(): Promise<DbInvestmentHistory[]> {
  const db = await conexao()
  return getAll<DbInvestmentHistory>(db, 'SELECT * FROM investment_history ORDER BY month')
}
/** Cria o investimento com o valor inicial registrado em `month` (YYYY-MM; padrão: mês atual). */
export async function createInvestment(
  name: string,
  type: string | null,
  amount: number,
  currency: string,
  month?: string,
  groupKey?: string | null
): Promise<DbInvestment> {
  return tx((db) => {
    run(db, 'INSERT INTO investments (name, type, amount, currency, groupKey) VALUES (?, ?, ?, ?, ?)', [name, type, amount, currency, groupKey ?? null])
    const id = lastInsertId(db)
    run(db, 'INSERT INTO investment_history (investmentId, month, amount) VALUES (?, ?, ?)', [id, month || currentMonthKey(), amount])
    return getOne<DbInvestment>(db, 'SELECT * FROM investments WHERE id = ?', [id])!
  })
}
/** Upsert an investment's value for a given month (reabre se o mês estava encerrado). */
export async function setInvestmentValue(investmentId: number, month: string, amount: number): Promise<void> {
  return tx((db) => {
    const existing = getOne<DbInvestmentHistory>(
      db,
      'SELECT * FROM investment_history WHERE investmentId = ? AND month = ?',
      [investmentId, month]
    )
    if (existing) {
      run(db, 'UPDATE investment_history SET amount = ?, closed = 0 WHERE id = ?', [amount, existing.id])
    } else {
      run(db, 'INSERT INTO investment_history (investmentId, month, amount) VALUES (?, ?, ?)', [investmentId, month, amount])
    }
    syncInvestmentLatest(db, investmentId)
  })
}
/**
 * Encerra o investimento a partir de `month`: apaga os registros desse mês em diante e grava
 * um marcador `closed`. Os meses anteriores ficam intactos. Se não sobrar nenhum registro
 * anterior, o investimento nunca existiu antes desse mês e é excluído por completo.
 */
export async function closeInvestment(id: number, month: string): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM investment_history WHERE investmentId = ? AND month >= ?', [id, month])
    const before = getOne<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM investment_history WHERE investmentId = ?', [id])
    if (!before?.n) {
      run(db, 'DELETE FROM investments WHERE id = ?', [id])
      return
    }
    run(db, 'INSERT INTO investment_history (investmentId, month, amount, closed) VALUES (?, ?, 0, 1)', [id, month])
    syncInvestmentLatest(db, id)
  })
}
export async function renameInvestment(id: number, name: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE investments SET name = ? WHERE id = ?', [name, id])
}
/** Muda o grupo do investimento (null = volta a inferir pelo tipo). A sincronização não mexe nisso. */
export async function setInvestmentGroup(id: number, groupKey: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE investments SET groupKey = ? WHERE id = ?', [groupKey, id])
}

// ── Grupos de investimento ──
export async function getInvestmentGroups(): Promise<InvestmentGroupDef[]> {
  const db = await conexao()
  return getAll<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups ORDER BY sortOrder, label')
}
/** Cria um grupo no fim da lista (antes de "Outros", se ele for o último). */
export async function createInvestmentGroup(label: string, icon: string): Promise<InvestmentGroupDef> {
  return tx((db) => {
    const last = getOne<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups ORDER BY sortOrder DESC, label DESC LIMIT 1')
    let order = (last?.sortOrder ?? 0) + 10
    if (last?.key === 'outros') {
      // "Outros" fica sempre por último se ainda estiver lá
      order = last.sortOrder
      run(db, 'UPDATE investment_groups SET sortOrder = ? WHERE key = ?', [last.sortOrder + 10, 'outros'])
    }
    const key = `g${Date.now().toString(36)}`
    run(db, 'INSERT INTO investment_groups (key, label, icon, sortOrder, builtin) VALUES (?, ?, ?, ?, 0)', [key, label, icon || '📦', order])
    return getOne<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups WHERE key = ?', [key])!
  })
}
export async function updateInvestmentGroup(key: string, label: string, icon: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE investment_groups SET label = ?, icon = ? WHERE key = ?', [label, icon || '📦', key])
}
/** Exclui um grupo criado (os padrão não); os itens dele voltam ao grupo inferido pelo tipo. */
export async function deleteInvestmentGroup(key: string): Promise<void> {
  return tx((db) => {
    const g = getOne<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups WHERE key = ?', [key])
    if (!g || g.builtin) return
    run(db, 'UPDATE investments SET groupKey = NULL WHERE groupKey = ?', [key])
    run(db, 'DELETE FROM investment_groups WHERE key = ?', [key])
  })
}
/** Troca a posição do grupo com o vizinho (dir −1 = sobe, 1 = desce). */
export async function moveInvestmentGroup(key: string, dir: -1 | 1): Promise<void> {
  return tx((db) => {
    const all = getAll<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups ORDER BY sortOrder, label')
    const i = all.findIndex((g) => g.key === key)
    const j = i + dir
    if (i < 0 || j < 0 || j >= all.length) return
    // renumera para não depender de sortOrder distintos
    const order = all.map((g) => g.key)
    ;[order[i], order[j]] = [order[j], order[i]]
    order.forEach((k, idx) => run(db, 'UPDATE investment_groups SET sortOrder = ? WHERE key = ?', [(idx + 1) * 10, k]))
  })
}

/** Vincula/atualiza o investimento com o Open Finance. `name` só muda se o usuário não renomeou. */
export async function setInvestmentExternal(
  id: number,
  externalId: string,
  externalName: string,
  details: string,
  type: string,
  name?: string
): Promise<void> {
  return tx((db) => {
    if (name) run(db, 'UPDATE investments SET name = ? WHERE id = ?', [name, id])
    run(db, 'UPDATE investments SET externalId = ?, externalName = ?, details = ?, type = ? WHERE id = ?', [externalId, externalName, details, type, id])
  })
}
/** Registro mais recente do investimento (para saber valor atual / se está encerrado). */
export async function getInvestmentLatest(id: number): Promise<DbInvestmentHistory | null> {
  const db = await conexao()
  return getOne<DbInvestmentHistory>(db, 'SELECT * FROM investment_history WHERE investmentId = ? ORDER BY month DESC LIMIT 1', [id]) ?? null
}
/** Exclui o investimento de todos os meses. */
export async function deleteInvestment(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM investment_history WHERE investmentId = ?', [id])
    run(db, 'DELETE FROM investments WHERE id = ?', [id])
  })
}

// ══════════════════════════════════════════════════════════════════════════════
// Travel (trips, flight watches)
// ══════════════════════════════════════════════════════════════════════════════

export interface DbTrip {
  id: number
  origin: string | null
  destination: string
  startDate: string | null
  endDate: string | null
  budget: number | null
  currency: string
  status: string
}
export interface DbFlightWatch {
  id: number
  tripId: number | null
  origin: string | null
  destination: string | null
  price: number | null
  currency: string
  lastChecked: string | null
}

export async function getTrips(): Promise<DbTrip[]> {
  const db = await conexao()
  return getAll<DbTrip>(db, 'SELECT * FROM trips ORDER BY startDate IS NULL, startDate ASC')
}
export async function createTrip(
  origin: string | null,
  destination: string,
  startDate: string | null,
  endDate: string | null,
  budget: number | null,
  currency: string,
  status: string
): Promise<DbTrip> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO trips (origin, destination, startDate, endDate, budget, currency, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [origin, destination, startDate, endDate, budget, currency, status]
  )
  return getOne<DbTrip>(db, 'SELECT * FROM trips WHERE id = ?', [lastInsertId(db)])!
}
export async function updateTrip(
  id: number,
  origin: string | null,
  destination: string,
  startDate: string | null,
  endDate: string | null,
  budget: number | null,
  currency: string,
  status: string
): Promise<void> {
  const db = await conexao()
  run(
    db,
    'UPDATE trips SET origin = ?, destination = ?, startDate = ?, endDate = ?, budget = ?, currency = ?, status = ? WHERE id = ?',
    [origin, destination, startDate, endDate, budget, currency, status, id]
  )
}
export async function deleteTrip(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM trips WHERE id = ?', [id])
}

export async function getFlightWatches(): Promise<DbFlightWatch[]> {
  const db = await conexao()
  return getAll<DbFlightWatch>(db, 'SELECT * FROM flight_watches ORDER BY id DESC')
}
export async function createFlightWatch(
  tripId: number | null,
  origin: string | null,
  destination: string | null,
  price: number | null,
  currency: string,
  lastChecked: string
): Promise<DbFlightWatch> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO flight_watches (tripId, origin, destination, price, currency, lastChecked) VALUES (?, ?, ?, ?, ?, ?)',
    [tripId, origin, destination, price, currency, lastChecked]
  )
  return getOne<DbFlightWatch>(db, 'SELECT * FROM flight_watches WHERE id = ?', [lastInsertId(db)])!
}
export async function deleteFlightWatch(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM flight_watches WHERE id = ?', [id])
}

export async function updateFlightWatchPrice(
  id: number,
  price: number,
  lastChecked: string
): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE flight_watches SET price = ?, lastChecked = ? WHERE id = ?', [price, lastChecked, id])
}

// ── Trip documents (per-trip checklist) ─────────────────────────────────────────

export interface DbTripDocument {
  tripId: number
  item: string
  checked: number
}

export async function getTripDocuments(tripId: number): Promise<DbTripDocument[]> {
  const db = await conexao()
  return getAll<DbTripDocument>(db, 'SELECT * FROM trip_documents WHERE tripId = ?', [tripId])
}

export async function setTripDocument(tripId: number, item: string, checked: number): Promise<void> {
  const db = await conexao()
  run(
    db,
    `INSERT INTO trip_documents (tripId, item, checked) VALUES (?, ?, ?)
     ON CONFLICT(tripId, item) DO UPDATE SET checked = excluded.checked`,
    [tripId, item, checked]
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// IA — Skills, Agentes, Execuções (ids TEXT uuid p/ export/import portável)
// ══════════════════════════════════════════════════════════════════════════════

export interface DbSkill {
  id: string
  name: string
  description: string | null
  category: string | null
  tags: string // JSON array
  content: string
  isFavorite: number
  usageCount: number
  createdAt: string
  updatedAt: string
}

export interface DbAgent {
  id: string
  name: string
  description: string | null
  role: string | null
  systemPrompt: string
  defaultSkillIds: string // JSON array
  tags: string // JSON array
  isFavorite: number
  /** Projeto do agente; null = genérico. */
  projectId: number | null
  createdAt: string
  updatedAt: string
}

export interface DbPromptExecution {
  id: string
  createdAt: string
  agentId: string | null
  skillIds: string // JSON array
  userPrompt: string
  finalPrompt: string
  response: string | null
}

// ── Skills ──────────────────────────────────────────────────────────────────

export async function getSkills(): Promise<DbSkill[]> {
  const db = await conexao()
  return getAll<DbSkill>(db, 'SELECT * FROM skills ORDER BY isFavorite DESC, updatedAt DESC')
}

export async function createSkill(
  name: string,
  description: string | null,
  category: string | null,
  tags: string,
  content: string
): Promise<DbSkill> {
  const db = await conexao()
  const now = new Date().toISOString()
  const id = randomUUID()
  run(
    db,
    `INSERT INTO skills (id, name, description, category, tags, content, isFavorite, usageCount, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
    [id, name, description, category, tags, content, now, now]
  )
  return getOne<DbSkill>(db, 'SELECT * FROM skills WHERE id = ?', [id])!
}

export async function updateSkill(
  id: string,
  name: string,
  description: string | null,
  category: string | null,
  tags: string,
  content: string
): Promise<DbSkill> {
  const db = await conexao()
  run(
    db,
    'UPDATE skills SET name = ?, description = ?, category = ?, tags = ?, content = ?, updatedAt = ? WHERE id = ?',
    [name, description, category, tags, content, new Date().toISOString(), id]
  )
  return getOne<DbSkill>(db, 'SELECT * FROM skills WHERE id = ?', [id])!
}

export async function deleteSkill(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM skills WHERE id = ?', [id])
}

export async function toggleSkillFavorite(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE skills SET isFavorite = 1 - isFavorite WHERE id = ?', [id])
}

export async function incrementSkillUsage(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE skills SET usageCount = usageCount + 1 WHERE id = ?', [id])
}

/** Import a skill object; assigns a fresh id if the incoming id already exists (no clobber). */
export async function importSkill(s: Partial<DbSkill> & { name: string }): Promise<DbSkill> {
  const db = await conexao()
  const now = new Date().toISOString()
  const exists = s.id ? getOne<DbSkill>(db, 'SELECT id FROM skills WHERE id = ?', [s.id]) : null
  const id = exists || !s.id ? randomUUID() : s.id
  run(
    db,
    `INSERT INTO skills (id, name, description, category, tags, content, isFavorite, usageCount, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      id,
      s.name,
      s.description ?? null,
      s.category ?? null,
      s.tags ?? '[]',
      s.content ?? '',
      s.isFavorite ?? 0,
      s.createdAt ?? now,
      now
    ]
  )
  return getOne<DbSkill>(db, 'SELECT * FROM skills WHERE id = ?', [id])!
}

// ── Agents ──────────────────────────────────────────────────────────────────

export async function getAgents(): Promise<DbAgent[]> {
  const db = await conexao()
  return getAll<DbAgent>(db, 'SELECT * FROM agents ORDER BY isFavorite DESC, updatedAt DESC')
}

export async function createAgent(
  name: string,
  description: string | null,
  role: string | null,
  systemPrompt: string,
  defaultSkillIds: string,
  tags: string,
  projectId: number | null = null
): Promise<DbAgent> {
  const db = await conexao()
  const now = new Date().toISOString()
  const id = randomUUID()
  run(
    db,
    `INSERT INTO agents (id, name, description, role, systemPrompt, defaultSkillIds, tags, isFavorite, projectId, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [id, name, description, role, systemPrompt, defaultSkillIds, tags, projectId, now, now]
  )
  return getOne<DbAgent>(db, 'SELECT * FROM agents WHERE id = ?', [id])!
}

export async function updateAgent(
  id: string,
  name: string,
  description: string | null,
  role: string | null,
  systemPrompt: string,
  defaultSkillIds: string,
  tags: string,
  projectId: number | null = null
): Promise<DbAgent> {
  const db = await conexao()
  run(
    db,
    'UPDATE agents SET name = ?, description = ?, role = ?, systemPrompt = ?, defaultSkillIds = ?, tags = ?, projectId = ?, updatedAt = ? WHERE id = ?',
    [name, description, role, systemPrompt, defaultSkillIds, tags, projectId, new Date().toISOString(), id]
  )
  return getOne<DbAgent>(db, 'SELECT * FROM agents WHERE id = ?', [id])!
}

export async function deleteAgent(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM agents WHERE id = ?', [id])
}

export async function toggleAgentFavorite(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE agents SET isFavorite = 1 - isFavorite WHERE id = ?', [id])
}

export async function importAgent(a: Partial<DbAgent> & { name: string }): Promise<DbAgent> {
  const db = await conexao()
  const now = new Date().toISOString()
  const exists = a.id ? getOne<DbAgent>(db, 'SELECT id FROM agents WHERE id = ?', [a.id]) : null
  const id = exists || !a.id ? randomUUID() : a.id
  // Projeto só é mantido se existir neste banco (arquivo pode vir de outra instalação).
  const projectId =
    typeof a.projectId === 'number' && getOne<{ id: number }>(db, 'SELECT id FROM projects WHERE id = ?', [a.projectId]) ? a.projectId : null
  run(
    db,
    `INSERT INTO agents (id, name, description, role, systemPrompt, defaultSkillIds, tags, isFavorite, projectId, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      a.name,
      a.description ?? null,
      a.role ?? null,
      a.systemPrompt ?? '',
      a.defaultSkillIds ?? '[]',
      a.tags ?? '[]',
      a.isFavorite ?? 0,
      projectId,
      a.createdAt ?? now,
      now
    ]
  )
  return getOne<DbAgent>(db, 'SELECT * FROM agents WHERE id = ?', [id])!
}

// ── Executions ────────────────────────────────────────────────────────────────

export async function getExecutions(): Promise<DbPromptExecution[]> {
  const db = await conexao()
  return getAll<DbPromptExecution>(db, 'SELECT * FROM prompt_executions ORDER BY createdAt DESC')
}

export async function createExecution(
  agentId: string | null,
  skillIds: string, // JSON array
  userPrompt: string,
  finalPrompt: string,
  response: string | null
): Promise<DbPromptExecution> {
  return tx((db) => {
    const id = randomUUID()
    run(
      db,
      `INSERT INTO prompt_executions (id, createdAt, agentId, skillIds, userPrompt, finalPrompt, response)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, new Date().toISOString(), agentId, skillIds, userPrompt, finalPrompt, response]
    )
    // bump usage of each skill referenced (only malformed JSON is ignored; a database error aborts the whole operation)
    let ids: unknown = []
    try {
      ids = JSON.parse(skillIds)
    } catch {
      // ignore malformed skillIds
    }
    for (const sid of Array.isArray(ids) ? ids : []) run(db, 'UPDATE skills SET usageCount = usageCount + 1 WHERE id = ?', [String(sid)])
    return getOne<DbPromptExecution>(db, 'SELECT * FROM prompt_executions WHERE id = ?', [id])!
  })
}

export async function deleteExecution(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM prompt_executions WHERE id = ?', [id])
}

// ── Links: ver server/links/repo.ts (Links V2) ─────────────────────────────────

// ══════════════════════════════════════════════════════════════════════════════
// Travel Stay Finder (favoritos, watches, histórico de preço/busca)
// ══════════════════════════════════════════════════════════════════════════════
export interface DbStayFavorite {
  id: string
  tripId: number | null
  provider: string
  listingUrl: string
  title: string
  pricePerNight: number
  currency: string
  data: string
  createdAt: string
}
export async function getStayFavorites(): Promise<DbStayFavorite[]> {
  const db = await conexao()
  return getAll<DbStayFavorite>(db, 'SELECT * FROM travel_stay_favorites ORDER BY createdAt DESC')
}
export async function addStayFavorite(f: DbStayFavorite): Promise<void> {
  const db = await conexao()
  run(
    db,
    'INSERT OR REPLACE INTO travel_stay_favorites (id, tripId, provider, listingUrl, title, pricePerNight, currency, data, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [f.id, f.tripId, f.provider, f.listingUrl, f.title, f.pricePerNight, f.currency, f.data, f.createdAt || new Date().toISOString()]
  )
}
export async function removeStayFavorite(id: string): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM travel_stay_favorites WHERE id = ?', [id])
}

export interface DbStayWatch {
  id: string
  city: string
  filters: string
  currentPrice: number
  bestPrice: number
  currency: string
  lastCheckedAt: string | null
  createdAt: string
}
export async function getStayWatches(): Promise<DbStayWatch[]> {
  const db = await conexao()
  return getAll<DbStayWatch>(db, 'SELECT * FROM travel_stay_watches ORDER BY createdAt DESC')
}
export async function addStayWatch(w: DbStayWatch): Promise<void> {
  const db = await conexao()
  run(
    db,
    'INSERT OR REPLACE INTO travel_stay_watches (id, city, filters, currentPrice, bestPrice, currency, lastCheckedAt, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [w.id, w.city, w.filters, w.currentPrice, w.bestPrice, w.currency, w.lastCheckedAt, w.createdAt || new Date().toISOString()]
  )
}
export async function updateStayWatchPrice(id: string, currentPrice: number, bestPrice: number, checkedAt: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE travel_stay_watches SET currentPrice = ?, bestPrice = ?, lastCheckedAt = ? WHERE id = ?', [currentPrice, bestPrice, checkedAt, id])
}
export async function removeStayWatch(id: string): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM travel_stay_watches WHERE id = ?', [id])
    run(db, 'DELETE FROM travel_stay_price_history WHERE watchId = ?', [id])
  })
}

export interface DbStayPricePoint {
  id: string
  watchId: string
  checkedAt: string
  price: number
  currency: string
}
export async function getStayPriceHistory(watchId: string): Promise<DbStayPricePoint[]> {
  const db = await conexao()
  return getAll<DbStayPricePoint>(db, 'SELECT * FROM travel_stay_price_history WHERE watchId = ? ORDER BY checkedAt ASC', [watchId])
}
export async function addStayPricePoint(p: DbStayPricePoint): Promise<void> {
  const db = await conexao()
  run(db, 'INSERT INTO travel_stay_price_history (id, watchId, checkedAt, price, currency) VALUES (?, ?, ?, ?, ?)', [p.id, p.watchId, p.checkedAt, p.price, p.currency])
}

export interface DbStaySearchHistory {
  id: number
  filters: string
  createdAt: string
}
export async function getStaySearchHistory(): Promise<DbStaySearchHistory[]> {
  const db = await conexao()
  return getAll<DbStaySearchHistory>(db, 'SELECT * FROM travel_stay_search_history ORDER BY id DESC LIMIT 20')
}
export async function addStaySearchHistory(filters: string): Promise<void> {
  const db = await conexao()
  run(db, 'INSERT INTO travel_stay_search_history (filters, createdAt) VALUES (?, ?)', [filters, new Date().toISOString()])
  // keep only the latest 20: poda idempotente (a próxima inserção repete), independente da inserção de propósito
  escritasIndependentes('histórico de busca: poda idempotente depois da inserção', () =>
    run(db, 'DELETE FROM travel_stay_search_history WHERE id NOT IN (SELECT id FROM travel_stay_search_history ORDER BY id DESC LIMIT 20)')
  )
}

// ══════════════════════════════════════════════════════════════════════════════
// CRM pessoal (contatos / relações)
// ══════════════════════════════════════════════════════════════════════════════
export interface DbContact {
  id: number
  name: string
  location: string | null
  country: string | null
  state: string | null
  birthday: string | null
  interests: string | null
  context: string | null
  lastContactAt: string | null
  nextFollowUp: string | null
  createdAt: string
}
export async function getContacts(): Promise<DbContact[]> {
  const db = await conexao()
  return getAll<DbContact>(db, 'SELECT * FROM contacts ORDER BY name COLLATE NOCASE ASC')
}
export async function createContact(
  name: string,
  location: string | null,
  country: string | null,
  state: string | null,
  birthday: string | null,
  interests: string | null,
  context: string | null,
  nextFollowUp: string | null
): Promise<DbContact> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO contacts (name, location, country, state, birthday, interests, context, nextFollowUp, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [name, location, country, state, birthday, interests, context, nextFollowUp, new Date().toISOString()]
  )
  return getOne<DbContact>(db, 'SELECT * FROM contacts WHERE id = ?', [lastInsertId(db)])!
}
export async function updateContact(
  id: number,
  name: string,
  location: string | null,
  country: string | null,
  state: string | null,
  birthday: string | null,
  interests: string | null,
  context: string | null,
  lastContactAt: string | null,
  nextFollowUp: string | null
): Promise<DbContact> {
  const db = await conexao()
  run(
    db,
    'UPDATE contacts SET name = ?, location = ?, country = ?, state = ?, birthday = ?, interests = ?, context = ?, lastContactAt = ?, nextFollowUp = ? WHERE id = ?',
    [name, location, country, state, birthday, interests, context, lastContactAt, nextFollowUp, id]
  )
  return getOne<DbContact>(db, 'SELECT * FROM contacts WHERE id = ?', [id])!
}
/** Mark a conversation now: set lastContactAt and clear the follow-up. */
export async function logContact(id: number): Promise<DbContact> {
  const db = await conexao()
  run(db, 'UPDATE contacts SET lastContactAt = ?, nextFollowUp = NULL WHERE id = ?', [new Date().toISOString(), id])
  return getOne<DbContact>(db, 'SELECT * FROM contacts WHERE id = ?', [id])!
}
export async function deleteContact(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM contacts WHERE id = ?', [id])
}

// ══════════════════════════════════════════════════════════════════════════════
// Automações: regras + agendador
// ══════════════════════════════════════════════════════════════════════════════
export interface DbRule {
  id: number
  type: string
  enabled: number
  params: string
  lastFiredAt: string | null
  createdAt: string
}
export async function getRules(): Promise<DbRule[]> {
  const db = await conexao()
  return getAll<DbRule>(db, 'SELECT * FROM rules ORDER BY id ASC')
}
export async function createRule(type: string, params: string): Promise<DbRule> {
  const db = await conexao()
  run(db, 'INSERT INTO rules (type, enabled, params, createdAt) VALUES (?, 1, ?, ?)', [type, params, new Date().toISOString()])
  return getOne<DbRule>(db, 'SELECT * FROM rules WHERE id = ?', [lastInsertId(db)])!
}
export async function updateRule(id: number, enabled: number, params: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE rules SET enabled = ?, params = ? WHERE id = ?', [enabled, params, id])
}
export async function setRuleFired(id: number, at: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE rules SET lastFiredAt = ? WHERE id = ?', [at, id])
}
export async function deleteRule(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM rules WHERE id = ?', [id])
}

export interface DbScheduledJob {
  id: number
  name: string
  prompt: string
  hour: number
  enabled: number
  lastRunAt: string | null
  createdAt: string
}
export async function getScheduledJobs(): Promise<DbScheduledJob[]> {
  const db = await conexao()
  return getAll<DbScheduledJob>(db, 'SELECT * FROM scheduled_jobs ORDER BY id ASC')
}
export async function createScheduledJob(name: string, prompt: string, hour: number): Promise<DbScheduledJob> {
  const db = await conexao()
  run(db, 'INSERT INTO scheduled_jobs (name, prompt, hour, enabled, createdAt) VALUES (?, ?, ?, 1, ?)', [name, prompt, hour, new Date().toISOString()])
  return getOne<DbScheduledJob>(db, 'SELECT * FROM scheduled_jobs WHERE id = ?', [lastInsertId(db)])!
}
export async function updateScheduledJob(id: number, name: string, prompt: string, hour: number, enabled: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE scheduled_jobs SET name = ?, prompt = ?, hour = ?, enabled = ? WHERE id = ?', [name, prompt, hour, enabled, id])
}
export async function setJobRan(id: number, at: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE scheduled_jobs SET lastRunAt = ? WHERE id = ?', [at, id])
}
export async function deleteScheduledJob(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM scheduled_jobs WHERE id = ?', [id])
}

// ══════════════════════════════════════════════════════════════════════════════
// Metas mensais
// ══════════════════════════════════════════════════════════════════════════════
export interface DbGoal {
  id: number
  month: string
  title: string
  kind: string
  refId: number | null
  target: number
  current: number
  unit: string | null
  done: number
  createdAt: string
}
export async function getGoals(month: string): Promise<DbGoal[]> {
  const db = await conexao()
  return getAll<DbGoal>(db, 'SELECT * FROM goals WHERE month = ? ORDER BY done ASC, id ASC', [month])
}
export async function createGoal(
  month: string,
  title: string,
  kind: string,
  refId: number | null,
  target: number,
  unit: string | null
): Promise<DbGoal> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO goals (month, title, kind, refId, target, current, unit, done, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)',
    [month, title, kind, refId, target, unit, new Date().toISOString()]
  )
  return getOne<DbGoal>(db, 'SELECT * FROM goals WHERE id = ?', [lastInsertId(db)])!
}
export async function updateGoal(
  id: number,
  title: string,
  target: number,
  current: number,
  unit: string | null,
  done: number
): Promise<DbGoal> {
  const db = await conexao()
  run(db, 'UPDATE goals SET title = ?, target = ?, current = ?, unit = ?, done = ? WHERE id = ?', [title, target, current, unit, done, id])
  return getOne<DbGoal>(db, 'SELECT * FROM goals WHERE id = ?', [id])!
}
export async function deleteGoal(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM goals WHERE id = ?', [id])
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

// ══════════════════════════════════════════════════════════════════════════════
// Uso de tokens da IA (Claude CLI)
// ══════════════════════════════════════════════════════════════════════════════
export interface AiUsageInput {
  source: string
  projectId?: number | null
  model?: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  costUsd: number
  durationMs?: number | null
  numTurns?: number | null
  isError?: boolean
}
export interface DbAiUsage {
  id: number
  createdAt: string
  source: string
  projectId: number | null
  projectName: string | null
  projectColor: string | null
  model: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  costUsd: number
  durationMs: number | null
  numTurns: number | null
  isError: number
}
export async function recordAiUsage(u: AiUsageInput): Promise<void> {
  const db = await conexao()
  run(
    db,
    `INSERT INTO ai_usage (createdAt, source, projectId, model, inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens, costUsd, durationMs, numTurns, isError)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      new Date().toISOString(),
      u.source || 'outro',
      u.projectId ?? null,
      u.model ?? null,
      Math.round(u.inputTokens || 0),
      Math.round(u.outputTokens || 0),
      Math.round(u.cacheReadTokens || 0),
      Math.round(u.cacheCreationTokens || 0),
      u.costUsd || 0,
      u.durationMs ?? null,
      u.numTurns ?? null,
      u.isError ? 1 : 0
    ]
  )
}
/** Execuções no intervalo [from, to) (ISO), com o nome do projeto quando houver. */
export async function getAiUsage(from: string, to: string): Promise<DbAiUsage[]> {
  const db = await conexao()
  return getAll<DbAiUsage>(
    db,
    `SELECT u.*, p.name AS projectName, p.color AS projectColor
       FROM ai_usage u LEFT JOIN projects p ON p.id = u.projectId
      WHERE u.createdAt >= ? AND u.createdAt < ?
      ORDER BY u.createdAt DESC`,
    [from, to]
  )
}

// ── Chamadas de IA (configuração por chamada do catálogo) ─────────────────────
export interface DbAiChamada {
  id: string
  template: string | null
  sistema: string | null
  /** Motor escolhido pelo usuário (null = padrão da chamada). */
  motor: string | null
  /** Modelo/effort escolhidos para o motor em uso (null = padrão). */
  modelo: string | null
  effort: string | null
  updatedAt: string
}

export async function getAiChamadas(): Promise<DbAiChamada[]> {
  return getAll<DbAiChamada>(await conexao(), 'SELECT * FROM ai_chamadas')
}

export async function getAiChamada(id: string): Promise<DbAiChamada | null> {
  return getOne<DbAiChamada>(await conexao(), 'SELECT * FROM ai_chamadas WHERE id = ?', [id])
}

/** Grava o motor escolhido (null = padrão da chamada). Modelo/effort são do motor: voltam ao padrão. */
export async function setAiChamadaMotor(id: string, motor: string | null): Promise<void> {
  const db = await conexao()
  run(
    db,
    `INSERT INTO ai_chamadas (id, motor, modelo, effort, updatedAt) VALUES (?, ?, NULL, NULL, ?)
     ON CONFLICT(id) DO UPDATE SET motor = excluded.motor, modelo = NULL, effort = NULL, updatedAt = excluded.updatedAt`,
    [id, motor, new Date().toISOString()]
  )
}

/** Grava modelo e effort (null = padrão do motor em uso). */
export async function setAiChamadaModelo(id: string, modelo: string | null, effort: string | null): Promise<void> {
  const db = await conexao()
  run(
    db,
    `INSERT INTO ai_chamadas (id, modelo, effort, updatedAt) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET modelo = excluded.modelo, effort = excluded.effort, updatedAt = excluded.updatedAt`,
    [id, modelo, effort, new Date().toISOString()]
  )
}

/** Grava o prompt sobrescrito (null = usar o padrão naquele campo). */
export async function setAiChamadaPrompt(id: string, template: string | null, sistema: string | null): Promise<void> {
  const db = await conexao()
  run(
    db,
    `INSERT INTO ai_chamadas (id, template, sistema, updatedAt) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET template = excluded.template, sistema = excluded.sistema, updatedAt = excluded.updatedAt`,
    [id, template, sistema, new Date().toISOString()]
  )
}

// ── Notificações ──────────────────────────────────────────────────────────────
export interface DbNotification {
  id: number
  createdAt: string
  title: string
  body: string
  source: string
  page: string | null
  readAt: string | null
}

export interface NotificationInput {
  title: string
  body?: string
  source?: string
  page?: string | null
}

/** Quantas notificações manter; as mais antigas são descartadas ao criar novas. */
const NOTIFICATIONS_KEEP = 500

export async function createNotification(n: NotificationInput): Promise<DbNotification> {
  const db = await conexao()
  run(db, 'INSERT INTO notifications (createdAt, title, body, source, page) VALUES (?, ?, ?, ?, ?)', [
    new Date().toISOString(),
    n.title,
    n.body ?? '',
    n.source || 'sistema',
    n.page ?? null
  ])
  // sql.js é síncrono: a última linha é a recém-inserida (e o mesmo vale para um driver nativo)
  const created = getOne<DbNotification>(db, 'SELECT * FROM notifications ORDER BY id DESC LIMIT 1')!
  if (created.id > NOTIFICATIONS_KEEP) {
    // poda idempotente: a notificação já está confirmada; se a poda falhar, a próxima repete
    escritasIndependentes('notificações: poda idempotente depois da inserção', () => run(db, 'DELETE FROM notifications WHERE id <= ?', [created.id - NOTIFICATIONS_KEEP]))
  }
  return created
}

export async function getNotifications(limit = 100): Promise<DbNotification[]> {
  const db = await conexao()
  return getAll<DbNotification>(db, 'SELECT * FROM notifications ORDER BY id DESC LIMIT ?', [limit])
}

export async function getUnreadNotificationCount(): Promise<number> {
  const db = await conexao()
  return getOne<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM notifications WHERE readAt IS NULL')?.n ?? 0
}

export async function markNotificationRead(id: number, read = true): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE notifications SET readAt = ? WHERE id = ?', [read ? new Date().toISOString() : null, id])
}

/** Aba do sino: 'claude' = avisos do Prompt Runner; 'other' = o resto; sem escopo = todas. */
export type NotificationScope = 'claude' | 'other'

function notificationScopeSql(scope?: NotificationScope): string {
  if (scope === 'claude') return " AND (source = 'claude' OR page = 'ai-runner')"
  if (scope === 'other') return " AND source <> 'claude' AND (page IS NULL OR page <> 'ai-runner')"
  return ''
}

export async function markAllNotificationsRead(scope?: NotificationScope): Promise<void> {
  const db = await conexao()
  run(db, `UPDATE notifications SET readAt = ? WHERE readAt IS NULL${notificationScopeSql(scope)}`, [new Date().toISOString()])
}

export async function deleteNotification(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM notifications WHERE id = ?', [id])
}

/** Remove todas (onlyRead = só as já lidas). */
export async function clearNotifications(onlyRead = false, scope?: NotificationScope): Promise<void> {
  const db = await conexao()
  run(db, `DELETE FROM notifications WHERE 1 = 1${onlyRead ? ' AND readAt IS NOT NULL' : ''}${notificationScopeSql(scope)}`)
}

// ══════════════════════════════════════════════════════════════════════════════
// Central de Projetos — situação, próxima ação, ciclos, histórico, base de conhecimento
// ══════════════════════════════════════════════════════════════════════════════

export const PROJECT_STATUSES = ['incubadora', 'fila', 'baixa', 'foco', 'pausado', 'concluido', 'encerrado'] as const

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

export async function getProject(id: number): Promise<DbProject | null> {
  const db = await conexao()
  return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
}

export interface DbProjectEvent {
  id: number
  projectId: number
  kind: string
  fromStatus: string | null
  toStatus: string | null
  text: string | null
  createdAt: string
}

export async function addProjectEvent(projectId: number, kind: string, text: string | null, fromStatus: string | null = null, toStatus: string | null = null): Promise<void> {
  const db = await conexao()
  run(db, 'INSERT INTO project_events (projectId, kind, fromStatus, toStatus, text, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
    projectId, kind, fromStatus, toStatus, text, new Date().toISOString()
  ])
}

export async function getProjectEvents(projectId?: number | null, limit = 200): Promise<DbProjectEvent[]> {
  const db = await conexao()
  if (projectId != null) {
    return getAll<DbProjectEvent>(db, 'SELECT * FROM project_events WHERE projectId = ? ORDER BY createdAt DESC LIMIT ?', [projectId, limit])
  }
  return getAll<DbProjectEvent>(db, 'SELECT * FROM project_events ORDER BY createdAt DESC LIMIT ?', [limit])
}

/** Campos editáveis livremente pelo cliente (situação passa por setProjectStatus). */
const PROJECT_PATCHABLE = new Set([
  'name', 'description', 'githubRepoUrl', 'color', 'claudeCommand', 'localPath', 'stage', 'businessModel', 'pricing', 'audience',
  'area', 'priority', 'finishLine', 'scope', 'futureIdeas', 'nextAction', 'whereLeftOff', 'blocker', 'blockerNeed',
  'pauseReason', 'resumeAt', 'resumeCondition', 'closeReason', 'retrospective', 'continuous', 'triagedAt', 'lastReviewedAt',
  'nextActionSize', 'workDays', 'workStart', 'workMinutes', 'calendarEventId', 'calendarAccount', 'workTagId', 'workTagId2'
])

/** Atualiza só os campos enviados. Mudanças em próxima ação / onde parei / bloqueio entram no histórico. */
export async function patchProject(
  id: number,
  fields: Record<string, string | number | null>,
  opts: { linkTodo?: boolean } = {}
): Promise<DbProject> {
  const db = await conexao()
  const prev = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
  if (!prev) throw new Error(tt('db.projetoNaoEncontrado2'))
  const cols: string[] = []
  const params: (string | number | null)[] = []
  const now = new Date().toISOString()
  for (const [k, v] of Object.entries(fields)) {
    if (!PROJECT_PATCHABLE.has(k)) continue
    cols.push(`${k} = ?`)
    params.push(typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v)
  }
  if ('nextAction' in fields) {
    cols.push(`nextActionAt = '${now}'`)
    // Vindo do usuário, a próxima ação vira (ou aponta para) uma tarefa do projeto.
    const text = typeof fields.nextAction === 'string' ? fields.nextAction.trim() : ''
    if (!text) cols.push('nextActionTodoId = NULL')
    else if (opts.linkTodo) {
      const wanted = typeof fields.nextActionTodoId === 'number' ? fields.nextActionTodoId : null
      cols.push('nextActionTodoId = ?')
      params.push(ensureNextActionTodo(db, id, text, wanted))
    } else if (text !== prev.nextAction) cols.push('nextActionTodoId = NULL') // texto novo sem vínculo: não aponta para a tarefa antiga
  }
  if ('whereLeftOff' in fields) cols.push(`whereLeftOffAt = '${now}'`)
  if (!cols.length) return prev
  params.push(id)
  run(db, `UPDATE projects SET ${cols.join(', ')} WHERE id = ?`, params)
  const next = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
  const log = (kind: string, text: string | null): void =>
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, kind, text, now])
  if ('nextAction' in fields && next.nextAction !== prev.nextAction && next.nextAction) log('proxima_acao', next.nextAction)
  if ('whereLeftOff' in fields && next.whereLeftOff !== prev.whereLeftOff && next.whereLeftOff) log('onde_parei', next.whereLeftOff)
  if ('blocker' in fields && next.blocker !== prev.blocker) log('bloqueio', next.blocker ? `Bloqueado: ${next.blocker}${next.blockerNeed ? ` — precisa: ${next.blockerNeed}` : ''}` : 'Bloqueio resolvido')
  if ('finishLine' in fields && next.finishLine !== prev.finishLine && next.finishLine) log('decisao', `Linha de chegada: ${next.finishLine}`)
  return next
}

export interface ProjectStatusPayload {
  reason?: string | null
  resumeAt?: string | null
  resumeCondition?: string | null
  nextAction?: string | null
  retrospective?: string | null
  note?: string | null
}

/** Muda a situação registrando a decisão no histórico (motivo de pausa/encerramento, retomada, etc.). */
export async function setProjectStatus(id: number, status: string, payload: ProjectStatusPayload = {}): Promise<DbProject> {
  if (!(PROJECT_STATUSES as readonly string[]).includes(status)) throw new Error(tt('db.situacaoInvalida', { status }))
  return tx((db) => {
    const prev = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
    if (!prev) throw new Error(tt('db.projetoNaoEncontrado2'))
    const now = new Date().toISOString()
    const closed = status === 'concluido' || status === 'encerrado'
    const sets: string[] = ['status = ?', 'statusChangedAt = ?', 'archived = ?', 'triagedAt = COALESCE(triagedAt, ?)']
    const params: (string | number | null)[] = [status, now, closed ? 1 : 0, now]
    if (status === 'pausado') {
      sets.push('pauseReason = ?', 'resumeAt = ?', 'resumeCondition = ?')
      params.push(payload.reason ?? null, payload.resumeAt ?? null, payload.resumeCondition ?? null)
    } else {
      sets.push('pauseReason = NULL', 'resumeAt = NULL', 'resumeCondition = NULL')
    }
    if (closed) {
      sets.push('closedAt = ?', 'closeReason = ?')
      params.push(now, payload.reason ?? null)
      if (payload.retrospective !== undefined) {
        sets.push('retrospective = ?')
        params.push(payload.retrospective)
      }
    } else {
      sets.push('closedAt = NULL')
    }
    if (payload.nextAction) {
      sets.push('nextAction = ?', 'nextActionAt = ?', 'nextActionTodoId = ?')
      params.push(payload.nextAction, now, ensureNextActionTodo(db, id, payload.nextAction, null))
    }
    params.push(id)
    run(db, `UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, params)
    const parts = [payload.reason, payload.resumeAt ? `retomar em ${payload.resumeAt}` : null, payload.resumeCondition ? `retomar quando: ${payload.resumeCondition}` : null, payload.note]
      .filter(Boolean)
      .join(' · ')
    run(db, 'INSERT INTO project_events (projectId, kind, fromStatus, toStatus, text, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
      id, 'status', prev.status, status, parts || null, now
    ])
    if (payload.nextAction && payload.nextAction !== prev.nextAction) {
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, 'proxima_acao', payload.nextAction, now])
    }
    return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
  })
}

type Db = Conexao

/** Tarefa aberta do projeto que corresponde à próxima ação: a vinculada ou, sem vínculo, a de mesmo título. */
function findNextActionTodo(db: Db, projectId: number, text: string, todoId: number | null): number | null {
  if (todoId != null) {
    const t = getOne<DbTodo>(db, "SELECT * FROM todos WHERE id = ? AND status != 'done'", [todoId])
    if (t) return t.id
  }
  const byTitle = getOne<DbTodo>(
    db,
    "SELECT * FROM todos WHERE projectId = ? AND status != 'done' AND lower(trim(title)) = lower(?) ORDER BY id LIMIT 1",
    [projectId, text.trim()]
  )
  return byTitle?.id ?? null
}

/** Garante uma tarefa aberta para a próxima ação: usa a escolhida, uma de mesmo título ou cria uma nova no projeto. */
function ensureNextActionTodo(db: Db, projectId: number, text: string, todoId: number | null): number {
  const found = findNextActionTodo(db, projectId, text, todoId)
  if (found != null) return found
  run(
    db,
    'INSERT INTO todos (title, notes, status, priority, dueDate, projectId, source, aiGenerated, recurrence, type, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [text.trim(), null, 'todo', 0, null, projectId, 'projeto', 0, null, 'projeto', new Date().toISOString()]
  )
  return lastInsertId(db)
}

/** Conclui a próxima ação (fica no histórico) e já define a seguinte, se informada. */
export async function completeNextAction(
  id: number,
  next: string | null,
  size: string | null = null,
  nextTodoId: number | null = null
): Promise<DbProject> {
  return tx((db) => {
    const prev = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
    if (!prev) throw new Error(tt('db.projetoNaoEncontrado2'))
    const now = new Date().toISOString()
    if (prev.nextAction) {
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, 'acao_concluida', prev.nextAction, now])
      // A tarefa da ação concluída também fecha.
      const doneId = findNextActionTodo(db, id, prev.nextAction, prev.nextActionTodoId)
      if (doneId != null) {
        run(db, "UPDATE todos SET status = 'done', doneAt = ? WHERE id = ?", [now, doneId])
        spawnRecurrenceIfNeeded(db, doneId)
      }
    }
    const n = next && next.trim() ? next.trim() : null
    const todoId = n ? ensureNextActionTodo(db, id, n, nextTodoId) : null
    run(db, 'UPDATE projects SET nextAction = ?, nextActionAt = ?, nextActionSize = ?, nextActionTodoId = ? WHERE id = ?', [
      n, now, n ? size : null, todoId, id
    ])
    if (n) run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, 'proxima_acao', n, now])
    return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
  })
}

// ── Milestones (edição) ──
export async function updateProjectMilestone(id: number, title: string, targetDate: string | null, cycleId: number | null, description: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_milestones SET title = ?, targetDate = ?, cycleId = ?, description = ? WHERE id = ?', [title, targetDate, cycleId, description, id])
}

// ── Ciclos / versões ──
export interface DbProjectCycle {
  id: number
  projectId: number
  name: string
  goal: string | null
  startDate: string
  dueDate: string | null
  originalDueDate: string | null
  extensions: number
  status: string
  closedAt: string | null
  retrospective: string | null
  createdAt: string
  changelog: string | null
}

export async function setCycleChangelog(id: number, changelog: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_cycles SET changelog = ? WHERE id = ?', [changelog, id])
}

export async function getProjectCycle(id: number): Promise<DbProjectCycle | null> {
  const db = await conexao()
  return getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])
}

export async function getProjectCycles(projectId?: number | null): Promise<DbProjectCycle[]> {
  const db = await conexao()
  if (projectId != null) return getAll<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE projectId = ? ORDER BY startDate DESC, id DESC', [projectId])
  return getAll<DbProjectCycle>(db, 'SELECT * FROM project_cycles ORDER BY startDate DESC, id DESC')
}

export async function createProjectCycle(projectId: number, name: string, goal: string | null, startDate: string, dueDate: string | null): Promise<DbProjectCycle> {
  return tx((db) => {
    const now = new Date().toISOString()
    run(db, 'INSERT INTO project_cycles (projectId, name, goal, startDate, dueDate, originalDueDate, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      projectId, name, goal, startDate, dueDate, dueDate, now
    ])
    const id = lastInsertId(db)
    run(db, 'UPDATE projects SET continuous = 1 WHERE id = ?', [projectId])
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [projectId, 'ciclo', `Ciclo "${name}" iniciado${dueDate ? ` (prazo ${dueDate})` : ''}`, now])
    return getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])!
  })
}

export async function updateProjectCycle(id: number, name: string, goal: string | null, dueDate: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_cycles SET name = ?, goal = ?, dueDate = ?, originalDueDate = COALESCE(originalDueDate, ?) WHERE id = ?', [name, goal, dueDate, dueDate, id])
}

/** Estende o prazo do ciclo (conta extensões e registra o motivo). */
export async function extendProjectCycle(id: number, newDueDate: string, reason: string | null): Promise<void> {
  return tx((db) => {
    const c = getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])
    if (!c) return
    run(db, 'UPDATE project_cycles SET dueDate = ?, extensions = extensions + 1, originalDueDate = COALESCE(originalDueDate, ?) WHERE id = ?', [newDueDate, c.dueDate, id])
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [
      c.projectId, 'ciclo', `Prazo de "${c.name}" estendido ${c.dueDate ?? '—'} → ${newDueDate} (extensão nº ${c.extensions + 1})${reason ? `: ${reason}` : ''}`, new Date().toISOString()
    ])
  })
}

export async function closeProjectCycle(id: number, status: 'concluido' | 'cancelado', retrospective: string | null): Promise<void> {
  return tx((db) => {
    const c = getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])
    if (!c) return
    const now = new Date().toISOString()
    run(db, 'UPDATE project_cycles SET status = ?, closedAt = ?, retrospective = ? WHERE id = ?', [status, now, retrospective, id])
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [
      c.projectId, 'ciclo', `Ciclo "${c.name}" ${status === 'concluido' ? 'concluído 🎉' : 'cancelado'}`, now
    ])
  })
}

export async function deleteProjectCycle(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'UPDATE project_milestones SET cycleId = NULL WHERE cycleId = ?', [id])
    run(db, 'DELETE FROM project_cycles WHERE id = ?', [id])
  })
}

// ── Base de conhecimento ──
export interface DbProjectNote {
  id: number
  projectId: number
  kind: string
  title: string
  body: string | null
  url: string | null
  pinned: number
  createdAt: string
}

export async function getProjectNotes(projectId: number): Promise<DbProjectNote[]> {
  const db = await conexao()
  return getAll<DbProjectNote>(db, 'SELECT * FROM project_notes WHERE projectId = ? ORDER BY pinned DESC, createdAt DESC', [projectId])
}

export async function saveProjectNote(note: { id?: number | null; projectId: number; kind: string; title: string; body: string | null; url: string | null; pinned?: number }): Promise<DbProjectNote> {
  return tx((db) => {
    if (note.id) {
      run(db, 'UPDATE project_notes SET kind = ?, title = ?, body = ?, url = ?, pinned = ? WHERE id = ?', [note.kind, note.title, note.body, note.url, note.pinned ?? 0, note.id])
      return getOne<DbProjectNote>(db, 'SELECT * FROM project_notes WHERE id = ?', [note.id])!
    }
    const now = new Date().toISOString()
    run(db, 'INSERT INTO project_notes (projectId, kind, title, body, url, pinned, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      note.projectId, note.kind, note.title, note.body, note.url, note.pinned ?? 0, now
    ])
    if (note.kind === 'decisao') {
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [note.projectId, 'decisao', note.title, now])
    }
    return getOne<DbProjectNote>(db, 'SELECT * FROM project_notes WHERE id = ?', [lastInsertId(db)])!
  })
}

export async function deleteProjectNote(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM project_notes WHERE id = ?', [id])
}

// ── Vínculos (TODOs, tags, tarefas do timer) ──
export async function linkTodosToProject(todoIds: number[], projectId: number | null, milestoneId: number | null = null): Promise<void> {
  return tx((db) => {
    for (const id of todoIds) {
      run(db, 'UPDATE todos SET projectId = ?, milestoneId = ? WHERE id = ?', [projectId, milestoneId, id])
    }
  })
}

export async function setTodoMilestone(todoId: number, milestoneId: number | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE todos SET milestoneId = ? WHERE id = ?', [milestoneId, todoId])
}

export async function setTagProject(tagId: number, projectId: number | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE tags SET projectId = ? WHERE id = ?', [projectId, tagId])
}

export async function setTaskProject(taskId: number, projectId: number | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE tasks SET projectId = ? WHERE id = ?', [projectId, taskId])
}

/** Projeto de um tag (para tarefas do timer iniciadas sem projeto explícito). */
export async function projectForTag(tagId: number | null): Promise<number | null> {
  if (tagId == null) return null
  const db = await conexao()
  const r = getOne<{ projectId: number | null }>(db, 'SELECT projectId FROM tags WHERE id = ?', [tagId])
  return r?.projectId ?? null
}

// ── Números por projeto (horas, tarefas, atividade) ──
export interface ProjectNumbers {
  projectId: number
  minutesTotal: number
  minutes7d: number
  minutes30d: number
  lastTaskAt: string | null
  openTodos: number
  doneTodos: number
  lastTodoAt: string | null
  lastEventAt: string | null
}

const TASK_MINUTES = "(julianday(COALESCE(t.endTime, strftime('%Y-%m-%dT%H:%M:%fZ','now'))) - julianday(t.startTime)) * 24 * 60"

export async function getProjectNumbers(): Promise<ProjectNumbers[]> {
  const db = await conexao()
  const since7 = new Date(Date.now() - 7 * 86400000).toISOString()
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString()
  const hours = getAll<{ projectId: number; total: number; m7: number; m30: number; lastAt: string | null }>(
    db,
    `SELECT COALESCE(t.projectId, tg.projectId) as projectId,
            SUM(${TASK_MINUTES}) as total,
            SUM(CASE WHEN t.startTime >= ? THEN ${TASK_MINUTES} ELSE 0 END) as m7,
            SUM(CASE WHEN t.startTime >= ? THEN ${TASK_MINUTES} ELSE 0 END) as m30,
            MAX(COALESCE(t.endTime, t.startTime)) as lastAt
       FROM tasks t LEFT JOIN tags tg ON tg.id = t.tagId
      WHERE COALESCE(t.projectId, tg.projectId) IS NOT NULL
      GROUP BY COALESCE(t.projectId, tg.projectId)`,
    [since7, since30]
  )
  const todos = getAll<{ projectId: number; open: number; done: number; lastAt: string | null }>(
    db,
    `SELECT projectId, SUM(status <> 'done') as open, SUM(status = 'done') as done,
            MAX(COALESCE(doneAt, createdAt)) as lastAt
       FROM todos WHERE projectId IS NOT NULL GROUP BY projectId`
  )
  const events = getAll<{ projectId: number; lastAt: string }>(db, 'SELECT projectId, MAX(createdAt) as lastAt FROM project_events GROUP BY projectId')
  const ids = new Set<number>([...hours.map((h) => h.projectId), ...todos.map((t) => t.projectId), ...events.map((e) => e.projectId)])
  return [...ids].map((id) => {
    const h = hours.find((x) => x.projectId === id)
    const t = todos.find((x) => x.projectId === id)
    const e = events.find((x) => x.projectId === id)
    return {
      projectId: id,
      minutesTotal: Math.round(h?.total ?? 0),
      minutes7d: Math.round(h?.m7 ?? 0),
      minutes30d: Math.round(h?.m30 ?? 0),
      lastTaskAt: h?.lastAt ?? null,
      openTodos: t?.open ?? 0,
      doneTodos: t?.done ?? 0,
      lastTodoAt: t?.lastAt ?? null,
      lastEventAt: e?.lastAt ?? null
    }
  })
}

/** Tarefas do timer de um projeto (mais recentes primeiro). */
export async function getProjectTasks(projectId: number, limit = 100): Promise<DbTaskWithTag[]> {
  const db = await conexao()
  return getAll<DbTaskWithTag>(db, `${TASK_WITH_TAG_SQL} WHERE COALESCE(t.projectId, tg.projectId) = ? ORDER BY t.startTime DESC LIMIT ?`, [projectId, limit])
}

/** Horas por projeto num intervalo (para métricas). */
export async function getProjectHours(from: string, to: string): Promise<{ projectId: number; minutes: number }[]> {
  const db = await conexao()
  return getAll<{ projectId: number; minutes: number }>(
    db,
    `SELECT COALESCE(t.projectId, tg.projectId) as projectId, CAST(ROUND(SUM(${TASK_MINUTES})) AS INTEGER) as minutes
       FROM tasks t LEFT JOIN tags tg ON tg.id = t.tagId
      WHERE t.startTime >= ? AND t.startTime < ? AND COALESCE(t.projectId, tg.projectId) IS NOT NULL
      GROUP BY COALESCE(t.projectId, tg.projectId) ORDER BY minutes DESC`,
    [from, to]
  )
}

/** Tags sem projeto com horas nos últimos 90 dias (para sugerir vínculos). */
export async function getUnlinkedTagHours(): Promise<{ tagId: number; tagName: string; tagColor: string; minutes: number }[]> {
  const db = await conexao()
  const since = new Date(Date.now() - 90 * 86400000).toISOString()
  return getAll(
    db,
    `SELECT tg.id as tagId, tg.name as tagName, tg.color as tagColor, CAST(ROUND(SUM(${TASK_MINUTES})) AS INTEGER) as minutes
       FROM tasks t JOIN tags tg ON tg.id = t.tagId
      WHERE tg.projectId IS NULL AND t.projectId IS NULL AND t.startTime >= ? AND tg.id NOT IN (1, 3)
      GROUP BY tg.id ORDER BY minutes DESC`,
    [since]
  )
}

// ── Delegações (próxima ação executada pelo Claude num worktree) ──
export interface DbProjectDelegation {
  id: number
  projectId: number
  action: string
  instructions: string | null
  repoPath: string
  branch: string
  worktreePath: string
  baseRef: string | null
  status: string
  output: string | null
  error: string | null
  prUrl: string | null
  createdAt: string
  finishedAt: string | null
}

export async function createDelegation(d: { projectId: number; action: string; instructions: string | null; repoPath: string; branch: string; worktreePath: string; baseRef: string | null }): Promise<DbProjectDelegation> {
  const db = await conexao()
  run(db, 'INSERT INTO project_delegations (projectId, action, instructions, repoPath, branch, worktreePath, baseRef, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    d.projectId, d.action, d.instructions, d.repoPath, d.branch, d.worktreePath, d.baseRef, new Date().toISOString()
  ])
  return getOne<DbProjectDelegation>(db, 'SELECT * FROM project_delegations WHERE id = ?', [lastInsertId(db)])!
}

export async function updateDelegation(id: number, fields: Partial<Pick<DbProjectDelegation, 'status' | 'output' | 'error' | 'prUrl' | 'finishedAt'>>): Promise<void> {
  const db = await conexao()
  const keys = Object.keys(fields) as (keyof typeof fields)[]
  if (!keys.length) return
  run(db, `UPDATE project_delegations SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => fields[k] ?? null), id])
}

export async function getDelegation(id: number): Promise<DbProjectDelegation | null> {
  const db = await conexao()
  return getOne<DbProjectDelegation>(db, 'SELECT * FROM project_delegations WHERE id = ?', [id])
}

export async function getDelegations(projectId?: number | null): Promise<DbProjectDelegation[]> {
  const db = await conexao()
  if (projectId != null) return getAll<DbProjectDelegation>(db, 'SELECT * FROM project_delegations WHERE projectId = ? ORDER BY createdAt DESC', [projectId])
  return getAll<DbProjectDelegation>(db, 'SELECT * FROM project_delegations ORDER BY createdAt DESC LIMIT 100')
}
