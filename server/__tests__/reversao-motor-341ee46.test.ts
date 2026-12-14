import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { impressaoDoSchema } from '../database/migracoesDeModulos'
import * as nativo from '../database/nativo'

/**
 * Invariante da reversão de motor (Fase 3; docs/operacao/migracoes-por-modulo.md), com o 341ee46 DE VERDADE
 * (degrau 1, sql.js, abre até v53), extraído com `git archive` numa pasta temporária:
 *  - a plataforma da HEAD SEM migração de módulo abre um banco v53 e deixa a mesma versão e o mesmo fingerprint de
 *    schema; `motor-banco reverter --schema-maximo 53` e o 341ee46 continuam funcionando;
 *  - a HEAD com as migrações de módulo DESTE build (desde decisoes:0001-observacao, Fase 6B) leva o banco acima de
 *    v53: o 341ee46 recusa o arquivo SEM tocá-lo, a reversão recusa, e a cópia pré-migração é o caminho de volta.
 * Pulado se o commit não está no clone (ex.: clone raso).
 */
const ROOT = path.resolve(__dirname, '../..')
const DEGRAU1 = '341ee46'
const temCommit = spawnSync('git', ['cat-file', '-e', `${DEGRAU1}^{commit}`], { cwd: ROOT }).status === 0

let base = ''
let antigo = ''

interface Execucao {
  ok: boolean
  saida: string
}

/** Roda `codigo` (CommonJS, via tsx) com a árvore `cwd` e a pasta de dados `dados`, num processo novo. */
function rodar(cwd: string, dados: string, codigo: string, env: Record<string, string> = {}): Execucao {
  const r = spawnSync(process.execPath, ['--import', 'tsx', '-e', codigo], {
    cwd,
    env: { ...process.env, RICKOS_DATA_DIR: dados, RICKOS_ENV: 'development', ...env },
    encoding: 'utf8',
    timeout: 120_000
  })
  return { ok: r.status === 0, saida: `${r.stdout}${r.stderr}` }
}

const ABRIR_E_FECHAR = `const db = require('./server/database/db'); db.getDb().then(() => { db.closeDb(); console.log('aberto') }, (e) => { console.error(String(e && e.message)); process.exit(3) })`
/** A plataforma sem nenhuma migração de módulo (ativação preguiçosa): o que o 341ee46 consegue reabrir. */
const ABRIR_HEAD_SEM_MIGRACOES = `require('./server/database/migracoesDeModulos').usarMigracoesDeModulos([]); ${ABRIR_E_FECHAR}`

function reverter(dados: string, max: number): Execucao {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/motor-banco.ts', 'reverter', '--dados', dados, '--schema-maximo', String(max)], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, env: { ...process.env, RICKOS_ENV: 'development' } })
  return { ok: r.status === 0, saida: `${r.stdout}${r.stderr}` }
}

/** Versão e fingerprint lidos só para leitura (não muda o arquivo). */
function ler(dados: string): { versao: number; impressao: string } {
  const d = nativo.abrir(path.join(dados, 'timetracker.db'), { fk: false, somenteLeitura: true })
  try {
    const b = nativo.bancoSql(d)
    return { versao: Number(b.exec('PRAGMA user_version')[0].values[0][0]), impressao: impressaoDoSchema(b) }
  } finally {
    d.close()
  }
}

/** Bytes de todos os arquivos da pasta (o que "não tocar" quer dizer). */
const fotoDaPasta = (dados: string): Record<string, string> =>
  Object.fromEntries(fs.readdirSync(dados).sort().map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dados, f))).digest('hex')]))

describe(`reversão de motor: HEAD × ${DEGRAU1} real`, { skip: !temCommit && `${DEGRAU1} não está neste clone` }, () => {
  before(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-degrau1-'))
    antigo = path.join(base, 'src')
    fs.mkdirSync(antigo)
    execFileSync('sh', ['-c', `git archive ${DEGRAU1} | tar -x -C "${antigo}"`], { cwd: ROOT })
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(antigo, 'node_modules'))
  })
  after(() => fs.rmSync(base, { recursive: true, force: true }))

  let v53 = { versao: 0, impressao: '' }
  const dados = () => path.join(base, 'dados')

  it(`${DEGRAU1} cria um banco v53`, () => {
    fs.mkdirSync(dados())
    const r = rodar(antigo, dados(), ABRIR_E_FECHAR, { RICKOS_MOTOR_BANCO: '' })
    assert.ok(r.ok, r.saida)
    v53 = ler(dados())
    assert.equal(v53.versao, 53)
  })

  it('a plataforma da HEAD sem migração de módulo abre o banco v53 e deixa a mesma versão e o mesmo fingerprint de schema', () => {
    const r = rodar(ROOT, dados(), ABRIR_HEAD_SEM_MIGRACOES)
    assert.ok(r.ok, r.saida)
    assert.deepEqual(ler(dados()), v53)
  })

  it(`motor-banco reverter --schema-maximo 53 funciona e o ${DEGRAU1} volta a abrir o banco`, () => {
    const rv = reverter(dados(), 53)
    assert.ok(rv.ok, rv.saida)
    const r = rodar(antigo, dados(), ABRIR_E_FECHAR, { RICKOS_MOTOR_BANCO: '' })
    assert.ok(r.ok, r.saida)
    assert.deepEqual(ler(dados()), v53)
  })

  it(`com as migrações de módulo deste build: ${DEGRAU1} recusa sem tocar no arquivo; a reversão recusa; a cópia pré-migração volta`, () => {
    const r = rodar(ROOT, dados(), ABRIR_E_FECHAR)
    assert.ok(r.ok, r.saida)
    assert.match(r.saida, /primeira migração por módulo/)
    const alvo = ler(dados()).versao
    assert.ok(alvo > 53, `nível ${alvo}`)
    const copia = fs.readdirSync(dados()).find((f) => f.startsWith(`pre-migracao-v53-v${alvo}-`))
    assert.ok(copia, 'cópia pré-migração')

    // o motor nativo da HEAD deixa o arquivo em WAL; a foto inclui -wal/-shm se existirem
    const antes = fotoDaPasta(dados())
    const recusa = rodar(antigo, dados(), ABRIR_E_FECHAR, { RICKOS_MOTOR_BANCO: '' })
    assert.ok(!recusa.ok)
    assert.match(recusa.saida, new RegExp(`schema v${alvo}, mais novo que o deste build \\(v53\\)`))
    assert.deepEqual(fotoDaPasta(dados()), antes, `${DEGRAU1} não pode criar, mudar nem apagar arquivo nenhum`)

    const rv = reverter(dados(), 53)
    assert.ok(!rv.ok)
    assert.match(rv.saida, /migração por módulo/)
    const depois = fotoDaPasta(dados())
    assert.deepEqual(depois, antes, `a reversão recusada também não toca em nada: ${JSON.stringify({ antes: Object.keys(antes), depois: Object.keys(depois), mudou: Object.keys(antes).filter((k) => antes[k] !== depois[k]) })}`)

    // caminho de volta documentado: a cópia pré-migração, revertida para o journal clássico, abre no 341ee46
    const volta = path.join(base, 'volta')
    fs.mkdirSync(volta)
    fs.copyFileSync(path.join(dados(), copia!), path.join(volta, 'timetracker.db'))
    const rv2 = reverter(volta, 53)
    assert.ok(rv2.ok, rv2.saida)
    const r2 = rodar(antigo, volta, ABRIR_E_FECHAR, { RICKOS_MOTOR_BANCO: '' })
    assert.ok(r2.ok, r2.saida)
    assert.deepEqual(ler(volta), v53)
  })
})
