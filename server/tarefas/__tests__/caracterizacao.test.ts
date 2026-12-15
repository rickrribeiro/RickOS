import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

/**
 * Caracterização dos canais `todos:*` (Onda 1 da Fase 5): o comportamento atual visto pelo canal RPC que os
 * clientes usam. Tem de passar igual antes e depois da extração do módulo `tarefas`. Inbox e TODO dividem a tabela
 * `todos` (status 'inbox' = Inbox). Dados sintéticos.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-tarefas-carac-'))

type Rpc = (canal: string, ...args: unknown[]) => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
type T = { id: number; title: string; status: string; projectId: number | null; dueDate: string | null; doneAt?: string | null; recurrence: string | null; type: string; source: string }

describe('tarefas · caracterização pelos canais', () => {
  let rpc: Rpc
  before(async () => {
    const { callRpc } = await import('../../rpc')
    rpc = (canal, ...args) => callRpc(canal, args) as Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  })

  it('criar: padrões e formato da linha', async () => {
    const t = await rpc('todos:create', 'Tarefa sintética', null, 'todo', 'manual', 0, null, null)
    assert.deepEqual(Object.keys(t).sort(), ['aiGenerated', 'createdAt', 'doneAt', 'dueDate', 'id', 'milestoneId', 'notes', 'priority', 'projectId', 'recurrence', 'source', 'status', 'title', 'type'])
    assert.deepEqual([t.title, t.status, t.source, t.priority, t.aiGenerated, t.type, t.recurrence, t.doneAt], ['Tarefa sintética', 'todo', 'manual', 0, 0, 'projeto', null, null])
  })

  it('criar sem projeto: "[Projeto] título" e "título #projeto" vinculam (sem acento/caixa) e limpam o marcador', async () => {
    const p = await rpc('projects:create', 'Órbita Sintética', null, null, '#888888', null)
    const a: T = await rpc('todos:create', '[orbita sintetica] revisar', null, 'todo', 'manual', 0, null, null)
    assert.deepEqual([a.projectId, a.title], [p.id, 'revisar'])
    const p2 = await rpc('projects:create', 'Nave', null, null, '#888888', null)
    const b: T = await rpc('todos:create', 'ajustar motor #nave agora', null, 'todo', 'manual', 0, null, null)
    assert.deepEqual([b.projectId, b.title], [p2.id, 'ajustar motor agora'])
    const c: T = await rpc('todos:create', 'sem projeto #inexistente', null, 'todo', 'manual', 0, null, null)
    assert.deepEqual([c.projectId, c.title], [null, 'sem projeto #inexistente'])
    const d: T = await rpc('todos:create', '[orbita sintetica] explícito vence', null, 'todo', 'manual', 0, null, p2.id)
    assert.deepEqual([d.projectId, d.title], [p2.id, '[orbita sintetica] explícito vence'])
  })

  it('editar: entrar em done grava doneAt, sair limpa; omitir recorrência/tipo preserva', async () => {
    const t: T = await rpc('todos:create', 'Editar', null, 'todo', 'manual', 1, null, null, 0, null, 'pessoal')
    const d: T = await rpc('todos:update', t.id, 'Editar', 'nota', 'done', 1, null, null)
    assert.ok(d.doneAt && !Number.isNaN(Date.parse(d.doneAt)))
    assert.equal(d.type, 'pessoal')
    const v: T = await rpc('todos:update', t.id, 'Editar', 'nota', 'doing', 1, null, null)
    assert.equal(v.doneAt, null)
  })

  it('recorrente: concluir cria UMA próxima instância aberta (everyNDays a partir do vencimento), origem recurring', async () => {
    const rec = JSON.stringify({ type: 'everyNDays', n: 3 })
    const t: T = await rpc('todos:create', 'Regar plantas sintéticas', null, 'todo', 'manual', 2, '2026-05-10', null, 0, rec, 'pessoal')
    await rpc('todos:update', t.id, t.title, null, 'done', 2, '2026-05-10', null)
    const irmas = ((await rpc('todos:getAll')) as T[]).filter((x) => x.title === 'Regar plantas sintéticas')
    assert.equal(irmas.length, 2)
    const nova = irmas.find((x) => x.id !== t.id)!
    assert.deepEqual([nova.status, nova.dueDate, nova.source, nova.recurrence, nova.type], ['todo', '2026-05-13', 'recurring', rec, 'pessoal'])
    // editar uma concluída sem sair de done não cria outra
    await rpc('todos:update', t.id, t.title, 'x', 'done', 2, '2026-05-10', null)
    assert.equal(((await rpc('todos:getAll')) as T[]).filter((x) => x.title === 'Regar plantas sintéticas').length, 2)
  })

  it('getAll: filtro por status; ordem prioridade desc e depois mais recentes', async () => {
    const a: T = await rpc('todos:create', 'Inbox baixa', null, 'inbox', 'inbox', 0, null, null)
    await new Promise((r) => setTimeout(r, 5))
    const b: T = await rpc('todos:create', 'Inbox alta', null, 'inbox', 'inbox', 2, null, null)
    await new Promise((r) => setTimeout(r, 5))
    const c: T = await rpc('todos:create', 'Inbox baixa nova', null, 'inbox', 'inbox', 0, null, null)
    const ids = ((await rpc('todos:getAll', 'inbox')) as T[]).map((x) => x.id)
    assert.deepEqual(ids.filter((i) => [a.id, b.id, c.id].includes(i)), [b.id, c.id, a.id])
  })

  it('list: exclui o Inbox; busca literal com curingas; tipo padrão projeto; recorrentes futuras escondidas; paginação das concluídas', async () => {
    const tag = 'zq' + Date.now()
    await rpc('todos:create', `${tag} inbox`, null, 'inbox', 'inbox', 0, null, null)
    const pct: T = await rpc('todos:create', `${tag} 100% feito`, null, 'todo', 'manual', 0, null, null)
    await rpc('todos:create', `${tag} 100x feito`, null, 'todo', 'manual', 0, null, null)
    let r = await rpc('todos:list', { search: `${tag} 100%` })
    assert.deepEqual(r.open.map((x: T) => x.id), [pct.id])
    r = await rpc('todos:list', { search: tag })
    assert.equal(r.open.some((x: T) => x.status === 'inbox'), false)
    assert.equal((await rpc('todos:list', { search: tag, type: 'projeto' })).open.length, 2)

    const rec = JSON.stringify({ type: 'everyNDays', n: 1 })
    await rpc('todos:create', `${tag} futura`, null, 'todo', 'manual', 0, '2099-01-01', null, 0, rec)
    r = await rpc('todos:list', { search: tag, today: '2026-06-01' })
    assert.equal(r.upcomingRecurring, 1)
    assert.equal(r.open.some((x: T) => x.title.endsWith('futura')), false)
    r = await rpc('todos:list', { search: tag, today: '2026-06-01', showUpcomingRecurring: true })
    assert.equal(r.open.some((x: T) => x.title.endsWith('futura')), true)
    assert.equal((await rpc('todos:list', { search: tag, recurring: 'yes', showUpcomingRecurring: true })).open.length, 1)

    for (let i = 0; i < 3; i++) {
      const d: T = await rpc('todos:create', `${tag} concluída ${i}`, null, 'todo', 'manual', 0, null, null)
      await rpc('todos:update', d.id, d.title, null, 'done', 0, null, null)
    }
    r = await rpc('todos:list', { search: tag, status: 'done', doneLimit: 2 })
    assert.deepEqual([r.open.length, r.done.length, r.doneTotal, r.doneRecurring], [0, 2, 3, 0])
  })

  it('excluir remove a linha', async () => {
    const t: T = await rpc('todos:create', 'Excluir', null, 'todo', 'manual', 0, null, null)
    await rpc('todos:delete', t.id)
    assert.equal(((await rpc('todos:getAll')) as T[]).some((x) => x.id === t.id), false)
  })
})
