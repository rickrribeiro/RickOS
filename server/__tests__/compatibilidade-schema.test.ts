// Compatibilidade de schema antes da abertura (server/database/db.ts). Só bancos sintéticos em pastas temporárias.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import initSqlJs from 'sql.js'
import * as dbm from '../database/db'
import { setConfig } from '../config'
import { caminhoDaTrava } from '../database/trava'

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
after(() => dbm.closeDb())

async function bancoNaVersao(v: number): Promise<Buffer> {
  const SQL = await initSqlJs()
  const d = new SQL.Database()
  d.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE coisa_futura (x INTEGER);')
  d.run(`PRAGMA user_version = ${v}`)
  const b = Buffer.from(d.export())
  d.close()
  return b
}

/** Põe `bytes` como timetracker.db numa pasta nova e tenta abrir; devolve o arquivo para conferir. */
async function tentarAbrir(bytes: Buffer): Promise<{ arq: string; dir: string; erro: Error | null }> {
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-compat-'))
  const arq = path.join(dir, 'timetracker.db')
  fs.writeFileSync(arq, bytes)
  setConfig({ dataDir: dir })
  try {
    await dbm.getDb()
    return { arq, dir, erro: null }
  } catch (e) {
    return { arq, dir, erro: e as Error }
  }
}

describe('cabeçalho do arquivo', () => {
  before(() => dbm.prepararMigracoesDeModulos())
  it('reconhece vazio, inválido, truncado e lê user_version', async () => {
    assert.deepEqual(dbm.avaliarCabecalho(Buffer.alloc(0)), { situacao: 'vazio', versao: null })
    assert.equal(dbm.avaliarCabecalho(Buffer.from('não é sqlite'.repeat(20))).situacao, 'invalido')
    assert.equal(dbm.avaliarCabecalho(Buffer.from('SQLite format 3\0')).situacao, 'invalido', 'truncado antes de 100 bytes')
    assert.deepEqual(dbm.avaliarCabecalho(await bancoNaVersao(41)), { situacao: 'ok', versao: 41 })
  })
})

describe('abertura recusa sem alterar nada', () => {
  const casos: [string, () => Promise<Buffer>, RegExp][] = [
    ['schema mais novo', () => bancoNaVersao(dbm.versaoAlvo() + 1), /mais novo que o deste build/],
    ['arquivo vazio', async () => Buffer.alloc(0), /vazio \(0 bytes\)/],
    ['não é SQLite', async () => Buffer.from('lixo '.repeat(500)), /não é um banco SQLite/],
    ['truncado', async () => (await bancoNaVersao(10)).subarray(0, 50), /não é um banco SQLite/],
    [
      'páginas corrompidas',
      async () => {
        const b = await bancoNaVersao(dbm.versaoAlvo())
        b.fill(0xa5, 4096, 4096 + 600) // estraga a 2ª página inteira (o cabeçalho do arquivo fica intacto)
        return b
      },
      /quick_check/
    ]
  ]
  for (const [nome, gerar, erro] of casos) {
    it(nome, async () => {
      const bytes = await gerar()
      const antes = crypto.createHash('sha256').update(bytes).digest('hex') // ANTES da tentativa de abertura
      const { arq, dir, erro: e } = await tentarAbrir(bytes)
      assert.ok(e, 'a abertura deveria falhar')
      assert.match(e.message, erro)
      assert.equal(sha(arq), antes, 'arquivo intacto')
      assert.ok(!fs.existsSync(caminhoDaTrava(arq)), 'sem trava presa')
      assert.deepEqual(fs.readdirSync(dir).filter((f) => f !== 'timetracker.db' && f !== '.rickos-ambiente.json'), [], 'nenhuma cópia, snapshot ou temporário')
    })
  }
})

describe('versões aceitas', () => {
  it('banco na versão atual abre; banco antigo migra em Development (com cópia pré-migração)', async () => {
    // o nível atual só existe com o registro das migrações de módulo: o banco "atual" é o que este build deixou
    const legado = await tentarAbrir(await bancoNaVersao(dbm.VERSAO_LEGADA))
    assert.equal(legado.erro, null)
    dbm.closeDb()
    assert.equal((await tentarAbrir(fs.readFileSync(legado.arq))).erro, null)
    const { erro, dir } = await tentarAbrir(await bancoNaVersao(0))
    assert.equal(erro, null)
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith(`pre-migracao-v0-v${dbm.versaoAlvo()}-`)))
  })

  it('Stable: schema antigo só com a autorização exata do fluxo de promoção', () => {
    const antigo = { situacao: 'ok' as const, versao: dbm.versaoAlvo() - 1 }
    const aut = `v${dbm.versaoAlvo() - 1}-v${dbm.versaoAlvo()}`
    assert.throws(() => dbm.exigirCompatibilidade(antigo, 'stable', ''), /fluxo de promoção/)
    assert.throws(() => dbm.exigirCompatibilidade(antigo, 'stable', 'v1-v2'), /fluxo de promoção/)
    dbm.exigirCompatibilidade(antigo, 'stable', aut)
    dbm.exigirCompatibilidade({ situacao: 'ok', versao: dbm.versaoAlvo() }, 'stable', '')
    assert.throws(() => dbm.exigirCompatibilidade({ situacao: 'ok', versao: dbm.versaoAlvo() + 1 }, 'stable', aut), /mais novo/)
  })
})
