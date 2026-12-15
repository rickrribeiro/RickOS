// Central de Decisões · migrações do módulo sobre um banco sintético no nível legado (v53), nos dois motores
// (`npm test` e `npm run test:sqljs`). Nunca sobre dado real.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { setConfig } from '../../config'
import * as dbm from '../../database/db'
import { checksumDaMigracao, prepararMigracoesDeModulos, usarMigracoesDeModulos } from '../../database/migracoesDeModulos'
import { modulosDoServidor } from '../../modulos'
import { manifesto } from '../manifesto'

const L = dbm.VERSAO_LEGADA
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-dec-mig-'))
const nivel = async (): Promise<number> => Number((await dbm.getDb()).exec('PRAGMA user_version')[0].values[0][0])
const tabelas = async (): Promise<string[]> => ((await dbm.getDb()).exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'dec_%' ORDER BY name")[0]?.values ?? []).map((r) => String(r[0]))

/**
 * Checksums publicados: migração aplicada nunca muda (o executor recusa o banco). Mudou o SQL de uma destas? Crie
 * outra migração em vez de editar; este teste existe para a edição não passar despercebida.
 */
const PUBLICADAS: Record<string, string> = {
  '0001-observacao': '79b24e6a875f6f9cd76595223ae578ffdacb7679fe0cb1f478805a9ac0000e48',
  '0002-decisoes': '5e90e3824ef8d9b4c48327a1d0f2b623be88e941e0762c711be2fa33e59bef67',
  '0003-resultados': 'a1048634736fa361188a948c1aaffda2da727076762131b44190397ce9a39f8b'
}

describe('migrações do módulo decisoes', () => {
  after(() => {
    dbm.closeDb()
    usarMigracoesDeModulos(null)
  })

  it('banco legado v53 com dados → aplica as do módulo, guarda a cópia pré-migração e não toca no resto', async () => {
    dbm.closeDb()
    usarMigracoesDeModulos([])
    setConfig({ dataDir: pasta })
    const b = await dbm.getDb()
    b.run("INSERT INTO todos (title, status, createdAt) VALUES ('tarefa sintética', 'todo', '2026-01-01T00:00:00Z')")
    dbm.saveDb()
    assert.equal(await nivel(), L)
    dbm.closeDb()

    usarMigracoesDeModulos(null)
    await prepararMigracoesDeModulos()
    await dbm.getDb()
    // o nível conta as migrações de TODOS os módulos (automacoes também tem, desde a 6E.1)
    const declaradas = modulosDoServidor().reduce((n, m) => n + (m.migracoes?.length ?? 0), 0)
    assert.equal(await nivel(), L + declaradas)
    assert.deepEqual(await tabelas(), ['dec_decisoes', 'dec_eventos', 'dec_resultados', 'dec_sessoes'])
    assert.equal((await dbm.getDb()).exec("SELECT COUNT(*) FROM todos WHERE title = 'tarefa sintética'")[0].values[0][0], 1)
    const copias = fs.readdirSync(pasta).filter((f) => f.startsWith(`pre-migracao-v${L}-v${L + declaradas}-`))
    assert.equal(copias.length, 1, 'cópia pré-migração para voltar')
    dbm.closeDb()
    await dbm.getDb()
    assert.equal(await nivel(), L + declaradas, 'reabrir não reaplica')
  })

  it('SQL publicado não muda (checksum)', () => {
    for (const m of manifesto.migracoes) assert.equal(checksumDaMigracao(m), PUBLICADAS[m.id], m.id)
  })
})
