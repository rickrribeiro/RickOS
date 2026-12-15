// Detector de escritas em autocommit (server/database/autocommit.ts). Nos dois motores; só pasta temporária.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, before, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as sql from '../database/sql'
import * as ac from '../database/autocommit'

before(async () => {
  dbm.closeDb()
  setConfig({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-autocommit-')) })
  await sql.tx((c) => void c.run('CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, v TEXT)'))
})
afterEach(() => ac.definirModoDoDetector(null))
after(() => dbm.closeDb())

const limpar = (): Promise<unknown> => sql.tx((c) => c.run('DELETE FROM t'))
const linhas = async (): Promise<string[]> => (await sql.ler((c) => c.all<{ v: string }>('SELECT v FROM t ORDER BY id'))).map((r) => r.v)
const pausa = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

describe('detector de autocommit · regra', () => {
  it('modo: Stable sempre desligado; teste = erro; Development = aviso; variável só fora do Stable', () => {
    assert.equal(ac.modoPara('stable', 'erro'), 'desligado')
    assert.equal(ac.modoPara('test', undefined), 'erro')
    assert.equal(ac.modoPara('development', undefined), 'aviso')
    assert.equal(ac.modoPara('development', 'desligado'), 'desligado')
    assert.equal(ac.modoPara('development', 'qualquer'), 'aviso')
    assert.equal(ac.modoDoDetector(), 'erro', 'este processo é o test runner')
  })

  it('duas escritas no mesmo trecho síncrono: lança ANTES de executar a segunda', async () => {
    await limpar()
    const c = await sql.conexao()
    c.run("INSERT INTO t (v) VALUES ('primeira')")
    assert.throws(() => c.run("INSERT INTO t (v) VALUES ('segunda')"), (e: Error) => e instanceof ac.ErroDeAutocommit && /primeira/.test(e.message) && /segunda/.test(e.message))
    assert.deepEqual(await linhas(), ['primeira'], 'a segunda escrita não rodou')
  })

  it('fora de unidade, escritas separadas por await são trechos diferentes (não contam juntas)', async () => {
    await limpar()
    const c = await sql.conexao()
    c.run("INSERT INTO t (v) VALUES ('a')")
    await pausa()
    c.run("INSERT INTO t (v) VALUES ('b')")
    assert.deepEqual(await linhas(), ['a', 'b'])
  })

  it('dentro de uma unidade (requisição/tarefa) conta através de awaits', async () => {
    await limpar()
    const c = await sql.conexao()
    await assert.rejects(
      ac.emUnidade('rpc teste:canal', async () => {
        c.run("INSERT INTO t (v) VALUES ('a')")
        await pausa()
        c.run("INSERT INTO t (v) VALUES ('b')")
      }),
      /unidade \(rpc teste:canal\)/
    )
    assert.deepEqual(await linhas(), ['a'])
  })

  it('unidades concorrentes não se misturam (nada de contador global)', async () => {
    await limpar()
    const c = await sql.conexao()
    const tarefa = (v: string) =>
      ac.emUnidade(`rpc ${v}`, async () => {
        await pausa()
        c.run('INSERT INTO t (v) VALUES (?)', [v])
        await pausa()
      })
    await Promise.all([tarefa('x'), tarefa('y'), tarefa('z')])
    assert.deepEqual((await linhas()).sort(), ['x', 'y', 'z'])
  })

  it('escritas dentro de tx() nunca contam; uma escrita solta ao lado é a primeira da unidade', async () => {
    await limpar()
    await ac.emUnidade('rpc teste:tx', async () => {
      await sql.tx((c) => {
        c.run("INSERT INTO t (v) VALUES ('a')")
        c.run("INSERT INTO t (v) VALUES ('b')")
      })
      ;(await sql.conexao()).run("INSERT INTO t (v) VALUES ('c')")
      await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('d')"))
    })
    assert.deepEqual(await linhas(), ['a', 'b', 'c', 'd'])
  })

  it('leituras e PRAGMA não contam', async () => {
    await limpar()
    const c = await sql.conexao()
    c.run("INSERT INTO t (v) VALUES ('a')")
    c.run('SELECT 1')
    c.run('PRAGMA user_version')
    assert.deepEqual(await linhas(), ['a'])
  })
})

describe('detector de autocommit · exceções explícitas', () => {
  it('escritasIndependentes libera as escritas dentro dela e exige o motivo', async () => {
    await limpar()
    const c = await sql.conexao()
    c.run("INSERT INTO t (v) VALUES ('principal')")
    ac.escritasIndependentes('teste: manutenção idempotente', () => {
      c.run("INSERT INTO t (v) VALUES ('m1')")
      c.run("INSERT INTO t (v) VALUES ('m2')")
    })
    assert.throws(() => c.run("INSERT INTO t (v) VALUES ('fora da exceção')"), ac.ErroDeAutocommit, 'a exceção vale só dentro dela')
    assert.throws(() => ac.escritasIndependentes('  ', () => undefined), /exige o motivo/)
    assert.deepEqual(await linhas(), ['principal', 'm1', 'm2'])
  })

  it('createNotification: a poda depois da inserção é a exceção documentada', async () => {
    const q = await import('../database/queries')
    // uma antiga (id 1) e outra bem à frente: a nova passa do limite e a poda apaga a antiga
    await sql.tx((c) => {
      c.run("INSERT INTO notifications (id, createdAt, title, body, source) VALUES (1, '2026-01-01T00:00:00.000Z', 'antiga', '', 'sistema')")
      c.run("INSERT INTO notifications (id, createdAt, title, body, source) VALUES (100000, '2026-01-01T00:00:00.000Z', 'recente', '', 'sistema')")
    })
    await ac.emUnidade('rpc notifications:create', () => q.createNotification({ title: 'nova' }))
    const restantes = await sql.ler((c) => c.one<{ n: number }>('SELECT count(*) AS n FROM notifications WHERE id = 1'))
    assert.equal(Number(restantes?.n), 0, 'a poda rodou')
  })

  it('addStaySearchHistory: a poda depois da inserção é a exceção documentada', async () => {
    const q = await import('../database/queries')
    await ac.emUnidade('rpc travel:search', async () => {
      for (let i = 0; i < 22; i++) await ac.emUnidade(`rpc travel:search ${i}`, () => q.addStaySearchHistory(`{"i":${i}}`))
    })
    const n = await sql.ler((c) => c.one<{ n: number }>('SELECT count(*) AS n FROM travel_stay_search_history'))
    assert.equal(Number(n?.n), 20)
  })
})

describe('detector de autocommit · modo aviso (Development)', () => {
  it('avisa uma vez por par de comandos e deixa as escritas rodarem', async () => {
    await limpar()
    ac.definirModoDoDetector('aviso')
    const avisos: string[] = []
    const original = console.warn
    console.warn = (m: string) => void avisos.push(m)
    try {
      for (let i = 0; i < 2; i++) {
        const c = await sql.conexao()
        c.run("INSERT INTO t (v) VALUES ('a')")
        c.run("INSERT INTO t (v) VALUES ('b')")
        await pausa()
      }
    } finally {
      console.warn = original
    }
    assert.equal(avisos.length, 1)
    assert.deepEqual(await linhas(), ['a', 'b', 'a', 'b'])
  })

  it('desligado: não conta nada', async () => {
    await limpar()
    ac.definirModoDoDetector('desligado')
    const c = await sql.conexao()
    c.run("INSERT INTO t (v) VALUES ('a')")
    c.run("INSERT INTO t (v) VALUES ('b')")
    assert.deepEqual(await linhas(), ['a', 'b'])
  })
})
