import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

/**
 * Caracterização dos canais `agents:*`, `skills:*` e `executions:*` (Piloto B da Fase 4): o comportamento atual,
 * visto pelo canal RPC que os clientes usam. Tem de passar igual antes e depois da extração do módulo.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-agentes-carac-'))
after(async () => {
  ;(await import('../../database/db')).closeDb()
  fs.rmSync(process.env.RICKOS_DATA_DIR!, { recursive: true, force: true })
})

type Rpc = (canal: string, ...args: unknown[]) => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
const sem = <T extends object>(o: T, ...k: string[]): Partial<T> => Object.fromEntries(Object.entries(o).filter(([c]) => !k.includes(c))) as Partial<T>

describe('agentes e skills · caracterização pelos canais', () => {
  let rpc: Rpc
  before(async () => {
    const { callRpc } = await import('../../rpc')
    rpc = (canal, ...args) => callRpc(canal, args) as Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  })

  it('skills: criar devolve a linha (uuid, contadores zerados); editar; favoritar alterna; lista favoritas primeiro', async () => {
    const a = await rpc('skills:create', 'Skill sintética A', 'desc', 'cat', '["x"]', 'conteúdo A')
    assert.match(a.id, /^[0-9a-f-]{36}$/)
    assert.deepEqual(sem(a, 'id', 'createdAt', 'updatedAt'), { name: 'Skill sintética A', description: 'desc', category: 'cat', tags: '["x"]', content: 'conteúdo A', isFavorite: 0, usageCount: 0 })
    const b = await rpc('skills:create', 'Skill sintética B', null, null, '[]', 'conteúdo B')
    const e = await rpc('skills:update', a.id, 'A editada', null, null, '[]', 'novo')
    assert.deepEqual([e.id, e.name, e.description, e.content], [a.id, 'A editada', null, 'novo'])
    await rpc('skills:toggleFavorite', b.id)
    const lista = await rpc('skills:getAll')
    assert.equal(lista[0].id, b.id)
    assert.equal(lista[0].isFavorite, 1)
    await rpc('skills:toggleFavorite', b.id)
    assert.equal((await rpc('skills:getAll')).find((s: { id: string }) => s.id === b.id).isFavorite, 0)
  })

  it('agentes: criar com e sem projeto, editar, favoritar, excluir', async () => {
    const a = await rpc('agents:create', 'Agente sintético', 'd', 'papel', 'sistema', '[]', '[]')
    assert.deepEqual(sem(a, 'id', 'createdAt', 'updatedAt'), { name: 'Agente sintético', description: 'd', role: 'papel', systemPrompt: 'sistema', defaultSkillIds: '[]', tags: '[]', isFavorite: 0, projectId: null })
    const e = await rpc('agents:update', a.id, 'Editado', null, null, 's2', '["k"]', '[]', null)
    assert.deepEqual([e.name, e.systemPrompt, e.defaultSkillIds, e.projectId], ['Editado', 's2', '["k"]', null])
    await rpc('agents:toggleFavorite', a.id)
    assert.equal((await rpc('agents:getAll'))[0].isFavorite, 1)
    await rpc('agents:delete', a.id)
    assert.ok(!(await rpc('agents:getAll')).some((x: { id: string }) => x.id === a.id))
  })

  it('exportar: arquivo JSON com a linha; id inexistente → null', async () => {
    const s = await rpc('skills:create', 'Exportável', null, null, '[]', 'c')
    const f = await rpc('skills:exportFile', s.id)
    assert.deepEqual([f.name, f.mime, JSON.parse(f.content).id], ['Exportável.skill.json', 'application/json', s.id])
    assert.equal(await rpc('skills:exportFile', 'nao-existe'), null)
    const a = await rpc('agents:create', 'Exp', null, null, 's', '[]', '[]')
    assert.equal((await rpc('agents:exportFile', a.id)).name, 'Exp.agent.json')
    assert.equal(await rpc('agents:exportFile', 'nao-existe'), null)
  })

  it('importar: sem nome → null; id repetido ganha id novo (não sobrescreve); projeto inexistente vira null', async () => {
    assert.equal(await rpc('skills:importData', { content: 'x' }), null)
    assert.equal(await rpc('agents:importData', null), null)
    const s = await rpc('skills:create', 'Original', null, null, '[]', 'orig')
    const i = await rpc('skills:importData', { id: s.id, name: 'Importada', content: 'imp', isFavorite: 1, usageCount: 9 })
    assert.notEqual(i.id, s.id)
    assert.deepEqual([i.name, i.content, i.isFavorite, i.usageCount], ['Importada', 'imp', 1, 0])
    assert.equal((await rpc('skills:getAll')).find((x: { id: string }) => x.id === s.id).content, 'orig')
    const novo = await rpc('skills:importData', { id: 'id-portavel-sintetico', name: 'Com id livre' })
    assert.deepEqual([novo.id, novo.tags, novo.content], ['id-portavel-sintetico', '[]', ''])
    const a = await rpc('agents:importData', { name: 'Agente importado', projectId: 999999 })
    assert.deepEqual([a.projectId, a.systemPrompt, a.defaultSkillIds], [null, '', '[]'])
  })

  it('execuções: criar soma uso das skills citadas (JSON inválido é ignorado); lista recente primeiro; excluir', async () => {
    const s = await rpc('skills:create', 'Usada', null, null, '[]', 'c')
    const e1 = await rpc('executions:create', null, JSON.stringify([s.id, s.id]), 'pedido', 'final', 'resposta')
    assert.deepEqual(sem(e1, 'id', 'createdAt'), { agentId: null, skillIds: JSON.stringify([s.id, s.id]), userPrompt: 'pedido', finalPrompt: 'final', response: 'resposta' })
    assert.equal((await rpc('skills:getAll')).find((x: { id: string }) => x.id === s.id).usageCount, 2)
    const e2 = await rpc('executions:create', null, 'não é json', 'p2', 'f2', null)
    assert.equal(e2.response, null)
    const lista = await rpc('executions:getAll')
    assert.ok(lista.findIndex((x: { id: string }) => x.id === e2.id) <= lista.findIndex((x: { id: string }) => x.id === e1.id))
    await rpc('executions:delete', e1.id)
    assert.ok(!(await rpc('executions:getAll')).some((x: { id: string }) => x.id === e1.id))
  })

  it('excluir skill', async () => {
    const s = await rpc('skills:create', 'Apagar', null, null, '[]', 'c')
    await rpc('skills:delete', s.id)
    assert.ok(!(await rpc('skills:getAll')).some((x: { id: string }) => x.id === s.id))
  })
})
