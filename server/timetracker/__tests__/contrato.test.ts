import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { contratoDayConfig, contratoStats, contratoTags, contratoTasks } from '../../../shared/timetrackerContrato'

/** Contratos do Time Tracker: consultas não gravam; a fronteira aceita o que os clientes mandam e recusa o resto. */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-timetracker-contrato-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown
const CONTRATOS = [contratoTags, contratoTasks, contratoStats, contratoDayConfig]

describe('time tracker · contrato', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    const { registerTimetrackerRpc } = await import('../rpc')
    handlers = new Map()
    registerTimetrackerRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('consultas não gravam', async () => {
    const repo = await import('../repo')
    const { ler } = await import('../../database/sql')
    const tag = await repo.createTag('Tag sintética', '#000000', 1)
    await repo.createTask('Tarefa sintética', tag.id, null, '2026-02-01T10:00:00.000Z', '2026-02-01T11:00:00.000Z')
    await repo.createTask('Rodando', tag.id, null, '2026-02-02T10:00:00.000Z')
    const exemplos: Record<string, unknown[]> = {
      'tasks:getForRange': ['2026-02-01T00:00:00.000Z', '2026-02-03T00:00:00.000Z'],
      'stats:daily': ['2026-02-01T00:00:00.000Z', '2026-02-03T00:00:00.000Z'],
      'stats:byTag': ['2026-02-01T00:00:00.000Z', '2026-02-03T00:00:00.000Z']
    }
    const consultas = CONTRATOS.flatMap((c) => Object.entries(c.canais).filter(([, d]) => d.tipo === 'consulta').map(([k, d]) => [`${c.ns}:${k}`, d] as const))
    assert.deepEqual(consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k), [], 'consulta nova com argumento obrigatório: dê um exemplo aqui')
    const foto = () => ler((c) => ['tags', 'tasks', 'day_configs'].map((t) => JSON.stringify(c.all(`SELECT * FROM ${t}`))).join('\n'))
    const antes = await foto()
    for (const [k] of consultas) await handlers.get(k)!(null, ...(exemplos[k] ?? []))
    assert.equal(await foto(), antes)
  })

  it('fronteira: o que os clientes mandam passa; criar exige produtividade 0–3, editar aceita o valor gravado', () => {
    const { start, stop, add, update } = contratoTasks.canais
    assert.equal(validarArgs(start, ['t', null, null, '2026-02-01T10:00:00.000Z', null, null]).ok, true)
    assert.equal(validarArgs(start, ['t', 3, 4, '2026-02-01T10:00:00.000Z']).ok, true, 'estudo e projeto omitidos')
    assert.equal(validarArgs(stop, [1]).ok && validarArgs(stop, [1, '2026-02-01T11:00:00.000Z']).ok, true)
    assert.equal(validarArgs(add, ['t', 1, null, '2026-02-01T10:00:00.000Z', null]).ok, true)
    assert.equal(validarArgs(update, [1, 't', 1, null, '2026-02-01T10:00:00.000Z', null]).ok, true)
    assert.equal(validarArgs(update, [1, 't', 0, null, '2026-02-01T10:00:00.000Z', null]).ok, false, 'tag 0 não existe')
    assert.equal(validarArgs(update, [1, 't', 1, null, '2026-02-01T10:00:00.000Z', null, true]).ok, true, 'modo IA rodando na edição')
    assert.equal(validarArgs(update, [1, 't', 1, null, '2026-02-01T10:00:00.000Z', null, 1]).ok, false, 'modo é booleano')
    assert.equal(validarArgs(contratoTasks.canais.toggleAutonomousAI, [1]).ok && !validarArgs(contratoTasks.canais.toggleAutonomousAI, []).ok, true)
    assert.equal(validarArgs(contratoTags.canais.create, ['x', '#fff', 4]).ok, false)
    assert.equal(validarArgs(contratoTags.canais.update, [1, 'x', '#fff', 4]).ok, true, 'linha antiga continua editável')
    assert.equal(validarArgs(contratoDayConfig.canais.update, ['2026-02-01', 2]).ok, false)
  })

  it('tasks:start para a que roda e começa outra; tasks:stop sem horário usa agora', async () => {
    const antes = (await handlers.get('tasks:getActive')!(null)) as { id: number } | null
    const nova = (await handlers.get('tasks:start')!(null, 'Nova', null, null, '2026-02-03T09:00:00.000Z', null, null)) as { id: number }
    const ativa = (await handlers.get('tasks:getActive')!(null)) as { id: number }
    assert.equal(ativa.id, nova.id)
    if (antes) assert.notEqual(antes.id, nova.id)
    await handlers.get('tasks:stop')!(null, nova.id, undefined)
    assert.equal(await handlers.get('tasks:getActive')!(null), null)
  })

  it('tasks:update devolve a tarefa completa, com o projeto e o nó de estudo preservados', async () => {
    // Antes da Fase 5b o retorno vinha sem projectId (o tipo Task promete o campo).
    const repo = await import('../repo')
    const { createProject } = await import('../../projetos/repo')
    const p = await createProject('Projeto sintético', null, null, '#123456')
    const t = await repo.createTask('Com projeto', null, null, '2026-02-04T09:00:00.000Z', '2026-02-04T10:00:00.000Z', null, p.id)
    const r = await handlers.get('tasks:update')!(null, t.id, 'Editada', null, null, '2026-02-04T09:30:00.000Z', '2026-02-04T10:00:00.000Z')
    assert.deepEqual(r, {
      id: t.id,
      title: 'Editada',
      tagId: null,
      secondaryTagId: null,
      startTime: '2026-02-04T09:30:00.000Z',
      endTime: '2026-02-04T10:00:00.000Z',
      studyNodeId: null,
      projectId: p.id,
      isAutonomousAI: 0
    })
  })
})
