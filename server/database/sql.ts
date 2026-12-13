/**
 * Camada de acesso ao SQLite (Fase 2, entrega 2.7). Os módulos de domínio só veem isto:
 *
 *   ler(fn)               leitura (sem transação, sem gravar o arquivo)
 *   tx(fn)                transação: BEGIN → fn → COMMIT → arquivo gravado ANTES de devolver o resultado;
 *                         erro em fn → ROLLBACK e o erro sobe; falha ao gravar → persistência interrompida (fail-stop)
 *   conexao()             conexão para código legado que escreve comando a comando com `gravar`
 *   gravar(c, sql, p)     um comando + arquivo gravado (fora de transação), como o `run` antigo do queries.ts
 *   all/one/exec/lastId   atalhos sobre a Conexao
 *
 * A Conexao expõe só o que é comum ao sql.js e a um driver nativo: consulta, execução (changes, lastInsertRowid)
 * e transação (pela camada). Nada de objeto do driver, `export()` ou `saveDb()` nos domínios: a persistência é
 * responsabilidade daqui (o motor sql.js grava pela rotina protegida da Fase 1: trava, atomicidade, fail-stop).
 *
 * Não é ORM nem query builder: SQL continua escrito à mão, com parâmetros posicionais.
 */
import type { Database } from 'sql.js'
import { abrirNativa, exigirGravavel, falhaInjetadaPara, falhaNativa, getDbSqlJs, motorDoBanco, saveDb, type MomentoNativo } from './db'
import { registrarAutocommit } from './autocommit'
import * as nativo from './nativo'
import type { DatabaseSync } from './nativo'

export type Valor = string | number | null | Uint8Array
export type Linha = Record<string, unknown>
export interface Resultado {
  /** Linhas alteradas pelo comando (sqlite3_changes). */
  changes: number
  /** rowid do último INSERT desta conexão (sqlite3_last_insert_rowid), lido logo após o comando. */
  lastInsertRowid: number
}

export interface Conexao {
  all<T = Linha>(sql: string, params?: readonly Valor[]): T[]
  one<T = Linha>(sql: string, params?: readonly Valor[]): T | null
  run(sql: string, params?: readonly Valor[]): Resultado
  /** rowid do último INSERT feito por esta conexão (não se perde quando o arquivo é gravado). */
  readonly ultimoId: number
}

/** Uma implementação de driver: a Conexao dos domínios + o que só a camada usa. */
export interface Motor {
  readonly conexao: Conexao
  /** Comando sem parâmetros e sem resultado (BEGIN, COMMIT, ROLLBACK, SAVEPOINT…). */
  executar(sql: string): void
  /** Grava o estado confirmado no arquivo (o sql.js mantém o banco em memória; um driver nativo já gravou). */
  persistir(): void
}

const INSERE = /^\s*(INSERT|REPLACE|WITH)\b/i

// ── motor sql.js (janela de transição; o nativo é o outro) ───────────────────

const motoresSqlJs = new WeakMap<Database, Motor>()

function motorSqlJs(db: Database): Motor {
  const existente = motoresSqlJs.get(db)
  if (existente) return existente
  let ultimoId = 0
  const all = <T>(sql: string, params: readonly Valor[] = []): T[] => {
    const st = db.prepare(sql)
    try {
      if (params.length) st.bind(params as never)
      const out: T[] = []
      while (st.step()) out.push(st.getAsObject() as T)
      return out
    } finally {
      st.free()
    }
  }
  const conexao: Conexao = {
    all,
    one: <T>(sql: string, params: readonly Valor[] = []): T | null => all<T>(sql, params)[0] ?? null,
    run(sql, params = []) {
      recusarControleDeTransacao(sql)
      if (!emTx) registrarAutocommit(sql) // detector: a segunda escrita em autocommit da mesma unidade (antes de executá-la)
      const st = db.prepare(sql)
      try {
        st.run(params as never)
      } finally {
        st.free()
      }
      const changes = db.getRowsModified()
      // o export() do sql.js (ao gravar) zera o last_insert_rowid: guardamos o valor logo após o INSERT
      if (INSERE.test(sql)) ultimoId = Number(all<{ id: number }>('SELECT last_insert_rowid() AS id')[0]?.id ?? 0)
      return { changes, lastInsertRowid: ultimoId }
    },
    get ultimoId() {
      return ultimoId
    }
  }
  const m: Motor = { conexao, executar: (sql) => void db.run(sql), persistir: () => saveDb() }
  motoresSqlJs.set(db, m)
  return m
}

