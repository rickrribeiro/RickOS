import type { Rule, ScheduledJob } from '../../shared/automacoes'
import { conexao, gravarAgora, type Conexao } from '../database/sql'

/**
 * Persistência das automações (tabelas `rules` e `scheduled_jobs`, donas do módulo `automacoes`).
 * Movido de server/database/queries.ts sem mudança de comportamento (Fase 4, Piloto B).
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

export async function getRules(): Promise<Rule[]> {
  const db = await conexao()
  return getAll<Rule>(db, 'SELECT * FROM rules ORDER BY id ASC')
}
export async function createRule(type: string, params: string): Promise<Rule> {
  const db = await conexao()
  run(db, 'INSERT INTO rules (type, enabled, params, createdAt) VALUES (?, 1, ?, ?)', [type, params, new Date().toISOString()])
  return getOne<Rule>(db, 'SELECT * FROM rules WHERE id = ?', [lastInsertId(db)])!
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

export async function getScheduledJobs(): Promise<ScheduledJob[]> {
  const db = await conexao()
  return getAll<ScheduledJob>(db, 'SELECT * FROM scheduled_jobs ORDER BY id ASC')
}
export async function createScheduledJob(name: string, prompt: string, hour: number): Promise<ScheduledJob> {
  const db = await conexao()
  run(db, 'INSERT INTO scheduled_jobs (name, prompt, hour, enabled, createdAt) VALUES (?, ?, ?, 1, ?)', [name, prompt, hour, new Date().toISOString()])
  return getOne<ScheduledJob>(db, 'SELECT * FROM scheduled_jobs WHERE id = ?', [lastInsertId(db)])!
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
