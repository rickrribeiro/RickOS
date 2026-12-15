/**
 * Driver SQLite nativo (`node:sqlite`, embutido no Node 24; sem dependência nova). Tudo o que é específico do
 * driver fica aqui; o ciclo de vida do banco (trava, migrações, fail-stop, encerramento) fica em db.ts e o acesso
 * dos domínios em sql.ts (Conexao). Nada daqui é importado pelos domínios.
 *
 * Semântica preservada do sql.js (o motor anterior), para que o mesmo SQL dê o mesmo resultado:
 *  - números inteiros de 32 bits são gravados como INTEGER e os demais números como REAL (o sql.js faz
 *    bind_int / bind_double assim; o node:sqlite gravaria TODO número como REAL: 7 numa coluna TEXT viraria '7.0');
 *  - `undefined` → NULL e booleano → 1/0 (o sql.js aceita; o node:sqlite recusa);
 *  - inteiros lidos acima de 2^53 viram Number com perda de precisão, como no sql.js (o node:sqlite lançaria
 *    ERR_OUT_OF_RANGE e derrubaria a consulta inteira);
 *  - strings entre aspas duplas continuam aceitas como literal (padrão do SQLite e do sql.js; o node:sqlite as
 *    desliga por padrão);
 *  - linhas como objetos comuns (o node:sqlite devolve objetos de protótipo nulo).
 *  - `PRAGMA foreign_keys` NUNCA fica no padrão do driver (o node:sqlite liga por padrão): quem abre diz o valor.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import type { BancoSql, ComandoSql, ResultadoExec, ValorSql } from './bancoSql'

export type { DatabaseSync }

// ── durabilidade ──────────────────────────────────────────────────────────────

/**
 * Perfis de durabilidade (ver docs/operacao/persistencia.md, "Durabilidade no motor nativo"). O padrão é
 * `full-fullfsync`: cada COMMIT só retorna depois que o WAL foi gravado E o cache do disco foi descarregado
 * (no macOS F_FULLFSYNC, que é o que o fs.fsync do Node já fazia na gravação do sql.js). A escolha de outro perfil
 * é do dono do sistema; os outros existem para o benchmark e para essa decisão, nunca por omissão.
 */
export type PerfilDurabilidade = 'full-fullfsync' | 'full' | 'normal'
export const PERFIL_PADRAO: PerfilDurabilidade = 'full-fullfsync'
const PRAGMAS_PERFIL: Record<PerfilDurabilidade, { synchronous: 'FULL' | 'NORMAL'; fullfsync: boolean; checkpoint_fullfsync: boolean }> = {
  'full-fullfsync': { synchronous: 'FULL', fullfsync: true, checkpoint_fullfsync: true },
  full: { synchronous: 'FULL', fullfsync: false, checkpoint_fullfsync: true },
  normal: { synchronous: 'NORMAL', fullfsync: false, checkpoint_fullfsync: true }
}
/** Espera por trava de outro leitor/escritor externo (sqlite3, backup) antes de SQLITE_BUSY. */
export const BUSY_TIMEOUT_MS = 5000
/** Depois de um checkpoint, o WAL é truncado para no máximo isto (evita arquivo -wal gigante e permanente). */
export const LIMITE_WAL_BYTES = 64 * 1024 * 1024

export function perfilConfigurado(): PerfilDurabilidade {
  const v = process.env.RICKOS_SQLITE_DURABILIDADE
  if (!v) return PERFIL_PADRAO
  if (v in PRAGMAS_PERFIL) return v as PerfilDurabilidade
  throw new Error(`[rickOS] RICKOS_SQLITE_DURABILIDADE="${v}" inválido (use ${Object.keys(PRAGMAS_PERFIL).join(', ')})`)
}

export interface OpcoesAbertura {
  /** PRAGMA foreign_keys desta conexão (sempre explícito). */
  fk: boolean
  somenteLeitura?: boolean
}

