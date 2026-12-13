import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'
import * as camadaSql from '../../database/sql'

/**
 * Transferência de um tópico com planejamento por fases (Frente D): exportar só o tópico pedido, importar
 * com ids novos e chaves remapeadas, conferir que tudo o mais chegou igual e recusar destino sem as tabelas
 * do planejamento (nada descartado em silêncio). Banco descartável, flags ligadas, sem IA.
 */
isolateDb('transferencia')
process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
let sql: typeof import('../sql')
let bundle: typeof import('../bundle')
let transf: typeof import('../transferencia')
let dbm: typeof import('../../database/db')
before(async () => {
  sql = await import('../sql')
  bundle = await import('../bundle')
  transf = await import('../transferencia')
  dbm = await import('../../database/db')
})

async function topicoComPlano(nome: string, uid: string): Promise<number> {
  return sql.tx((db) => {
    const t = sql.exec(db, "INSERT INTO study_topics (name, status, createdAt, engine, uid) VALUES (?, 'studying', 'x', 'v2', ?)", [nome, uid])
    const run = sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, startedAt) VALUES (?, 'fase', 'c', ?, 'h', 'ok', 'x')", [t, `plano:pl_${uid}:fase:F01`])
    const perfil = sql.exec(db, "INSERT INTO study_v2_profiles (topicId, version, content, origin, createdAt) VALUES (?, 1, '{}', 'criacao', 'x')", [t])
    const cur = sql.exec(db, "INSERT INTO study_v2_curricula (uid, topicId, version, status, origin, content, contentSha256, runId, profileId, revisionMeta, createdAt) VALUES (?, ?, 1, 'proposto', 'planejamento', '{\"titulo\":\"c\"}', 'h', ?, ?, ?, 'x')", [`cv-${uid}`, t, run, perfil, JSON.stringify({ planejamento: { planUid: `pl_${uid}`, manifesto: { fases: [{ id: 'F01', unidades: ['U001'] }] } } })])
    const plano = sql.exec(db, "INSERT INTO study_v2_plans (uid, topicId, plannerPromptId, designerPromptId, profileId, inputSha256, mapApprovedSha256, curriculumId, createdAt, updatedAt) VALUES (?, ?, 'curriculum-planner.v1', 'phase-designer.v1', ?, 'in', 'sha-mapa', ?, 'x', 'x')", [`pl_${uid}`, t, perfil, cur])
    sql.exec(db, "INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, content, contentSha256, createdAt) VALUES (?, ?, 'mapa', '', 1, 'substituida', 'ia', '{\"v\":1}', 'h1', 'x')", [`pp_m1${uid}`, plano])
    sql.exec(db, "INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, content, contentSha256, basedOnUid, createdAt) VALUES (?, ?, 'mapa', '', 2, 'vigente', 'edicao', '{\"v\":2}', 'sha-mapa', ?, 'x')", [`pp_m2${uid}`, plano, `pp_m1${uid}`])
    const fase = sql.exec(db, "INSERT INTO study_v2_plan_parts (uid, planId, kind, phaseId, seq, status, origin, promptId, inputHash, contractSha256, content, contentSha256, runId, createdAt) VALUES (?, ?, 'fase', 'F01', 1, 'vigente', 'ia', 'phase-designer.v1', 'ih', 'ct', '{\"unidades\":[]}', 'hf', ?, 'x')", [`pp_f1${uid}`, plano, run])
    sql.exec(db, "INSERT INTO study_v2_plan_decisions (planId, partId, proposalKey, decision, note, mapSha256, createdAt) VALUES (?, ?, 'abcdef0123456789:0', 'rejeitada', 'n', 'sha-mapa', 'x')", [plano, fase])
    return t
  })
}

const dadosDe = (files: { path: string; content: string | Buffer }[]): import('../bundle').TopicData => JSON.parse(String(files.find((f) => f.path.endsWith('/dados.json'))!.content))

