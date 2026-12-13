/**
 * Benchmark da implementação FINAL (Fase 2 complementar). SÓ dados sintéticos em pastas temporárias; nunca recebe
 * caminho de banco. Mede pela camada do rickOS (db.ts/sql.ts), não pelo driver cru, em quatro cenários:
 *
 *   sqljs           motor sql.js (linha de base: arquivo inteiro a cada gravação, fs.fsync = F_FULLFSYNC no macOS)
 *   full-fullfsync  nativo, synchronous=FULL, fullfsync=ON, checkpoint_fullfsync=ON (padrão)
 *   full            nativo, synchronous=FULL, fullfsync=OFF, checkpoint_fullfsync=ON
 *   normal          nativo, synchronous=NORMAL, checkpoint_fullfsync=ON
 *
 * Micro (processo limpo por cenário e tamanho): abertura, escrita unitária (tx), transação de 100, leitura, espera
 * de outra tarefa durante escritas (event loop), memória (RSS), backup (cópia consistente), restauração
 * (substituição segura), crescimento do WAL; no nativo, 100 escritas em autocommit contra as mesmas 100 numa tx()
 * com o atraso do event loop. Amostras: escrita unitária n ≥ 200, cópia/restauração n = 7; p90 só com n ≥ 10 e p99
 * só com n ≥ 100 (abaixo disso o número honesto é o máximo, "máx."). Ponta a ponta: servidor real (server/main.ts)
 * e escritas por HTTP. O meta registra os PRAGMAs efetivos de cada cenário.
 *
 *   npx tsx scripts/bench/final.ts [--tamanhos 2,20,100] [--repeticoes 15] [--json <arquivo fora do repo>]
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

const arg = (n: string, padrao: string): string => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? padrao) : padrao
}
const CENARIOS = ['sqljs', 'full-fullfsync', 'full', 'normal'] as const
type Cenario = (typeof CENARIOS)[number]
const envDoCenario = (c: Cenario): Record<string, string> => ({
  RICKOS_DETECTOR_AUTOCOMMIT: 'desligado', // o benchmark mede autocommit de propósito
  ...(c === 'sqljs' ? { RICKOS_MOTOR_BANCO: 'sqljs' } : { RICKOS_MOTOR_BANCO: 'nativo', RICKOS_SQLITE_DURABILIDADE: c })
})

/** Percentis só com amostra que os sustenta: p90 com n ≥ 10, p99 com n ≥ 100; abaixo disso vale o máximo. */
interface Estat {
  n: number
  mediana: number
  p90?: number
  p99?: number
  max: number
}
const estat = (xs: number[]): Estat => {
  const s = [...xs].sort((a, b) => a - b)
  const q = (p: number): number => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]
  const r = (x: number): number => Math.round(x * 1000) / 1000
  return { n: s.length, mediana: r(q(0.5)), ...(s.length >= 10 ? { p90: r(q(0.9)) } : {}), ...(s.length >= 100 ? { p99: r(q(0.99)) } : {}), max: r(s[s.length - 1]) }
}
const N_UNITARIA = 200
const N_COPIA = 7
const mb = (b: number): number => Math.round((b / 1048576) * 10) / 10
const INS = 'INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (?, ?, ?, ?)'

