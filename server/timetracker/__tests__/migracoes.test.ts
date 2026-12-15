// Time Tracker · migração do modo de execução (IA rodando) sobre um banco sintético no nível legado, nos dois motores
// (`npm test` e `npm run test:sqljs`). Nunca sobre dado real.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { setConfig } from '../../config'
import * as dbm from '../../database/db'
import { checksumDaMigracao, prepararMigracoesDeModulos, usarMigracoesDeModulos } from '../../database/migracoesDeModulos'
import { manifesto } from '../manifesto'

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-tt-mig-'))
const linhas = async (sql: string): Promise<unknown[][]> => (await dbm.getDb()).exec(sql)[0]?.values ?? []

/** Checksum publicado: migração aplicada nunca muda. Mudou o SQL? Crie outra migração em vez de editar. */
const PUBLICADAS: Record<string, string> = {
  '0001-modo-ia-autonoma': '6f4415bccd524f4d360213eb3607edfdb0dc61472e19bab7e829b38a63e7c5cd'
}

describe('migrações do módulo timetracker', () => {
  after(() => {
    dbm.closeDb()
    usarMigracoesDeModulos(null)
  })

  it('tarefas anteriores sobrevivem iguais e viram trabalho ativo; a coluna nova não aceita nulo', async () => {
    dbm.closeDb()
    usarMigracoesDeModulos([])
    setConfig({ dataDir: pasta })
    const b = await dbm.getDb()
    b.run("INSERT INTO tasks (title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId) VALUES ('Fechada sintética', 2, NULL, '2026-05-01T09:00:00.000Z', '2026-05-01T10:00:00.000Z', NULL, NULL)")
    b.run("INSERT INTO tasks (title, tagId, secondaryTagId, startTime, endTime, studyNodeId, projectId) VALUES ('Rodando sintética', 2, 1, '2026-05-01T10:00:00.000Z', NULL, NULL, NULL)")
    dbm.saveDb()
    dbm.closeDb()

    usarMigracoesDeModulos(null)
    await prepararMigracoesDeModulos()
    assert.deepEqual(await linhas('SELECT title, tagId, secondaryTagId, startTime, endTime, isAutonomousAI FROM tasks ORDER BY id'), [
      ['Fechada sintética', 2, null, '2026-05-01T09:00:00.000Z', '2026-05-01T10:00:00.000Z', 0],
      ['Rodando sintética', 2, 1, '2026-05-01T10:00:00.000Z', null, 0]
    ])
    assert.deepEqual(await linhas("SELECT chave FROM rickos_migracoes WHERE chave LIKE 'timetracker:%'"), [['timetracker:0001-modo-ia-autonoma']])
    const b2 = await dbm.getDb()
    assert.throws(() => b2.run("INSERT INTO tasks (title, startTime, isAutonomousAI) VALUES ('Nula', '2026-05-02T00:00:00.000Z', NULL)"))
  })

  it('SQL publicado não muda (checksum)', () => {
    for (const m of manifesto.migracoes) assert.equal(checksumDaMigracao(m), PUBLICADAS[m.id], m.id)
  })
})
