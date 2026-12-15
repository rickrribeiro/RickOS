// Driver nativo (server/database/nativo.ts): semântica igual à do sql.js (bindings, inteiros grandes, BLOB, NULL,
// aspas duplas, ulower), API estilo sql.js das migrações, classificação de erros com falhas REAIS do SQLite
// (disco cheio por max_page_count, somente leitura por query_only, constraint), cópia consistente e detecção de
// sistema de arquivos remoto. Bancos em pasta temporária; nada de dado real.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import initSqlJs from 'sql.js'
import * as nativo from '../database/nativo'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-nativo-')))
after(() => fs.rmSync(base, { recursive: true, force: true }))
let n = 0
const novo = (): { d: nativo.DatabaseSync; arq: string } => {
  const arq = path.join(base, `t${++n}.db`)
  const d = nativo.abrir(arq, { fk: false })
  nativo.configurarDurabilidade(d)
  d.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, a, i INTEGER, r REAL, s TEXT, b BLOB)')
  return { d, arq }
}
const sqljs = initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') })

describe('node:sqlite com a semântica do sql.js', () => {
  it('bindings: inteiro de 32 bits → INTEGER, maior → REAL, booleano → 1/0, texto e NULL (igual ao sql.js)', async () => {
    const valores: unknown[] = [7, -2147483648, 2147483647, 3000000000, -3000000000, 1.5, 0, true, false, null, 'x']
    const { d } = novo()
    const st = d.prepare('INSERT INTO t (a, s) VALUES (?, ?)')
    for (const v of valores) nativo.executarComando(st, [v, v])
    const nat = nativo.todas<{ ta: string; a: unknown; s: unknown }>(d.prepare('SELECT typeof(a) ta, a, s FROM t ORDER BY id'))
    const S = await sqljs
    const ref = new S.Database()
    ref.run('CREATE TABLE t (id INTEGER PRIMARY KEY, a, s TEXT)')
    for (const v of valores) ref.run('INSERT INTO t (a, s) VALUES (?, ?)', [v, v] as never)
    const esperado = ref.exec('SELECT typeof(a) ta, a, s FROM t ORDER BY id')[0].values.map(([ta, a, s]) => ({ ta, a, s }))
    assert.deepEqual(nat, esperado)
    // undefined: o sql.js lança; o nativo grava NULL (a camada nunca o passou de propósito)
    nativo.executarComando(st, [undefined, undefined])
    assert.deepEqual(nativo.uma(d.prepare('SELECT a, s FROM t ORDER BY id DESC LIMIT 1')), { a: null, s: null })
    d.close()
  })

  it('inteiro acima de 2^53 é lido como Number (como o sql.js), sem derrubar a consulta', () => {
    const { d } = novo()
    d.prepare('INSERT INTO t (i) VALUES (?)').run(9007199254740993n)
    assert.equal(nativo.uma<{ i: number }>(d.prepare('SELECT i FROM t'))!.i, 9007199254740992)
    assert.equal(nativo.todas<{ i: number }>(d.prepare('SELECT i FROM t'))[0].i, 9007199254740992)
    assert.deepEqual(nativo.bancoSql(d).exec('SELECT i FROM t')[0].values, [[9007199254740992]])
    d.close()
  })

  it('BLOB, NULL, linhas como objetos comuns, aspas duplas como literal e ulower com acentos', () => {
    const { d } = novo()
    nativo.executarComando(d.prepare('INSERT INTO t (b, s) VALUES (?, ?)'), [new Uint8Array([0, 255, 7]), null])
    const r = nativo.uma<{ b: Uint8Array; s: null }>(d.prepare('SELECT b, s FROM t'))!
    assert.deepEqual([...r.b], [0, 255, 7])
    assert.equal(r.s, null)
    assert.equal(Object.getPrototypeOf(r), Object.prototype)
    assert.deepEqual(nativo.uma(d.prepare('SELECT "abc" AS x, ulower(\'AÇÃO\') AS u, ulower(NULL) AS z')), { x: 'abc', u: 'ação', z: null })
    d.close()
  })

  it('changes e lastInsertRowid', () => {
    const { d } = novo()
    const r1 = nativo.executarComando(d.prepare('INSERT INTO t (s) VALUES (?)'), ['a'])
    const r2 = nativo.executarComando(d.prepare('INSERT INTO t (s) VALUES (?)'), ['b'])
    assert.deepEqual([r1.lastInsertRowid, r2.lastInsertRowid], [1, 2])
    assert.equal(nativo.executarComando(d.prepare('UPDATE t SET s = ?'), ['z']).changes, 2)
    d.close()
  })

  it('BancoSql (migrações): run com várias instruções, exec com resultado, prepare/bind/step/getAsObject', () => {
    const { d } = novo()
    const b = nativo.bancoSql(d)
    b.run("INSERT INTO t (s) VALUES ('a'); INSERT INTO t (s) VALUES ('b');")
    b.run('INSERT INTO t (s, i) VALUES (?, ?)', ['c', 3])
    assert.deepEqual(b.exec('SELECT s FROM t ORDER BY id'), [{ columns: ['s'], values: [['a'], ['b'], ['c']] }])
    assert.deepEqual(b.exec('SELECT s FROM t WHERE 0'), [])
    assert.deepEqual(b.exec("UPDATE t SET s = 'x' WHERE id = 1"), [])
    const st = b.prepare('SELECT id, s FROM t WHERE id >= ? ORDER BY id')
    st.bind([2])
    const linhas: unknown[] = []
    while (st.step()) linhas.push(st.getAsObject())
    assert.deepEqual(linhas, [{ id: 2, s: 'b' }, { id: 3, s: 'c' }])
    st.bind([3])
    assert.ok(st.step())
    assert.deepEqual(st.get(), [3, 'c'])
    st.free()
    assert.equal(b.exec('PRAGMA user_version')[0].values[0][0], 0)
    d.close()
  })
})

