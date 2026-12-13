/**
 * O subconjunto da API "estilo sql.js" que as migrações, seeds e o reparo de órfãos usam (db.run, db.exec,
 * db.prepare → bind/step/get/getAsObject/run/free). Só server/database/** e infraestrutura usam isto; os domínios
 * usam a Conexao (sql.ts).
 *
 * Por que existe: as 53 migrações são histórico e não devem ser reescritas para trocar de driver. O sql.js cumpre
 * esta interface diretamente; o motor nativo (nativo.ts) a implementa sobre o node:sqlite com a mesma semântica
 * (inteiros de 32 bits como INTEGER, números maiores como REAL, várias instruções por run/exec sem parâmetros).
 */
export type ValorSql = number | string | Uint8Array | null
export interface ResultadoExec {
  columns: string[]
  values: ValorSql[][]
}
export interface ComandoSql {
  bind(params?: ValorSql[]): boolean
  step(): boolean
  get(): ValorSql[]
  getAsObject(): Record<string, ValorSql>
  run(params?: ValorSql[]): void
  reset(): void
  free(): boolean
}
export interface BancoSql {
  /** Executa (sem parâmetros: aceita várias instruções). */
  run(sql: string, params?: ValorSql[]): unknown
  /** Executa e devolve os resultados das instruções que retornam linhas. */
  exec(sql: string, params?: ValorSql[]): ResultadoExec[]
  prepare(sql: string): ComandoSql
}
