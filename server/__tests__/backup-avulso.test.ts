import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as sql from '../database/sql'

/** backupDbFile (cópia avulsa antes de importações/resets): dois no mesmo segundo não colidem nem se sobrescrevem. */
describe('backup avulso', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-backup-avulso-'))
  after(() => {
    dbm.closeDb()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('dois backups no mesmo segundo: nomes distintos, os dois íntegros com o estado do seu momento', async () => {
    dbm.closeDb()
    setConfig({ dataDir: dir })
    await sql.tx((c) => c.run("INSERT INTO settings (key, value) VALUES ('teste.backup', 'primeiro')"))
    const a = dbm.backupDbFile('pre-teste')!
    await sql.tx((c) => c.run("UPDATE settings SET value = 'segundo' WHERE key = 'teste.backup'"))
    const b = dbm.backupDbFile('pre-teste')!
    assert.notEqual(a, b)
    assert.ok(path.basename(a).startsWith('pre-teste-') && b.endsWith('.db'))
    assert.ok(fs.existsSync(a) && fs.existsSync(b))
    // quando caem no mesmo segundo, o segundo ganha sufixo e o primeiro continua com o estado anterior
    if (path.basename(b).replace(/-\d+\.db$/, '.db') === path.basename(a)) assert.match(path.basename(b), /-2\.db$/)
    assert.notDeepEqual(fs.readFileSync(a), fs.readFileSync(b), 'o primeiro não foi sobrescrito pelo segundo')
  })
})
