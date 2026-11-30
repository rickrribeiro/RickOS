import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Guarda fail-closed de migração (incidente da migração 48): banco EXISTENTE só muda de schema com
 * autorização explícita vinculada ao arquivo canônico e ao intervalo de versões. Tudo em pasta
 * temporária; o banco real nunca é tocado.
 */
const dir = isolateDb('guarda-migracao')
const arquivo = path.join(dir, 'timetracker.db')
const sha = (): string => crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let dbm: typeof import('../../database/db')

before(async () => {
  dbm = await import('../../database/db')
  // banco novo (arquivo inexistente): abre sem autorização; depois é rebaixado para v47 com dados
  const db = await dbm.getDb()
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
  delete process.env.RICKOS_AUTORIZAR_MIGRACAO
})

describe('guarda de migração (fail-closed)', () => {
  it('sem autorização (ex.: hot reload com migração nova): recusa e NÃO grava o arquivo', async () => {
    const antes = sha()
    await assert.rejects(dbm.getDb(), new RegExp(`Migração não autorizada: .*:47->${dbm.VERSAO_ALVO}`))
    assert.equal(sha(), antes)
  })

  it('autorização por caminho não canônico (symlink) ou intervalo diferente: recusa', async () => {
    const link = `${dir}-link`
    fs.symlinkSync(dir, link)
    const antes = sha()
    process.env.RICKOS_AUTORIZAR_MIGRACAO = `${path.join(link, 'timetracker.db')}:47->${dbm.VERSAO_ALVO}`
    await assert.rejects(dbm.getDb(), /não autorizada/)
    process.env.RICKOS_AUTORIZAR_MIGRACAO = `${fs.realpathSync(arquivo)}:46->${dbm.VERSAO_ALVO}`
    await assert.rejects(dbm.getDb(), /não autorizada/)
    assert.equal(sha(), antes)
  })

  it('autorização exata: migra, faz cópia pré-migração e preserva os dados', async () => {
    process.env.RICKOS_AUTORIZAR_MIGRACAO = dbm.autorizacaoMigracao(arquivo, (await dbm.previsaoDeMigracao(arquivo))!)
    const db = await dbm.getDb()
    assert.equal(db.exec('PRAGMA user_version')[0].values[0][0], dbm.VERSAO_ALVO)
    assert.equal(db.exec("SELECT name FROM study_topics")[0].values[0][0], 'legado')
    assert.ok(fs.readdirSync(fs.realpathSync(dir)).some((f) => new RegExp(`^pre-migracao-v47-v${dbm.VERSAO_ALVO}-\\d{8}-\\d{6}\\.db$`).test(f)))
  })

  it('reabrir sem mudança não exige autorização; objeto novo do SCHEMA na mesma versão exige', async () => {
    dbm.closeDb()
    delete process.env.RICKOS_AUTORIZAR_MIGRACAO
    const db = await dbm.getDb()
    db.run('DROP TABLE study_v2_events')
    dbm.closeDb()
    const antes = sha()
    await assert.rejects(dbm.getDb(), new RegExp(`:${dbm.VERSAO_ALVO}->${dbm.VERSAO_ALVO}`))
    assert.equal(sha(), antes)
    const m = dbm.mudancaDeSchema({ versao: 48, objetos: ['table:a'] }, { versao: 48, objetos: ['table:a', 'table:b'] })
    assert.deepEqual(m, { de: 48, para: 48, objetosNovos: ['table:b'] })
    assert.equal(dbm.mudancaDeSchema({ versao: 48, objetos: ['table:a'] }, { versao: 48, objetos: ['table:a'] }), null)
  })
})
