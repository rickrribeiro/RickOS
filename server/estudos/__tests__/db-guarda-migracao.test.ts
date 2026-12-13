import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Migração de banco EXISTENTE: aplica sem pedir autorização e grava antes a cópia `pre-migracao-*.db`.
 * Tudo em pasta temporária; o banco real nunca é tocado.
 */
const dir = isolateDb('guarda-migracao')
const arquivo = path.join(dir, 'timetracker.db')
const sha = (): string => crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let dbm: typeof import('../../database/db')

before(async () => {
  dbm = await import('../../database/db')
  // banco novo (arquivo inexistente); depois é rebaixado para v47 com dados
  const db = await dbm.getDbSqlJs()
  // simula um banco legado: tabelas removidas sem a checagem de FK (procedimento de reconstrução do SQLite)
  db.run('PRAGMA foreign_keys = OFF')
  for (const t of db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'study_v2_%'")[0]?.values ?? []) db.run(`DROP TABLE ${t[0]}`)
  db.run('PRAGMA foreign_keys = ON')
  for (const [t, c] of [['study_topics', 'engine'], ['study_nodes', 'v2EntityUid'], ['study_nodes', 'v2CurriculumId'], ['study_nodes', 'v2Archived']]) db.run(`ALTER TABLE ${t} DROP COLUMN ${c}`)
  db.run("INSERT INTO study_topics (name, status, createdAt) VALUES ('legado', 'studying', 'x')")
  db.run('PRAGMA user_version = 47')
  const bytes = Buffer.from(db.export())
  dbm.closeDb()
  fs.writeFileSync(arquivo, bytes)
})

describe('migração de banco existente', () => {
  it('migra sem pedir autorização, faz cópia pré-migração e preserva os dados', async () => {
    const antes = sha()
    const db = await dbm.getDbSqlJs()
    assert.equal(db.exec('PRAGMA user_version')[0].values[0][0], dbm.VERSAO_ALVO)
    assert.equal(db.exec("SELECT name FROM study_topics")[0].values[0][0], 'legado')
    const copia = fs.readdirSync(fs.realpathSync(dir)).find((f) => new RegExp(`^pre-migracao-v47-v${dbm.VERSAO_ALVO}-\\d{8}-\\d{6}\\.db$`).test(f))
    assert.ok(copia, 'cópia pré-migração gravada')
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(fs.realpathSync(dir), copia))).digest('hex'), antes, 'a cópia é o arquivo de antes')
  })

  it('reabrir sem mudança não gera cópia; objeto novo do SCHEMA na mesma versão é recriado com cópia', async () => {
    dbm.closeDb()
    const copias = (): number => fs.readdirSync(fs.realpathSync(dir)).filter((f) => f.startsWith('pre-migracao-')).length
    const n = copias()
    let db = await dbm.getDb()
    assert.equal(copias(), n)
    db.run('DROP TABLE study_v2_events')
    dbm.closeDb()
    db = await dbm.getDb()
    assert.ok(db.exec("SELECT 1 FROM sqlite_master WHERE name = 'study_v2_events'")[0])
    assert.equal(copias(), n + 1)
    const m = dbm.mudancaDeSchema({ versao: 48, objetos: ['table:a'] }, { versao: 48, objetos: ['table:a', 'table:b'] })
    assert.deepEqual(m, { de: 48, para: 48, objetosNovos: ['table:b'] })
    assert.equal(dbm.mudancaDeSchema({ versao: 48, objetos: ['table:a'] }, { versao: 48, objetos: ['table:a'] }), null)
  })
})
