// Substituição segura do banco (server/database/substituicao.ts) e a guarda de operações destrutivas remotas.
// Só bancos sintéticos em pastas temporárias.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import initSqlJs from 'sql.js'
import * as dbm from '../database/db'
import { injetarFalhaDeSubstituicao, substituirBanco } from '../database/substituicao'
import { caminhoDaTrava, estadoDaTrava } from '../database/trava'
import { setConfig } from '../config'

const sha = (b: Uint8Array): string => crypto.createHash('sha256').update(b).digest('hex')
let dir = ''
let arq = ''

async function marcar(valor: string): Promise<void> {
  const db = await dbm.getDb()
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('marca_teste', ?)", [valor])
  dbm.saveDb()
}
async function marcaAtual(): Promise<unknown> {
  return (await dbm.getDb()).exec("SELECT value FROM settings WHERE key = 'marca_teste'")[0]?.values[0][0]
}
/** Bytes do banco atual por cópia consistente (o arquivo principal sozinho não basta no motor nativo, em WAL). */
async function bytesAtuais(): Promise<Buffer> {
  await dbm.getDb()
  const t = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-subst-copia-')), 'c.db')
  dbm.capturarBancoPara(t)
  const b = fs.readFileSync(t)
  fs.rmSync(path.dirname(t), { recursive: true, force: true })
  return b
}
/** Conteúdo lógico (todas as linhas de todas as tabelas) de um arquivo de banco, lido por conexão própria. */
function estadoDe(arquivo: string): string {
  const d = new DatabaseSync(arquivo, { readOnly: true })
  try {
    const t = d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => String(r.name))
    return sha(Buffer.from(JSON.stringify(t.map((n) => [n, d.prepare(`SELECT * FROM "${n}" ORDER BY rowid`).all()]))))
  } finally {
    d.close()
  }
}
/** Banco candidato: cópia do atual com outra marca (mesma versão de schema). */
async function candidato(valor: string): Promise<Buffer> {
  await marcar('temporario')
  const SQL = await initSqlJs()
  const d = new SQL.Database(await bytesAtuais())
  d.run("UPDATE settings SET value = ? WHERE key = 'marca_teste'", [valor])
  const b = Buffer.from(d.export())
  d.close()
  return b
}

before(async () => {
  dbm.closeDb()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-subst-'))
  setConfig({ dataDir: dir })
  await dbm.getDb()
  arq = dbm.dbFilePath()
})
after(() => {
  injetarFalhaDeSubstituicao(null)
  dbm.closeDb()
})

const copiasPre = (): string[] => fs.readdirSync(dir).filter((f) => f.startsWith('pre-substituicao-'))

