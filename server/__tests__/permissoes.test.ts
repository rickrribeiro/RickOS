// Permissões da pasta de dados (server/permissoes.ts): só aperta, nunca afrouxa, não segue links. Pasta temporária.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, it } from 'node:test'
import { endurecerPermissoes } from '../permissoes'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-perm-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const modo = (p: string): number => fs.statSync(p).mode & 0o777

it('aperta pasta, arquivos e subpastas sensíveis; não mexe no resto nem segue links', () => {
  fs.chmodSync(dir, 0o755)
  for (const f of ['timetracker.db', 'secret.key', 'access.key', 'sessions.json', 'pre-migracao-v1-v2-x.db', 'outro.txt']) fs.writeFileSync(path.join(dir, f), 'x', { mode: 0o644 })
  fs.mkdirSync(path.join(dir, 'logs', 'sub'), { recursive: true, mode: 0o755 })
  fs.writeFileSync(path.join(dir, 'logs', 'sub', 'a.txt'), 'x', { mode: 0o644 })
  fs.writeFileSync(path.join(dir, 'ja-restrito.key'), 'x', { mode: 0o400 })
  const externo = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-perm-ext-'))
  fs.chmodSync(externo, 0o755)
  fs.symlinkSync(externo, path.join(dir, 'snapshots'))
  try {
    assert.ok(endurecerPermissoes(dir) >= 8)
    assert.equal(modo(dir), 0o700)
    for (const f of ['timetracker.db', 'secret.key', 'access.key', 'sessions.json', 'pre-migracao-v1-v2-x.db']) assert.equal(modo(path.join(dir, f)), 0o600, f)
    assert.equal(modo(path.join(dir, 'logs')), 0o700)
    assert.equal(modo(path.join(dir, 'logs', 'sub')), 0o700)
    assert.equal(modo(path.join(dir, 'logs', 'sub', 'a.txt')), 0o600)
    assert.equal(modo(path.join(dir, 'outro.txt')), 0o644, 'arquivo não sensível fica como está')
    assert.equal(modo(path.join(dir, 'ja-restrito.key')), 0o400, 'nunca afrouxa')
    assert.equal(modo(externo), 0o755, 'não segue o link')
    assert.equal(endurecerPermissoes(dir), 0, 'idempotente')
  } finally {
    fs.rmSync(externo, { recursive: true, force: true })
  }
})
