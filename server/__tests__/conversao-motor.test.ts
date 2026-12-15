// Conversão sql.js → nativo (passos 1–10) e reversão nativo → sql.js, com falhas em cada passo. Bancos sintéticos
// PRODUZIDOS PELO SQL.JS (o motor de hoje) em pastas temporárias. Ver server/database/conversao.ts.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, afterEach, describe, it } from 'node:test'
import initSqlJs from 'sql.js'
import { setConfig } from '../config'
import * as conv from '../database/conversao'
import { usarMigracoesDeModulos } from '../database/migracoesDeModulos'
import * as dbm from '../database/db'
import { caminhoDaTrava } from '../database/trava'

const motorOriginal = process.env.RICKOS_MOTOR_BANCO
afterEach(() => {
  dbm.closeDb()
  if (motorOriginal === undefined) delete process.env.RICKOS_MOTOR_BANCO
  else process.env.RICKOS_MOTOR_BANCO = motorOriginal
})
after(() => dbm.closeDb())

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const cabecalho = (f: string): [number, number] => {
  const b = fs.readFileSync(f)
  return [b[18], b[19]]
}

/** Banco representativo gravado pelo motor sql.js: vários domínios, BLOB, inteiro grande, real, nulo, unicode. */
async function bancoDoSqlJs(o: { legado?: boolean } = {}): Promise<string> {
  process.env.RICKOS_MOTOR_BANCO = 'sqljs'
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-conversao-'))
  setConfig({ dataDir: dir })
  // um v47 real nunca teve migração de módulo: o banco legado nasce sem elas (registro e objetos)
  if (o.legado) usarMigracoesDeModulos([])
  const db = await dbm.getDb()
  db.run("INSERT INTO settings (key, value) VALUES ('tema', 'escuro'), ('acentuação', 'çãõé ✓ 漢字')")
  db.run("INSERT INTO study_topics (id, name, status, createdAt, uid) VALUES (1, 'Redes', 'studying', '2026-01-01T00:00:00Z', 'aaaaaaaaaaaaaaaa')")
  db.run("INSERT INTO study_nodes (id, topicId, title, orderIndex, createdAt) VALUES (1, 1, 'TCP', 0, '2026-01-01T00:00:00Z')")
  db.run('CREATE TABLE extra_tipos (id INTEGER PRIMARY KEY, b BLOB, grande INTEGER, r REAL, n TEXT)')
  db.run('CREATE INDEX extra_tipos_grande ON extra_tipos (grande)')
  db.run('INSERT INTO extra_tipos (b, grande, r, n) VALUES (?, ?, ?, ?)', [new Uint8Array([0, 1, 2, 255]), 2 ** 53 - 1, 3.25, null])
  for (let i = 0; i < 200; i++) db.run('INSERT INTO extra_tipos (b, grande, r, n) VALUES (?, ?, ?, ?)', [new Uint8Array([i & 255]), i * 1000, i / 7, `linha ${i}`])
  if (o.legado) {
    db.run('PRAGMA foreign_keys = OFF')
    for (const t of db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'study_v2_%'")[0]?.values ?? []) db.run(`DROP TABLE ${t[0]}`)
    for (const [t, c] of [['study_topics', 'engine'], ['study_nodes', 'v2EntityUid'], ['study_nodes', 'v2CurriculumId'], ['study_nodes', 'v2Archived']]) db.run(`ALTER TABLE ${t} DROP COLUMN ${c}`)
    db.run('PRAGMA user_version = 47')
  }
  dbm.saveDb()
  dbm.closeDb()
  if (o.legado) {
    usarMigracoesDeModulos(null)
    await dbm.prepararMigracoesDeModulos()
  }
  const arq = path.join(dir, 'timetracker.db')
  assert.deepEqual(cabecalho(arq), [1, 1], 'banco do sql.js: journal clássico')
  return dir
}

describe('conversão sql.js → nativo', () => {
  it('banco atual: os 10 passos passam; WAL; tabelas, índices e dados idênticos; cópia de segurança igual', async () => {
    const dir = await bancoDoSqlJs()
    const arq = path.join(dir, 'timetracker.db')
    const antes = conv.impressaoDoArquivo(arq)
    const r = await conv.converterParaNativo(dir)
    assert.deepEqual(
      r.passos.map((p) => [p.n, p.ok]),
      Array.from({ length: 10 }, (_, i) => [i + 1, true])
    )
    assert.deepEqual(cabecalho(arq), [2, 2])
    assert.deepEqual(conv.diferencas(antes, conv.impressaoDoArquivo(arq)), [])
    assert.ok(antes.objetos.includes('index:extra_tipos_grande'))
    assert.deepEqual(conv.diferencas(antes, conv.impressaoDoArquivo(r.copiaDeSeguranca)), [])
    assert.equal(r.pragmas?.journal_mode, 'wal')
    assert.equal(r.pragmas?.fullfsync, 1)
    // os tipos chegam iguais: BLOB, inteiro grande (2^53-1), real e nulo
    const d = new DatabaseSync(arq, { readOnly: true })
    const l = d.prepare('SELECT b, grande, typeof(grande) AS tg, r, n FROM extra_tipos WHERE id = 1').get() as Record<string, unknown>
    d.close()
    assert.deepEqual([Buffer.from(l.b as Uint8Array).toString('hex'), l.grande, l.tg, l.r, l.n], ['000102ff', 2 ** 53 - 1, 'integer', 3.25, null])
  })

  it('banco de schema antigo (v47): migra na abertura nativa com cópia pré-migração; nada do que existia some', async () => {
    const dir = await bancoDoSqlJs({ legado: true })
    const r = await conv.converterParaNativo(dir)
    assert.equal(r.antes.versao, 47)
    assert.equal(r.depois.versao, dbm.versaoAlvo())
    assert.ok(fs.readdirSync(dir).some((f) => /^pre-migracao-v47-v\d+-.*\.db$/.test(f)))
    for (const t of ['settings', 'study_topics', 'study_nodes', 'extra_tipos']) assert.equal(r.depois.tabelas[t].linhas, r.antes.tabelas[t].linhas, t)
  })

  for (let n = 1; n <= 10; n++) {
    it(`falha no passo ${n}: banco íntegro com os mesmos dados; ${n <= 2 ? 'arquivo intacto' : 'cópia de segurança válida'}; repetir conclui`, async () => {
      const dir = await bancoDoSqlJs()
      const arq = path.join(dir, 'timetracker.db')
      const hash = sha(arq)
      const antes = conv.impressaoDoArquivo(arq)
      await assert.rejects(conv.converterParaNativo(dir, { falharNoPasso: n }), (e: Error) => e instanceof conv.ErroDeConversao && new RegExp(`passo ${n} `).test(e.message))
      assert.ok(!fs.existsSync(caminhoDaTrava(arq)), 'trava liberada')
      const agora = conv.impressaoDoArquivo(arq)
      assert.equal(agora.integridade, 'ok')
      assert.deepEqual(conv.diferencas(antes, agora), [])
      if (n <= 2) assert.equal(sha(arq), hash, 'nada foi alterado no arquivo')
      if (n >= 2) {
        const copia = fs.readdirSync(dir).find((f) => f.startsWith('pre-conversao-nativo-manual-'))
        assert.ok(copia)
        assert.deepEqual(conv.diferencas(antes, conv.impressaoDoArquivo(path.join(dir, copia!))), [])
      }
      const r = await conv.converterParaNativo(dir)
      assert.ok(r.passos.every((p) => p.ok))
    })
  }

  it('recusa com o rickOS aberto (trava viva) sem tocar em nada', async () => {
    const dir = await bancoDoSqlJs()
    const arq = path.join(dir, 'timetracker.db')
    fs.writeFileSync(caminhoDaTrava(arq), JSON.stringify({ pid: process.ppid }))
    const hash = sha(arq)
    await assert.rejects(conv.converterParaNativo(dir), /passo 1 .*trava/)
    assert.equal(sha(arq), hash)
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('pre-')), [])
    fs.rmSync(caminhoDaTrava(arq))
  })
})

