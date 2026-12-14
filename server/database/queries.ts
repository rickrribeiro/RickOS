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
