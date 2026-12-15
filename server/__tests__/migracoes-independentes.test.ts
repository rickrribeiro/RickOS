import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { setConfig } from '../config'
import type { BancoSql } from '../database/bancoSql'
import * as dbm from '../database/db'
import { migracoesDeModulos, usarMigracoesDeModulos, type MigracaoDeModulo, type MigracoesDoModulo } from '../database/migracoesDeModulos'

/**
 * Migrações desenvolvidas em módulos distintos não precisam formar um prefixo da ordem canônica: dois bancos que
 * chegaram ao MESMO nível por migrações diferentes são atualizados por um build que contém as duas. O que se exige
 * é o conjunto: identidades e checksums conhecidos, dependências aplicadas e histórico preservado; o nível
 * (`user_version`) sozinho não basta. Os scripts do Stable conferem o mesmo antes de trocar de build.
 */
const L = dbm.VERSAO_LEGADA
const X: MigracaoDeModulo = { id: '0001-x', descricao: '', sql: ['CREATE TABLE teste_x (id INTEGER PRIMARY KEY, v TEXT)', "INSERT INTO teste_x (v) VALUES ('x1'), ('x2')"] }
const Y: MigracaoDeModulo = { id: '0001-y', descricao: '', sql: ['CREATE TABLE teste_y (id INTEGER PRIMARY KEY, v TEXT)', "INSERT INTO teste_y (v) VALUES ('y1')"] }
const so = (mod: string, ...m: MigracaoDeModulo[]): MigracoesDoModulo => ({ modulo: mod, migracoes: m })

async function abrir(dir: string, mods: MigracoesDoModulo[]): Promise<BancoSql> {
  dbm.closeDb()
  usarMigracoesDeModulos(mods)
  setConfig({ dataDir: dir })
  return dbm.getDb()
}
const nivel = (b: BancoSql): number => Number(b.exec('PRAGMA user_version')[0].values[0][0])
const registro = (b: BancoSql): string[] => (b.exec('SELECT chave FROM rickos_migracoes ORDER BY ordem')[0]?.values ?? []).map((r) => String(r[0]))
const linhas = (b: BancoSql, t: string): unknown[][] => b.exec(`SELECT v FROM ${t} ORDER BY id`)[0]?.values ?? []
const nova = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-migind-'))

/** Dois bancos no nível L+1: A com a migração do módulo a, B com a do módulo b (builds de linhas diferentes). */
async function doisBancos(): Promise<{ a: string; b: string }> {
  const a = nova()
  assert.equal(nivel(await abrir(a, [so('a', X)])), L + 1)
  const b = nova()
  assert.equal(nivel(await abrir(b, [so('b', Y)])), L + 1)
  dbm.closeDb()
  return { a, b }
}

describe('migrações por módulo independentes', () => {
  afterEach(() => {
    dbm.closeDb()
    usarMigracoesDeModulos(null)
  })

  it('dois bancos no mesmo nível por migrações diferentes: o build com as duas atualiza cada um e preserva o histórico', async () => {
    const { a, b } = await doisBancos()
    const ambas = [so('a', X), so('b', Y)]
    const ba = await abrir(a, ambas)
    assert.equal(nivel(ba), L + 2)
    assert.deepEqual(registro(ba), ['a:0001-x', 'b:0001-y'])
    assert.deepEqual(linhas(ba, 'teste_x'), [['x1'], ['x2']])
    const bb = await abrir(b, ambas)
    assert.equal(nivel(bb), L + 2)
    assert.deepEqual(registro(bb), ['b:0001-y', 'a:0001-x'], 'o histórico aplicado fica na ordem em que aconteceu, não na canônica')
    assert.deepEqual(linhas(bb, 'teste_y'), [['y1']])
    assert.deepEqual(linhas(bb, 'teste_x'), [['x1'], ['x2']])
  })

  it('mesmo nível não basta: o build de uma linha recusa o banco da outra sem gravar', async () => {
    const { b } = await doisBancos()
    const antes = fs.readFileSync(path.join(b, 'timetracker.db'))
    await assert.rejects(abrir(b, [so('a', X)]), /migração\(ões\) que este build não conhece \(b:0001-y\)/)
    assert.deepEqual(fs.readFileSync(path.join(b, 'timetracker.db')), antes)
  })

  it('aplicada sem a dependência que o build declara: recusa (a pendente rodaria depois de quem depende dela)', async () => {
    const { b } = await doisBancos()
    await assert.rejects(abrir(b, [so('a', X), so('b', { ...Y, dependeDe: ['a:0001-x'] })]), /sem a dependência aplicada \(b:0001-y → a:0001-x\)/)
  })

  it('identidade estável e checksum confiável: mudar o SQL de uma aplicada recusa; reformatar não', async () => {
    const { a } = await doisBancos()
    await assert.rejects(abrir(a, [so('a', { ...X, sql: [X.sql[0], "INSERT INTO teste_x (v) VALUES ('outro')"] })]), /alterada/)
    const reformatada = { ...X, sql: ['create table  teste_x (\n  id integer primary key,\n  v text\n)', "insert into teste_x (v) values ('x1'), ('x2');"] }
    assert.equal(nivel(await abrir(a, [so('a', reformatada)])), L + 1)
  })
})

