// Promoção e rollback do Stable (scripts/stable/*.mjs) com releases SIMULADOS numa instalação sintética
// temporária: o "servidor" de cada release é um stub que responde /api/health e, com migração autorizada,
// grava a cópia pre-migracao e sobe o user_version do cabeçalho. Cobre o que um release real não reproduz:
// verificação que falha (volta automática dos links) e rollback com restauração da cópia pré-migração.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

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
  for (const d of ['dist-server', 'dist', 'bin']) fs.mkdirSync(path.join(r, d), { recursive: true })
  fs.copyFileSync(path.join(SCRIPTS, 'rickos-stable.sh'), path.join(r, 'bin', 'rickos-stable'))
  fs.chmodSync(path.join(r, 'bin', 'rickos-stable'), 0o755)
  fs.writeFileSync(path.join(r, 'dist-server', 'main.js'), STUB)
  fs.writeFileSync(path.join(r, 'dist-server', 'backup.js'), 'process.exit(0)')
  fs.writeFileSync(path.join(r, 'dist', 'index.html'), '')
  fs.writeFileSync(path.join(r, 'build-info.json'), JSON.stringify({ formato: 1, origem: 'release', versao: nome, commit: null, schema, comportamento, node: process.version, modules: process.versions.modules }, null, 2))
  return r
}
const banco = (schema: number): void => {
  const b = Buffer.alloc(4096)
  b.write('SQLite format 3\0', 0, 'latin1')
  b.writeUInt32BE(schema, 60)
  fs.writeFileSync(path.join(dados, 'timetracker.db'), b, { mode: 0o600 })
}
const schemaAtual = (): number => fs.readFileSync(path.join(dados, 'timetracker.db')).readUInt32BE(60)
/** "Node" de mentira (script sh) que informa a versão e o ABI pedidos ao `node -p` do lançador. */
function nodeFalso(versao: string, abi: string, nome = `node-${versao}-${abi}`): string {
  const f = path.join(base, 'falsos', nome)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, `#!/bin/sh\necho "${versao} ${abi}"\n`, { mode: 0o755 })
  return f
}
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
  // sem Node fixado (<inst>/node) nem --node: recusa sem trocar nada
  assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'a'), '--primeira-instalacao').saida, /node ausente: fixe o Node/)
  assert.equal(alvo('atual'), null)
  // --node incompatível é recusado antes de qualquer troca
  assert.match(rodar('promover.mjs', '--release', path.join(inst, 'releases', 'a'), '--primeira-instalacao', '--node', nodeFalso('22.12.0', '127')).saida, /fora da faixa/)
  assert.equal(alvo('node'), null)
  const r = rodar('promover.mjs', '--release', path.join(inst, 'releases', 'a'), '--primeira-instalacao', '--node', process.execPath)
  assert.equal(r.codigo, 0, r.saida)
  assert.equal(alvo('atual'), 'a')
  assert.equal(fs.readlinkSync(path.join(inst, 'node')), process.execPath)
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
  // -wal com conteúdo (encerramento sem checkpoint): seria aplicado por cima da cópia restaurada → recusa sem tocar
  const banco = path.join(dados, 'timetracker.db')
  fs.writeFileSync(`${banco}-wal`, Buffer.alloc(4096, 1))
  const hashAntes = crypto.createHash('sha256').update(fs.readFileSync(banco)).digest('hex')
  assert.match(rodar('rollback.mjs', '--restaurar-banco', path.join(dados, 'pre-migracao-v10-v11-20260101-000000.db')).saida, /escritas que ainda não foram para o arquivo principal/)
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(banco)).digest('hex'), hashAntes)
  assert.equal(alvo('atual'), 'b', 'nada mudou')
  fs.rmSync(`${banco}-wal`) // (só o teste remove o -wal sintético que ele mesmo criou)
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

