// Promoção e rollback do Stable (scripts/stable/*.mjs) com releases SIMULADOS numa instalação sintética
// temporária: o "servidor" de cada release é um stub que responde /api/health e, com migração autorizada,
// grava a cópia pre-migracao e sobe o user_version do cabeçalho. Cobre o que um release real não reproduz:
// verificação que falha (volta automática dos links) e rollback com restauração da cópia pré-migração.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, it } from 'node:test'

const SCRIPTS = path.resolve(__dirname, '..', '..', 'scripts', 'stable')
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-promocao-')))
const inst = path.join(base, 'inst')
const dados = path.join(inst, 'dados')
const porta = 43000 + Math.floor(Math.random() * 2000)

const STUB = `
const fs = require('fs'); const http = require('http'); const path = require('path')
const info = JSON.parse(fs.readFileSync('build-info.json', 'utf8'))
const comp = info.comportamento || {}
if (comp.falhar) process.exit(3)
const db = path.join(process.env.RICKOS_DATA_DIR, 'timetracker.db')
const b = fs.readFileSync(db); const v = b.readUInt32BE(60)
if (v < info.schema) {
  if (process.env.RICKOS_AUTORIZAR_MIGRACAO !== 'v' + v + '-v' + info.schema) process.exit(4)
  fs.copyFileSync(db, path.join(process.env.RICKOS_DATA_DIR, 'pre-migracao-v' + v + '-v' + info.schema + '-20260101-000000.db'))
  b.writeUInt32BE(info.schema, 60); fs.writeFileSync(db, b)
}
if (v > info.schema) process.exit(5)
const s = http.createServer((q, r) => r.end(JSON.stringify({ ok: true, ambiente: process.env.RICKOS_ENV, persistencia: 'ok', schema: comp.schemaErrado ? 0 : info.schema })))
s.listen(Number(process.env.RICKOS_PORT), '127.0.0.1')
process.on('SIGTERM', () => s.close(() => process.exit(0)))
`

function release(nome: string, schema: number, comportamento: Record<string, boolean> = {}): string {
  const r = path.join(inst, 'releases', nome)
  for (const d of ['dist-server', 'dist', 'node_modules/sql.js']) fs.mkdirSync(path.join(r, d), { recursive: true })
  fs.writeFileSync(path.join(r, 'dist-server', 'main.js'), STUB)
  fs.writeFileSync(path.join(r, 'dist-server', 'backup.js'), 'process.exit(0)')
  fs.writeFileSync(path.join(r, 'dist', 'index.html'), '')
  fs.writeFileSync(path.join(r, 'node_modules', 'sql.js', 'package.json'), '{}')
  fs.writeFileSync(path.join(r, 'build-info.json'), JSON.stringify({ formato: 1, origem: 'release', versao: nome, commit: null, schema, comportamento }))
  return r
}
const banco = (schema: number): void => {
  const b = Buffer.alloc(4096)
  b.write('SQLite format 3\0', 0, 'latin1')
  b.writeUInt32BE(schema, 60)
  fs.writeFileSync(path.join(dados, 'timetracker.db'), b, { mode: 0o600 })
}
const schemaAtual = (): number => fs.readFileSync(path.join(dados, 'timetracker.db')).readUInt32BE(60)
const alvo = (l: string): string | null => (fs.existsSync(path.join(inst, l)) ? path.basename(fs.readlinkSync(path.join(inst, l))) : null)
function rodar(script: string, ...args: string[]): { codigo: number | null; saida: string } {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, script), '--instalacao', inst, ...args], { encoding: 'utf8', timeout: 90_000 })
  return { codigo: r.status, saida: `${r.stdout}${r.stderr}` }
}

before(() => {
  fs.mkdirSync(dados, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dados, '.rickos-ambiente.json'), JSON.stringify({ formato: 1, ambiente: 'stable', id: 'sintetico', criadoEm: '2026-01-01' }))
  fs.writeFileSync(path.join(inst, 'stable.json'), JSON.stringify({ dataDir: dados, port: porta }))
  banco(10)
})
after(() => fs.rmSync(base, { recursive: true, force: true }))

