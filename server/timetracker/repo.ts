import type { DailyStats, DayConfig, StudyTopicHours, Tag, TagStats, Task, TaskWithTag } from '../../shared/timetracker'
import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Persistência do Time Tracker (tabelas `tags`, `tasks` e `day_configs`, donas do módulo `timetracker`): tags,
 * tarefas cronometradas, estatísticas, configuração do dia e os vínculos de tag/tarefa com projeto. Movido de
 * server/database/queries.ts sem mudança de comportamento (Fase 5, Onda 1; diferencial em
 * __tests__/diferencial.test.ts). As junções só LEEM projects e study_* (donos: projetos e estudos).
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

export type { DailyStats, DayConfig, StudyTopicHours, TagStats }
/** Linhas das tabelas do módulo (tipos públicos em shared/timetracker.ts). */
export type DbTag = Tag
export type DbTask = Task
export type DbTaskWithTag = TaskWithTag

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
  SELECT t.id, t.title, t.tagId, t.secondaryTagId, t.startTime, t.endTime, t.studyNodeId, t.isAutonomousAI,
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

/**
 * Tarefas cronometradas de um projeto, mais recentes primeiro. O projeto efetivo é o da tarefa ou, sem ele, o da tag
 * principal (a mesma regra das outras leituras com tag).
 */
export async function getTasksForProject(projectId: number, limit = 100): Promise<DbTaskWithTag[]> {
  const db = await conexao()
  return getAll<DbTaskWithTag>(db, `${TASK_WITH_TAG_SQL} WHERE COALESCE(t.projectId, tg.projectId) = ? ORDER BY t.startTime DESC LIMIT ?`, [projectId, limit])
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
  projectId: number | null = null,
  isAutonomousAI = false
): Promise<DbTask> {
  const db = await conexao()
  const modo = isAutonomousAI ? 1 : 0
  run(db, 'INSERT INTO tasks (title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId, isAutonomousAI) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    title,
    tagId,
    secondaryTagId,
    startTime,
    endTime,
    studyNodeId,
    projectId,
    modo
  ])
  const id = lastInsertId(db)
  return { id, title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId, isAutonomousAI: modo }
}

/** Fusão de projetos (Projetos, na transação dela): tarefas cronometradas e tags do projeto `de` passam a `para`. */
export function reatribuirProjetoNaTransacao(db: Conexao, de: number, para: number): void {
  run(db, 'UPDATE tasks SET projectId = ? WHERE projectId = ?', [para, de])
  run(db, 'UPDATE tags SET projectId = ? WHERE projectId = ?', [para, de])
}

/**
 * Começa uma tarefa cronometrada encerrando as que estão rodando: invariante "no máximo uma ativa". As duas escritas
 * vão numa transação; se a criação falhar, a anterior continua rodando (antes, o canal fazia dois autocommits).
 */
export async function startTask(
  title: string,
  tagId: number | null,
  secondaryTagId: number | null,
  startTime: string,
  studyNodeId: number | null = null,
  projectId: number | null = null
): Promise<DbTask> {
  return tx((db) => {
    run(db, 'UPDATE tasks SET endTime = ? WHERE endTime IS NULL', [startTime])
    run(db, 'INSERT INTO tasks (title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId) VALUES (?, ?, ?, ?, NULL, ?, ?)', [
      title,
      tagId,
      secondaryTagId,
      startTime,
      studyNodeId,
      projectId
    ])
    return { id: lastInsertId(db), title, tagId, secondaryTagId, startTime, endTime: null, studyNodeId, projectId, isAutonomousAI: 0 }
  })
}

const TASK_COLS = 'id, title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId, isAutonomousAI'

/**
 * Alterna o modo de execução da tarefa rodando (trabalho ativo ⇄ IA rodando): encerra o intervalo atual e abre outro
 * com a mesma atividade (título, tags, estudo, projeto) e só o modo invertido, no MESMO instante (sem lacuna nem
 * sobreposição). Uma transação: se a criação falhar, a anterior continua rodando.
 *
 * `expectedId` é a tarefa que o cliente via rodando. Se ela não é mais a rodando (clique repetido, outra aba já
 * alternou ou parou), nada muda e volta null. Relógio do cliente adiantado no início: o fim nunca fica antes do início
 * (o intervalo antigo fica com duração zero).
 */
export async function toggleAutonomousAI(expectedId: number, at: string): Promise<DbTask | null> {
  return tx((db) => {
    const atual = getOne<DbTask>(db, `SELECT ${TASK_COLS} FROM tasks WHERE endTime IS NULL ORDER BY startTime DESC LIMIT 1`)
    if (!atual || atual.id !== expectedId) return null
    const instante = Date.parse(at) < Date.parse(atual.startTime) ? atual.startTime : at
    const modo = atual.isAutonomousAI ? 0 : 1
    run(db, 'UPDATE tasks SET endTime = ? WHERE endTime IS NULL', [instante]) // "no máximo uma ativa", como em startTask
    run(db, 'INSERT INTO tasks (title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId, isAutonomousAI) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)', [
      atual.title,
      atual.tagId,
      atual.secondaryTagId,
      instante,
      atual.studyNodeId,
      atual.projectId ?? null,
      modo
    ])
    return { ...atual, id: lastInsertId(db), startTime: instante, endTime: null, isAutonomousAI: modo }
  })
}

/** Total focused minutes per study topic (from tasks linked to a study node). */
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
  endTime: string | null,
  isAutonomousAI?: boolean
): Promise<DbTask> {
  const db = await conexao()
  const modo = isAutonomousAI === undefined ? null : isAutonomousAI ? 1 : 0
  run(
    db,
    'UPDATE tasks SET title = ?, tagId = ?, secondaryTagId = ?, startTime = ?, endTime = ?, isAutonomousAI = COALESCE(?, isAutonomousAI) WHERE id = ?',
    [title, tagId, secondaryTagId, startTime, endTime, modo, id]
  )
  // studyNodeId e projectId ficam como estavam (o UPDATE não os toca), assim como o modo quando omitido (arrastar na
  // linha do tempo), e voltam no retorno, que é um Task completo
  return getOne<DbTask>(db, `SELECT ${TASK_COLS} FROM tasks WHERE id = ?`, [id])!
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
  const rows = getAll<{ startTime: string; endTime: string | null; isProductive: number | null; isAutonomousAI: number }>(
    db,
    `SELECT t.startTime, t.endTime, tg.isProductive, t.isAutonomousAI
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
        autonomousAIMinutes: 0,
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
    // IA rodando entra no total, mas não nas faixas de produtividade (esforço humano)
    if (row.isAutonomousAI) entry.autonomousAIMinutes += minutes
    else if (row.isProductive === 1) entry.productiveMinutes += minutes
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
