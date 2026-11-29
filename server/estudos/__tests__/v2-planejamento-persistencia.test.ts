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
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
  delete process.env.RICKOS_PLANEJAMENTO_HIERARQUICO
  delete process.env.RICKOS_AUTORIZAR_MIGRACAO
  dbm = await import('../../database/db')
})

describe('planejamento · migração gated (banco descartável)', () => {
  it('a flag do planejamento sem a integridade referencial é recusada na abertura', async () => {
    const { exigirIntegridadeParaPlanejamento } = await import('../../database/schemaPlanejamento')
    process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
    assert.throws(() => exigirIntegridadeParaPlanejamento(false), /exige RICKOS_INTEGRIDADE_REFERENCIAL=1/)
    exigirIntegridadeParaPlanejamento(true)
    delete process.env.RICKOS_PLANEJAMENTO_HIERARQUICO
  })

  it('sem a flag: nenhum objeto novo (é assim que o banco real continua)', async () => {
    await dbm.getDb()
    assert.deepEqual(await tabelas(), [])
    dbm.closeDb()
  })

  it('com a flag num banco EXISTENTE: a guarda recusa sem autorização e não grava o arquivo', async () => {
    process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
    const antes = shaArq()
    await assert.rejects(dbm.getDb(), /Migração não autorizada: .*:(\d+)->\1#[0-9a-f]{12} \(9 objeto\(s\) novo\(s\): index:idx_study_v2_plan_parts_cache, /)
    assert.equal(shaArq(), antes)
  })

  it('autorização exata: cria tabelas, índices e gatilhos; faz a cópia pré-migração; preserva os dados', async () => {
    process.env.RICKOS_AUTORIZAR_MIGRACAO = dbm.autorizacaoMigracao(arquivo, (await dbm.previsaoDeMigracao(arquivo))!)
    const db = await dbm.getDb()
    delete process.env.RICKOS_AUTORIZAR_MIGRACAO
    assert.deepEqual(await tabelas(), ['idx_study_v2_plan_parts_cache', 'idx_study_v2_plans_topic', 'study_v2_plan_decisions', 'study_v2_plan_parts', 'study_v2_plans', 'trg_study_v2_plan_parts_imutavel', 'trg_study_v2_plan_parts_status', 'ux_study_v2_plan_parts_vigente', 'ux_study_v2_plans_ativo'].filter((n) => !n.startsWith('sqlite_')))
    assert.ok(fs.readdirSync(fs.realpathSync(dir)).some((f) => new RegExp(`^pre-migracao-v${dbm.VERSAO_ALVO}-v${dbm.VERSAO_ALVO}-\\d{8}-\\d{6}\\.db$`).test(f)))
    const fks = (t: string): string[] => (db.exec(`PRAGMA foreign_key_list(${t})`)[0]?.values ?? []).map((v) => `${v[3]}→${v[2]}.${v[4]} ${v[6]}`).sort()
    assert.deepEqual(fks('study_v2_plans'), ['curriculumId→study_v2_curricula.id SET NULL', 'profileId→study_v2_profiles.id SET NULL', 'topicId→study_topics.id CASCADE'])
    assert.deepEqual(fks('study_v2_plan_parts'), ['planId→study_v2_plans.id CASCADE', 'runId→study_v2_runs.id SET NULL'])
    assert.deepEqual(fks('study_v2_plan_decisions'), ['partId→study_v2_plan_parts.id CASCADE', 'planId→study_v2_plans.id CASCADE'])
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
    // FKs nativas, com o pragma reaplicado depois de cada export (db.ts): os 3 casos reproduzidos na revisão externa
    dbm.saveDb()
    const d2 = await dbm.getDb()
    assert.equal(d2.exec('PRAGMA foreign_keys')[0].values[0][0], 1)
    assert.throws(() => d2.run("UPDATE study_v2_plans SET topicId = 999999 WHERE uid = 'pl_a'"), /FOREIGN KEY/)
    assert.throws(() => d2.run("UPDATE study_v2_plans SET curriculumId = 999999 WHERE uid = 'pl_a'"), /FOREIGN KEY/)
    assert.throws(() => d2.run("UPDATE study_v2_plans SET profileId = 999999 WHERE uid = 'pl_a'"), /FOREIGN KEY/)
    assert.throws(() => d2.run(`INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, content, contentSha256, runId, createdAt) VALUES ('pp_6', ${planId}, 'fase', 'F9', 1, 'vigente', 'ia', '{}', 'h', 999999, 'x')`), /FOREIGN KEY/)
    assert.deepEqual(d2.exec('PRAGMA foreign_key_check')[0]?.values ?? [], [])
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
    assert.equal(db.exec('PRAGMA foreign_keys')[0].values[0][0], 1)
    assert.equal(db.exec("SELECT status FROM study_v2_plan_parts WHERE uid = 'pp_1'")[0].values[0][0], 'substituida')
  })

  it('ações ON DELETE nativas: run apagado → runId nulo (permitido pela imutabilidade); tópico apagado → plano e partes em cascata', async () => {
    const db = await dbm.getDb()
    const planId = db.exec("SELECT id FROM study_v2_plans WHERE uid = 'pl_a'")[0].values[0][0] as number
    const topic = db.exec("SELECT topicId FROM study_v2_plans WHERE uid = 'pl_a'")[0].values[0][0] as number
    db.run(`INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, startedAt) VALUES (${topic}, 'fase', 'c', 'k', 'h', 'ok', 'x')`)
    const run = db.exec('SELECT last_insert_rowid()')[0].values[0][0] as number
    db.run(`INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, content, contentSha256, runId, createdAt) VALUES ('pp_r', ${planId}, 'fase', 'F3', 1, 'vigente', 'ia', '{}', 'h', ${run}, 'x')`)
    dbm.saveDb()
    const d2 = await dbm.getDb()
    d2.run(`DELETE FROM study_v2_runs WHERE id = ${run}`)
    assert.equal(d2.exec("SELECT runId FROM study_v2_plan_parts WHERE uid = 'pp_r'")[0].values[0][0], null)
    dbm.saveDb()
    const copia = fs.readFileSync(arquivo)
    d2.run(`DELETE FROM study_topics WHERE id = ${topic}`)
    assert.equal(d2.exec('SELECT COUNT(*) FROM study_v2_plans')[0].values[0][0], 0)
    assert.equal(d2.exec('SELECT COUNT(*) FROM study_v2_plan_parts')[0].values[0][0], 0)
    dbm.replaceDbFile(copia)
  })

  it('exportação e restauração do arquivo: os dados do plano voltam íntegros; gatilhos continuam valendo', async () => {
    const db = await dbm.getDb()
    dbm.saveDb()
    const bytes = fs.readFileSync(arquivo)
    db.run("DELETE FROM study_v2_plans WHERE uid = 'pl_a'")
    assert.equal(db.exec('SELECT COUNT(*) FROM study_v2_plan_parts')[0].values[0][0], 0, 'cascata do plano')
    dbm.replaceDbFile(bytes)
    const r = await dbm.getDb()
    assert.equal(r.exec('PRAGMA foreign_keys')[0].values[0][0], 1, 'restauração reabre com integridade')
    assert.equal(r.exec('SELECT COUNT(*) FROM study_v2_plan_parts')[0].values[0][0], 3)
    assert.throws(() => r.run("UPDATE study_v2_plan_parts SET content = 'x' WHERE uid = 'pp_1'"), /imutável/)
    const backup = dbm.backupDbFile('backup-teste')
    assert.ok(backup && fs.existsSync(backup))
  })
})