it('primeira instalação exige confirmação; depois promove e verifica', () => {
  release('a', 10)
  assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'a')).saida, /primeira-instalacao/)
  const r = rodar('promover.mjs', '--release', path.join(inst, 'releases', 'a'), '--primeira-instalacao')
  assert.equal(r.codigo, 0, r.saida)
  assert.equal(alvo('atual'), 'a')
})

it('recusa release fora de <inst>/releases, release incompleto e downgrade de schema', () => {
  const fora = path.join(base, 'fora')
  fs.mkdirSync(fora)
  assert.notEqual(rodar('promover.mjs', '--release', fora).codigo, 0)
  const inc = release('incompleto', 10)
  fs.rmSync(path.join(inc, 'dist-server', 'backup.js'))
  assert.match(rodar('promover.mjs', '--release', inc).saida, /incompleto/)
  release('velho', 9)
  assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'velho')).saida, /mais novo que o release/)
})

it('verificação que falha volta os links sozinha (servidor que não sobe, schema errado)', () => {
  for (const [nome, comp] of [['quebrado', { falhar: true }], ['schema-errado', { schemaErrado: true }]] as const) {
    release(nome, 10, comp)
    const r = rodar('promover.mjs', '--release', path.join(inst, 'releases', nome))
    assert.notEqual(r.codigo, 0)
    assert.match(r.saida, /verificação falhou/)
    assert.equal(alvo('atual'), 'a', 'o atual continua o mesmo')
    assert.equal(schemaAtual(), 10)
  }
})

it('migração: só com autorização exata; depois rollback exige e restaura a cópia pré-migração', () => {
  release('b', 11)
  assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'b')).saida, /--autorizar-migracao v10-v11/)
  assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'b'), '--autorizar-migracao', 'v9-v11').saida, /--autorizar-migracao v10-v11/)
  const p = rodar('promover.mjs', '--release', path.join(inst, 'releases', 'b'), '--autorizar-migracao', 'v10-v11')
  assert.equal(p.codigo, 0, p.saida)
  assert.equal(alvo('atual'), 'b')
  assert.equal(alvo('anterior'), 'a')
  assert.equal(schemaAtual(), 11)

  // o anterior (schema 10) não abre o banco v11: rollback sem a cópia é recusado
  assert.match(rodar('rollback.mjs').saida, /--restaurar-banco/)
  // cópia de fora da pasta de dados é recusada
  const estranho = path.join(base, 'pre-migracao-v10-v11-x.db')
  fs.copyFileSync(path.join(dados, 'pre-migracao-v10-v11-20260101-000000.db'), estranho)
  assert.match(rodar('rollback.mjs', '--restaurar-banco', estranho).saida, /própria pasta de dados/)
  const r = rodar('rollback.mjs', '--restaurar-banco', path.join(dados, 'pre-migracao-v10-v11-20260101-000000.db'))
  assert.equal(r.codigo, 0, r.saida)
  assert.equal(alvo('atual'), 'a')
  assert.equal(alvo('anterior'), 'b')
  assert.equal(schemaAtual(), 10)
  const guardado = fs.readdirSync(dados).find((f) => f.startsWith('timetracker.db.pos-rollback-'))
  assert.ok(guardado, 'o banco migrado foi guardado, não apagado')
  assert.equal(fs.readFileSync(path.join(dados, guardado!)).readUInt32BE(60), 11)
})

it('recusa promover ou voltar com o Stable rodando (trava viva)', () => {
  fs.writeFileSync(path.join(dados, 'timetracker.db.lock'), JSON.stringify({ formato: 2, pid: process.pid }))
  try {
    assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'b'), '--autorizar-migracao', 'v10-v11').saida, /está rodando/)
    assert.match(rodar('rollback.mjs').saida, /está rodando/)
  } finally {
    fs.rmSync(path.join(dados, 'timetracker.db.lock'))
  }
})