/** Abre uma conexão com as opções de compatibilidade (sem mudar journal mode nem durabilidade). */
export function abrir(arquivo: string, o: OpcoesAbertura): DatabaseSync {
  const d = new DatabaseSync(arquivo, {
    readOnly: !!o.somenteLeitura,
    enableForeignKeyConstraints: o.fk,
    enableDoubleQuotedStringLiterals: true,
    timeout: BUSY_TIMEOUT_MS
  })
  // lower() do SQLite só trata ASCII: buscas com acento ("Ação") usam esta
  d.function('ulower', { deterministic: true }, (s: SQLInputValue) => (s == null ? null : String(s).toLowerCase()))
  return d
}

/**
 * WAL + durabilidade do perfil, em TODA abertura de conexão de escrita. Confere o resultado: um journal mode que não
 * vira WAL (sistema de arquivos sem memória compartilhada, por exemplo) é recusado em vez de seguir em outro modo.
 */
export function configurarDurabilidade(d: DatabaseSync, perfil: PerfilDurabilidade = perfilConfigurado()): void {
  const modo = String((d.prepare('PRAGMA journal_mode = WAL').get() as { journal_mode?: unknown } | undefined)?.journal_mode ?? '')
  if (modo.toLowerCase() !== 'wal') throw new Error(`[rickOS] o SQLite não ativou o WAL neste arquivo (journal_mode=${modo}); recusado`)
  const p = PRAGMAS_PERFIL[perfil]
  d.exec(`PRAGMA synchronous = ${p.synchronous}`)
  d.exec(`PRAGMA fullfsync = ${p.fullfsync ? 'ON' : 'OFF'}`)
  d.exec(`PRAGMA checkpoint_fullfsync = ${p.checkpoint_fullfsync ? 'ON' : 'OFF'}`)
  d.exec(`PRAGMA journal_size_limit = ${LIMITE_WAL_BYTES}`)
  d.exec('PRAGMA wal_autocheckpoint = 1000')
}

const PRAGMAS_LIDOS = ['journal_mode', 'synchronous', 'fullfsync', 'checkpoint_fullfsync', 'busy_timeout', 'foreign_keys', 'journal_size_limit', 'wal_autocheckpoint', 'locking_mode', 'page_size', 'cache_size', 'temp_store', 'mmap_size'] as const
/** Valores EFETIVOS (lidos de volta da conexão), para o /api/health, o benchmark e o relatório. */
export function pragmasEfetivos(d: DatabaseSync): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const p of PRAGMAS_LIDOS) {
    const r = d.prepare(`PRAGMA ${p}`).get() as Record<string, unknown> | undefined
    out[p] = r ? Object.values(r)[0] : null
  }
  out.sqlite = process.versions.sqlite
  return out
}

// ── parâmetros e linhas (semântica do sql.js) ─────────────────────────────────

export function param(v: unknown): SQLInputValue {
  if (v === undefined || v === null) return null
  if (typeof v === 'boolean') return v ? 1n : 0n
  // como o sql.js: inteiro de 32 bits → INTEGER (bigint no node:sqlite); qualquer outro número → REAL
  if (typeof v === 'number') return v === (v | 0) ? BigInt(v) : v
  return v as SQLInputValue
}
const params = (p: readonly unknown[] | undefined): SQLInputValue[] => (p ? p.map(param) : [])

const paraNumero = (v: unknown): unknown => (typeof v === 'bigint' ? Number(v) : v)
function comum<T>(r: unknown, bigints: boolean): T {
  const o: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(r as object)) o[k] = bigints ? paraNumero(v) : v
  return o as T
}
const foraDoIntervalo = (e: unknown): boolean => (e as { code?: string })?.code === 'ERR_OUT_OF_RANGE'

