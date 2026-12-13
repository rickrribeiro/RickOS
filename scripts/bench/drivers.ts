/**
 * Benchmark comparativo de drivers SQLite (Fase 2, entrega 2.10). SÓ dados sintéticos, mesma metodologia do
 * scripts/bench/persistencia.ts (Fase 1): bancos com o schema real do rickOS + tabela de enchimento com índice,
 * nos tamanhos pedidos; cada operação repetida (mediana, p90, p99, máx); memória num processo limpo.
 *
 * Cada driver mede sobre uma CÓPIA do mesmo arquivo sintético:
 *   sqljs               o caminho atual: banco em memória (WASM) + gravação protegida do arquivo inteiro (db.ts)
 *   node-sqlite-delete  node:sqlite embutido, journal DELETE, synchronous FULL (commit durável)
 *   node-sqlite-wal     node:sqlite, WAL, synchronous FULL (commit durável)
 *   better-sqlite3-wal  só se RICKOS_BENCH_BETTER_SQLITE3 apontar para uma pasta ISOLADA com o pacote instalado
 *                       (fora do repositório; nada entra no package.json nem no lockfile)
 *
 *   npx tsx scripts/bench/drivers.ts [--tamanhos 2,20,100] [--repeticoes 15] [--json saida.json]
 *
 * Nunca recebe caminho de banco: não há como apontá-lo para dados reais.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

const arg = (n: string, padrao: string): string => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? padrao) : padrao
}
const TAMANHOS_MB = arg('--tamanhos', '2,20,100').split(',').map(Number)
const REPETICOES = Number(arg('--repeticoes', '15'))
const SAIDA_JSON = arg('--json', '')
const PASTA_BS3 = process.env.RICKOS_BENCH_BETTER_SQLITE3 ?? ''

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-bench-drivers-'))
process.env.RICKOS_DATA_DIR = path.join(base, 'dados')
process.env.RICKOS_ENV = 'development'
process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '0'

interface Estat {
  n: number
  mediana: number
  p90: number
  p99: number
  max: number
}
const estat = (xs: number[]): Estat => {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p: number): number => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]
  const r = (x: number): number => Math.round(x * 100) / 100
  return { n: s.length, mediana: r(q(0.5)), p90: r(q(0.9)), p99: r(q(0.99)), max: r(s[s.length - 1]) }
}
const ms = (f: () => void): number => {
  const t = performance.now()
  f()
  return performance.now() - t
}
const mb = (b: number): number => Math.round((b / 1048576) * 10) / 10
const INS = 'INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (?, ?, ?, ?)'
const LEITURA = (k: number): string => `SELECT id, titulo FROM bench_dados WHERE grupo = ${k % 500} ORDER BY id DESC LIMIT 50`

/** O mínimo comum dos drivers nativos (node:sqlite e better-sqlite3 têm a mesma forma síncrona). */
interface Nativo {
  exec(sql: string): void
  prepare(sql: string): { run(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] }
  close(): void
}
type AbrirNativo = (arquivo: string) => Nativo

