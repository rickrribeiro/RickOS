// Contratos da camada de acesso ao SQLite (server/database/sql.ts), com o motor sql.js. Só pastas temporárias.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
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

/** Lê o que está no DISCO (arquivo e, no motor nativo, o WAL) por uma conexão própria — não a do processo. */
async function noArquivo(arq: string, consulta: string): Promise<unknown[][]> {
  const d = new DatabaseSync(arq, { readOnly: true })
  try {
    const st = d.prepare(consulta)
    st.setReturnArrays(true)
    return st.all() as unknown as unknown[][]
  } finally {
    d.close()
  }
}
const nativo = dbm.motorDoBanco() === 'nativo'

after(() => {
  dbm.injetarFalhaDeGravacao(null)
  dbm.injetarFalhaNativa(null)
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

  it('falha ao gravar depois do COMMIT: tx rejeita, a persistência para (fail-stop) e nada novo chega ao arquivo (sql.js)', { skip: nativo && 'só no sql.js (gravação do arquivo inteiro)' }, async () => {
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

  for (const [momento, gravou] of [['commit-antes', false], ['commit-depois', true]] as const) {
    it(`falha de E/S no COMMIT (${momento}, nativo): fail-stop com resultado INDETERMINADO; reaberto, o banco é consistente`, { skip: !nativo && 'só no motor nativo' }, async () => {
      const arq = await bancoNovo()
      await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('confirmado')"))
      dbm.injetarFalhaNativa({ momento, errcode: 778 })
      await assert.rejects(sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('incerto')")), /Persistência interrompida: SQLITE_IOERR \(778\).*INDETERMINADO/)
      await assert.rejects(sql.ler((c) => c.all('SELECT 1')), /Persistência interrompida/, 'nenhuma operação depois da falha')
      dbm.recarregarDoArquivo()
      // de fora: o confirmado está lá; o incerto pode estar (commit-depois) ou não (commit-antes) — nunca pela metade
      assert.deepEqual(await noArquivo(arq, 'SELECT v FROM t ORDER BY id'), gravou ? [['confirmado'], ['incerto']] : [['confirmado']])
      assert.deepEqual(await noArquivo(arq, 'PRAGMA integrity_check'), [['ok']])
    })
  }

  it('falha antes do commit (disco cheio REAL dentro da transação, nativo): desfeita, nada gravado, fail-stop', { skip: !nativo && 'só no motor nativo' }, async () => {
    const arq = await bancoNovo()
    await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('confirmado')"))
    const db = await dbm.getDb()
    db.run(`PRAGMA max_page_count = ${Number(db.exec('PRAGMA page_count')[0].values[0][0])}`) // limite = tamanho atual
    await assert.rejects(
      sql.tx((c) => {
        c.run("INSERT INTO t (v) VALUES ('cabe')")
        c.run('INSERT INTO t (v) SELECT hex(randomblob(60000))') // não cabe: SQLITE_FULL real
      }),
      /Persistência interrompida: SQLITE_FULL \(13\).*transação foi desfeita; nada desta operação foi gravado/
    )
    assert.equal(dbm.estadoPersistencia().ok, false)
    dbm.recarregarDoArquivo()
    assert.deepEqual(await noArquivo(arq, 'SELECT v FROM t'), [['confirmado']])
  })

  it('somente leitura REAL (query_only, nativo): escrita recusada com fail-stop; constraint não para o app', { skip: !nativo && 'só no motor nativo' }, async () => {
    await bancoNovo()
    await sql.tx((c) => c.run("INSERT INTO t (id, v) VALUES (1, 'um')"))
    // constraint: erro normal da operação, o app segue
    await assert.rejects(sql.tx((c) => c.run("INSERT INTO t (id, v) VALUES (1, 'dup')")), /constraint/i)
    assert.equal(dbm.estadoPersistencia().ok, true)
    ;(await dbm.getDb()).run('PRAGMA query_only = 1')
    await assert.rejects(sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('x')")), /SQLITE_READONLY/)
    assert.equal(dbm.estadoPersistencia().ok, false)
    dbm.recarregarDoArquivo()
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

describe('camada SQL · tx() nunca atravessa um await', () => {
  const linhas = async (): Promise<number> => Number((await sql.ler((c) => c.one<{ n: number }>('SELECT count(*) AS n FROM t')))?.n)

  it('recusa função async antes do BEGIN: nada é gravado', async () => {
    await bancoNovo()
    await assert.rejects(
      sql.tx((async (c: sql.Conexao) => {
        c.run("INSERT INTO t (v) VALUES ('x')")
      }) as never),
      /função assíncrona/
    )
    assert.equal(await linhas(), 0)
    await sql.tx((c) => c.run("INSERT INTO t (v) VALUES ('depois')")) // a camada segue utilizável
    assert.equal(await linhas(), 1)
  })

  it('recusa retorno Promise/thenable: desfaz o que a parte síncrona escreveu e a continuação não grava', async () => {
    await bancoNovo()
    let continuacao: Promise<unknown> | null = null
    await assert.rejects(
      sql.tx((c) => {
        c.run("INSERT INTO t (v) VALUES ('antes do await')")
        continuacao = Promise.resolve().then(() => c.run("INSERT INTO t (v) VALUES ('depois do await')"))
        return continuacao
      }),
      /função assíncrona/
    )
    await assert.rejects(continuacao!, /depois do fim do tx/)
    assert.equal(await linhas(), 0)
  })

  it('a conexão da transação não funciona depois do COMMIT', async () => {
    await bancoNovo()
    let guardada: sql.Conexao | null = null
    await sql.tx((c) => {
      guardada = c
      c.run("INSERT INTO t (v) VALUES ('a')")
    })
    assert.throws(() => guardada!.run("INSERT INTO t (v) VALUES ('b')"), /depois do fim do tx/)
    assert.throws(() => guardada!.all('SELECT * FROM t'), /depois do fim do tx/)
    assert.equal(await linhas(), 1)
  })

  it('c.run não aceita controle de transação (BEGIN/COMMIT/SAVEPOINT): só tx()', async () => {
    await bancoNovo()
    const c = await sql.conexao()
    for (const cmd of ['BEGIN', 'begin immediate', 'COMMIT', 'END', 'ROLLBACK', 'SAVEPOINT s', 'RELEASE s']) assert.throws(() => c.run(cmd), /use tx\(\)/, cmd)
  })

  it('gravarAgora dentro de tx() entra na transação (erro depois desfaz tudo)', async () => {
    await bancoNovo()
    await assert.rejects(
      sql.tx((c) => {
        sql.gravarAgora(c, "INSERT INTO t (v) VALUES ('a')")
        sql.gravarAgora(c, "INSERT INTO t (v) VALUES ('b')")
        throw new Error('interrompido entre as escritas')
      }),
      /interrompido/
    )
    assert.equal(await linhas(), 0)
  })
})
