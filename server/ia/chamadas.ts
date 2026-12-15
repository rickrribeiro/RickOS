import { conexao, gravarAgora, type Conexao } from '../database/sql'

/**
 * Configuração salva por chamada do catálogo de IA (tabela `ai_chamadas`, dona: plataforma:ia): motor, modelo,
 * effort e prompt sobrescrito. O gateway lê; Configurações → IA grava.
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
