/**
 * Benchmark da persistência atual (sql.js em memória + gravação atômica do arquivo inteiro). SÓ dados sintéticos:
 * cria bancos numa pasta temporária nova, com o schema real do rickOS + uma tabela de enchimento, nos tamanhos
 * pedidos, e mede cada operação várias vezes (mediana, p90, p99, máx).
 *
 *   npx tsx scripts/bench/persistencia.ts [--tamanhos 2,20,100] [--repeticoes 15] [--json saida.json]
 *
 * Nunca recebe caminho de banco: não há como apontá-lo para dados reais.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'

const arg = (n: string, padrao: string): string => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? padrao) : padrao
}
const TAMANHOS_MB = arg('--tamanhos', '2,20,100').split(',').map(Number)
const REPETICOES = Number(arg('--repeticoes', '15'))
const SAIDA_JSON = arg('--json', '')

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-bench-'))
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
  return { n: s.length, mediana: q(0.5), p90: q(0.9), p99: q(0.99), max: s[s.length - 1] }
}
const ms = (f: () => void): number => {
  const t = performance.now()
  f()
  return performance.now() - t
}
const mb = (b: number): number => Math.round((b / 1048576) * 10) / 10

/** RSS e memória externa de um processo novo que só carrega o banco no sql.js e o exporta uma vez (pico). */
function memoriaEmProcessoLimpo(arq: string): { rssBaseMb: number; rssAbertoMb: number; rssPicoExportMb: number } {
  const codigo = `
    const fs = require('fs'); const path = require('path')
    const initSqlJs = require('sql.js')
    const mb = (b) => Math.round(b / 1048576 * 10) / 10
    initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') }).then((SQL) => {
      const base = process.memoryUsage().rss
      const d = new SQL.Database(fs.readFileSync(process.argv[1]))
      const aberto = process.memoryUsage().rss
      const bytes = d.export()
      const pico = process.memoryUsage().rss
      process.stdout.write(JSON.stringify({ rssBaseMb: mb(base), rssAbertoMb: mb(aberto), rssPicoExportMb: mb(pico), _n: bytes.length }))
    })`
  const out = execFileSync(process.execPath, ['-e', codigo, arq], { encoding: 'utf8', cwd: process.cwd() })
  const j = JSON.parse(out) as { rssBaseMb: number; rssAbertoMb: number; rssPicoExportMb: number }
  return { rssBaseMb: j.rssBaseMb, rssAbertoMb: j.rssAbertoMb, rssPicoExportMb: j.rssPicoExportMb }
}