/** Todas as linhas (objetos comuns). Inteiro acima de 2^53: relê em bigint e converte com perda, como o sql.js. */
export function todas<T>(st: StatementSync, p?: readonly unknown[]): T[] {
  try {
    return st.all(...params(p)).map((r) => comum<T>(r, false))
  } catch (e) {
    if (!foraDoIntervalo(e)) throw e
    st.setReadBigInts(true)
    try {
      return st.all(...params(p)).map((r) => comum<T>(r, true))
    } finally {
      st.setReadBigInts(false)
    }
  }
}
export function uma<T>(st: StatementSync, p?: readonly unknown[]): T | null {
  const ler = (big: boolean): T | null => {
    const r = st.get(...params(p))
    return r === undefined ? null : comum<T>(r, big)
  }
  try {
    return ler(false)
  } catch (e) {
    if (!foraDoIntervalo(e)) throw e
    st.setReadBigInts(true)
    try {
      return ler(true)
    } finally {
      st.setReadBigInts(false)
    }
  }
}
export function executarComando(st: StatementSync, p?: readonly unknown[]): { changes: number; lastInsertRowid: number } {
  const r = st.run(...params(p))
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }
}

/** Cache simples de statements por SQL (o mesmo SQL é preparado uma vez por conexão). */
export function cacheDeComandos(d: DatabaseSync, limite = 500): (sql: string) => StatementSync {
  const cache = new Map<string, StatementSync>()
  return (sql) => {
    let st = cache.get(sql)
    if (st) {
      cache.delete(sql)
      cache.set(sql, st)
      return st
    }
    st = d.prepare(sql)
    cache.set(sql, st)
    if (cache.size > limite) cache.delete(cache.keys().next().value as string)
    return st
  }
}

// ── BancoSql (estilo sql.js) sobre o node:sqlite: migrações, seeds e reparo ───

/** A instrução tem mais SQL depois da primeira? (o prepare do SQLite compila só a primeira.) */
const temMaisInstrucoes = (st: StatementSync, sql: string): boolean => {
  const resto = sql.trim().slice(st.sourceSQL.trim().length).replace(/^[\s;]+/, '')
  return resto.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim().length > 0
}

function comando(d: DatabaseSync, sql: string): ComandoSql {
  const st = d.prepare(sql)
  st.setReturnArrays(true)
  let vinculados: ValorSql[] = []
  let linhas: ValorSql[][] | null = null
  let i = -1
  const colunas = (): string[] => st.columns().map((c) => c.name)
  const lerTudo = (): ValorSql[][] => {
    try {
      return st.all(...params(vinculados)) as unknown as ValorSql[][]
    } catch (e) {
      if (!foraDoIntervalo(e)) throw e
      st.setReadBigInts(true)
      try {
        return (st.all(...params(vinculados)) as unknown as unknown[][]).map((r) => r.map(paraNumero) as ValorSql[])
      } finally {
        st.setReadBigInts(false)
      }
    }
  }
  return {
    bind(p = []) {
      vinculados = p
      linhas = null
      i = -1
      return true
    },
    step() {
      if (!linhas) {
        linhas = lerTudo()
        i = -1
      }
      i++
      return i < linhas.length
    },
    get: () => (linhas && i >= 0 && i < linhas.length ? linhas[i] : []),
    getAsObject() {
      const r = linhas && i >= 0 && i < linhas.length ? linhas[i] : []
      const o: Record<string, ValorSql> = {}
      colunas().forEach((c, k) => (o[c] = r[k] ?? null))
      return o
    },
    run(p) {
      if (p) vinculados = p
      st.run(...params(vinculados))
      linhas = null
      i = -1
    },
    reset() {
      linhas = null
      i = -1
    },
    free: () => true
  }
}

