import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, before, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import type { BancoSql } from '../database/bancoSql'
import {
  aplicadas,
  checksumDaMigracao,
  ErroDeMigracao,
  impressaoDoSchema,
  normalizarSql,
  ordenarMigracoes,
  TABELA_REGISTRO,
  usarMigracoesDeModulos,
  type MigracoesDoModulo
} from '../database/migracoesDeModulos'

/**
 * Migrações por módulo (Fase 3, entrega 3.7; docs/operacao/migracoes-por-modulo.md). Roda nos dois motores
 * (`npm test` e `npm run test:sqljs`). Tudo em pastas temporárias com dados sintéticos.
 */
const ROOT = path.resolve(__dirname, '../..')
const NATIVO = dbm.motorDoBanco() === 'nativo'
const L = dbm.VERSAO_LEGADA

const filmes: MigracoesDoModulo = {
  modulo: 'filmes',
  migracoes: [
    { id: '0001-tabela', descricao: 'tabela de teste', sql: ['CREATE TABLE teste_filmes (id INTEGER PRIMARY KEY, titulo TEXT NOT NULL)'] },
    { id: '0002-indice', descricao: 'índice', sql: ['CREATE INDEX idx_teste_filmes_titulo ON teste_filmes(titulo)'] }
  ]
}
const notas: MigracoesDoModulo = {
  modulo: 'notas',
  migracoes: [{ id: '0001-tabela', descricao: 'nota por filme', sql: ['CREATE TABLE teste_notas (filmeId INTEGER REFERENCES teste_filmes(id), nota INTEGER)'], dependeDe: ['filmes:0001-tabela'] }]
}

const nivel = (b: BancoSql): number => Number(b.exec('PRAGMA user_version')[0].values[0][0])
const tabelas = (b: BancoSql): string[] =>
  (b.exec("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")[0]?.values ?? []).map((r) => String(r[0]))

let pasta = ''
async function abrir(dir: string, mods: MigracoesDoModulo[] | null): Promise<BancoSql> {
  dbm.closeDb()
  usarMigracoesDeModulos(mods ?? [])
  setConfig({ dataDir: dir })
  return dbm.getDb()
}
const novaPasta = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-migmod-'))