// ── motor nativo (node:sqlite, WAL) ───────────────────────────────────────────

const motoresNativos = new WeakMap<DatabaseSync, Motor>()

/**
 * Motor sobre a conexão nativa aberta pelo db.ts. Cada COMMIT (ou comando fora de transação) já está no arquivo:
 * `persistir()` só confere que não houve fail-stop. Erros do driver passam por `falhaNativa` (grave = fail-stop;
 * ocupado/constraint/SQL = erro normal da operação). Toda escrita confere antes trava e identidade do arquivo.
 */
function motorNativo(d: DatabaseSync): Motor {
  const existente = motoresNativos.get(d)
  if (existente) return existente
  const comandoDe = nativo.cacheDeComandos(d)
  let ultimoId = 0
  const guardar = <T>(momento: MomentoNativo, f: () => T): T => {
    try {
      return f()
    } catch (e) {
      throw falhaNativa(e, momento)
    }
  }
  const conexao: Conexao = {
    all: <T>(sql: string, params: readonly Valor[] = []): T[] => {
      saveDb() // só confere o fail-stop (no-op no nativo)
      return guardar('leitura', () => nativo.todas<T>(comandoDe(sql), params))
    },
    one: <T>(sql: string, params: readonly Valor[] = []): T | null => {
      saveDb()
      return guardar('leitura', () => nativo.uma<T>(comandoDe(sql), params))
    },
    run(sql, params = []) {
      recusarControleDeTransacao(sql)
      if (!emTx) registrarAutocommit(sql) // detector: a segunda escrita em autocommit da mesma unidade (antes de executá-la)
      if (!emTx) exigirGravavel()
      else saveDb()
      const r = guardar(emTx ? 'transacao' : 'comando', () => {
        const inj = emTx ? null : falhaInjetadaPara('comando')
        if (inj) throw inj
        return nativo.executarComando(comandoDe(sql), params)
      })
      if (INSERE.test(sql)) ultimoId = r.lastInsertRowid
      return { changes: r.changes, lastInsertRowid: ultimoId }
    },
    get ultimoId() {
      return ultimoId
    }
  }
  const m: Motor = {
    conexao,
    executar(sql) {
      const cmd = sql.trim().split(/\s+/)[0].toUpperCase()
      if (cmd === 'BEGIN') exigirGravavel()
      guardar(cmd === 'BEGIN' ? 'inicio' : cmd === 'COMMIT' ? 'commit' : cmd === 'ROLLBACK' ? 'rollback' : 'transacao', () => {
        const antes = cmd === 'BEGIN' ? falhaInjetadaPara('inicio') : cmd === 'COMMIT' ? falhaInjetadaPara('commit-antes') : null
        if (antes) throw antes
        d.exec(sql)
        const depois = cmd === 'COMMIT' ? falhaInjetadaPara('commit-depois') : null
        if (depois) throw depois
      })
    },
    persistir: () => saveDb()
  }
  motoresNativos.set(d, m)
  return m
}

let ultimoMotor: Motor | null = null
async function motor(): Promise<Motor> {
  ultimoMotor = motorDoBanco() === 'nativo' ? motorNativo(await abrirNativa()) : motorSqlJs(await getDbSqlJs())
  return ultimoMotor
}

// ── operações ────────────────────────────────────────────────────────────────

let emTx = false

export async function conexao(): Promise<Conexao> {
  return (await motor()).conexao
}

export async function ler<T>(fn: (c: Conexao) => T): Promise<T> {
  return fn((await motor()).conexao)
}

/**
 * Transação: BEGIN IMMEDIATE → fn → COMMIT, depois a confirmação de persistência. `fn` é SÍNCRONA: uma transação
 * nunca fica aberta através de um await (outra tarefa do event loop escreveria dentro dela, ou depois do COMMIT
 * com a conexão da transação). Por isso o tx recusa função async e retorno Promise/thenable (desfaz e lança), e a
 * conexão entregue a `fn` deixa de funcionar quando a transação termina. Faça o I/O antes e grave tudo de uma vez.
 */
export async function tx<T>(fn: (c: Conexao) => T): Promise<T> {
  if (ehFuncaoAssincrona(fn)) throw new Error(ERRO_TX_ASSINCRONA)
  const m = await motor()
  if (emTx) throw new Error('[rickOS] transação aninhada: tx() chamado de dentro de outra transação')
  emTx = true
  const { conexao: c, revogar } = conexaoDaTransacao(m.conexao)
  let r: T
  try {
    m.executar('BEGIN IMMEDIATE') // pega a trava de escrita já no início (sem upgrade no meio da transação)
    try {
      r = fn(c)
      if (ehThenable(r)) throw new Error(ERRO_TX_ASSINCRONA)
      m.executar('COMMIT')
    } catch (e) {
      try {
        m.executar('ROLLBACK')
      } catch {
        /* nada a desfazer */
      }
      throw e
    }
  } finally {
    revogar()
    emTx = false
  }
  m.persistir() // depois do COMMIT: só agora a escrita é confirmada (falha aqui = fail-stop, o erro sobe)
  return r
}

