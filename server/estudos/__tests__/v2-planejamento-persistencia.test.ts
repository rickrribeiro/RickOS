import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Migração do planejamento por fases em BANCO DESCARTÁVEL (pasta temporária; o real nunca é tocado):
 * gate por flag, guarda fail-closed + cópia pré-migração, chaves estrangeiras, índices e unicidade,
 * imutabilidade das partes, reabertura (reinício) e exportação/restauração do arquivo.
 */
const dir = isolateDb('planejamento-migracao')
const arquivo = path.join(dir, 'timetracker.db')
const shaArq = (): string => crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let dbm: typeof import('../../database/db')
const tabelas = async (): Promise<string[]> => ((await dbm.getDb()).exec("SELECT name FROM sqlite_master WHERE name LIKE '%study_v2_plan%' AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values ?? []).map((v) => String(v[0]))

before(async () => {
  delete process.env.RICKOS_PLANEJAMENTO_HIERARQUICO
  delete process.env.RICKOS_AUTORIZAR_MIGRACAO
  dbm = await import('../../database/db')
})

describe('planejamento · migração gated (banco descartável)', () => {
  it('sem a flag: nenhum objeto novo (é assim que o banco real continua)', async () => {
    await dbm.getDb()
    assert.deepEqual(await tabelas(), [])
    dbm.closeDb()
  })

  it('com a flag num banco EXISTENTE: a guarda recusa sem autorização e não grava o arquivo', async () => {
    process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
    const antes = shaArq()
    await assert.rejects(dbm.getDb(), /Migração não autorizada: .*:(\d+)->\1 \(14 objeto\(s\) novo\(s\)\)/)
    assert.equal(shaArq(), antes)
  })

  it('autorização exata: cria tabelas, índices e gatilhos; faz a cópia pré-migração; preserva os dados', async () => {
    process.env.RICKOS_AUTORIZAR_MIGRACAO = dbm.autorizacaoMigracao(arquivo, dbm.VERSAO_ALVO, dbm.VERSAO_ALVO)
    const db = await dbm.getDb()
    delete process.env.RICKOS_AUTORIZAR_MIGRACAO
    assert.deepEqual(await tabelas(), ['idx_study_v2_plan_parts_cache', 'idx_study_v2_plans_topic', 'study_v2_plan_parts', 'study_v2_plans', 'trg_study_v2_plan_parts_cascata', 'trg_study_v2_plan_parts_fk', 'trg_study_v2_plan_parts_imutavel', 'trg_study_v2_plan_parts_run_nulo', 'trg_study_v2_plan_parts_status', 'trg_study_v2_plans_cascata', 'trg_study_v2_plans_curriculo_nulo', 'trg_study_v2_plans_fk', 'ux_study_v2_plan_parts_vigente', 'ux_study_v2_plans_ativo'].filter((n) => !n.startsWith('sqlite_')))
    assert.ok(fs.readdirSync(fs.realpathSync(dir)).some((f) => new RegExp(`^pre-migracao-v${dbm.VERSAO_ALVO}-v${dbm.VERSAO_ALVO}-\\d{8}-\\d{6}\\.db$`).test(f)))
    const fks = (t: string): string[] => (db.exec(`PRAGMA foreign_key_list(${t})`)[0]?.values ?? []).map((v) => `${v[3]}→${v[2]}.${v[4]} ${v[6]}`).sort()
    assert.deepEqual(fks('study_v2_plans'), ['curriculumId→study_v2_curricula.id SET NULL', 'topicId→study_topics.id CASCADE'])
    assert.deepEqual(fks('study_v2_plan_parts'), ['planId→study_v2_plans.id CASCADE', 'runId→study_v2_runs.id SET NULL'])
  })

  it('unicidade: um plano ativo por tópico; uma parte vigente por (plano, tipo, fase); seq único', async () => {
    const db = await dbm.getDb()
    db.run("INSERT INTO study_topics (name, status, createdAt) VALUES ('t', 'studying', 'x')")
    const topic = db.exec('SELECT last_insert_rowid()')[0].values[0][0] as number
    const plano = (uid: string, status = 'ativo'): void => void db.run(`INSERT INTO study_v2_plans (uid, topicId, status, plannerPromptId, designerPromptId, inputSha256, createdAt, updatedAt) VALUES ('${uid}', ${topic}, '${status}', 'p', 'd', 'h', 'x', 'x')`)
    plano('pl_a')
    assert.throws(() => plano('pl_b'), /UNIQUE/)
    plano('pl_c', 'arquivado')
    const planId = db.exec("SELECT id FROM study_v2_plans WHERE uid = 'pl_a'")[0].values[0][0] as number
    const parte = (uid: string, seq: number, status = 'vigente', phase = 'F1'): void => void db.run(`INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, content, contentSha256, createdAt) VALUES ('${uid}', ${planId}, 'fase', '${phase}', ${seq}, '${status}', 'ia', '{}', 'h', 'x')`)
    parte('pp_1', 1)
    assert.throws(() => parte('pp_2', 2), /UNIQUE/, 'duas vigentes na mesma fase')
    assert.throws(() => parte('pp_3', 1, 'substituida'), /UNIQUE/, 'seq repetido')
    parte('pp_4', 1, 'vigente', 'F2')
    assert.throws(() => db.run("INSERT INTO study_v2_plan_parts (uid, planId, kind, seq, status, origin, content, contentSha256, createdAt) VALUES ('pp_5', 999999, 'mapa', 1, 'vigente', 'ia', '{}', 'h', 'x')"), /FOREIGN KEY/)
    assert.throws(() => db.run("INSERT INTO study_v2_plans (uid, topicId, plannerPromptId, designerPromptId, inputSha256, createdAt, updatedAt) VALUES ('pl_x', 999999, 'p', 'd', 'h', 'x', 'x')"), /FOREIGN KEY/)
    // o pragma do app fica desligado depois de qualquer saveDb (achado anterior a esta mudança): a integridade vem dos gatilhos
    assert.equal(db.exec('PRAGMA foreign_keys')[0].values[0][0], 0)
  })

  it('partes concluídas são imutáveis; só o status avança (vigente → substituida/invalidada)', async () => {
    const db = await dbm.getDb()
    assert.throws(() => db.run("UPDATE study_v2_plan_parts SET content = '{\"x\":1}' WHERE uid = 'pp_1'"), /imutável/)
    assert.throws(() => db.run("UPDATE study_v2_plan_parts SET inputHash = 'outro' WHERE uid = 'pp_1'"), /imutável/)
    db.run("UPDATE study_v2_plan_parts SET status = 'substituida' WHERE uid = 'pp_1'")
    assert.throws(() => db.run("UPDATE study_v2_plan_parts SET status = 'vigente' WHERE uid = 'pp_1'"), /transição/)
    db.run("UPDATE study_v2_plan_parts SET status = 'invalidada' WHERE uid = 'pp_4'")
    assert.throws(() => db.run("UPDATE study_v2_plan_parts SET status = 'substituida' WHERE uid = 'pp_4'"), /transição/)
  })

  it('reinício: reabrir não exige nova autorização e preserva planos e partes', async () => {
    dbm.saveDb()
    dbm.closeDb()
    const db = await dbm.getDb()
    assert.equal(db.exec('SELECT COUNT(*) FROM study_v2_plan_parts')[0].values[0][0], 2)
    assert.equal(db.exec("SELECT status FROM study_v2_plan_parts WHERE uid = 'pp_1'")[0].values[0][0], 'substituida')
  })

  it('exportação e restauração do arquivo: os dados do plano voltam íntegros; gatilhos continuam valendo', async () => {
    const db = await dbm.getDb()
    const bytes = Buffer.from(db.export())
    db.run("DELETE FROM study_v2_plans WHERE uid = 'pl_a'")
    assert.equal(db.exec('SELECT COUNT(*) FROM study_v2_plan_parts')[0].values[0][0], 0, 'cascata do plano')
    dbm.replaceDbFile(bytes)
    const r = await dbm.getDb()
    assert.equal(r.exec('SELECT COUNT(*) FROM study_v2_plan_parts')[0].values[0][0], 2)
    assert.throws(() => r.run("UPDATE study_v2_plan_parts SET content = 'x' WHERE uid = 'pp_1'"), /imutável/)
    const backup = dbm.backupDbFile('backup-teste')
    assert.ok(backup && fs.existsSync(backup))
  })
})
