/**
 * PROVA DE CONCEITO (Fase 2, entrega 2.9): segunda implementação do Motor da camada (sql.ts) sobre o `node:sqlite`
 * embutido no Node (sem dependência nova, sem mudar o lockfile). Selecionável SÓ no test runner, com
 * RICKOS_TESTE_MOTOR=node-sqlite; a aplicação continua no sql.js até a troca ser aprovada.
 *
 * Como funciona: a abertura (schema, migrações, marcas) continua no db.ts com o sql.js, que grava o arquivo; em
 * seguida a cópia em memória do sql.js é DESCARTADA sem gravar (recarregarDoArquivo) e o node:sqlite passa a ser o
 * único escritor: cada COMMIT já está no arquivo (journal DELETE, synchronous FULL), `persistir()` não tem o que
 * fazer. Se algo reabrir o sql.js e tentar gravar por cima, a marca de arquivo da Fase 1 recusa (fail-stop).
 *
 * Diferenças de semântica tratadas aqui (para o resultado ser o mesmo do sql.js):
 *  - parâmetros `undefined` → NULL e booleanos → 1/0 (o sql.js aceita os dois; o node:sqlite recusa);
 *  - linhas vêm com protótipo nulo → copiadas para objetos comuns (assert.deepStrictEqual compara o protótipo);
 *  - `ulower()` (lower com acentos) registrada na conexão, como o db.ts faz no sql.js;
 *  - PRAGMA foreign_keys segue integridadeReferencial() (o estado estável do sql.js depois da primeira gravação).
 */
import fs from 'node:fs'
import { dbFilePath, getDb, integridadeReferencial, recarregarDoArquivo } from './db'
import type { Conexao, Linha, Motor, Resultado, Valor } from './sql'

const INSERE = /^\s*(INSERT|REPLACE|WITH)\b/i

// Tipos mínimos do node:sqlite (o @types/node do projeto é o 20, sem eles; atualizar mudaria o lockfile).
type SQLInputValue = null | number | bigint | string | Uint8Array
interface StatementSync {
  all(...p: SQLInputValue[]): unknown[]
  get(...p: SQLInputValue[]): unknown
  run(...p: SQLInputValue[]): { changes: number | bigint; lastInsertRowid: number | bigint }
}
interface DatabaseSync {
  prepare(sql: string): StatementSync
  exec(sql: string): void
  function(nome: string, fn: (...a: unknown[]) => SQLInputValue): void
  close(): void
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (arquivo: string) => DatabaseSync }

interface Aberto {
  arquivo: string
  ino: number
  nativo: DatabaseSync
  motor: Motor
}
let atual: Aberto | null = null

const param = (v: unknown): SQLInputValue => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v as SQLInputValue))
const params = (p: readonly Valor[]): SQLInputValue[] => p.map(param)
const comum = <T>(r: unknown): T => ({ ...(r as object) }) as T

function criar(nativo: DatabaseSync): Motor {
  let ultimoId = 0
  const conexao: Conexao = {
    all<T = Linha>(sql: string, p: readonly Valor[] = []): T[] {
      return nativo.prepare(sql).all(...params(p)).map((r: unknown) => comum<T>(r))
    },
    one<T = Linha>(sql: string, p: readonly Valor[] = []): T | null {
      const r = nativo.prepare(sql).get(...params(p))
      return r === undefined ? null : comum<T>(r)
    },
    run(sql: string, p: readonly Valor[] = []): Resultado {
      const r = nativo.prepare(sql).run(...params(p))
      if (INSERE.test(sql)) ultimoId = Number(r.lastInsertRowid)
      return { changes: Number(r.changes), lastInsertRowid: ultimoId }
    },
    get ultimoId() {
      return ultimoId
    }
  }
  return { conexao, executar: (sql) => nativo.exec(sql), persistir: () => {} }
}

function fechar(): void {
  try {
    atual?.nativo.close()
  } catch {
    /* já fechada */
  }
  atual = null
}

/** Motor do banco do dataDir atual; reabre quando o teste troca de pasta ou o arquivo é substituído. */
export async function motorNodeSqlite(): Promise<Motor> {
  const arquivo = dbFilePath()
  const ino = fs.existsSync(arquivo) ? fs.statSync(arquivo).ino : -1
  if (atual && atual.arquivo === arquivo && atual.ino === ino) return atual.motor
  fechar()
  await getDb() // schema + migrações pelo caminho de sempre; grava o arquivo
  recarregarDoArquivo() // descarta a cópia do sql.js sem gravar: daqui em diante só o node:sqlite escreve
  const nativo = new DatabaseSync(arquivo)
  nativo.exec('PRAGMA busy_timeout = 5000')
  nativo.exec(`PRAGMA foreign_keys = ${integridadeReferencial() ? 'ON' : 'OFF'}`)
  nativo.function('ulower', (s: unknown) => (s == null ? null : String(s).toLowerCase()) as SQLInputValue)
  atual = { arquivo, ino: fs.statSync(arquivo).ino, nativo, motor: criar(nativo) }
  return atual.motor
}

process.once('exit', fechar)
