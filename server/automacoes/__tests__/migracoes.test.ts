// Automações · migração do estado dos agendados sobre um banco sintético no nível legado, nos dois motores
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

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-auto-mig-'))
const linhas = async (sql: string): Promise<unknown[][]> => (await dbm.getDb()).exec(sql)[0]?.values ?? []

/** Checksum publicado: migração aplicada nunca muda. Mudou o SQL? Crie outra migração em vez de editar. */
const PUBLICADAS: Record<string, string> = {
  '0001-estado-dos-agendados': '43bc5d2377d7d114ca72357320c57b5072df312a1a9963fad465c8666b568a20'
}

describe('migrações do módulo automacoes', () => {
  after(() => {
    dbm.closeDb()
    usarMigracoesDeModulos(null)
  })

  it('agendamento existente sobrevive: mesmas colunas e valores, estado novo nulo', async () => {
    dbm.closeDb()
    usarMigracoesDeModulos([])
    setConfig({ dataDir: pasta })
    const b = await dbm.getDb()
    b.run("INSERT INTO scheduled_jobs (name, prompt, hour, enabled, lastRunAt, createdAt) VALUES ('Agendamento sintético', 'p', 8, 1, '2026-05-01', '2026-01-01T00:00:00Z')")
    dbm.saveDb()
    dbm.closeDb()

    usarMigracoesDeModulos(null)
    await prepararMigracoesDeModulos()
    assert.deepEqual(await linhas("SELECT name, prompt, hour, enabled, lastRunAt, estado, estadoEm, ultimoSucessoEm, ultimoErro FROM scheduled_jobs WHERE name = 'Agendamento sintético'"), [
      ['Agendamento sintético', 'p', 8, 1, '2026-05-01', null, null, null, null]
    ])
    assert.deepEqual(await linhas("SELECT chave FROM rickos_migracoes WHERE chave LIKE 'automacoes:%'"), [['automacoes:0001-estado-dos-agendados']])
  })

  it('SQL publicado não muda (checksum)', () => {
    for (const m of manifesto.migracoes) assert.equal(checksumDaMigracao(m), PUBLICADAS[m.id], m.id)
  })
})