describe('reversão nativo → sql.js (rollback de motor)', () => {
  async function convertidoComEscritasNativas(): Promise<{ dir: string; arq: string }> {
    const dir = await bancoDoSqlJs()
    await conv.converterParaNativo(dir)
    process.env.RICKOS_MOTOR_BANCO = 'nativo'
    dbm.recarregarDoArquivo()
    const db = await dbm.getDb()
    db.run("INSERT INTO settings (key, value) VALUES ('gravado_no_nativo', 'sim')")
    dbm.closeDb()
    return { dir, arq: path.join(dir, 'timetracker.db') }
  }

  it('checkpoint, journal clássico, sem -wal; o sql.js lê tudo (inclusive o gravado no nativo) e o rickOS sql.js abre', async () => {
    const { dir, arq } = await convertidoComEscritasNativas()
    const antes = conv.impressaoDoArquivo(arq)
    const r = await conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo() })
    assert.deepEqual(r.verificacao, { motor: 'sql.js', integridade: 'ok', diferencas: [] })
    assert.deepEqual(cabecalho(arq), [1, 1])
    assert.ok(!fs.existsSync(`${arq}-wal`))
    const SQL = await initSqlJs()
    const s = new SQL.Database(fs.readFileSync(arq))
    assert.equal(s.exec("SELECT value FROM settings WHERE key = 'gravado_no_nativo'")[0].values[0][0], 'sim')
    assert.deepEqual(conv.diferencas(antes, conv.impressao(s as never)), [])
    s.close()
    process.env.RICKOS_MOTOR_BANCO = 'sqljs'
    dbm.recarregarDoArquivo()
    const db = await dbm.getDb()
    assert.equal(db.exec("SELECT value FROM settings WHERE key = 'gravado_no_nativo'")[0].values[0][0], 'sim')
  })

  it('leitor externo segurando o WAL: checkpoint incompleto → recusa no passo 4; nada muda (WAL e dados intactos)', async () => {
    const { dir, arq } = await convertidoComEscritasNativas()
    const escritor = new DatabaseSync(arq)
    escritor.exec("PRAGMA wal_autocheckpoint = 0; INSERT INTO settings (key, value) VALUES ('so_no_wal', '1')")
    const leitor = new DatabaseSync(arq, { readOnly: true })
    leitor.exec('BEGIN')
    leitor.prepare('SELECT count(*) FROM settings').get()
    try {
      await assert.rejects(conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo() }), /passo 4 .*checkpoint incompleto/)
      assert.deepEqual(cabecalho(arq), [2, 2], 'continua em WAL')
      assert.ok(fs.statSync(`${arq}-wal`).size > 0, 'WAL intacto')
    } finally {
      leitor.exec('COMMIT')
      leitor.close()
      escritor.close()
    }
    assert.equal((conv.impressaoDoArquivo(arq).tabelas.settings.linhas > 0), true)
    const r = await conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo() })
    assert.equal(r.verificacao.integridade, 'ok')
    const d = new DatabaseSync(arq, { readOnly: true })
    assert.equal((d.prepare("SELECT value FROM settings WHERE key = 'so_no_wal'").get() as { value: string }).value, '1', 'nada se perdeu')
    d.close()
  })

  it('schema mais novo que o destino: recusa no passo 3 sem mudar nada', async () => {
    const { dir, arq } = await convertidoComEscritasNativas()
    const hash = sha(arq)
    await assert.rejects(conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo() - 1 }), /passo 3 .*cópia pré-migração/)
    assert.equal(sha(arq), hash)
    assert.deepEqual(cabecalho(arq), [2, 2])
  })

  for (const n of [5, 6, 7]) {
    it(`falha no passo ${n} (journal já trocado): arquivo íntegro e autocontido, os dois motores abrem; repetir conclui`, async () => {
      const { dir, arq } = await convertidoComEscritasNativas()
      const antes = conv.impressaoDoArquivo(arq)
      await assert.rejects(conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo(), falharNoPasso: n }), new RegExp(`passo ${n} `))
      assert.ok(!fs.existsSync(caminhoDaTrava(arq)), 'trava liberada')
      assert.deepEqual(conv.diferencas(antes, conv.impressaoDoArquivo(arq)), [])
      const SQL = await initSqlJs()
      const s = new SQL.Database(fs.readFileSync(arq))
      assert.equal(s.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
      s.close()
      const r = await conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo() })
      assert.deepEqual(r.verificacao.diferencas, [])
    })
  }

  it('recusa com o rickOS aberto (trava viva)', async () => {
    const { dir, arq } = await convertidoComEscritasNativas()
    fs.writeFileSync(caminhoDaTrava(arq), JSON.stringify({ pid: process.ppid }))
    await assert.rejects(conv.reverterParaSqlJs(dir, { schemaMaximo: dbm.versaoAlvo() }), /passo 1 .*trava/)
    assert.deepEqual(cabecalho(arq), [2, 2])
    fs.rmSync(caminhoDaTrava(arq))
  })
})
