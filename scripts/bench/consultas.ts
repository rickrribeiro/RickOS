/**
 * Latência das consultas das telas de uso diário (Fase 7C), sobre banco SINTÉTICO em pasta temporária: nunca recebe
 * caminho de banco. Um processo por volume (estado de módulo limpo); mede pela camada do rickOS (repos), no motor
 * escolhido por RICKOS_MOTOR_BANCO (padrão: nativo).
 *
 *   npx tsx scripts/bench/consultas.ts [--volumes 1000,10000,100000] [--repeticoes 30] [--json <arquivo fora do repo>]
 *
 * Volume = linhas em tasks, todos, transactions e calendar_events (cada uma), espalhadas por ~3 anos. Para cada
 * consulta: mediana e máximo em ms (aquecida: a primeira execução fica de fora e é relatada como "fria") e o plano
 * (`EXPLAIN QUERY PLAN`) da consulta principal, para ver SCAN × SEARCH.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

const arg = (n: string, p: string): string => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? p) : p
}

interface Medida {
  consulta: string
  friaMs: number
  medianaMs: number
  maxMs: number
  linhas: number
  plano: string
}

async function medirVolume(n: number, repeticoes: number): Promise<Medida[]> {
  process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `rickos-bench-consultas-${n}-`))
  process.env.RICKOS_DETECTOR_AUTOCOMMIT = 'desligado'
  const { tx, conexao } = await import('../../server/database/sql')
  const tt = await import('../../server/timetracker/repo')
  const todos = await import('../../server/tarefas/repo')
  const fin = await import('../../server/financas/repo')
  const cal = await import('../../server/calendario/repo')

  const INICIO = Date.UTC(2024, 0, 1)
  const PERIODO = 3 * 365 * 86_400_000
  const iso = (i: number): string => new Date(INICIO + Math.floor((i / n) * PERIODO)).toISOString()
  await tx((c) => {
    c.run(`INSERT INTO tags (name, color, isProductive) VALUES ('Tag sintética', '#000000', 1)`)
    for (let i = 0; i < n; i++) {
      const ini = iso(i)
      const fim = new Date(Date.parse(ini) + 45 * 60_000).toISOString()
      c.run('INSERT INTO tasks (title, tagId, startTime, endTime) VALUES (?, 1, ?, ?)', [`Sessão ${i}`, ini, fim])
      c.run(`INSERT INTO todos (title, status, priority, createdAt, doneAt) VALUES (?, ?, 1, ?, ?)`, [`Tarefa ${i}`, i % 10 === 0 ? 'todo' : 'done', ini, i % 10 === 0 ? null : ini])
      c.run(`INSERT INTO transactions (amount, currency, type, description, date) VALUES (?, 'BRL', 'expense', ?, ?)`, [(i % 500) + 0.5, `Compra ${i}`, ini.slice(0, 10)])
      c.run(`INSERT INTO calendar_events (title, startTime, endTime, source) VALUES (?, ?, ?, 'manual')`, [`Evento ${i}`, ini, fim])
    }
  })

  const dia = new Date(INICIO + PERIODO / 2)
  const d0 = new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate())).toISOString()
  const d1 = new Date(Date.parse(d0) + 86_400_000).toISOString()
  const s0 = new Date(Date.parse(d0) - 6 * 86_400_000).toISOString()
  const mes = d0.slice(0, 7)
  const db = await conexao()
  const plano = (sql: string, p: (string | number)[]): string =>
    db
      .all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, p)
      .map((r) => r.detail)
      .join(' | ')

  const casos: { consulta: string; rodar: () => Promise<unknown[]>; plano: string }[] = [
    { consulta: 'timeline do dia (tasks:getForRange)', rodar: () => tt.getTasksForRange(d0, d1), plano: plano('SELECT * FROM tasks t WHERE t.startTime >= ? AND t.startTime < ? ORDER BY t.startTime', [d0, d1]) },
    { consulta: 'estatística da semana (stats:daily)', rodar: () => tt.getDailyStats(s0, d1), plano: '-' },
    { consulta: 'eventos do dia (calendar:range)', rodar: () => cal.getEventsForRange(d0, d1), plano: plano('SELECT * FROM calendar_events WHERE startTime < ? AND COALESCE(endTime, startTime) > ? ORDER BY startTime', [d1, d0]) },
    { consulta: 'próximos eventos (calendar:upcoming)', rodar: () => cal.getUpcomingEvents(d0, 10), plano: plano('SELECT * FROM calendar_events WHERE startTime >= ? ORDER BY startTime LIMIT 10', [d0]) },
    { consulta: 'página TODO (todos:list)', rodar: async () => (await todos.listTodos({ today: d0.slice(0, 10) })).open, plano: '-' },
    { consulta: 'transações do mês (transactions)', rodar: () => fin.getTransactions(mes), plano: plano("SELECT * FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date DESC, id DESC", [mes]) }
  ]

  const out: Medida[] = []
  for (const c of casos) {
    let t = performance.now()
    const r = await c.rodar()
    const fria = performance.now() - t
    const amostras: number[] = []
    for (let i = 0; i < repeticoes; i++) {
      t = performance.now()
      await c.rodar()
      amostras.push(performance.now() - t)
    }
    amostras.sort((a, b) => a - b)
    const r2 = (x: number): number => Math.round(x * 100) / 100
    out.push({ consulta: c.consulta, friaMs: r2(fria), medianaMs: r2(amostras[Math.floor(amostras.length / 2)]), maxMs: r2(amostras[amostras.length - 1]), linhas: r.length, plano: c.plano })
  }
  fs.rmSync(process.env.RICKOS_DATA_DIR, { recursive: true, force: true })
  return out
}

if (process.argv.includes('--um-volume')) {
  const n = Number(arg('--um-volume', '1000'))
  void medirVolume(n, Number(arg('--repeticoes', '30'))).then((m) => process.stdout.write(JSON.stringify(m)))
} else {
  const volumes = arg('--volumes', '1000,10000,100000').split(',').map(Number)
  const resultado: Record<string, Medida[]> = {}
  for (const n of volumes) {
    const saida = execFileSync(process.execPath, ['--import', 'tsx', __filename, '--um-volume', String(n), '--repeticoes', arg('--repeticoes', '30')], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    resultado[n] = JSON.parse(saida) as Medida[]
    console.log(`\n== ${n} linhas por tabela (${process.env.RICKOS_MOTOR_BANCO ?? 'nativo'})`)
    for (const m of resultado[n]) console.log(`${m.consulta.padEnd(40)} fria ${String(m.friaMs).padStart(8)} ms  mediana ${String(m.medianaMs).padStart(8)} ms  máx ${String(m.maxMs).padStart(8)} ms  (${m.linhas} linhas)  ${m.plano}`)
  }
  const json = arg('--json', '')
  if (json) fs.writeFileSync(json, JSON.stringify({ data: new Date().toISOString(), nucleos: os.cpus().length, carga: os.loadavg(), resultado }, null, 1))
}