describe('transferência de tópico com planejamento por fases', () => {
  it('exporta só o tópico pedido, com plano, partes (versões do mapa, fases) e decisões', async () => {
    const t = await topicoComPlano('formação', 'aaaa000000000001')
    await topicoComPlano('laboratório', 'bbbb000000000002')
    const { files, manifest } = await bundle.exportAll({ topicos: [t] })
    assert.deepEqual((manifest.topicos as { nome: string }[]).map((x) => x.nome), ['formação'])
    const d = dadosDe(files)
    assert.equal(d.tables.study_v2_plans.length, 1)
    assert.equal(d.tables.study_v2_plan_parts.length, 3)
    assert.equal(d.tables.study_v2_plan_decisions.length, 1)
    assert.ok(!JSON.stringify(files.map((f) => String(f.content))).includes('laboratório'))
  })

  it('round-trip: ids novos e chaves remapeadas; conteúdo, uids, hashes e proveniência iguais; FKs íntegras', async () => {
    const t = (await sql.read((db) => sql.one<{ id: number }>(db, "SELECT id FROM study_topics WHERE uid = 'aaaa000000000001'")))!.id
    const a = dadosDe((await bundle.exportAll({ topicos: [t] })).files)
    // simula a outra instância: o tópico some daqui e ids ficam ocupados por outro conteúdo
    const q = await import('../../database/queries')
    await q.deleteStudyTopic(t)
    // a outra instância já usa os mesmos ids (tópico, plano, partes, execução): a importação precisa remapear
    await sql.tx((db) => {
      sql.exec(db, "INSERT INTO study_topics (id, name, status, createdAt, engine, uid) VALUES (?, 'ocupa', 'studying', 'x', 'v2', 'cccc000000000003')", [t])
      sql.exec(db, "INSERT INTO study_v2_runs (id, topicId, operation, chamada, requestKey, inputHash, status, startedAt) VALUES (?, ?, 'x', 'c', 'k-ocupa', 'h', 'ok', 'x')", [a.tables.study_v2_runs[0].id, t])
      sql.exec(db, "INSERT INTO study_v2_plans (id, uid, topicId, plannerPromptId, designerPromptId, inputSha256, createdAt, updatedAt) VALUES (?, 'pl_ocupa', ?, 'p', 'd', 'h', 'x', 'x')", [a.tables.study_v2_plans[0].id, t])
      for (const [i, pp] of a.tables.study_v2_plan_parts.entries()) sql.exec(db, "INSERT INTO study_v2_plan_parts (id, uid, planId, kind, phaseId, seq, status, origin, content, contentSha256, createdAt) VALUES (?, ?, ?, 'fase', ?, 1, 'vigente', 'ia', '{}', 'h', 'x')", [pp.id, `pp_ocupa${i}`, a.tables.study_v2_plans[0].id, `X${i}`])
    })
    const novo = await bundle.restoreTopic(a)
    assert.ok(novo && novo !== t)
    const b = dadosDe((await bundle.exportAll({ topicos: [novo] })).files)
    const c = transf.compararCopias(a, b)
    assert.deepEqual(c.diferencas, [])
    assert.equal(c.iguais, true)
    assert.notEqual(b.tables.study_v2_plans[0].id, a.tables.study_v2_plans[0].id, 'id remapeado')
    assert.equal(b.tables.study_v2_plans[0].curriculumId, b.tables.study_v2_curricula[0].id)
    assert.equal(b.tables.study_v2_plan_parts.find((p) => p.kind === 'fase')!.runId, b.tables.study_v2_runs[0].id)
    assert.equal(b.tables.study_v2_plan_decisions[0].partId, b.tables.study_v2_plan_parts.find((p) => p.kind === 'fase')!.id)
    assert.deepEqual((await camadaSql.conexao()).all('PRAGMA foreign_key_check').map((r) => Object.values(r)), [])
    assert.equal(await bundle.restoreTopic(a), null, 'mesmo uid já existe: pulado, nada sobrescrito')
  })

  it('destino sem as tabelas do planejamento: importação recusada, nada gravado', async () => {
    const t = (await sql.read((db) => sql.one<{ id: number }>(db, "SELECT id FROM study_topics WHERE uid = 'bbbb000000000002'")))!.id
    const a = dadosDe((await bundle.exportAll({ topicos: [t] })).files)
    a.topic.uid = 'dddd000000000004'
    const db = await camadaSql.conexao()
    db.run('PRAGMA foreign_keys = OFF')
    db.run('DROP TABLE study_v2_plan_decisions')
    db.run('PRAGMA foreign_keys = ON')
    const antes = (await sql.read((d) => sql.one<{ n: number }>(d, 'SELECT COUNT(*) AS n FROM study_topics')))!.n
    await assert.rejects(bundle.restoreTopic(a), /não tem as tabelas study_v2_plan_decisions/)
    assert.equal((await sql.read((d) => sql.one<{ n: number }>(d, 'SELECT COUNT(*) AS n FROM study_topics')))!.n, antes)
  })
})
