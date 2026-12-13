import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Persistência de Hábitos e Metas (tabelas `habits`, `habit_entries`, `goals`, donas do módulo `habitos`).
 * Movido de server/database/queries.ts sem mudança de comportamento (Fase 4, Piloto A).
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

/** rowid do último INSERT (a camada o guarda: o export do sql.js ao gravar o zeraria). */
function lastInsertId(db: Conexao): number {
  return db.ultimoId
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
  return tx((db) => {
    // o ON DELETE CASCADE só age com foreign_keys ligado (banco sem a integridade referencial deixaria órfãs)
    run(db, 'DELETE FROM habit_entries WHERE habitId = ?', [id])
    run(db, 'DELETE FROM habits WHERE id = ?', [id])
  })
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