// ── filho: mede um cenário sobre uma cópia do banco sintético ─────────────────────────────────────────────────
async function filho(dir: string, repeticoes: number): Promise<void> {
  const base = process.memoryUsage().rss
  const { setConfig } = await import('../../server/config')
  const dbm = await import('../../server/database/db')
  const sql = await import('../../server/database/sql')
  const sub = await import('../../server/database/substituicao')
  setConfig({ dataDir: dir })
  const arq = path.join(dir, 'timetracker.db')
  const r: Record<string, unknown> = {}
  const abre: number[] = []
  for (let k = 0; k < Math.min(repeticoes, 7); k++) {
    dbm.recarregarDoArquivo()
    const t = performance.now()
    await dbm.getDb()
    abre.push(performance.now() - t)
    dbm.closeDb()
  }
  r.abrirMs = estat(abre)
  dbm.recarregarDoArquivo()
  await dbm.getDb()
  r.pragmas = dbm.pragmasDoBanco() ?? { motor: 'sql.js', durabilidade: 'fs.fsync do Node (F_FULLFSYNC no macOS) + rename + fsync da pasta' }
  const rssAberto = process.memoryUsage().rss
  const medir = async (f: () => Promise<unknown>): Promise<number> => {
    const t = performance.now()
    await f()
    return performance.now() - t
  }
  const unit: number[] = []
  for (let k = 0; k < Math.max(N_UNITARIA, repeticoes); k++) unit.push(await medir(() => sql.tx((c) => c.run(INS, [k, 'unitária', 'x', 'agora']))))
  r.escritaUnitariaMs = estat(unit)
  if (dbm.motorDoBanco() === 'nativo') r.autocommitContraTx = await autocommitContraTx(sql)
  const lote: number[] = []
  for (let k = 0; k < Math.max(5, Math.floor(repeticoes / 2)); k++)
    lote.push(
      await medir(() =>
        sql.tx((c) => {
          for (let j = 0; j < 100; j++) c.run(INS, [k, 'lote', 'y'.repeat(200), 'agora'])
        })
      )
    )
  r.transacao100Ms = estat(lote)
  const leit: number[] = []
  for (let k = 0; k < repeticoes; k++) leit.push(await medir(() => sql.ler((c) => sql.all(c, `SELECT id, titulo FROM bench_dados WHERE grupo = ${k % 500} ORDER BY id DESC LIMIT 50`))))
  r.leituraMs = estat(leit)
  // event loop: quanto uma tarefa enfileirada espera enquanto escritas confirmadas acontecem
  const lat: number[] = []
  const fim = performance.now() + 1500
  const tick = setInterval(() => {
    const t = performance.now()
    setImmediate(() => lat.push(performance.now() - t))
  }, 2)
  let n = 0
  while (performance.now() < fim) {
    await sql.tx((c) => c.run(INS, [1, 'concorrente', 'z', 'agora']))
    n++
    await new Promise((res) => setImmediate(res))
  }
  clearInterval(tick)
  r.esperaDuranteEscritasMs = { ...estat(lat.length ? lat : [0]), escritasEm1500ms: n }
  const wal = (): number => (fs.existsSync(`${arq}-wal`) ? fs.statSync(`${arq}-wal`).size : 0)
  r.walMbDepoisDasEscritas = mb(wal())
  r.rssMb = { base: mb(base), aberto: mb(rssAberto), depoisDeEscrever: mb(process.memoryUsage().rss) }
  // backup = cópia consistente (o que o snapshot/restic usam)
  const pastaCopias = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-bench-copia-'))
  const bk: number[] = []
  for (let k = 0; k < N_COPIA; k++) bk.push(await medir(async () => dbm.capturarBancoPara(path.join(pastaCopias, `c${k}.db`))))
  r.backupMs = estat(bk)
  const bytes = fs.readFileSync(path.join(pastaCopias, 'c0.db'))
  // restauração = substituição segura (valida, cópia anterior, troca, reabre)
  const rs: number[] = []
  for (let k = 0; k < N_COPIA; k++) {
    rs.push(await medir(async () => sub.substituirBanco(bytes, 'importacao')))
    for (const f of fs.readdirSync(dir)) if (/^pre-/.test(f)) fs.rmSync(path.join(dir, f), { force: true }) // cópias de segurança da própria medição
  }
  r.restauracaoMs = estat(rs)
  fs.rmSync(pastaCopias, { recursive: true, force: true })
  // crescimento do WAL sob escrita contínua e efeito do fechamento (checkpoint TRUNCATE)
  await dbm.getDb()
  for (let k = 0; k < 2000; k++) await sql.tx((c) => c.run(INS, [k, 'wal', 'w'.repeat(500), 'agora']))
  r.walMbApos2000Escritas = mb(wal())
  const tf = performance.now()
  dbm.closeDb()
  r.fecharComCheckpointMs = Math.round((performance.now() - tf) * 1000) / 1000
  r.walMbDepoisDeFechar = mb(wal())
  process.stdout.write(`RESULTADO ${JSON.stringify(r)}\n`)
}

/**
 * 100 escritas em autocommit (cada c.run fora de tx() é um commit durável) contra as mesmas 100 numa tx(), e o
 * bloqueio do event loop: (a) laço síncrono de autocommits (o padrão legado), (b) autocommits com await entre eles,
 * (c) uma tx. "maiorTrechoSincronoMs" é o maior intervalo em que nenhuma outra tarefa (pedido HTTP, timer) pode
 * rodar: medido direto em volta de cada trecho síncrono (monitorEventLoopDelay não amostra um bloqueio único).
 */
