// Concorrência no motor nativo com PROCESSOS REAIS (só pastas temporárias):
//  - leitor externo durante escritas contínuas: vê sempre um estado confirmado e íntegro;
//  - escritor externo segurando a trava de escrita do SQLite: o rickOS recebe SQLITE_BUSY depois do busy_timeout
//    como erro NORMAL da operação (sem fail-stop) e volta a gravar quando a trava é solta;
//  - leitor externo com transação longa bloqueia o checkpoint: nada se perde, o WAL cresce e o encerramento avisa.
// A trava de escritor único do rickOS (outro rickOS no mesmo banco) é coberta em trava/encerramento; aqui os outros
// processos são ferramentas externas (sqlite3, backup), que o SQLite coordena por conta própria.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as nativo from '../database/nativo'
import * as sql from '../database/sql'

const ativo = process.env.RICKOS_MOTOR_BANCO === 'nativo'
const filhos: ChildProcess[] = []
after(() => {
  for (const f of filhos) if (f.exitCode === null && f.signalCode === null) f.kill('SIGKILL')
  dbm.closeDb()
})

async function bancoNovo(): Promise<string> {
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  setConfig({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-concorrencia-')) })
  await sql.tx((c) => void c.run('CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, v TEXT)'))
  return dbm.dbFilePath()
}

/** Processo externo (não é o rickOS): só node:sqlite. Escreve linhas no stdout; recebe comandos pelo stdin. */
function externo(codigo: string, arq: string): { filho: ChildProcess; linha: (re: RegExp) => Promise<string>; enviar: (s: string) => void; fim: Promise<number | null> } {
  const filho = spawn(process.execPath, ['-e', codigo, arq], { stdio: ['pipe', 'pipe', 'pipe'] })
  filhos.push(filho)
  let out = ''
  const espera: { re: RegExp; res: (s: string) => void }[] = []
  const conferir = (): void => {
    for (const e of [...espera]) {
      const m = out.match(e.re)
      if (m) {
        espera.splice(espera.indexOf(e), 1)
        e.res(m[0])
      }
    }
  }
  filho.stdout!.on('data', (b: Buffer) => {
    out += b.toString()
    conferir()
  })
  filho.stderr!.on('data', (b: Buffer) => (out += b.toString()))
  return {
    filho,
    linha: (re) =>
      new Promise((res, rej) => {
        espera.push({ re, res })
        conferir()
        setTimeout(() => rej(new Error(`sem ${re} em: ${out}`)), 20_000).unref()
      }),
    enviar: (s) => filho.stdin!.write(`${s}\n`),
    fim: new Promise((r) => filho.on('exit', (c) => r(c)))
  }
}

const LEITOR = `
const { DatabaseSync } = require('node:sqlite')
const d = new DatabaseSync(process.argv[1], { readOnly: true, timeout: 5000 })
let ultimo = -1, leituras = 0, erro = null
const fim = Date.now() + 1500
while (Date.now() < fim) {
  const n = d.prepare('SELECT count(*) AS n, coalesce(max(id), 0) AS m FROM t').get()
  if (n.n !== n.m) erro = 'buraco: ' + JSON.stringify(n)
  if (n.n < ultimo) erro = 'voltou: ' + n.n + ' < ' + ultimo
  ultimo = n.n; leituras++
}
const ic = d.prepare('PRAGMA integrity_check').get().integrity_check
console.log('FIM ' + JSON.stringify({ leituras, ultimo, erro, ic }))
`

const ESCRITOR = `
const { DatabaseSync } = require('node:sqlite')
const d = new DatabaseSync(process.argv[1])
d.exec('BEGIN IMMEDIATE')
console.log('SEGURANDO')
process.stdin.on('data', () => { d.exec('ROLLBACK'); d.close(); console.log('SOLTOU'); process.exit(0) })
`

const LEITOR_LONGO = `
const { DatabaseSync } = require('node:sqlite')
const d = new DatabaseSync(process.argv[1], { readOnly: true })
d.exec('BEGIN')
const n = d.prepare('SELECT count(*) AS n FROM t').get().n
console.log('LENDO ' + n)
process.stdin.on('data', () => { d.exec('COMMIT'); d.close(); console.log('SOLTOU'); process.exit(0) })
`

describe('concorrência no motor nativo (processos reais)', { skip: !ativo && 'só no motor nativo', timeout: 60_000 }, () => {
  it('leitor externo durante escritas contínuas: nunca vê estado parcial nem retrocesso; integridade ok', async () => {
    const arq = await bancoNovo()
    const leitor = externo(LEITOR, arq)
    let escritas = 0
    const ate = Date.now() + 1200
    while (Date.now() < ate) {
      await sql.tx((c) => {
        c.run("INSERT INTO t (v) VALUES ('a')")
        c.run("INSERT INTO t (v) VALUES ('b')") // duas por transação: um leitor que visse metade acharia ímpar/buraco
      })
      escritas += 2
      await new Promise((r) => setImmediate(r))
    }
    const r = JSON.parse((await leitor.linha(/FIM .*/)).slice(4)) as { leituras: number; ultimo: number; erro: string | null; ic: string }
    assert.equal(r.erro, null)
    assert.equal(r.ic, 'ok')
    assert.ok(r.leituras > 10 && r.ultimo % 2 === 0, JSON.stringify(r))
    assert.ok(escritas > 10)
    assert.equal(dbm.estadoPersistencia().ok, true)
  })

  it('escritor externo segura a trava: SQLITE_BUSY após o busy_timeout é erro normal (sem fail-stop); soltou, grava', async () => {
    const arq = await bancoNovo()
    const outro = externo(ESCRITOR, arq)
    await outro.linha(/SEGURANDO/)
    const t0 = Date.now()
    await assert.rejects(sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('esperou')")), (e: Error) => /database is locked|SQLITE_BUSY/i.test(e.message) && !/Persistência interrompida/.test(e.message))
    assert.ok(Date.now() - t0 >= nativo.BUSY_TIMEOUT_MS - 200, 'esperou o busy_timeout antes de desistir')
    assert.equal(dbm.estadoPersistencia().ok, true, 'BUSY não interrompe a persistência')
    outro.enviar('soltar')
    await outro.linha(/SOLTOU/)
    await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('depois')"))
    assert.deepEqual(await sql.ler((c) => sql.all(c, 'SELECT v FROM t')), [{ v: 'depois' }])
  })

  it('leitor com transação longa bloqueia o checkpoint: escritas seguem, WAL cresce, encerramento avisa e nada se perde', async () => {
    const arq = await bancoNovo()
    const leitor = externo(LEITOR_LONGO, arq)
    await leitor.linha(/LENDO 0/)
    for (let i = 0; i < 300; i++) await sql.tx((c) => c.run('INSERT INTO t (v) VALUES (?)', ['x'.repeat(2000)]))
    assert.ok(fs.statSync(`${arq}-wal`).size > 300 * 2000, 'WAL acumulou (checkpoint não pôde recomeçar o arquivo)')
    const avisos: string[] = []
    const warn = console.warn
    console.warn = (m: string) => void avisos.push(String(m))
    try {
      dbm.closeDb()
    } finally {
      console.warn = warn
    }
    assert.match(avisos.join('\n'), /checkpoint no encerramento: .*os dados confirmados continuam no WAL/)
    leitor.enviar('soltar')
    await leitor.linha(/SOLTOU/)
    await dbm.getDb()
    assert.equal((await sql.ler((c) => sql.one<{ n: number }>(c, 'SELECT count(*) AS n FROM t')))?.n, 300)
    dbm.closeDb() // agora sem leitor: checkpoint completo, WAL zerado
    assert.ok(!fs.existsSync(`${arq}-wal`) || fs.statSync(`${arq}-wal`).size === 0)
    const d = new (await import('node:sqlite')).DatabaseSync(arq, { readOnly: true })
    assert.equal((d.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n, 300)
    d.close()
  })
})
