import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { contratoTodos } from '../../../shared/tarefasContrato'

/** Contrato `todos:*`: consultas não gravam; a fronteira aceita o que os clientes mandam e distingue manter × limpar. */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-tarefas-contrato-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown

describe('tarefas · contrato', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    const { registerTarefasRpc } = await import('../rpc')
    handlers = new Map()
    registerTarefasRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('consultas não gravam', async () => {
    const repo = await import('../repo')
    const { ler } = await import('../../database/sql')
    await repo.createTodo('Tarefa sintética', null, 'todo', 'manual')
    await repo.createTodo('Inbox sintético', 'nota', 'inbox', 'quick-capture')
    const consultas = Object.entries(contratoTodos.canais).filter(([, d]) => d.tipo === 'consulta').map(([k]) => `todos:${k}`)
    const foto = () => ler((c) => JSON.stringify(c.all('SELECT * FROM todos')))
    const antes = await foto()
    for (const k of consultas) await handlers.get(k)!(null)
    await handlers.get('todos:list')!(null, { search: 'x', status: 'done', doneLimit: 1 })
    assert.equal(await foto(), antes)
  })

  it('fronteira: argumentos finais omitidos em create; null no meio; status de linha antiga editável; recusa o resto', () => {
    const { create, update, getAll, list } = contratoTodos.canais
    assert.equal(validarArgs(create, ['t', null, 'inbox', 'quick-capture']).ok, true)
    assert.equal(validarArgs(create, ['t', null, 'todo', 'manual', 0, null, null, 0, null, 'compra']).ok, true)
    assert.equal(validarArgs(create, ['t', null, 'arquivada', 'manual']).ok, false, 'status novo fora da lista')
    assert.equal(validarArgs(create, ['t', null, 'todo', 'manual', 1.5]).ok, false)
    assert.equal(validarArgs(update, [1, 't', null, 'status-antigo', 0, null, null]).ok, true, 'linha antiga continua editável')
    assert.equal(validarArgs(update, [1, 'x'.repeat(2_001), null, 'todo', 0, null, null]).ok, false)
    assert.equal(validarArgs(getAll, []).ok && validarArgs(list, []).ok, true)
    assert.equal(validarArgs(list, [{ projectId: 'x' }]).ok, false)
  })

  it('update: recorrência ausente mantém, null limpa (pelo canal)', async () => {
    const rec = JSON.stringify({ type: 'everyNDays', n: 2 })
    const t = (await handlers.get('todos:create')!(null, 'Recorrente', null, 'todo', 'manual', 0, null, null, 0, rec, 'pessoal')) as { id: number }
    const mantida = (await handlers.get('todos:update')!(null, t.id, 'Recorrente', null, 'doing', 0, null, null)) as { recurrence: string | null; type: string }
    assert.deepEqual([mantida.recurrence, mantida.type], [rec, 'pessoal'])
    const limpa = (await handlers.get('todos:update')!(null, t.id, 'Recorrente', null, 'doing', 0, null, null, null)) as { recurrence: string | null }
    assert.equal(limpa.recurrence, null)
  })
})
