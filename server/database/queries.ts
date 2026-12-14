import type { FinanceRule, TransactionKind, InvestmentGroupDef } from '../../shared/finance'
import { escritasIndependentes } from './autocommit'
import { conexao, gravarAgora, tx, type Conexao } from './sql'
import { tt } from '../i18n'
import { spawnRecurrenceIfNeeded, type DbTodo } from '../tarefas/repo'
import { TASK_WITH_TAG_SQL, type DbTaskWithTag } from '../timetracker/repo'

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

// ── Settings (key-value) ──────────────────────────────────────────────────────

// getSetting/setSetting moram em server/configuracoes.ts (dono da tabela settings); reexportados aqui.
export { getSetting, setSetting } from '../configuracoes'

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

// ══════════════════════════════════════════════════════════════════════════════
// Uso de tokens da IA (Claude CLI)
// ══════════════════════════════════════════════════════════════════════════════
// AiUsageInput/recordAiUsage moram em server/ia/uso.ts (dono da tabela ai_usage); reexportados aqui.
export { recordAiUsage, type AiUsageInput } from '../ia/uso'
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