describe('substituição segura', () => {
  it('candidato válido: troca, cópia pré-operação conferida (600), trava mantida, área temporária limpa', async () => {
    const novo = await candidato('novo')
    await marcar('antigo')
    const antes = estadoDe(arq)
    const r = await substituirBanco(novo, 'importacao')
    assert.equal(r.ok, true, JSON.stringify(r))
    if (!r.ok) return
    assert.equal(await marcaAtual(), 'novo')
    assert.equal(estadoDe(r.copiaAnterior), antes, 'a cópia é exatamente o estado anterior')
    assert.equal(fs.statSync(r.copiaAnterior).mode & 0o777, 0o600)
    assert.equal(estadoDaTrava(arq).situacao, 'propria')
    assert.deepEqual(fs.readdirSync(path.join(dir, 'substituicao')), [])
    assert.ok(r.relatorio.avisos.some((a) => /anexos/.test(a)), 'avisa que o arquivo não traz anexos/chave')
  })

  const recusas: [string, () => Promise<Buffer>, RegExp][] = [
    ['vazio', async () => Buffer.alloc(0), /vazio/],
    ['não é SQLite', async () => Buffer.from('lixo'.repeat(100)), /não é um banco SQLite/],
    [
      'corrompido (página estragada)',
      async () => {
        const b = await candidato('x')
        b.fill(0x5a, 4096, 4096 + 2048)
        return b
      },
      /integrity_check falhou/
    ],
    [
      'schema futuro',
      async () => {
        const b = await candidato('x')
        b.writeUInt32BE(dbm.versaoAlvo() + 1, 60)
        return b
      },
      /mais novo/
    ]
  ]
  for (const [nome, gerar, motivo] of recusas) {
    it(`recusa ${nome} sem tocar no banco atual`, async () => {
      const c = await gerar()
      await marcar('intacto')
      const antes = estadoDe(arq)
      const n = copiasPre().length
      const r = await substituirBanco(c, 'importacao')
      assert.equal(r.ok, false)
      if (r.ok) return
      assert.equal(r.etapa, 'validacao')
      assert.match(r.erro, motivo)
      assert.equal(estadoDe(arq), antes)
      assert.equal(copiasPre().length, n, 'recusa na validação não cria cópia')
      assert.equal(await marcaAtual(), 'intacto')
    })
  }

  it('banco legado (schema antigo) é aceito fora do Stable e migra na reabertura, com órfãos só reportados', async () => {
    const SQL = await initSqlJs()
    const d = new SQL.Database()
    d.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES (\'marca_teste\', \'legado\');')
    d.run('CREATE TABLE pai (id INTEGER PRIMARY KEY); CREATE TABLE filho (id INTEGER PRIMARY KEY, paiId INTEGER REFERENCES pai(id)); INSERT INTO filho VALUES (1, 99);')
    d.run('PRAGMA user_version = 10')
    const r = await substituirBanco(Buffer.from(d.export()), 'importacao')
    d.close()
    assert.equal(r.ok, true, JSON.stringify(r))
    if (!r.ok) return
    assert.deepEqual(r.relatorio.orfaos, { 'filho→pai': 1 })
    assert.equal((await dbm.getDb()).exec('PRAGMA user_version')[0].values[0][0], dbm.versaoAlvo())
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith(`pre-migracao-v10-v${dbm.versaoAlvo()}-`)))
    assert.equal(await marcaAtual(), 'legado')
  })

  for (const etapa of ['copia', 'troca'] as const) {
    it(`falha na etapa "${etapa}": nada é substituído e o banco atual continua utilizável`, async () => {
      const c = await candidato('nao-deve-entrar')
      await marcar('atual')
      const antes = estadoDe(arq)
      injetarFalhaDeSubstituicao(etapa)
      const r = await substituirBanco(c, 'importacao')
      assert.equal(r.ok, false)
      if (r.ok) return
      assert.equal(r.etapa, etapa)
      assert.equal(estadoDe(arq), antes)
      assert.equal(await marcaAtual(), 'atual')
      assert.deepEqual(fs.readdirSync(path.join(dir, 'substituicao')), [])
    })
  }

  it('falha na reabertura: o estado anterior volta da cópia conferida', async () => {
    const c = await candidato('nao-fica')
    await marcar('anterior')
    injetarFalhaDeSubstituicao('reabertura')
    const r = await substituirBanco(c, 'snapshot')
    assert.equal(r.ok, false)
    if (r.ok) return
    assert.equal(r.etapa, 'reabertura')
    assert.equal(r.estadoAnteriorRestaurado, true)
    assert.equal(await marcaAtual(), 'anterior')
    assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
  })

  it('escrita concorrente antes do bloqueio entra na cópia pré-operação; durante o bloqueio é recusada', async () => {
    await marcar('base')
    const c = await candidato('candidato')
    await marcar('base')
    const p = substituirBanco(c, 'importacao')
    await marcar('concorrente') // a validação é assíncrona: esta escrita acontece antes do bloqueio
    const r = await p
    assert.equal(r.ok, true)
    if (!r.ok) return
    const SQL = await initSqlJs()
    const pre = new SQL.Database(fs.readFileSync(r.copiaAnterior))
    assert.equal(pre.exec("SELECT value FROM settings WHERE key = 'marca_teste'")[0].values[0][0], 'concorrente')
    pre.close()
    dbm.bloquearBanco('teste')
    try {
      await assert.rejects(dbm.getDb(), /temporariamente indisponível/)
      assert.throws(() => dbm.saveDb(), /gravação recusada/)
    } finally {
      dbm.bloquearBanco(null)
    }
  })

  it('duas substituições ao mesmo tempo: a segunda é recusada', async () => {
    const c = await candidato('um')
    const [a, b] = await Promise.all([substituirBanco(c, 'importacao'), substituirBanco(c, 'importacao')])
    assert.equal([a.ok, b.ok].filter(Boolean).length, 1)
    assert.match(JSON.stringify([a, b]), /já está em andamento/)
  })

  it('área de uma operação interrompida (processo morto) não atrapalha nem é apagada por outra', async () => {
    const orfa = path.join(dir, 'substituicao', '20000101-000000-dead00')
    fs.mkdirSync(orfa, { recursive: true })
    fs.writeFileSync(path.join(orfa, 'candidato.db'), 'meio caminho')
    const r = await substituirBanco(await candidato('depois-da-interrupcao'), 'importacao')
    assert.equal(r.ok, true)
    assert.ok(fs.existsSync(path.join(orfa, 'candidato.db')))
    assert.ok(fs.existsSync(caminhoDaTrava(arq)))
  })
})