describe('Stable: conferência do conjunto antes de trocar de build (scripts/stable/comum.mjs)', () => {
  type Info = { schema: number; versaoLegada?: number; migracoes?: { chave: string; checksum: string; deps: string[] }[] }
  const carregar = (): Promise<{ migracoesDoBanco(arq: string, legada?: number): { chave: string; checksum: string }[]; problemasDoConjunto(a: { chave: string; checksum: string }[], info: Info): string[]; VERSAO_LEGADA_PADRAO: number }> =>
    import(path.resolve(__dirname, '..', '..', 'scripts', 'stable', 'comum.mjs'))
  const infoDe = (mods: MigracoesDoModulo[]): Info => {
    usarMigracoesDeModulos(mods)
    const migracoes = migracoesDeModulos().map((m) => ({ chave: m.chave, checksum: m.checksum, deps: m.deps }))
    usarMigracoesDeModulos(null)
    return { schema: L + migracoes.length, versaoLegada: L, migracoes }
  }

  afterEach(() => {
    dbm.closeDb()
    usarMigracoesDeModulos(null)
  })

  it('o padrão dos scripts é o nível legado do banco', async () => {
    assert.equal((await carregar()).VERSAO_LEGADA_PADRAO, L)
  })

  it('lê o registro em somente leitura e confere conjunto, checksum e dependências; nível legado não abre o arquivo', async () => {
    const { migracoesDoBanco, problemasDoConjunto } = await carregar()
    const { a, b } = await doisBancos()
    const arqB = path.join(b, 'timetracker.db')
    const antes = fs.readFileSync(arqB)
    const aplicadasB = migracoesDoBanco(arqB, L)
    assert.deepEqual(fs.readFileSync(arqB), antes, 'leitura não grava')
    assert.deepEqual(aplicadasB.map((x) => x.chave), ['b:0001-y'])

    assert.deepEqual(problemasDoConjunto(aplicadasB, infoDe([so('a', X), so('b', Y)])), [], 'build com as duas abre')
    assert.match(problemasDoConjunto(aplicadasB, infoDe([so('a', X)])).join(), /b:0001-y: aplicada no banco e desconhecida do release/, 'mesmo nível, outro conjunto')
    assert.match(problemasDoConjunto(aplicadasB, infoDe([so('b', { ...Y, sql: ['CREATE TABLE teste_y (id INTEGER PRIMARY KEY)'] })])).join(), /alterada/)
    assert.match(problemasDoConjunto(aplicadasB, infoDe([so('a', X), so('b', { ...Y, dependeDe: ['a:0001-x'] })])).join(), /sem a dependência a:0001-x/)
    assert.match(problemasDoConjunto(aplicadasB, { schema: L }).join(), /não traz a lista/, 'release antigo sem lista não confere banco com migrações')
    assert.deepEqual(problemasDoConjunto(migracoesDoBanco(path.join(a, 'timetracker.db'), L), infoDe([so('a', X)])), [])

    // nível legado: não abre o arquivo (nem precisa ser um banco de verdade)
    const falso = path.join(nova(), 'timetracker.db')
    const h = Buffer.alloc(100)
    h.write('SQLite format 3\0', 0, 'latin1')
    h.writeUInt32BE(L, 60)
    fs.writeFileSync(falso, h)
    assert.deepEqual(migracoesDoBanco(falso, L), [])
  })
})
