// Política de integridade referencial (FK) na abertura, nos DOIS motores: marca no banco presente/ausente ×
// variável RICKOS_INTEGRIDADE_REFERENCIAL × órfãos presentes/ausentes. O node:sqlite liga as FKs por padrão; o
// rickOS nunca herda esse padrão: vale a política. Órfãos nunca são reparados automaticamente.
// Só bancos sintéticos em pastas temporárias.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'

const MARCA = 'rickos_integridade_referencial'
const ENV = 'RICKOS_INTEGRIDADE_REFERENCIAL'
const envOriginal = process.env[ENV]
afterEach(() => {
  if (envOriginal === undefined) delete process.env[ENV]
  else process.env[ENV] = envOriginal
})
after(() => dbm.closeDb())

/** Banco sintético fechado, com ou sem a marca e com ou sem um órfão (study_nodes → study_topics inexistente). */
async function preparar(o: { marca: boolean; orfao: boolean }): Promise<string> {
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  delete process.env[ENV]
  setConfig({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-fk-')) })
  const db = await dbm.getDb()
  db.run('PRAGMA foreign_keys = OFF')
  db.run("INSERT INTO study_topics (id, name, status, createdAt) VALUES (1, 'pai', 'studying', 'x')")
  db.run("INSERT INTO study_nodes (id, topicId, title, orderIndex, createdAt) VALUES (1, 1, 'ok', 0, 'x')")
  if (o.orfao) db.run("INSERT INTO study_nodes (id, topicId, title, orderIndex, createdAt) VALUES (2, 999, 'órfão', 0, 'x')")
  if (o.marca) db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [MARCA, '1'])
  else db.run('DELETE FROM settings WHERE key = ?', [MARCA])
  dbm.saveDb()
  dbm.closeDb()
  return dbm.dbFilePath()
}

async function abrir(env?: '0' | '1'): Promise<{ fk: number; marca: boolean; orfaos: number; nos: number }> {
  if (env === undefined) delete process.env[ENV]
  else process.env[ENV] = env
  const db = await dbm.getDb()
  const um = (q: string): unknown => db.exec(q)[0]?.values[0]?.[0]
  return {
    fk: Number(um('PRAGMA foreign_keys')),
    marca: um(`SELECT value FROM settings WHERE key = '${MARCA}'`) === '1',
    orfaos: db.exec('PRAGMA foreign_key_check')[0]?.values.length ?? 0,
    nos: Number(um('SELECT count(*) FROM study_nodes'))
  }
}

const insereOrfao = async (): Promise<void> => void (await dbm.getDb()).run("INSERT INTO study_nodes (topicId, title, orderIndex, createdAt) VALUES (777, 'novo órfão', 0, 'x')")

describe(`política de FK na abertura (motor ${process.env.RICKOS_MOTOR_BANCO ?? 'padrão'})`, () => {
  it('sem marca e sem variável: FKs DESLIGADAS (não herda o padrão ON do node:sqlite); órfão preservado', async () => {
    await preparar({ marca: false, orfao: true })
    assert.deepEqual(await abrir(), { fk: 0, marca: false, orfaos: 1, nos: 2 })
    await insereOrfao() // sem FK: aceito, como antes da migração de motor
  })

  it('sem marca, variável = 1, com órfão: FKs ligadas só nesta execução; marca NÃO é gravada; órfão intocado', async () => {
    await preparar({ marca: false, orfao: true })
    assert.deepEqual(await abrir('1'), { fk: 1, marca: false, orfaos: 1, nos: 2 })
    await assert.rejects(insereOrfao(), /FOREIGN KEY/)
    dbm.closeDb()
    assert.deepEqual(await abrir(), { fk: 0, marca: false, orfaos: 1, nos: 2 }, 'sem a variável, volta a valer a falta de marca')
  })

  it('sem marca, variável = 1, sem órfão: marca gravada; vale depois sem a variável', async () => {
    await preparar({ marca: false, orfao: false })
    assert.deepEqual(await abrir('1'), { fk: 1, marca: true, orfaos: 0, nos: 1 })
    dbm.closeDb()
    assert.deepEqual(await abrir(), { fk: 1, marca: true, orfaos: 0, nos: 1 })
    await assert.rejects(insereOrfao(), /FOREIGN KEY/)
  })

  it('com marca e variável = 0: desligadas (rollback explícito); a marca fica no banco', async () => {
    await preparar({ marca: true, orfao: false })
    assert.deepEqual(await abrir('0'), { fk: 0, marca: true, orfaos: 0, nos: 1 })
  })

  it('com marca e órfão preexistente (ex.: restauração antiga): abre com FKs, NÃO repara; novo órfão recusado', async () => {
    await preparar({ marca: true, orfao: true })
    assert.deepEqual(await abrir(), { fk: 1, marca: true, orfaos: 1, nos: 2 })
    await assert.rejects(insereOrfao(), /FOREIGN KEY/)
    dbm.closeDb()
    assert.equal((await abrir()).orfaos, 1, 'continua lá até a reparação humana (scripts/reparar-orfaos.ts)')
  })
})
