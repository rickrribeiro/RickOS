import { conexao, gravarAgora, type Conexao } from '../database/sql'

/**
 * CRM pessoal: contatos e relações (tabela contacts, do módulo mensagens; página em src/modules/crm).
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
