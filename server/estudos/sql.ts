import { all, one, ler as read, tx, type Conexao } from '../database/sql'

/**
 * Acesso ao banco do módulo de Estudos, sobre a camada comum (server/database/sql.ts): `tx()` agrupa as
 * escritas e grava o arquivo uma vez só no fim; `fn` é SÍNCRONA de propósito (nenhuma outra requisição
 * intercala comandos dentro da transação).
 */
export type P = string | number | null
export { all, one, read, tx }

/** Executa e devolve o id inserido (quando é INSERT/REPLACE; senão 0): contrato próprio de Estudos. */
export function exec(db: Conexao, sql: string, params: P[] = []): number {
  const r = db.run(sql, params)
  return /^\s*(INSERT|REPLACE)\b/i.test(sql) ? r.lastInsertRowid : 0
}

export const nowIso = (): string => new Date().toISOString()

export class StudyError extends Error {}
