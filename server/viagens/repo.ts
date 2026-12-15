import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'
import { escritasIndependentes } from '../database/autocommit'
import { limparDependentesDaViagemNaTransacao } from './publico'

/**
 * Viagens: viagens, checklist de documentos, alertas de voo antigos e estadias (favoritos, monitores, histórico de preço e de busca); tabelas do módulo viagens.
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
/**
 * Apaga a viagem com o que depende dela, numa transação: checklist de documentos (só linhas; não há arquivo físico) e
 * o que os dependentes registraram em `aoApagarViagem` (Passagens: monitores e alertas antigos). Os filhos saem explicitamente para o resultado não depender de PRAGMA
 * foreign_keys (antes, com as FKs desligadas, os documentos ficavam órfãos).
 */
export async function deleteTrip(id: number): Promise<void> {
  await tx((db) => {
    run(db, 'DELETE FROM trip_documents WHERE tripId = ?', [id])
    limparDependentesDaViagemNaTransacao(db, id)
    run(db, 'DELETE FROM trips WHERE id = ?', [id])
  })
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