describe('migrações por módulo', () => {
  before(() => {
    pasta = novaPasta()
  })
  afterEach(() => dbm.closeDb())
  after(() => {
    usarMigracoesDeModulos(null)
    fs.rmSync(pasta, { recursive: true, force: true })
  })

  it('ativação preguiçosa: sem migração de módulo, banco v53 reaberto fica igual (nível, fingerprint, sem registro)', async () => {
    const dir = novaPasta()
    let b = await abrir(dir, null)
    const antes = { nivel: nivel(b), impressao: impressaoDoSchema(b) }
    assert.equal(antes.nivel, L)
    assert.ok(!tabelas(b).includes(TABELA_REGISTRO))
    b = await abrir(dir, null)
    assert.deepEqual({ nivel: nivel(b), impressao: impressaoDoSchema(b) }, antes)
    assert.ok(!tabelas(b).includes(TABELA_REGISTRO))
    assert.equal(dbm.versaoAlvo(), L)
    assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith('pre-migracao-')), 'nada mudou: nenhuma cópia pré-migração')
  })

  it('banco existente v53: aplica as pendentes em ordem, sobe o nível, registra e faz a cópia pré-migração com aviso', async () => {
    const dir = novaPasta()
    await abrir(dir, null)
    const avisos: string[] = []
    const warn = console.warn
    console.warn = (...a: unknown[]) => void avisos.push(a.join(' '))
    try {
      const b = await abrir(dir, [filmes, notas])
      assert.equal(nivel(b), L + 3)
      assert.equal(dbm.versaoAlvo(), L + 3)
      assert.deepEqual(aplicadas(b).map((a) => a.chave), ['filmes:0001-tabela', 'filmes:0002-indice', 'notas:0001-tabela'])
      assert.ok(tabelas(b).includes('teste_notas'))
    } finally {
      console.warn = warn
    }
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith(`pre-migracao-v${L}-v${L + 3}-`)), 'cópia pré-migração')
    assert.ok(avisos.some((a) => /primeira migração por módulo/.test(a) && /341ee46/.test(a)), 'aviso de fim da reversão de motor')
    // reabrir com as mesmas migrações: nada muda
    const b = await abrir(dir, [filmes, notas])
    assert.equal(nivel(b), L + 3)
    assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('pre-migracao-')).length, 1)
  })

  it('banco novo também passa pelas migrações; uma nova depois só aplica a nova', async () => {
    const dir = novaPasta()
    let b = await abrir(dir, [filmes])
    assert.equal(nivel(b), L + 2)
    b = await abrir(dir, [filmes, notas])
    assert.equal(nivel(b), L + 3)
    assert.deepEqual(
      (b.exec(`SELECT chave, ordem, nivel FROM ${TABELA_REGISTRO} ORDER BY ordem`)[0].values as unknown[][]).map((r) => r.join(' ')),
      [`filmes:0001-tabela 1 ${L + 1}`, `filmes:0002-indice 2 ${L + 2}`, `notas:0001-tabela 3 ${L + 3}`]
    )
  })

  it('falha no meio: nada aplicado (nível, schema e registro intactos), sem cópia; corrigida, aplica', async () => {
    const dir = novaPasta()
    let b = await abrir(dir, null)
    const antes = impressaoDoSchema(b)
    const quebrada: MigracoesDoModulo = { modulo: 'filmes', migracoes: [filmes.migracoes[0], { id: '0002-indice', descricao: 'x', sql: ['CREATE INDEX idx_x ON tabela_que_nao_existe(x)'] }] }
    await assert.rejects(abrir(dir, [quebrada]), (e: Error) => e instanceof ErroDeMigracao && /filmes:0002-indice falhou/.test(e.message))
    b = await abrir(dir, null)
    assert.equal(nivel(b), L)
    assert.equal(impressaoDoSchema(b), antes, 'a primeira migração (que funcionou) também foi desfeita')
    assert.ok(!fs.readdirSync(dir).some((f) => f.startsWith('pre-migracao-')))
    b = await abrir(dir, [filmes])
    assert.equal(nivel(b), L + 2)
  })

  it('banco de um build mais novo (migração desconhecida) ou com migração alterada: recusa sem gravar', async () => {
    const dir = novaPasta()
    await abrir(dir, [filmes, notas])
    dbm.closeDb()
    const arq = path.join(dir, 'timetracker.db')
    const foto = (): string => JSON.stringify([fs.statSync(arq).size, fs.readdirSync(dir).sort()])
    const antes = foto()
    // build mais antigo (menos migrações): o cabeçalho já recusa
    await assert.rejects(abrir(dir, [filmes]), /schema v\d+, mais novo que o deste build/)
    // mesmo nível, outro conjunto (outra linha de desenvolvimento): o registro recusa antes de gravar
    const outro: MigracoesDoModulo = { modulo: 'outro', migracoes: [{ id: '0001-x', descricao: '', sql: ['CREATE TABLE teste_outro (x INTEGER)'] }] }
    await assert.rejects(abrir(dir, [filmes, outro]), /migração\(ões\) que este build não conhece \(notas:0001-tabela\)/)
    const alterada: MigracoesDoModulo = { modulo: 'filmes', migracoes: [{ ...filmes.migracoes[0], sql: ['CREATE TABLE teste_filmes (id INTEGER PRIMARY KEY, titulo TEXT)'] }, filmes.migracoes[1]] }
    await assert.rejects(abrir(dir, [alterada, notas]), /alterada\(s\) depois de aplicada\(s\): filmes:0001-tabela/)
    dbm.closeDb()
    assert.equal(foto(), antes)
    // reformatar (espaços, quebras, comentários, maiúsculas) não é alterar
    const reformatada: MigracoesDoModulo = {
      modulo: 'filmes',
      migracoes: [{ ...filmes.migracoes[0], sql: ['-- tabela\ncreate table TESTE_FILMES (\n  id integer primary key,\n  titulo text not null\n);'] }, filmes.migracoes[1]]
    }
    const b = await abrir(dir, [reformatada, notas])
    assert.equal(nivel(b), L + 3)
  })

  it('migração que deixaria violação de chave estrangeira é recusada inteira', async () => {
    const dir = novaPasta()
    await abrir(dir, [filmes])
    const orfa: MigracoesDoModulo = { modulo: 'notas', migracoes: [{ ...notas.migracoes[0], sql: [notas.migracoes[0].sql[0], 'INSERT INTO teste_notas (filmeId, nota) VALUES (999, 5)'] }] }
    // com as FKs ligadas na abertura o INSERT já falha; com elas desligadas, a contagem de foreign_key_check recusa
    await assert.rejects(abrir(dir, [filmes, orfa]), /FOREIGN KEY constraint failed|violação\(ões\) de chave estrangeira/)
    const b = await abrir(dir, [filmes])
    assert.equal(nivel(b), L + 2)
    assert.ok(!tabelas(b).includes('teste_notas'))
  })

  it('rollback: a cópia pré-migração abre de novo num build sem as migrações', async () => {
    const dir = novaPasta()
    await abrir(dir, null)
    await abrir(dir, [filmes])
    dbm.closeDb()
    const copia = fs.readdirSync(dir).find((f) => f.startsWith(`pre-migracao-v${L}-v${L + 2}-`))!
    const volta = novaPasta()
    fs.copyFileSync(path.join(dir, copia), path.join(volta, 'timetracker.db'))
    const b = await abrir(volta, null)
    assert.equal(nivel(b), L)
    assert.ok(!tabelas(b).includes('teste_filmes'))
  })

  it('reversão de motor recusa banco acima de v53 e explica que a migração por módulo fechou esse caminho', { skip: !NATIVO && 'reversão parte do motor nativo' }, async () => {
    const dir = novaPasta()
    await abrir(dir, [filmes])
    dbm.closeDb()
    const conv = await import('../database/conversao')
    await assert.rejects(conv.reverterParaSqlJs(dir, { schemaMaximo: L }), /passo 3 .*migração por módulo.*cópia pré-migração/)
  })

  it('interrupção no meio (processo morto com SIGKILL durante a migração): banco volta consistente e migra depois', { skip: !NATIVO && 'só o nativo grava durante a abertura' }, async () => {
    const dir = novaPasta()
    await abrir(dir, null)
    dbm.closeDb()
    // migração lenta (CTE recursiva) para dar tempo de matar o processo no meio dela
    const lenta = JSON.stringify([{ modulo: 'filmes', migracoes: [{ id: '0001-lenta', descricao: 'lenta', sql: ['CREATE TABLE teste_lenta (x INTEGER)', 'INSERT INTO teste_lenta WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 5000000) SELECT x FROM c'] }] }])
    const codigo = `
      const m = require('./server/database/migracoesDeModulos'); const c = require('./server/config'); const db = require('./server/database/db')
      m.usarMigracoesDeModulos(JSON.parse(process.env.MIGRACOES)); c.setConfig({ dataDir: process.env.PASTA })
      process.stdout.write('abrindo\\n'); db.getDb().then(() => process.stdout.write('terminou\\n'))`
    const filho = spawn(process.execPath, ['--import', 'tsx', '-e', codigo], { cwd: ROOT, env: { ...process.env, MIGRACOES: lenta, PASTA: dir, RICKOS_MOTOR_BANCO: 'nativo' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let saida = ''
    filho.stdout.on('data', (d) => (saida += String(d)))
    filho.stderr.on('data', (d) => (saida += String(d)))
    // espera a abertura começar e a migração lenta estar rodando (a cópia pré-migração sai antes dela)
    const inicio = Date.now()
    while (!fs.readdirSync(dir).some((f) => f.startsWith('pre-migracao-')) && Date.now() - inicio < 60_000) await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => setTimeout(r, 300))
    filho.kill('SIGKILL')
    await new Promise((r) => filho.on('exit', r))
    assert.ok(!saida.includes('terminou'), `a migração tinha de estar no meio quando o processo morreu: ${saida.slice(0, 300)}`)
    // a trava do processo morto é retomada; a transação desfeita não deixou nada
    let b = await abrir(dir, null)
    assert.equal(nivel(b), L)
    assert.ok(!tabelas(b).includes('teste_lenta') && !tabelas(b).includes(TABELA_REGISTRO))
    b = await abrir(dir, [filmes])
    assert.equal(nivel(b), L + 2)
  })
})

