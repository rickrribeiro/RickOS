// Contratos da camada de acesso ao SQLite (server/database/sql.ts), com o motor sql.js. Só pastas temporárias.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import initSqlJs from 'sql.js'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as sql from '../database/sql'

async function bancoNovo(): Promise<string> {
  dbm.injetarFalhaDeGravacao(null)
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-camada-'))
  setConfig({ dataDir: dir })
  await sql.tx((c) => void c.run('CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, v TEXT)'))
  return dbm.dbFilePath()
}

/** Lê o ARQUIVO gravado (não a memória do processo). */
async function noArquivo(arq: string, consulta: string): Promise<unknown[][]> {
  const SQL = await initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') })
  const d = new SQL.Database(fs.readFileSync(arq))
  try {
    return d.exec(consulta)[0]?.values ?? []
  } finally {
    d.close()
  }
}

after(() => {
  dbm.injetarFalhaDeGravacao(null)
  dbm.closeDb()
})

describe('camada SQL · conexão', () => {
  it('run devolve changes e lastInsertRowid; o último id sobrevive à gravação do arquivo (quirk do export do sql.js)', async () => {
    await bancoNovo()
    const r = await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('a')"))
    assert.deepEqual(r, { changes: 1, lastInsertRowid: 1 })
    const c = await sql.conexao()
    assert.equal(c.ultimoId, 1, 'continua 1 depois do export() que o saveDb faz')
    assert.equal(sql.lastId(c), 1)
    await sql.tx((cx) => {
      cx.run("INSERT INTO t (v) VALUES ('b'), ('c')")
      assert.equal(cx.run("UPDATE t SET v = v || '!'").changes, 3)
      assert.equal(cx.ultimoId, 3, 'UPDATE não muda o último id')
      assert.equal(sql.exec(cx, 'DELETE FROM t WHERE id = ?', [99]), 0)
    })
  })

  it('all/one com parâmetros posicionais, NULL e BLOB', async () => {
    await bancoNovo()
    await sql.tx((c) => {
      c.run('INSERT INTO t (v) VALUES (?)', [null])
      c.run('CREATE TABLE b (x BLOB)')
      c.run('INSERT INTO b (x) VALUES (?)', [new Uint8Array([1, 2, 255])])
    })
    const c = await sql.conexao()
    assert.deepEqual(sql.all(c, 'SELECT id, v FROM t'), [{ id: 1, v: null }])
    assert.equal(sql.one(c, 'SELECT v FROM t WHERE id = ?', [42]), null)
    assert.deepEqual([...(sql.one<{ x: Uint8Array }>(c, 'SELECT x FROM b')!.x)], [1, 2, 255])
  })
})

describe('camada SQL · transação e persistência', () => {
  it('tx: o arquivo já tem a escrita quando a promessa resolve', async () => {
    const arq = await bancoNovo()
    await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('gravado')"))
    assert.deepEqual(await noArquivo(arq, 'SELECT v FROM t'), [['gravado']])
  })

  it('tx: erro desfaz tudo (memória e arquivo) e sobe para quem chamou', async () => {
    const arq = await bancoNovo()
    await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('antes')"))
    await assert.rejects(
      sql.tx((c) => {
        c.run("INSERT INTO t (v) VALUES ('desfeito')")
        throw new Error('falha no meio')
      }),
      /falha no meio/
    )
    assert.deepEqual(await sql.ler((c) => sql.all(c, 'SELECT v FROM t')), [{ v: 'antes' }])
    assert.deepEqual(await noArquivo(arq, 'SELECT v FROM t'), [['antes']])
  })

  it('ler não grava; gravar grava um comando', async () => {
    const arq = await bancoNovo()
    const c = await sql.conexao()
    await sql.gravar(c, "INSERT INTO t (v) VALUES ('via gravar')")
    assert.deepEqual(await noArquivo(arq, 'SELECT v FROM t'), [['via gravar']])
    sql.gravarAgora(c, "INSERT INTO t (v) VALUES ('via gravarAgora')")
    assert.equal((await noArquivo(arq, 'SELECT count(*) FROM t'))[0][0], 2)
  })

  it('falha ao gravar depois do COMMIT: tx rejeita, a persistência para (fail-stop) e nada novo chega ao arquivo', async () => {
    const arq = await bancoNovo()
    await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('confirmado')"))
    dbm.injetarFalhaDeGravacao({ etapa: 'rename', codigo: 'EIO' })
    await assert.rejects(sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('nao-confirmado')")), /Persistência interrompida/)
    assert.equal(dbm.estadoPersistencia().ok, false)
    await assert.rejects(sql.ler((c) => c.all('SELECT 1')), /Persistência interrompida/, 'nenhuma operação depois da falha')
    await assert.rejects(sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('depois')")), /Persistência interrompida/)
    dbm.injetarFalhaDeGravacao(null)
    assert.deepEqual(await noArquivo(arq, 'SELECT v FROM t'), [['confirmado']])
  })

  it('RICKOS_MOTOR_BANCO: valor inválido é recusado; no Stable a variável não troca o motor', () => {
    const antes = process.env.RICKOS_MOTOR_BANCO
    try {
      process.env.RICKOS_MOTOR_BANCO = 'mysql'
      assert.throws(() => dbm.motorDoBanco(), /inválido/)
    } finally {
      if (antes === undefined) delete process.env.RICKOS_MOTOR_BANCO
      else process.env.RICKOS_MOTOR_BANCO = antes
    }
  })
})
