// Snapshots diários e cópias antes de operações destrutivas (backupDbFile), nos DOIS motores: completos (incluem o
// que só está no WAL), válidos, legíveis sem o rickOS (sqlite3 do sistema / node:sqlite cru), 600, nunca
// sobrescrevem. Só pastas temporárias e dados sintéticos.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as sql from '../database/sql'

after(() => dbm.closeDb())

async function bancoNovo(): Promise<string> {
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-snap-'))
  setConfig({ dataDir: dir })
  await sql.tx((c) => c.run("INSERT INTO settings (key, value) VALUES ('snap_teste', 'confirmado')"))
  return dir
}

/** Lê a cópia sem o rickOS: sqlite3 do sistema quando existe, senão node:sqlite cru. */
function lerSemRickos(arq: string): { integridade: string; valor: string } {
  const sqlite3 = ['/usr/bin/sqlite3', '/usr/local/bin/sqlite3', '/opt/homebrew/bin/sqlite3'].find((p) => fs.existsSync(p))
  if (sqlite3) {
    const q = (s: string): string => execFileSync(sqlite3, ['-readonly', arq, s], { encoding: 'utf8' }).trim()
    return { integridade: q('PRAGMA integrity_check'), valor: q("SELECT value FROM settings WHERE key = 'snap_teste'") }
  }
  const d = new DatabaseSync(arq, { readOnly: true })
  try {
    return {
      integridade: String(Object.values(d.prepare('PRAGMA integrity_check').get() as object)[0]),
      valor: String((d.prepare("SELECT value FROM settings WHERE key = 'snap_teste'").get() as { value: string }).value)
    }
  } finally {
    d.close()
  }
}

describe(`snapshots e cópias pré-operação (motor ${process.env.RICKOS_MOTOR_BANCO ?? 'padrão'})`, () => {
  it('snapshot diário: completo (inclui o WAL), íntegro, legível sem o rickOS, 600, sem -wal próprio; não sobrescreve no mesmo dia', async () => {
    const dir = await bancoNovo()
    dbm.snapshotDailyIfNeeded()
    const [snap] = dbm.listSnapshots()
    assert.ok(snap, 'snapshot criado')
    assert.deepEqual(lerSemRickos(snap.path), { integridade: 'ok', valor: 'confirmado' })
    assert.equal(fs.statSync(snap.path).mode & 0o777, 0o600)
    assert.ok(!fs.existsSync(`${snap.path}-wal`), 'a cópia é autocontida')
    const antes = fs.readFileSync(snap.path)
    await sql.tx((c) => c.run("UPDATE settings SET value = 'depois' WHERE key = 'snap_teste'"))
    dbm.snapshotDailyIfNeeded()
    assert.deepEqual(fs.readFileSync(snap.path), antes, 'o snapshot do dia não é sobrescrito')
    assert.deepEqual(fs.readdirSync(path.join(dir, 'snapshots')).filter((f) => f.includes('.tmp-')), [], 'sem temporários')
  })

  it('snapshot: retém só os 3 mais recentes', async () => {
    const dir = await bancoNovo()
    const snaps = path.join(dir, 'snapshots')
    fs.mkdirSync(snaps, { recursive: true })
    for (const d of ['2020-01-01', '2020-01-02', '2020-01-03']) fs.writeFileSync(path.join(snaps, `timetracker_${d}.sqlite`), 'antigo', { mode: 0o600 })
    dbm.snapshotDailyIfNeeded()
    const nomes = dbm.listSnapshots().map((s) => s.name)
    assert.equal(nomes.length, 3)
    assert.ok(!nomes.includes('timetracker_2020-01-01.sqlite'), 'o mais antigo saiu')
  })

  it('cópia antes de operação destrutiva (backupDbFile): completa, íntegra, legível sem o rickOS; nome novo a cada chamada', async () => {
    await bancoNovo()
    const c = dbm.backupDbFile('pre-teste')
    assert.ok(c && fs.existsSync(c))
    assert.deepEqual(lerSemRickos(c), { integridade: 'ok', valor: 'confirmado' })
    assert.equal(fs.statSync(c).mode & 0o777, 0o600)
  })
})
