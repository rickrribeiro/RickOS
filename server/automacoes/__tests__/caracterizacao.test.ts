import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

/**
 * Caracterização dos canais `rules:*` e `jobs:*` (Piloto B da Fase 4): o comportamento atual, visto pelo canal RPC.
 * Tem de passar igual antes e depois da extração do módulo. Os motores (regras e agentes agendados) não rodam aqui.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-automacoes-carac-'))

type Rpc = (canal: string, ...args: unknown[]) => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any

describe('automações · caracterização pelos canais', () => {
  let rpc: Rpc
  before(async () => {
    const { callRpc } = await import('../../rpc')
    rpc = (canal, ...args) => callRpc(canal, args) as Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  })

  it('regras: criar liga e devolve a linha; editar não devolve nada; lista em ordem de id; excluir', async () => {
    const a = await rpc('rules:create', 'idle_productive', '{"minutes":30}')
    assert.deepEqual({ ...a, id: 0, createdAt: '' }, { id: 0, type: 'idle_productive', enabled: 1, params: '{"minutes":30}', lastFiredAt: null, createdAt: '' })
    const b = await rpc('rules:create', 'due_flashcards', '{}')
    assert.equal(await rpc('rules:update', a.id, 0, '{"minutes":60}'), undefined)
    const lista = await rpc('rules:getAll')
    assert.deepEqual(lista.slice(-2).map((r: { id: number }) => r.id), [a.id, b.id])
    assert.deepEqual([lista.at(-2).enabled, lista.at(-2).params], [0, '{"minutes":60}'])
    await rpc('rules:delete', b.id)
    assert.ok(!(await rpc('rules:getAll')).some((r: { id: number }) => r.id === b.id))
  })

  it('agentes agendados: criar liga e devolve a linha; editar; lista em ordem de id; excluir', async () => {
    const j = await rpc('jobs:create', 'Job sintético', 'resuma o dia', 8)
    // 6E.1: a linha ganhou o estado da última execução (campos novos, todos nulos até a primeira execução)
    const estadoInicial = { estado: null, estadoEm: null, ultimoSucessoEm: null, ultimoErro: null }
    assert.deepEqual({ ...j, id: 0, createdAt: '' }, { id: 0, name: 'Job sintético', prompt: 'resuma o dia', hour: 8, enabled: 1, lastRunAt: null, createdAt: '', ...estadoInicial })
    assert.equal(await rpc('jobs:update', j.id, 'Editado', 'outro', 9, 0), undefined)
    const [e] = (await rpc('jobs:getAll')).filter((x: { id: number }) => x.id === j.id)
    assert.deepEqual([e.name, e.prompt, e.hour, e.enabled], ['Editado', 'outro', 9, 0])
    await rpc('jobs:delete', j.id)
    assert.ok(!(await rpc('jobs:getAll')).some((x: { id: number }) => x.id === j.id))
  })

  it('jobs:saude lista os jobs dos manifestos sem conteúdo; jobs:runNow de agendamento inexistente não chama nada', async () => {
    const saude: { id: string; descricao: string; desfecho: string | null; falhasSeguidas: number }[] = await rpc('jobs:saude')
    for (const id of ['automacoes.regras', 'automacoes.agendados', 'decisoes.retencao']) assert.ok(saude.some((e) => e.id === id), id)
    assert.deepEqual(Object.keys(saude[0]).sort(), [
      'descricao', 'desfecho', 'disparosIgnorados', 'duracaoMs', 'emCurso', 'falhasSeguidas', 'fimEm', 'id', 'inicioEm', 'intervaloMs', 'ligado', 'proximaVerificacaoEm', 'ultimaFalha', 'ultimoSucessoEm'
    ])
    // só o caso inexistente: com um agendamento real, o canal chamaria a IA de verdade
    assert.deepEqual(await rpc('jobs:runNow', 999_999), { ok: false, motivo: 'inexistente' })
  })
})