async function autocommitContraTx(sql: typeof import('../../server/database/sql')): Promise<Record<string, unknown>> {
  const c = await sql.conexao()
  const casos: Record<string, () => Promise<number>> = {
    autocommitSincrono: async () => {
      const t = performance.now()
      for (let j = 0; j < 100; j++) c.run(INS, [j, 'autocommit', 'a', 'agora'])
      return performance.now() - t
    },
    autocommitComAwait: async () => {
      let maior = 0
      for (let j = 0; j < 100; j++) {
        const t = performance.now()
        c.run(INS, [j, 'autocommit-await', 'a', 'agora'])
        maior = Math.max(maior, performance.now() - t)
        await new Promise((res) => setImmediate(res))
      }
      return maior
    },
    umaTx: async () => {
      let dentro = 0
      await sql.tx((cx) => {
        const t = performance.now()
        for (let j = 0; j < 100; j++) cx.run(INS, [j, 'tx', 'a', 'agora'])
        dentro = performance.now() - t // o COMMIT (com o fsync) vem depois e também é síncrono: entra no total
      })
      return dentro
    }
  }
  const out: Record<string, unknown> = {}
  for (const [nome, f] of Object.entries(casos)) {
    const total: number[] = []
    const trecho: number[] = []
    for (let k = 0; k < N_COPIA; k++) {
      const t = performance.now()
      const maior = await f()
      const ms = performance.now() - t
      total.push(ms)
      // tx(): BEGIN + 100 INSERTs + COMMIT rodam num só trecho síncrono, então o bloqueio é o total
      trecho.push(nome === 'umaTx' ? ms : maior)
    }
    out[nome] = { totalMs: estat(total), maiorTrechoSincronoMs: estat(trecho) }
  }
  return out
}

// ── ponta a ponta: servidor real, escritas por HTTP ───────────────────────────────────────────────────────────
const portaLivre = (): Promise<number> =>
  new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => res(p))
    })
  })

async function pontaAPonta(dir: string, c: Cenario, repeticoes: number): Promise<Record<string, unknown>> {
  const porta = await portaLivre()
  const srv = spawn(process.execPath, ['--import', 'tsx', path.join(import.meta.dirname, '..', '..', 'server', 'main.ts')], {
    env: { ...process.env, ...envDoCenario(c), RICKOS_ENV: 'development', RICKOS_DATA_DIR: dir, RICKOS_PORT: String(porta) },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let out = ''
  srv.stdout!.on('data', (b: Buffer) => (out += b.toString()))
  srv.stderr!.on('data', (b: Buffer) => (out += b.toString()))
  for (let i = 0; i < 400 && !/servidor em http/.test(out); i++) await new Promise((r) => setTimeout(r, 50))
  if (!/servidor em http/.test(out)) throw new Error(`servidor não subiu: ${out.slice(0, 500)}`)
  const chave = fs.readFileSync(path.join(dir, 'access.key'), 'utf8').trim()
  const rpc = async (canal: string, args: unknown[]): Promise<void> => {
    const r = await fetch(`http://127.0.0.1:${porta}/api/rpc/${canal}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` }, body: JSON.stringify({ args }) })
    if (r.status !== 200) throw new Error(`${canal}: ${r.status}`)
    await r.arrayBuffer()
  }
  const esc: number[] = []
  for (let k = 0; k < Math.max(30, repeticoes * 4); k++) {
    const t = performance.now()
    await rpc('settings:set', [`bench_e2e_${k % 20}`, `valor ${k}`])
    esc.push(performance.now() - t)
  }
  const lei: number[] = []
  for (let k = 0; k < Math.max(30, repeticoes * 4); k++) {
    const t = performance.now()
    await rpc('settings:get', [`bench_e2e_${k % 20}`])
    lei.push(performance.now() - t)
  }
  // leituras concorrentes com escritas em andamento (o que o usuário sente na interface)
  const misto: number[] = []
  const fim = performance.now() + 1500
  let escritas = 0
  const escritor = (async () => {
    while (performance.now() < fim) {
      await rpc('settings:set', ['bench_e2e_misto', String(escritas++)])
    }
  })()
  while (performance.now() < fim) {
    const t = performance.now()
    await rpc('settings:get', ['bench_e2e_0'])
    misto.push(performance.now() - t)
  }
  await escritor
  srv.kill('SIGTERM')
  await new Promise((r) => srv.on('exit', r))
  return { escritaHttpMs: estat(esc), leituraHttpMs: estat(lei), leituraHttpDuranteEscritasMs: estat(misto), escritasHttpEm1500ms: escritas }
}