describe('migrações por módulo · ordem, validação e checksum (puro)', () => {
  it('ordem determinística: dependência entre módulos manda; o resto segue módulo e posição', () => {
    const tarde: MigracoesDoModulo = { modulo: 'agenda', migracoes: [{ id: '0001-depois-de-notas', descricao: '', sql: ['CREATE TABLE a (x)'], dependeDe: ['notas:0001-tabela'] }, { id: '0002-livre', descricao: '', sql: ['CREATE TABLE b (x)'] }] }
    const ordem = (l: MigracoesDoModulo[]) => ordenarMigracoes(l).map((m) => m.chave)
    assert.deepEqual(ordem([tarde, filmes, notas]), ['filmes:0001-tabela', 'filmes:0002-indice', 'notas:0001-tabela', 'agenda:0001-depois-de-notas', 'agenda:0002-livre'])
  })

  it('recusa definições inválidas (violações plantadas)', () => {
    const recusa = (l: MigracoesDoModulo[], re: RegExp) => assert.throws(() => ordenarMigracoes(l), (e: unknown) => e instanceof ErroDeMigracao && re.test(e.message))
    const m = (id: string, sql: string[], dependeDe?: string[]) => ({ id, descricao: '', sql, dependeDe })
    recusa([{ modulo: 'a', migracoes: [m('x', ['CREATE TABLE t (x)']), m('x', ['CREATE TABLE u (x)'])] }], /a:x: declarada duas vezes/)
    recusa([{ modulo: 'a', migracoes: [m('Mau_Id', ['CREATE TABLE t (x)'])] }], /id inválido/)
    recusa([{ modulo: 'a', migracoes: [m('x', ['CREATE TABLE t (x)'], ['b:y'])] }], /depende de b:y, que não existe/)
    recusa([{ modulo: 'a', migracoes: [m('x', ['CREATE TABLE t (x)'], ['b:y'])] }, { modulo: 'b', migracoes: [m('y', ['CREATE TABLE u (x)'], ['a:x'])] }], /ciclo de dependências/)
    for (const proibido of ['BEGIN', 'COMMIT', 'PRAGMA user_version = 99', 'PRAGMA foreign_keys = OFF', 'ATTACH DATABASE "x" AS y', 'VACUUM'])
      recusa([{ modulo: 'a', migracoes: [m('x', [proibido])] }], /comando proibido/)
    recusa([{ modulo: 'a', migracoes: [m('x', ['CREATE TABLE t (x); DROP TABLE settings'])] }], /um comando por item/)
    recusa([{ modulo: 'a', migracoes: [m('x', [])] }], /sem comandos/)
    // ';' no corpo de trigger não é separador
    assert.doesNotThrow(() => ordenarMigracoes([{ modulo: 'a', migracoes: [m('x', ["CREATE TRIGGER t AFTER INSERT ON settings BEGIN DELETE FROM settings WHERE key = 'y'; END"])] }]))
    // ';' dentro de texto não é separador
    assert.doesNotThrow(() => ordenarMigracoes([{ modulo: 'a', migracoes: [m('x', ["INSERT INTO settings (key, value) VALUES ('a', 'b;c')"])] }]))
  })

  it('checksum ignora reformatação, mas não mudança de conteúdo nem de texto entre aspas', () => {
    const c = (sql: string) => checksumDaMigracao({ id: 'x', descricao: '', sql: [sql] })
    const base = c('CREATE TABLE t (id INTEGER PRIMARY KEY, nome TEXT)')
    assert.equal(c('create  table T(\n  id integer primary key , -- chave\n  nome text /* livre */\n);'), base)
    assert.notEqual(c('CREATE TABLE t (id INTEGER PRIMARY KEY, nome TEXT NOT NULL)'), base)
    assert.notEqual(normalizarSql("INSERT INTO s VALUES ('A b')"), normalizarSql("INSERT INTO s VALUES ('a  b')"))
    assert.equal(normalizarSql("INSERT INTO s VALUES ('It''s  --  ok')"), "insert into s values('It''s  --  ok')")
  })
})

describe('migrações por módulo · lista real dos manifestos', () => {
  it('a lista vem dos manifestos registrados e é válida (hoje: nenhuma migração de módulo)', async () => {
    usarMigracoesDeModulos(null)
    await dbm.prepararMigracoesDeModulos()
    const { modulosDoServidor } = await import('../modulos')
    const declaradas = modulosDoServidor().flatMap((m) => (m.migracoes ?? []).map((x) => `${m.id}:${x.id}`))
    assert.equal(dbm.versaoAlvo(), L + declaradas.length)
  })
})