describe('lançador: seleção do Node (determinística, compatível com launchd)', () => {
  const lancador = (): string => path.join(inst, 'atual', 'bin', 'rickos-stable')
  // PATH mínimo, como o do launchd (sem o nvm do terminal)
  const qual = (env: Record<string, string> = {}): { codigo: number | null; saida: string; erro: string } => {
    const r = spawnSync(lancador(), ['--qual-node'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', ...env } })
    return { codigo: r.status, saida: r.stdout.trim(), erro: r.stderr }
  }
  const ABI = process.versions.modules

  it('usa o <inst>/node fixado, mesmo com o PATH do launchd', () => {
    assert.deepEqual([qual().codigo, qual().saida], [0, path.join(inst, 'node')])
  })

  it('RICKOS_NODE explícito vence; incompatível é recusado (não cai para outro)', () => {
    const bom = nodeFalso('24.17.0', ABI)
    assert.equal(qual({ RICKOS_NODE: bom }).saida, bom)
    const r = qual({ RICKOS_NODE: nodeFalso('22.12.0', '127') })
    assert.equal(r.codigo, 1)
    assert.match(r.erro, /RICKOS_NODE incompatível: .*fora da faixa/)
  })

  it('link fixado incompatível (versão ou ABI) é recusado com instrução', () => {
    const antes = fs.readlinkSync(path.join(inst, 'node'))
    try {
      fs.rmSync(path.join(inst, 'node'))
      fs.symlinkSync(nodeFalso('24.16.0', '999'), path.join(inst, 'node'))
      const r = qual()
      assert.equal(r.codigo, 1)
      assert.match(r.erro, /ABI 999, o release foi construído com ABI/)
      assert.match(r.erro, /runtime\.mjs --instalacao/)
    } finally {
      fs.rmSync(path.join(inst, 'node'))
      fs.symlinkSync(antes, path.join(inst, 'node'))
    }
  })

  it('link quebrado (Node removido) ou ausente: usa um Node compatível do sistema com AVISO; nenhum → erro explícito', () => {
    const antes = fs.readlinkSync(path.join(inst, 'node'))
    const bin = path.join(base, 'bin-sistema')
    fs.mkdirSync(bin, { recursive: true })
    try {
      fs.rmSync(path.join(inst, 'node'))
      fs.symlinkSync(path.join(base, 'nvm-removido', 'node'), path.join(inst, 'node')) // link quebrado
      // nenhum node no PATH (só versões incompatíveis): erro explícito, sem iniciar
      fs.copyFileSync(nodeFalso('20.11.0', '115'), path.join(bin, 'node'))
      const sem = qual({ PATH: `${bin}:/usr/bin:/bin` })
      if (!fs.existsSync('/opt/homebrew/bin/node') && !fs.existsSync('/usr/local/bin/node')) {
        assert.equal(sem.codigo, 1)
        assert.match(sem.erro, /nenhum Node compatível/)
      }
      // node compatível no PATH: usado, com aviso
      fs.rmSync(path.join(bin, 'node'))
      fs.symlinkSync(process.execPath, path.join(bin, 'node'))
      const com = qual({ PATH: `${bin}:/usr/bin:/bin` })
      assert.equal(com.codigo, 0)
      assert.equal(com.saida, path.join(bin, 'node'))
      assert.match(com.erro, /AVISO: .*ausente ou quebrado/)
    } finally {
      fs.rmSync(path.join(inst, 'node'))
      fs.symlinkSync(antes, path.join(inst, 'node'))
    }
  })

  it('runtime.mjs mostra, recusa incompatível e fixa um Node novo', () => {
    assert.match(rodar('runtime.mjs').saida, /compatível com o release atual/)
    assert.match(rodar('runtime.mjs', '--node', nodeFalso('25.1.0', '141')).saida, /fora da faixa/)
    assert.equal(fs.readlinkSync(path.join(inst, 'node')), process.execPath)
    const r = rodar('runtime.mjs', '--node', process.execPath)
    assert.equal(r.codigo, 0, r.saida)
  })
})

it('migrações por módulo: promover e rollback conferem o CONJUNTO do banco antes de trocar links (mesmo nível não basta)', () => {
  // banco sintético de verdade no nível 54 com uma migração de módulo registrada
  fs.rmSync(path.join(dados, 'timetracker.db'))
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(path.join(dados, 'timetracker.db'))
  db.exec("CREATE TABLE rickos_migracoes (chave TEXT PRIMARY KEY, checksum TEXT, ordem INTEGER); INSERT INTO rickos_migracoes VALUES ('a:0001-x', 'c-x', 1); PRAGMA user_version = 54")
  db.close()
  const comLista = (nome: string, migracoes: { chave: string; checksum: string; deps: string[] }[]): string => {
    const r = release(nome, 54)
    const info = JSON.parse(fs.readFileSync(path.join(r, 'build-info.json'), 'utf8'))
    fs.writeFileSync(path.join(r, 'build-info.json'), JSON.stringify({ ...info, versaoLegada: 53, migracoes }))
    return r
  }
  const X = { chave: 'a:0001-x', checksum: 'c-x', deps: [] }
  const Y = { chave: 'b:0001-y', checksum: 'c-y', deps: [] }
  const atualAntes = alvo('atual')
  const outraLinha = comLista('outra-linha', [Y])
  assert.match(rodar('promover.mjs', '--release', outraLinha).saida, /não é compatível com as migrações por módulo do banco: a:0001-x: aplicada no banco e desconhecida do release/)
  assert.match(rodar('promover.mjs', '--release', comLista('alterada', [{ ...X, checksum: 'outro' }])).saida, /a:0001-x: alterada/)
  assert.equal(alvo('atual'), atualAntes, 'nenhum link trocado')

  const p1 = rodar('promover.mjs', '--release', comLista('linha-a-1', [X]))
  assert.equal(p1.codigo, 0, p1.saida)
  const p2 = rodar('promover.mjs', '--release', comLista('linha-a-2', [X, Y]))
  assert.equal(p2.codigo, 0, p2.saida)
  assert.equal(alvo('anterior'), 'linha-a-1')
  // o anterior passa a ser de outra linha com o mesmo nível: o rollback percebe ANTES de trocar
  comLista('linha-a-1', [Y])
  assert.match(rodar('rollback.mjs').saida, /não abre as migrações por módulo do banco \(a:0001-x: aplicada no banco e desconhecida do release\).*--restaurar-banco/s)
  assert.equal(alvo('atual'), 'linha-a-2')
  assert.equal(alvo('anterior'), 'linha-a-1')
})