/** Mede um driver nativo sobre `arquivo` (já com o journal escolhido). */
async function medirNativo(abrir: AbrirNativo, arquivo: string, journal: 'DELETE' | 'WAL'): Promise<Record<string, unknown>> {
  const r: Record<string, unknown> = {}
  const preparar = (d: Nativo): void => {
    d.exec(`PRAGMA journal_mode = ${journal}`)
    d.exec('PRAGMA synchronous = FULL')
    d.exec('PRAGMA busy_timeout = 5000')
  }
  const abre: number[] = []
  for (let k = 0; k < Math.min(REPETICOES, 7); k++) {
    const t = performance.now()
    const d = abrir(arquivo)
    preparar(d)
    d.prepare('SELECT count(*) FROM sqlite_master').all() // primeira consulta: lê o cabeçalho e o schema
    abre.push(performance.now() - t)
    d.close()
  }
  r.abrirMs = estat(abre)
  const d = abrir(arquivo)
  preparar(d)
  r.quickCheckMs = estat([ms(() => d.exec('PRAGMA quick_check'))])
  r.leituraMs = estat(Array.from({ length: REPETICOES }, (_, k) => ms(() => void d.prepare(LEITURA(k)).all())))
  const ins = d.prepare(INS)
  r.escritaUnitariaMs = estat(Array.from({ length: REPETICOES }, (_, k) => ms(() => void ins.run(k, 'unitária', 'x', 'agora'))))
  r.transacao100Ms = estat(
    Array.from({ length: Math.max(5, Math.floor(REPETICOES / 2)) }, (_, k) =>
      ms(() => {
        d.exec('BEGIN')
        for (let j = 0; j < 100; j++) ins.run(k, 'lote', 'y'.repeat(200), 'agora')
        d.exec('COMMIT')
      })
    )
  )
  r.leituraDuranteEscritasMs = await bloqueio(() => void ins.run(1, 'concorrente', 'z', 'agora'))
  // backup consistente com o banco aberto (o que o snapshot diário/restic precisaria): VACUUM INTO
  const destino = `${arquivo}.vacuum-into`
  r.vacuumIntoMs = estat([ms(() => d.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`))])
  fs.rmSync(destino, { force: true })
  if (journal === 'WAL') r.walMbAntesDoCheckpoint = mb(fs.existsSync(`${arquivo}-wal`) ? fs.statSync(`${arquivo}-wal`).size : 0)
  d.close()
  return r
}

/** Quanto uma tarefa enfileirada (outra requisição) espera enquanto escritas acontecem no único thread. */
async function bloqueio(escrever: () => void): Promise<Estat> {
  const latencias: number[] = []
  const fim = performance.now() + 1500
  const leitor = setInterval(() => {
    const t = performance.now()
    setImmediate(() => latencias.push(performance.now() - t))
  }, 2)
  let escritas = 0
  while (performance.now() < fim) {
    escrever()
    escritas++
    await new Promise((res) => setImmediate(res))
  }
  clearInterval(leitor)
  const e = estat(latencias.length ? latencias : [0])
  return Object.assign(e, { escritasEm1500ms: escritas })
}

/** RSS de um processo novo que abre o banco, lê e faz uma escrita (o heap do WASM não encolhe: processo limpo). */
function memoriaEmProcessoLimpo(driver: string, arq: string): Record<string, number> {
  const codigo = `
    const fs = require('fs'); const path = require('path')
    const mb = (b) => Math.round(b / 1048576 * 10) / 10
    const driver = process.argv[1], arq = process.argv[2], pastaBs3 = process.argv[3]
    const fim = (base, aberto, depois) => process.stdout.write(JSON.stringify({ rssBaseMb: mb(base), rssAbertoMb: mb(aberto), rssDepoisDeEscreverMb: mb(depois) }))
    const q = "SELECT id, titulo FROM bench_dados WHERE grupo = 7 ORDER BY id DESC LIMIT 50"
    const ins = "INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (1, 'mem', 'x', 'agora')"
    if (driver === 'sqljs') {
      require('sql.js')({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') }).then((SQL) => {
        const base = process.memoryUsage().rss
        const d = new SQL.Database(fs.readFileSync(arq)); d.exec(q)
        const aberto = process.memoryUsage().rss
        d.run(ins); fs.writeFileSync(arq + '.tmp', d.export())
        fim(base, aberto, process.memoryUsage().rss)
      })
    } else {
      const base = process.memoryUsage().rss
      const D = driver === 'better-sqlite3' ? require(path.join(pastaBs3, 'node_modules', 'better-sqlite3')) : require('node:sqlite').DatabaseSync
      const d = new D(arq); d.prepare(q).all()
      const aberto = process.memoryUsage().rss
      d.prepare(ins).run(); d.close()
      fim(base, aberto, process.memoryUsage().rss)
    }`
  const out = execFileSync(process.execPath, ['--no-warnings', '-e', codigo, driver, arq, PASTA_BS3], { encoding: 'utf8', cwd: process.cwd() })
  fs.rmSync(`${arq}.tmp`, { force: true })
  return JSON.parse(out) as Record<string, number>
}

async function main(): Promise<void> {
  const dbm = await import('../../server/database/db')
  const { setConfig } = await import('../../server/config')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (f: string) => Nativo }
  const drivers: { nome: string; abrir: AbrirNativo; journal: 'DELETE' | 'WAL'; mem: string }[] = [
    { nome: 'node-sqlite-delete', abrir: (f) => new DatabaseSync(f), journal: 'DELETE', mem: 'node-sqlite' },
    { nome: 'node-sqlite-wal', abrir: (f) => new DatabaseSync(f), journal: 'WAL', mem: 'node-sqlite' }
  ]
  if (PASTA_BS3) {
    const req = createRequire(path.join(path.resolve(PASTA_BS3), 'package.json'))
    const BS3 = req('better-sqlite3') as new (f: string) => Nativo
    drivers.push({ nome: 'better-sqlite3-wal', abrir: (f) => new BS3(f), journal: 'WAL', mem: 'better-sqlite3' })
  }
  const resultados: Record<string, unknown>[] = []

  for (const alvoMb of TAMANHOS_MB) {
    // 1. banco sintético com o schema real, pelo caminho de sempre (db.ts)
    const dir = path.join(base, `banco-${alvoMb}mb`)
    fs.mkdirSync(dir, { recursive: true })
    setConfig({ dataDir: dir })
    dbm.closeDb()
    dbm.recarregarDoArquivo()
    const db = await dbm.getDb()
    db.run('CREATE TABLE IF NOT EXISTS bench_dados (id INTEGER PRIMARY KEY, grupo INTEGER, titulo TEXT, corpo TEXT, criadoEm TEXT)')
    db.run('CREATE INDEX IF NOT EXISTS bench_dados_grupo ON bench_dados(grupo)')
    let i = 0
    let bytes = 0
    db.run('BEGIN')
    const st = db.prepare(INS)
    while (bytes < alvoMb * 1048576) {
      const corpo = 'lorem ipsum dolor sit amet '.repeat(1 + ((i * 7919) % 120))
      st.run([i % 500, `Item sintético ${i}`, corpo, new Date(Date.UTC(2024, 0, 1) + i * 60000).toISOString()])
      bytes += corpo.length + 40
      i++
    }
    st.free()
    db.run('COMMIT')
    dbm.saveDb()
    const original = dbm.dbFilePath()
    const tamanho = fs.statSync(original).size
    dbm.closeDb()
    const linha: Record<string, unknown> = { alvoMb, tamanhoMb: mb(tamanho), linhas: i, drivers: {} }
    const porDriver = linha.drivers as Record<string, unknown>

    // 2. sql.js (caminho atual): abertura pelo db.ts e gravação protegida do arquivo inteiro a cada escrita
    {
      const r: Record<string, unknown> = {}
      const abre: number[] = []
      for (let k = 0; k < Math.min(REPETICOES, 7); k++) {
        dbm.recarregarDoArquivo()
        const t = performance.now()
        await dbm.getDb()
        abre.push(performance.now() - t)
        dbm.closeDb()
      }
      r.abrirMs = estat(abre)
      dbm.recarregarDoArquivo()
      const d = await dbm.getDb()
      r.quickCheckMs = estat([ms(() => d.exec('PRAGMA quick_check'))])
      r.leituraMs = estat(Array.from({ length: REPETICOES }, (_, k) => ms(() => d.exec(LEITURA(k)))))
      r.escritaUnitariaMs = estat(
        Array.from({ length: REPETICOES }, (_, k) =>
          ms(() => {
            d.run(INS, [k, 'unitária', 'x', 'agora'])
            dbm.saveDb()
          })
        )
      )
      r.transacao100Ms = estat(
        Array.from({ length: Math.max(5, Math.floor(REPETICOES / 2)) }, (_, k) =>
          ms(() => {
            d.run('BEGIN')
            for (let j = 0; j < 100; j++) d.run(INS, [k, 'lote', 'y'.repeat(200), 'agora'])
            d.run('COMMIT')
            dbm.saveDb()
          })
        )
      )
      r.leituraDuranteEscritasMs = await bloqueio(() => {
        d.run(INS, [1, 'concorrente', 'z', 'agora'])
        dbm.saveDb()
      })
      dbm.closeDb()
      r.memoriaMb = memoriaEmProcessoLimpo('sqljs', copia(original, 'mem-sqljs'))
      porDriver.sqljs = r
    }

    // 3. drivers nativos, cada um sobre uma cópia nova do mesmo arquivo
    for (const drv of drivers) {
      const arq = copia(original, drv.nome)
      const r = await medirNativo(drv.abrir, arq, drv.journal)
      r.memoriaMb = memoriaEmProcessoLimpo(drv.mem, copia(original, `mem-${drv.nome}`))
      porDriver[drv.nome] = r
    }
    resultados.push(linha)
    console.log(JSON.stringify(linha))
    fs.rmSync(dir, { recursive: true, force: true })
  }

  const meta = {
    node: process.version,
    sqliteNode: (new DatabaseSync(':memory:').prepare('SELECT sqlite_version() AS v').all()[0] as { v: string }).v,
    betterSqlite3: PASTA_BS3 ? (JSON.parse(fs.readFileSync(path.join(PASTA_BS3, 'node_modules', 'better-sqlite3', 'package.json'), 'utf8')) as { version: string }).version : null,
    plataforma: `${process.platform}-${process.arch}`,
    cpus: os.cpus().length,
    repeticoes: REPETICOES,
    data: new Date().toISOString()
  }
  if (SAIDA_JSON) fs.writeFileSync(SAIDA_JSON, JSON.stringify({ meta, resultados }, null, 2))
  fs.rmSync(base, { recursive: true, force: true })
}

function copia(original: string, nome: string): string {
  const destino = path.join(path.dirname(original), `${nome}.sqlite`)
  fs.copyFileSync(original, destino)
  return destino
}

main().catch((e) => {
  console.error(e)
  fs.rmSync(base, { recursive: true, force: true })
  process.exit(1)
})
