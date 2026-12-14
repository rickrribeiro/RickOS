import { randomUUID } from 'node:crypto'
import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Persistência do catálogo de agentes e skills e do histórico de execuções (tabelas `agents`, `skills`,
 * `prompt_executions`, donas do módulo `agentes`). Ids TEXT uuid para export/import portável.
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
