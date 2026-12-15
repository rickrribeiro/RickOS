/**
 * Modo de execução das tarefas cronometradas (trabalho ativo ⇄ IA rodando), sobre banco sintético descartável:
 * alternância atômica, continuidade dos horários, proteção contra cliques repetidos/concorrentes, parada nos dois modos,
 * recuperação após reabrir o banco e edição manual da classificação.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-timetracker-modo-'))
process.env.TZ = 'UTC' // estatísticas agrupam por dia LOCAL

type Repo = typeof import('../repo')
type Fn = (e: unknown, ...a: unknown[]) => unknown
let repo: Repo
let sql: typeof import('../../database/sql')
let handlers: Map<string, Fn>
let tag: number
let tag2: number
let projeto: number
let no: number

const linhasDeTarefas = () =>
  sql.ler((c) => c.all<{ id: number; title: string; startTime: string; endTime: string | null; isAutonomousAI: number }>('SELECT id, title, startTime, endTime, isAutonomousAI FROM tasks ORDER BY id'))

describe('time tracker · modo de execução (IA rodando)', () => {
  before(async () => {
    repo = await import('../repo')
    sql = await import('../../database/sql')
    const { registerTimetrackerRpc } = await import('../rpc')
    handlers = new Map()
    registerTimetrackerRpc((c, fn) => handlers.set(c, fn as Fn))
    tag = (await repo.createTag('Tag sintética', '#000000', 1)).id
    tag2 = (await repo.createTag('Tag sintética 2', '#111111', 2)).id
    projeto = (await (await import('../../projetos/repo')).createProject('Projeto sintético', null, null, '#123456')).id
    no = await sql.tx((c) => {
      const topico = c.run("INSERT INTO study_topics (name, createdAt) VALUES ('Tópico sintético', '2026-03-01T00:00:00.000Z')").lastInsertRowid
      return c.run("INSERT INTO study_nodes (topicId, title, createdAt) VALUES (?, 'Nó sintético', '2026-03-01T00:00:00.000Z')", [topico]).lastInsertRowid
    })
  })

  beforeEach(async () => {
    await sql.tx((c) => void c.run('DELETE FROM tasks'))
  })

  it('início convencional é trabalho ativo; alternâncias preservam a atividade, invertem só o modo e emendam os horários', async () => {
    const inicial = await repo.startTask('Desenvolvimento sintético', tag, tag2, '2026-04-01T09:00:00.000Z', no, projeto)
    assert.equal(inicial.isAutonomousAI, 0)
    assert.equal((await repo.getActiveTask())!.isAutonomousAI, 0)

    const instantes = ['2026-04-01T10:30:00.000Z', '2026-04-01T11:45:00.000Z', '2026-04-01T13:00:00.000Z', '2026-04-01T14:00:00.000Z']
    let atual = inicial.id
    for (const at of instantes) {
      const nova = await repo.toggleAutonomousAI(atual, at)
      assert.ok(nova)
      assert.equal(nova.startTime, at)
      atual = nova.id
    }

    const todas = await sql.ler((c) => c.all<Record<string, unknown>>('SELECT title, tagId, secondaryTagId, studyNodeId, projectId, startTime, endTime, isAutonomousAI FROM tasks ORDER BY id'))
    assert.deepEqual(
      todas.map((t) => [t.startTime, t.endTime, t.isAutonomousAI]),
      [
        ['2026-04-01T09:00:00.000Z', '2026-04-01T10:30:00.000Z', 0],
        ['2026-04-01T10:30:00.000Z', '2026-04-01T11:45:00.000Z', 1],
        ['2026-04-01T11:45:00.000Z', '2026-04-01T13:00:00.000Z', 0],
        ['2026-04-01T13:00:00.000Z', '2026-04-01T14:00:00.000Z', 1],
        ['2026-04-01T14:00:00.000Z', null, 0]
      ]
    )
    for (const t of todas) assert.deepEqual([t.title, t.tagId, t.secondaryTagId, t.studyNodeId, t.projectId], ['Desenvolvimento sintético', tag, tag2, no, projeto])
    const ativa = (await repo.getActiveTask())!
    assert.equal(ativa.id, atual)
    assert.equal(ativa.projectName, 'Projeto sintético')
  })

  it('projeto herdado da tag continua herdado (o projeto próprio da tarefa não é inventado)', async () => {
    await repo.setTagProject(tag, projeto)
    try {
      const t = await repo.startTask('Sem projeto próprio', tag, null, '2026-04-02T09:00:00.000Z')
      const nova = (await repo.toggleAutonomousAI(t.id, '2026-04-02T10:00:00.000Z'))!
      assert.equal(await sql.ler((c) => c.one<{ projectId: number | null }>('SELECT projectId FROM tasks WHERE id = ?', [nova.id])!.projectId), null)
      assert.equal((await repo.getActiveTask())!.projectId, projeto)
    } finally {
      await repo.setTagProject(tag, null)
    }
  })

  it('clique repetido ou concorrente: só uma alternância vale; id que não é a rodando não muda nada', async () => {
    const t = await repo.startTask('Concorrência sintética', tag, null, '2026-04-03T09:00:00.000Z')
    const [a, b] = await Promise.all([handlers.get('tasks:toggleAutonomousAI')!(null, t.id), handlers.get('tasks:toggleAutonomousAI')!(null, t.id)])
    assert.equal([a, b].filter((x) => x !== null).length, 1)
    assert.equal((await repo.toggleAutonomousAI(t.id, '2026-04-03T12:00:00.000Z')), null, 'repetido depois')
    const linhas = await linhasDeTarefas()
    assert.equal(linhas.length, 2)
    assert.equal(linhas.filter((l) => l.endTime === null).length, 1)
    assert.equal(linhas[0].endTime, linhas[1].startTime)
    assert.equal(linhas[1].isAutonomousAI, 1)
  })

  it('sem tarefa rodando: nada muda', async () => {
    const t = await repo.createTask('Fechada', tag, null, '2026-04-04T09:00:00.000Z', '2026-04-04T10:00:00.000Z')
    assert.equal(await repo.toggleAutonomousAI(t.id, '2026-04-04T11:00:00.000Z'), null)
    assert.equal((await linhasDeTarefas()).length, 1)
  })

  it('falha ao criar o novo intervalo: a anterior continua rodando, sem linha nova', async () => {
    const t = await repo.startTask('Atômica sintética', tag, null, '2026-04-05T09:00:00.000Z')
    await sql.tx((c) => void c.run("CREATE TRIGGER teste_falha_insert BEFORE INSERT ON tasks BEGIN SELECT RAISE(ABORT, 'falha sintética'); END"))
    try {
      await assert.rejects(repo.toggleAutonomousAI(t.id, '2026-04-05T10:00:00.000Z'), /falha sintética/)
    } finally {
      await sql.tx((c) => void c.run('DROP TRIGGER teste_falha_insert'))
    }
    assert.deepEqual(await linhasDeTarefas(), [{ id: t.id, title: 'Atômica sintética', startTime: '2026-04-05T09:00:00.000Z', endTime: null, isAutonomousAI: 0 }])
    assert.ok(await repo.toggleAutonomousAI(t.id, '2026-04-05T10:00:00.000Z'), 'depois da falha a alternância funciona')
  })

  it('relógio do cliente adiantado no início: o fim nunca fica antes do início', async () => {
    const t = await repo.startTask('Relógio sintético', tag, null, '2026-04-06T10:00:00.000Z')
    const nova = (await repo.toggleAutonomousAI(t.id, '2026-04-06T09:59:00.000Z'))!
    assert.equal(nova.startTime, '2026-04-06T10:00:00.000Z')
    const [velha] = await linhasDeTarefas()
    assert.equal(velha.endTime, '2026-04-06T10:00:00.000Z')
  })

  it('parar funciona nos dois modos; nova tarefa convencional volta a ser trabalho ativo', async () => {
    const t = await repo.startTask('Parar sintético', tag, null, '2026-04-07T09:00:00.000Z')
    const ia = (await repo.toggleAutonomousAI(t.id, '2026-04-07T10:00:00.000Z'))!
    await handlers.get('tasks:stop')!(null, ia.id, '2026-04-07T11:00:00.000Z')
    assert.equal(await repo.getActiveTask(), null)
    const nova = await repo.startTask('Depois da IA', tag, null, '2026-04-07T12:00:00.000Z')
    assert.equal(nova.isAutonomousAI, 0)
    await repo.stopTask(nova.id, '2026-04-07T12:30:00.000Z')
    assert.deepEqual((await linhasDeTarefas()).map((l) => [l.endTime, l.isAutonomousAI]), [
      ['2026-04-07T10:00:00.000Z', 0],
      ['2026-04-07T11:00:00.000Z', 1],
      ['2026-04-07T12:30:00.000Z', 0]
    ])
  })

  it('tarefa nova pelo fluxo convencional encerra a que roda em modo IA', async () => {
    const t = await repo.startTask('IA sintética', tag, null, '2026-04-08T09:00:00.000Z')
    await repo.toggleAutonomousAI(t.id, '2026-04-08T09:30:00.000Z')
    const outra = await repo.startTask('Outra', tag, null, '2026-04-08T10:00:00.000Z')
    const ativa = (await repo.getActiveTask())!
    assert.equal(ativa.id, outra.id)
    assert.equal(ativa.isAutonomousAI, 0)
  })

  it('o modo sobrevive a reabrir o banco (reinício)', async () => {
    const t = await repo.startTask('Reinício sintético', tag, null, '2026-04-09T09:00:00.000Z')
    const ia = (await repo.toggleAutonomousAI(t.id, '2026-04-09T10:00:00.000Z'))!
    const dbm = await import('../../database/db')
    dbm.closeDb()
    const ativa = (await repo.getActiveTask())!
    assert.equal(ativa.id, ia.id)
    assert.equal(ativa.isAutonomousAI, 1)
  })

  it('edição: corrige a classificação; omitir o modo (arrastar na linha do tempo) mantém; add aceita o modo', async () => {
    const t = await repo.createTask('Edição sintética', tag, null, '2026-04-10T09:00:00.000Z', '2026-04-10T10:00:00.000Z')
    const upd = (...a: unknown[]) => handlers.get('tasks:update')!(null, t.id, 'Edição sintética', tag, null, '2026-04-10T09:00:00.000Z', '2026-04-10T10:00:00.000Z', ...a) as Promise<{ isAutonomousAI: number }>
    assert.equal((await upd(true)).isAutonomousAI, 1)
    assert.equal((await upd()).isAutonomousAI, 1, 'sem o argumento o modo fica')
    assert.equal((await upd(false)).isAutonomousAI, 0)
    const add = (await handlers.get('tasks:add')!(null, 'Registrada como IA', tag, null, '2026-04-10T11:00:00.000Z', '2026-04-10T12:00:00.000Z', undefined, true)) as { id: number; isAutonomousAI: number }
    assert.equal(add.isAutonomousAI, 1)
    const padrao = (await handlers.get('tasks:add')!(null, 'Registrada', tag, null, '2026-04-10T12:00:00.000Z', '2026-04-10T13:00:00.000Z')) as { isAutonomousAI: number }
    assert.equal(padrao.isAutonomousAI, 0)
  })
  it('métricas: total inclui os dois modos; IA rodando à parte; produtividade (esforço humano) só com trabalho ativo', async () => {
    const t = await repo.startTask('Métricas sintéticas', tag, null, '2026-04-11T09:00:00.000Z') // tag produtiva (1)
    const ia = (await repo.toggleAutonomousAI(t.id, '2026-04-11T10:30:00.000Z'))! // 90 min ativo
    const volta = (await repo.toggleAutonomousAI(ia.id, '2026-04-11T11:45:00.000Z'))! // 75 min IA
    await repo.stopTask(volta.id, '2026-04-11T12:00:00.000Z') // 15 min ativo
    await repo.createTask('Semi registrada como IA', tag2, null, '2026-04-11T13:00:00.000Z', '2026-04-11T14:00:00.000Z', null, null, true) // 60 min IA
    const [dia] = await repo.getDailyStats('2026-04-11T00:00:00.000Z', '2026-04-12T00:00:00.000Z')
    assert.deepEqual(
      { total: dia.totalMinutes, ia: dia.autonomousAIMinutes, prod: dia.productiveMinutes, semi: dia.semiProductiveMinutes },
      { total: 240, ia: 135, prod: 105, semi: 0 }
    )
    const porTag = await repo.getTagStats('2026-04-11T00:00:00.000Z', '2026-04-12T00:00:00.000Z')
    // por tag: tempo registrado, nos dois modos. O SQL antigo trunca o julianday (90 min podem virar 89): ±1 por intervalo
    const doTag = porTag.find((x) => x.tagId === tag)!.totalMinutes
    assert.ok(doTag >= 177 && doTag <= 180, `por tag: ${doTag}`)
  })
})
