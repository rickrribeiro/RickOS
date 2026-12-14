import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Eventos de calendário: manuais e espelho do Google (tabela calendar_events, do módulo calendario).
 * Movido de server/database/queries.ts sem mudança de comportamento (Fase 5, Onda 5; diferencial em
 * server/__tests__/diferencial-onda5.test.ts).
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