describe('durabilidade e erros', () => {
  it('configuração aplicada e lida de volta: WAL, synchronous FULL, fullfsync e checkpoint_fullfsync ON (padrão)', () => {
    const { d } = novo()
    const p = nativo.pragmasEfetivos(d)
    assert.equal(p.journal_mode, 'wal')
    assert.equal(p.synchronous, 2)
    assert.equal(p.fullfsync, 1)
    assert.equal(p.checkpoint_fullfsync, 1)
    assert.equal(p.busy_timeout, nativo.BUSY_TIMEOUT_MS)
    assert.equal(p.journal_size_limit, nativo.LIMITE_WAL_BYTES)
    d.close()
  })

  it('perfis só por escolha explícita; valor inválido é recusado', () => {
    const antes = process.env.RICKOS_SQLITE_DURABILIDADE
    try {
      delete process.env.RICKOS_SQLITE_DURABILIDADE
      assert.equal(nativo.perfilConfigurado(), 'full-fullfsync')
      process.env.RICKOS_SQLITE_DURABILIDADE = 'normal'
      const { d } = novo()
      assert.deepEqual([nativo.pragmasEfetivos(d).synchronous, nativo.pragmasEfetivos(d).fullfsync], [1, 0])
      d.close()
      process.env.RICKOS_SQLITE_DURABILIDADE = 'off'
      assert.throws(() => nativo.perfilConfigurado(), /inválido/)
    } finally {
      if (antes === undefined) delete process.env.RICKOS_SQLITE_DURABILIDADE
      else process.env.RICKOS_SQLITE_DURABILIDADE = antes
    }
  })

  it('classificação com falhas reais do SQLite: disco cheio e somente leitura são graves; constraint é comum', () => {
    const { d } = novo()
    const erro = (f: () => void): unknown => {
      try {
        f()
      } catch (e) {
        return e
      }
      assert.fail('não falhou')
    }
    const pk = erro(() => d.exec('INSERT INTO t (id) VALUES (1); INSERT INTO t (id) VALUES (1)'))
    assert.equal(nativo.gravidade(pk), 'comum')
    d.exec('PRAGMA query_only = 1')
    const ro = erro(() => d.exec("INSERT INTO t (s) VALUES ('x')"))
    d.exec('PRAGMA query_only = 0')
    assert.equal(nativo.gravidade(ro), 'grave')
    assert.match(nativo.nomeDoErro(ro), /SQLITE_READONLY/)
    d.exec(`PRAGMA max_page_count = ${Number(nativo.uma<{ page_count: number }>(d.prepare('PRAGMA page_count'))!.page_count)}`)
    const cheio = erro(() => d.exec('INSERT INTO t (s) SELECT hex(randomblob(50000))'))
    assert.equal(nativo.gravidade(cheio), 'grave')
    assert.match(nativo.nomeDoErro(cheio), /SQLITE_FULL/)
    assert.equal(nativo.gravidade(new Error('js')), 'comum')
    assert.equal(nativo.gravidade(Object.assign(new Error('busy'), { errcode: 5 })), 'ocupado')
    d.close()
  })

  it('cópia consistente: inclui o que está só no WAL, arquivo autossuficiente (DELETE), nunca sobrescreve', async () => {
    const { d, arq } = novo()
    d.exec('PRAGMA wal_autocheckpoint = 0') // tudo fica no WAL
    d.prepare('INSERT INTO t (s) VALUES (?)').run('so-no-wal')
    assert.ok(fs.statSync(`${arq}-wal`).size > 0)
    const destino = path.join(base, 'copia.db')
    nativo.copiaConsistente(d, destino)
    const h = fs.readFileSync(destino)
    assert.deepEqual([h[18], h[19]], [1, 1], 'journal DELETE: abre sem -wal/-shm')
    assert.equal(fs.statSync(destino).mode & 0o777, 0o600)
    assert.ok(!fs.existsSync(`${destino}-wal`))
    // legível pelo motor anterior (sql.js), que só vê o arquivo principal
    const S = await sqljs
    assert.deepEqual(new S.Database(h).exec('SELECT s FROM t')[0].values, [['so-no-wal']])
    assert.throws(() => nativo.copiaConsistente(d, destino), /já existe/)
    assert.deepEqual(fs.readdirSync(base).filter((f) => f.includes('.tmp-')), [], 'nenhum temporário sobra')
    d.close()
  })

  it('sistema de arquivos remoto é recusado (o WAL exige disco local)', () => {
    const mac = '/dev/disk3s1 on / (apfs, local, journaled)\n//u@srv/share on /Volumes/rede (smbfs, nodev, nosuid)\n'
    fs.mkdirSync(path.join(base, 'x'), { recursive: true })
    assert.equal(nativo.tipoDoSistemaDeArquivos(base, () => mac), 'apfs')
    const real = path.join(base, 'x')
    const linux = `server:/exp ${real} nfs4 rw 0 0\n/dev/sda1 / ext4 rw 0 0\n`
    assert.equal(nativo.tipoDoSistemaDeArquivos(real, () => linux), 'nfs4')
    assert.throws(() => nativo.exigirSistemaDeArquivosLocal(real, () => linux), /sistema de arquivos remoto \(nfs4\)/)
    assert.doesNotThrow(() => nativo.exigirSistemaDeArquivosLocal(base, () => mac))
  })
})