// ── orquestração ──────────────────────────────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const tamanhos = arg('--tamanhos', '2,20,100').split(',').map(Number)
  const repeticoes = Number(arg('--repeticoes', '15'))
  const saida = arg('--json', '')
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-bench-final-'))
  process.env.RICKOS_ENV = 'development'
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '0'
  const { gravarMarcador } = await import('../../server/ambiente')
  const resultados: Record<string, unknown>[] = []
  try {
    for (const alvoMb of tamanhos) {
      // banco sintético com o schema real + tabela de enchimento, criado e fechado pelo motor nativo
      const origem = path.join(base, `origem-${alvoMb}`)
      fs.mkdirSync(origem)
      execFileSync(process.execPath, ['--import', 'tsx', import.meta.filename, '--criar', origem, String(alvoMb)], { env: { ...process.env, RICKOS_MOTOR_BANCO: 'nativo', RICKOS_DATA_DIR: origem }, stdio: 'inherit' })
      const arqOrigem = path.join(origem, 'timetracker.db')
      const linha: Record<string, unknown> = { alvoMb, tamanhoMb: mb(fs.statSync(arqOrigem).size), cenarios: {} }
      for (const c of CENARIOS) {
        const copia = (sufixo: string): string => {
          const d = path.join(base, `${c}-${alvoMb}-${sufixo}`)
          fs.mkdirSync(d)
          gravarMarcador(d, 'development')
          fs.copyFileSync(arqOrigem, path.join(d, 'timetracker.db'))
          return d
        }
        const out = execFileSync(process.execPath, ['--import', 'tsx', import.meta.filename, '--filho', copia('micro'), String(repeticoes)], { env: { ...process.env, ...envDoCenario(c), RICKOS_DATA_DIR: path.join(base, 'nada') }, encoding: 'utf8', maxBuffer: 1 << 26 })
        const micro = JSON.parse(out.split('\n').find((l) => l.startsWith('RESULTADO '))!.slice(10)) as Record<string, unknown>
        const e2e = await pontaAPonta(copia('e2e'), c, repeticoes)
        ;(linha.cenarios as Record<string, unknown>)[c] = { ...micro, pontaAPonta: e2e }
        console.log(JSON.stringify({ alvoMb, cenario: c, escritaUnitariaMs: (micro.escritaUnitariaMs as Estat).mediana, escritaHttpMs: (e2e.escritaHttpMs as Estat).mediana }))
      }
      resultados.push(linha)
    }
    const { DatabaseSync } = await import('node:sqlite')
    const meta = {
      node: process.version,
      sqlite: (new DatabaseSync(':memory:').prepare('SELECT sqlite_version() AS v').get() as { v: string }).v,
      plataforma: `${process.platform}-${process.arch}`,
      cpus: os.cpus().length,
      repeticoes,
      data: new Date().toISOString(),
      pragmasPorCenario: Object.fromEntries(CENARIOS.map((c) => [c, ((resultados[0]?.cenarios as Record<string, { pragmas: unknown }>)?.[c] ?? {}).pragmas]))
    }
    if (saida) fs.writeFileSync(saida, JSON.stringify({ meta, resultados }, null, 2))
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}

async function criar(dir: string, alvoMb: number): Promise<void> {
  const { setConfig } = await import('../../server/config')
  const dbm = await import('../../server/database/db')
  setConfig({ dataDir: dir })
  const db = await dbm.getDb()
  db.run('CREATE TABLE IF NOT EXISTS bench_dados (id INTEGER PRIMARY KEY, grupo INTEGER, titulo TEXT, corpo TEXT, criadoEm TEXT)')
  db.run('CREATE INDEX IF NOT EXISTS bench_dados_grupo ON bench_dados(grupo)')
  db.run('BEGIN')
  const st = db.prepare(INS)
  let bytes = 0
  for (let i = 0; bytes < alvoMb * 1048576; i++) {
    const corpo = 'lorem ipsum dolor sit amet '.repeat(1 + ((i * 7919) % 120))
    st.run([i % 500, `Item sintético ${i}`, corpo, new Date(Date.UTC(2024, 0, 1) + i * 60000).toISOString()])
    bytes += corpo.length + 40
  }
  st.free()
  db.run('COMMIT')
  dbm.closeDb()
}

if (process.argv.includes('--filho')) {
  const i = process.argv.indexOf('--filho')
  void filho(process.argv[i + 1], Number(process.argv[i + 2]))
} else if (process.argv.includes('--criar')) {
  const i = process.argv.indexOf('--criar')
  void criar(process.argv[i + 1], Number(process.argv[i + 2]))
} else {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