/** Implementação de BancoSql sobre uma conexão nativa (mesma semântica que as migrações esperam do sql.js). */
export function bancoSql(d: DatabaseSync): BancoSql {
  return {
    run(sql, p) {
      if (p && p.length) d.prepare(sql).run(...params(p))
      else d.exec(sql) // sem parâmetros: várias instruções, como o db.run do sql.js
      return this
    },
    exec(sql, p) {
      const st = d.prepare(sql)
      if (!p?.length && temMaisInstrucoes(st, sql)) {
        // várias instruções: o sql.js devolveria o resultado de cada uma; aqui só são usadas sem resultado
        d.exec(sql)
        return []
      }
      const cols = st.columns().map((c) => c.name)
      if (!cols.length) {
        st.run(...params(p))
        return []
      }
      const c = comando(d, sql)
      c.bind(p ?? [])
      const values: ValorSql[][] = []
      while (c.step()) values.push(c.get())
      return values.length ? [{ columns: cols, values } satisfies ResultadoExec] : []
    },
    prepare: (sql) => comando(d, sql)
  }
}

// ── erros: o que é falha de durabilidade (fail-stop) e o que é erro normal ───

export type GravidadeErro = 'grave' | 'ocupado' | 'comum'
/** Códigos primários do SQLite (errcode & 0xff). */
const GRAVES: Record<number, string> = { 8: 'SQLITE_READONLY', 10: 'SQLITE_IOERR', 11: 'SQLITE_CORRUPT', 13: 'SQLITE_FULL', 14: 'SQLITE_CANTOPEN', 15: 'SQLITE_PROTOCOL', 26: 'SQLITE_NOTADB' }
const OCUPADO: Record<number, string> = { 5: 'SQLITE_BUSY', 6: 'SQLITE_LOCKED' }

export function codigoSqlite(e: unknown): number | null {
  const c = (e as { errcode?: unknown })?.errcode
  return typeof c === 'number' ? c : null
}
/**
 * Grave = o SQLite não consegue mais garantir a gravação (disco cheio, E/S, somente leitura, arquivo corrompido ou
 * sumido). Ocupado = outro processo segura a trava (recuperável: a operação falha, o app segue). O resto (constraint,
 * SQL inválido, erro do código JS) é erro normal da operação.
 */
export function gravidade(e: unknown): GravidadeErro {
  const c = codigoSqlite(e)
  if (c === null) return 'comum'
  if (GRAVES[c & 0xff]) return 'grave'
  if (OCUPADO[c & 0xff]) return 'ocupado'
  return 'comum'
}
export function nomeDoErro(e: unknown): string {
  const c = codigoSqlite(e)
  if (c === null) return e instanceof Error ? e.message : String(e)
  const nome = GRAVES[c & 0xff] ?? OCUPADO[c & 0xff] ?? 'SQLITE_ERROR'
  return `${nome} (${c}): ${(e as { errstr?: string }).errstr ?? (e as Error).message}`
}

// ── cópia consistente (snapshots, backup, pré-migração, exportação) ───────────

const literal = (s: string): string => `'${s.replace(/'/g, "''")}'`

/**
 * Cópia consistente e autossuficiente do banco aberto em `destino`, sem nunca sobrescrever:
 *  1. `VACUUM INTO` num temporário exclusivo na pasta do destino: um instantâneo transacional que inclui tudo o
 *     que foi confirmado (inclusive o que ainda está só no WAL) — copiar só o arquivo principal de um banco em WAL
 *     perderia isso;
 *  2. o resultado é um arquivo comum em journal DELETE (abre no sqlite3, no sql.js e no rickOS, sem -wal/-shm);
 *     integrity_check nele;
 *  3. fsync do arquivo (o VACUUM INTO não sincroniza) → link para o nome final (falha se já existe: nada é
 *     sobrescrito) → fsync da pasta.
 * Síncrono: bloqueia o event loop pelo tempo do VACUUM (proporcional ao tamanho do banco).
 */