async function main(): Promise<void> {
  const dbm = await import('../../server/database/db')
  const { setConfig } = await import('../../server/config')
  const initSqlJs = (await import('sql.js')).default
  const SQL = await initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') })
  const resultados: Record<string, unknown>[] = []

  for (const alvoMb of TAMANHOS_MB) {
    const dir = path.join(base, `banco-${alvoMb}mb`)
    fs.mkdirSync(dir, { recursive: true })
    setConfig({ dataDir: dir })
    dbm.closeDb()
    dbm.recarregarDoArquivo()
    const db = await dbm.getDbSqlJs()
    // enchimento sintético: textos de tamanhos variados (notas curtas a documentos), com índice
    db.run('CREATE TABLE IF NOT EXISTS bench_dados (id INTEGER PRIMARY KEY, grupo INTEGER, titulo TEXT, corpo TEXT, criadoEm TEXT)')
    db.run('CREATE INDEX IF NOT EXISTS bench_dados_grupo ON bench_dados(grupo)')
    let i = 0
    db.run('BEGIN')
    const st = db.prepare('INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (?, ?, ?, ?)')
    let bytes = 0
    while (bytes < alvoMb * 1048576) {
      const corpo = 'lorem ipsum dolor sit amet '.repeat(1 + ((i * 7919) % 120))
      st.run([i % 500, `Item sintético ${i}`, corpo, new Date(Date.UTC(2024, 0, 1) + i * 60000).toISOString()])
      bytes += corpo.length + 40
      i++
    }
    st.free()
    db.run('COMMIT')
    dbm.saveDb()
    const arq = dbm.dbFilePath()
    const tamanho = fs.statSync(arq).size
    dbm.closeDb()

    const r: Record<string, unknown> = { alvoMb, tamanhoMb: mb(tamanho), linhas: i }
    // abertura (inclui cabeçalho, quick_check, schema e a gravação inicial) e memória
    const abre: number[] = []
    const qc: number[] = []
    for (let k = 0; k < Math.min(REPETICOES, 7); k++) {
      dbm.recarregarDoArquivo()
      const t = performance.now()
      await dbm.getDb()
      abre.push(performance.now() - t)
      dbm.closeDb()
      const d = new SQL.Database(fs.readFileSync(arq))
      qc.push(ms(() => d.exec('PRAGMA quick_check')))
      d.close()
    }
    r.abrirMs = estat(abre)
    r.quickCheckMs = estat(qc)
    // memória num processo limpo (o heap do WASM não encolhe; medir aqui acumularia os tamanhos anteriores)
    r.memoriaMb = memoriaEmProcessoLimpo(arq)
    dbm.recarregarDoArquivo()
    const d = await dbm.getDbSqlJs()
    {
      const ic = new SQL.Database(fs.readFileSync(arq))
      r.integrityCheckMs = estat([ms(() => ic.exec('PRAGMA integrity_check'))])
      ic.close()
    }

    // leitura
    r.leituraMs = estat(Array.from({ length: REPETICOES }, (_, k) => ms(() => d.exec(`SELECT id, titulo FROM bench_dados WHERE grupo = ${k % 500} ORDER BY id DESC LIMIT 50`))))
    // exportação pura (sem gravar)
    r.exportMs = estat(Array.from({ length: REPETICOES }, () => ms(() => void d.export())))
    // escrita unitária = INSERT + saveDb protegido (export + temporário + fsync + rename + fsync da pasta)
    r.escritaUnitariaMs = estat(
      Array.from({ length: REPETICOES }, (_, k) =>
        ms(() => {
          d.run('INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (?, ?, ?, ?)', [k, 'unitária', 'x', 'agora'])
          dbm.saveDb()
        })
      )
    )
    // transação representativa: 100 inserções + 1 save
    r.transacao100Ms = estat(
      Array.from({ length: Math.max(5, Math.floor(REPETICOES / 2)) }, (_, k) =>
        ms(() => {
          d.run('BEGIN')
          for (let j = 0; j < 100; j++) d.run('INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (?, ?, ?, ?)', [k, 'lote', 'y'.repeat(200), 'agora'])
          d.run('COMMIT')
          dbm.saveDb()
        })
      )
    )
    // custo isolado do fsync (arquivo do mesmo tamanho)
    {
      const dados = d.export()
      const tmp = path.join(dir, 'fsync-teste.bin')
      const fs1: number[] = []
      const esc: number[] = []
      for (let k = 0; k < REPETICOES; k++) {
        const fd = fs.openSync(tmp, 'w', 0o600)
        esc.push(ms(() => fs.writeSync(fd, dados)))
        fs1.push(ms(() => fs.fsyncSync(fd)))
        fs.closeSync(fd)
      }
      fs.rmSync(tmp)
      r.escreverArquivoMs = estat(esc)
      r.fsyncMs = estat(fs1)
    }
    // amplificação de escrita: bytes gravados por byte lógico alterado (uma linha de ~100 bytes)
    r.amplificacaoEscrita = Math.round(tamanho / 100)
    // snapshot diário (cópia do arquivo)
    r.snapshotMs = estat(Array.from({ length: Math.min(REPETICOES, 7) }, (_, k) => ms(() => fs.copyFileSync(arq, path.join(dir, `snap-${k}.sqlite`)))))
    // bloqueio do event loop / concorrência no servidor: quanto uma tarefa enfileirada (ex.: outra requisição)
    // espera enquanto escritas acontecem — o save é síncrono e ocupa o único thread do servidor
    {
      const latencias: number[] = []
      const fim = performance.now() + 1500
      const leitor = setInterval(() => {
        const t = performance.now()
        setImmediate(() => latencias.push(performance.now() - t))
      }, 2)
      while (performance.now() < fim) {
        d.run('INSERT INTO bench_dados (grupo, titulo, corpo, criadoEm) VALUES (1, ?, ?, ?)', ['concorrente', 'z', 'agora'])
        dbm.saveDb()
        await new Promise((res) => setImmediate(res))
      }
      clearInterval(leitor)
      r.leituraDuranteEscritasMs = estat(latencias.length ? latencias : [0])
    }
    dbm.closeDb()
    resultados.push(r)
    console.log(JSON.stringify(r))
  }

  const meta = { node: process.version, plataforma: `${process.platform}-${process.arch}`, cpus: os.cpus().length, repeticoes: REPETICOES, data: new Date().toISOString() }
  if (SAIDA_JSON) fs.writeFileSync(SAIDA_JSON, JSON.stringify({ meta, resultados }, null, 2))
  fs.rmSync(base, { recursive: true, force: true })
}

main().catch((e) => {
  console.error(e)
  fs.rmSync(base, { recursive: true, force: true })
  process.exit(1)
})
