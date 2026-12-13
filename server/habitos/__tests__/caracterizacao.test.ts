import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

/**
 * Caracterização dos canais `habits:*` e `goals:*` (Piloto A da Fase 4): o comportamento atual, visto pelo canal
 * RPC, que os clientes existentes usam. Tem de passar igual antes e depois da extração do módulo.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-habitos-carac-'))

type Rpc = (canal: string, ...args: unknown[]) => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any

describe('hábitos e metas · caracterização pelos canais', () => {
  let rpc: Rpc
  before(async () => {
    const { callRpc } = await import('../../rpc')
    rpc = (canal, ...args) => callRpc(canal, args) as Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  })

  it('hábitos: criar, listar em ordem de id, editar (inclui desativar) devolve a linha', async () => {
    const a = await rpc('habits:create', 'Hábito sintético A', 'daily', 1)
    assert.deepEqual({ ...a, id: 0 }, { id: 0, name: 'Hábito sintético A', frequency: 'daily', target: 1, active: 1 })
    const b = await rpc('habits:create', 'Hábito sintético B', 'weekly', 3)
    assert.deepEqual((await rpc('habits:getAll')).map((h: { id: number }) => h.id).slice(-2), [a.id, b.id])
    const e = await rpc('habits:update', b.id, 'B editado', 'daily', 2, 0)
    assert.deepEqual(e, { id: b.id, name: 'B editado', frequency: 'daily', target: 2, active: 0 })
  })

  it('marcação: upsert por (hábito, dia); desmarcar zera completedAt; uma linha por dia', async () => {
    const h = await rpc('habits:create', 'Marcação', 'daily', 1)
    await rpc('habits:toggleEntry', h.id, '2026-03-10', 1)
    let [e] = (await rpc('habits:getEntries', '2026-03-10')).filter((x: { habitId: number }) => x.habitId === h.id)
    assert.equal(e.completed, 1)
    assert.ok(!Number.isNaN(Date.parse(e.completedAt)))
    await rpc('habits:toggleEntry', h.id, '2026-03-10', 0)
    const linhas = (await rpc('habits:getEntries', '2026-03-10')).filter((x: { habitId: number }) => x.habitId === h.id)
    assert.equal(linhas.length, 1)
    ;[e] = linhas
    assert.deepEqual([e.completed, e.completedAt], [0, null])
  })

  it('intervalo: só concluídos, limites inclusivos, atravessa o fim do mês (datas são texto YYYY-MM-DD, sem fuso)', async () => {
    const h = await rpc('habits:create', 'Intervalo', 'daily', 1)
    for (const d of ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02']) await rpc('habits:toggleEntry', h.id, d, 1)
    await rpc('habits:toggleEntry', h.id, '2026-02-01', 0)
    const datas = (await rpc('habits:getEntriesRange', '2026-01-31', '2026-02-02')).filter((x: { habitId: number }) => x.habitId === h.id).map((x: { date: string }) => x.date).sort()
    assert.deepEqual(datas, ['2026-01-31', '2026-02-02'])
  })

  it('conclusões do dia (timeline): só concluídas com horário, com o nome, em ordem de horário', async () => {
    const x = await rpc('habits:create', 'Timeline X', 'daily', 1)
    const y = await rpc('habits:create', 'Timeline Y', 'daily', 1)
    await rpc('habits:toggleEntry', y.id, '2026-04-05', 1)
    await new Promise((r) => setTimeout(r, 5))
    await rpc('habits:toggleEntry', x.id, '2026-04-05', 1)
    const r = await rpc('habits:completionsForDate', '2026-04-05')
    assert.deepEqual(r.map((c: { name: string }) => c.name), ['Timeline Y', 'Timeline X'])
    assert.deepEqual(Object.keys(r[0]).sort(), ['completedAt', 'habitId', 'name'])
  })

  it('excluir hábito some da lista e apaga as marcações dele, com ou sem a integridade referencial', async () => {
    const h = await rpc('habits:create', 'Excluir', 'daily', 1)
    await rpc('habits:toggleEntry', h.id, '2026-05-01', 1)
    await rpc('habits:delete', h.id)
    assert.equal((await rpc('habits:getAll')).some((x: { id: number }) => x.id === h.id), false)
    assert.equal((await rpc('habits:getEntries', '2026-05-01')).some((x: { habitId: number }) => x.habitId === h.id), false)
  })

  it('metas: criar (current 0, done 0, createdAt), listar do mês em ordem (pendentes primeiro, depois id), editar, excluir', async () => {
    const a = await rpc('goals:create', '2026-06', 'Meta livre', 'free', null, 10, null)
    assert.deepEqual({ ...a, id: 0, createdAt: '' }, { id: 0, month: '2026-06', title: 'Meta livre', kind: 'free', refId: null, target: 10, current: 0, unit: null, done: 0, createdAt: '' })
    assert.ok(!Number.isNaN(Date.parse(a.createdAt)))
    const b = await rpc('goals:create', '2026-06', 'Meta de projeto', 'project', 7, 2.5, 'h')
    await rpc('goals:create', '2026-07', 'Outro mês', 'free', null, 1, null)
    const e = await rpc('goals:update', a.id, 'Meta livre feita', 10, 10, 'pág', 1)
    assert.deepEqual([e.title, e.current, e.unit, e.done], ['Meta livre feita', 10, 'pág', 1])
    assert.deepEqual((await rpc('goals:getForMonth', '2026-06')).map((g: { id: number }) => g.id), [b.id, a.id])
    assert.equal((await rpc('goals:getForMonth', '2026-06'))[0].target, 2.5)
    await rpc('goals:delete', b.id)
    assert.deepEqual((await rpc('goals:getForMonth', '2026-06')).map((g: { id: number }) => g.id), [a.id])
  })
})