export function copiaConsistente(d: DatabaseSync, destino: string, opts: { verificar?: boolean } = {}): void {
  if (fs.existsSync(destino)) throw new Error(`[rickOS] cópia recusada: ${path.basename(destino)} já existe (nada é sobrescrito)`)
  const tmp = path.join(path.dirname(destino), `.${path.basename(destino)}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)
  try {
    d.exec(`VACUUM INTO ${literal(tmp)}`)
    fs.chmodSync(tmp, 0o600)
    if (opts.verificar !== false) {
      const c = abrir(tmp, { fk: false, somenteLeitura: true })
      try {
        const ic = String(Object.values((c.prepare('PRAGMA integrity_check').get() as object) ?? {})[0] ?? '')
        if (ic !== 'ok') throw new Error(`[rickOS] a cópia não passou no integrity_check (${ic.slice(0, 120)})`)
      } finally {
        c.close()
      }
    }
    const fd = fs.openSync(tmp, 'r')
    try {
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.linkSync(tmp, destino)
    sincronizarPasta(path.dirname(destino))
  } finally {
    // o VACUUM INTO que falha no meio (ex.: disco cheio) deixa também o journal do temporário
    for (const f of [tmp, `${tmp}-journal`, `${tmp}-wal`, `${tmp}-shm`]) fs.rmSync(f, { force: true })
  }
}

export function sincronizarPasta(dir: string): void {
  let fd: number | null = null
  try {
    fd = fs.openSync(dir, 'r')
    fs.fsyncSync(fd)
  } catch (e) {
    if (!['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EISDIR', 'EPERM'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}

// ── sistema de arquivos: o WAL exige memória compartilhada local ──────────────

const REMOTOS = /^(nfs|nfs4|smbfs|smb3?|cifs|afpfs|webdav|davfs|ftp|sshfs|fuse\.sshfs|fuse\.rclone|9p|osxfuse|macfuse|fuse\.s3fs|ceph|glusterfs|lustre)$/i

/** Tipo do sistema de arquivos onde `dir` está (null se não deu para saber). */
export function tipoDoSistemaDeArquivos(dir: string, leitor: () => string = lerMontagens): string | null {
  let real: string
  try {
    real = fs.realpathSync(dir)
  } catch {
    return null
  }
  if (process.platform === 'win32') return /^\\\\/.test(real) ? 'smb' : null
  let melhor: { ponto: string; tipo: string } | null = null
  for (const l of leitor().split('\n')) {
    // macOS: "<dev> on <ponto> (<tipo>, …)"; Linux (/proc/mounts): "<dev> <ponto> <tipo> …"
    const mac = /^.+? on (.+) \(([^,)]+)/.exec(l)
    const lin = mac ? null : /^\S+ (\S+) (\S+) /.exec(l)
    const ponto = mac ? mac[1] : lin ? lin[1].replace(/\\040/g, ' ') : null
    const tipo = mac ? mac[2] : lin ? lin[2] : null
    if (!ponto || !tipo) continue
    if ((real === ponto || real.startsWith(ponto.endsWith('/') ? ponto : `${ponto}/`)) && (!melhor || ponto.length > melhor.ponto.length)) melhor = { ponto, tipo }
  }
  return melhor?.tipo ?? null
}
function lerMontagens(): string {
  try {
    return process.platform === 'linux' ? fs.readFileSync('/proc/mounts', 'utf8') : execFileSync('/sbin/mount', { encoding: 'utf8', timeout: 5000 })
  } catch {
    return ''
  }
}
/** Recusa banco ativo em sistema de arquivos remoto (o WAL depende de memória compartilhada e travas locais). */
export function exigirSistemaDeArquivosLocal(dir: string, leitor?: () => string): void {
  const tipo = tipoDoSistemaDeArquivos(dir, leitor)
  if (tipo && REMOTOS.test(tipo))
    throw new Error(`[rickOS] a pasta de dados está num sistema de arquivos remoto (${tipo}); o banco ativo (SQLite em WAL) só roda em disco local. Mova a pasta de dados.`)
}
