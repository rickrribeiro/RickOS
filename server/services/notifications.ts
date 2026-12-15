import { escritasIndependentes } from '../database/autocommit'
import { conexao, gravarAgora, type Conexao } from '../database/sql'
import { broadcast } from '../events'

// ── Central de notificações (tabela `notifications`, dona: plataforma:servidor) ──
function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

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

/**
 * Cria uma notificação: grava na central (sino da sidebar) e avisa todos os
 * clientes conectados. `notify` → popup (nativo no desktop, Notification API na web);
 * `notifications:updated` → os clientes recarregam a lista/badge.
 */
export async function notify(input: NotificationInput): Promise<DbNotification | null> {
  try {
    const n = await createNotification(input)
    broadcast('notify', n)
    broadcast('notifications:updated', { id: n.id })
    return n
  } catch {
    // a notificação nunca pode derrubar quem a disparou: ao menos mostra o popup
    broadcast('notify', { title: input.title, body: input.body ?? '' })
    return null
  }
}

/** Avisa os clientes que a lista mudou (leitura/remoção). */
export function notificationsChanged(): void {
  broadcast('notifications:updated', {})
}