const ERRO_TX_ASSINCRONA =
  '[rickOS] tx() recebeu uma função assíncrona (ou que devolve Promise): a transação não pode atravessar um await. Faça o I/O antes e passe uma função síncrona.'

function ehFuncaoAssincrona(fn: unknown): boolean {
  return typeof fn === 'function' && (fn.constructor?.name === 'AsyncFunction' || fn.constructor?.name === 'AsyncGeneratorFunction')
}

function ehThenable(v: unknown): boolean {
  return v != null && (typeof v === 'object' || typeof v === 'function') && typeof (v as { then?: unknown }).then === 'function'
}

/** A conexão que `fn` recebe: igual à do motor, mas recusa uso depois do fim da transação. */
function conexaoDaTransacao(base: Conexao): { conexao: Conexao; revogar: () => void } {
  let viva = true
  const exigir = (): void => {
    if (!viva) throw new Error('[rickOS] conexão de transação usada depois do fim do tx() (o resultado não seria parte da transação)')
  }
  return {
    conexao: {
      all: (sql, params) => (exigir(), base.all(sql, params)),
      one: (sql, params) => (exigir(), base.one(sql, params)),
      run: (sql, params) => (exigir(), base.run(sql, params)),
      get ultimoId() {
        return base.ultimoId
      }
    },
    revogar: () => {
      viva = false
    }
  }
}

/** Comandos de controle de transação passam pelo tx(), nunca por `c.run` (fail-stop e classificação do COMMIT). */
const CONTROLE_DE_TRANSACAO = /^\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i
function recusarControleDeTransacao(sql: string): void {
  if (CONTROLE_DE_TRANSACAO.test(sql)) throw new Error(`[rickOS] controle de transação por c.run (${sql.trim().split(/\s+/)[0]}): use tx()`)
}

/** Verdadeiro dentro de um tx() (para helpers legados que gravam comando a comando). */
export function emTransacao(): boolean {
  return emTx
}

/** Um comando e o arquivo gravado (código legado que escreve comando a comando, sem transação). */
export async function gravar(c: Conexao, sql: string, params: readonly Valor[] = []): Promise<Resultado> {
  const r = c.run(sql, params)
  if (!emTx) (await motor()).persistir()
  return r
}

/** Versão síncrona de `gravar` para funções legadas síncronas (o motor já está aberto: veio de `conexao()`). */
export function gravarAgora(c: Conexao, sql: string, params: readonly Valor[] = []): Resultado {
  const r = c.run(sql, params)
  if (!emTx) persistirAgora() // dentro de tx() o comando é parte da transação: confirma no COMMIT
  return r
}

/**
 * Grava o estado atual no arquivo, para escritas legadas feitas comando a comando com `c.run`. Prefira `tx`.
 * Recusa dentro de transação (gravaria só o que já estava confirmado).
 */
export function persistirAgora(): void {
  if (emTx) throw new Error('[rickOS] persistirAgora() dentro de transação: a gravação acontece no fim do tx()')
  if (ultimoMotor) ultimoMotor.persistir()
  else saveDb()
}

/**
 * Garante que o arquivo reflete todo o estado confirmado (antes de exportar o banco ou medir o arquivo).
 * Escritas da camada já gravam ao confirmar: isto é só a garantia explícita das rotas de exportação.
 */
export async function sincronizarArquivo(): Promise<void> {
  if (emTx) throw new Error('[rickOS] sincronizarArquivo() dentro de transação')
  ;(await motor()).persistir()
}

// ── atalhos (mesmos nomes dos helpers que existiam em cada módulo) ───────────

export const all = <T = Linha>(c: Conexao, sql: string, params: readonly Valor[] = []): T[] => c.all<T>(sql, params)
export const one = <T = Linha>(c: Conexao, sql: string, params: readonly Valor[] = []): T | null => c.one<T>(sql, params)
/** Executa e devolve as linhas alteradas. */
export const exec = (c: Conexao, sql: string, params: readonly Valor[] = []): number => c.run(sql, params).changes
export const lastId = (c: Conexao): number => c.ultimoId
