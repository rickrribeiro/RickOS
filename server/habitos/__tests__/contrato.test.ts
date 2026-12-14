import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { contratoGoals, contratoHabits } from '../../../shared/habitosContrato'

/** Contratos `habits:*` e `goals:*`: consultas não gravam; a fronteira recusa o que os clientes nunca mandam. */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-habitos-contrato-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown

describe('hábitos e metas · contrato', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    const { registerHabitosRpc } = await import('../rpc')
    handlers = new Map()
    registerHabitosRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('consultas não gravam: cada uma roda sobre um banco com dados e o conteúdo não muda', async () => {
    const repo = await import('../repo')
    const { ler } = await import('../../database/sql')
    const h = await repo.createHabit('Hábito sintético', 'daily', 1)
    await repo.toggleHabitEntry(h.id, '2026-02-01', 1)
    await repo.createGoal('2026-02', 'Meta sintética', 'free', null, 3, null)
    const exemplos: Record<string, unknown[]> = {
      'habits:getEntries': ['2026-02-01'],
      'habits:getEntriesRange': ['2026-01-01', '2026-02-28'],
      'habits:completionsForDate': ['2026-02-01'],
      'goals:getForMonth': ['2026-02']
    }
    const consultas = [contratoHabits, contratoGoals].flatMap((c) => Object.entries(c.canais).filter(([, d]) => d.tipo === 'consulta').map(([k, d]) => [`${c.ns}:${k}`, d] as const))
    assert.deepEqual(consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k), [], 'consulta nova com argumento obrigatório: dê um exemplo aqui')
    const foto = () => ler((c) => ['habits', 'habit_entries', 'goals'].map((t) => JSON.stringify(c.all(`SELECT * FROM ${t}`))).join('\n'))
    const antes = await foto()
    for (const [k] of consultas) await handlers.get(k)!(null, ...(exemplos[k] ?? []))
    assert.equal(await foto(), antes)
  })

  it('fronteira: aceita o que os clientes mandam (null no meio, número real) e recusa o resto', () => {
    const ok = (c: typeof contratoGoals.canais.create, args: unknown[]) => validarArgs(c, args).ok
    assert.equal(ok(contratoGoals.canais.create, ['2026-02', 'Meta', 'free', null, 2.5, null]), true)
    assert.equal(ok(contratoGoals.canais.create, ['2026-02', 'Meta', 'outro', null, 1, null]), false)
    assert.equal(validarArgs(contratoHabits.canais.toggleEntry, [1, '2026-02-01', 2]).ok, false)
    assert.equal(validarArgs(contratoHabits.canais.update, [1, 'x', 'daily', 1, 1]).ok, true)
    assert.equal(validarArgs(contratoHabits.canais.delete, ['1']).ok, false)
  })
})
