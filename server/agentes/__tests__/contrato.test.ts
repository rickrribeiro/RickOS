import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { contratoAgents, contratoExecutions, contratoSkills } from '../../../shared/agentesContrato'
import { validarArgs } from '../../../shared/contratos/rpc'

/** Contratos `skills:*`, `agents:*`, `executions:*`: consultas não gravam; metadados não ampliam autonomia; fronteira. */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-agentes-contrato-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown
const CONTRATOS = [contratoSkills, contratoAgents, contratoExecutions]

describe('agentes · contrato', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    const { registerAgentesRpc } = await import('../rpc')
    handlers = new Map()
    registerAgentesRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('consultas não gravam: cada uma roda sobre um banco com dados e o conteúdo não muda', async () => {
    const repo = await import('../repo')
    const { ler } = await import('../../database/sql')
    const s = await repo.createSkill('Skill sintética', null, null, '[]', 'c')
    const a = await repo.createAgent('Agente sintético', null, null, 's', '[]', '[]')
    await repo.createExecution(a.id, JSON.stringify([s.id]), 'p', 'f', 'r')
    const exemplos: Record<string, unknown[]> = { 'skills:exportFile': [s.id], 'agents:exportFile': [a.id] }
    const consultas = CONTRATOS.flatMap((c) => Object.entries(c.canais).filter(([, d]) => d.tipo === 'consulta').map(([k, d]) => [`${c.ns}:${k}`, d] as const))
    assert.deepEqual(consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k), [], 'consulta nova com argumento obrigatório: dê um exemplo aqui')
    const foto = () => ler((c) => ['skills', 'agents', 'prompt_executions'].map((t) => JSON.stringify(c.all(`SELECT * FROM ${t}`))).join('\n'))
    const antes = await foto()
    for (const [k] of consultas) await handlers.get(k)!(null, ...(exemplos[k] ?? []))
    assert.equal(await foto(), antes)
  })

  it('agentes e skills são prompt: definir/importar/excluir exige o usuário e o que se lê deles é externo', () => {
    for (const c of [contratoSkills, contratoAgents])
      for (const [k, d] of Object.entries(c.canais)) {
        if (['create', 'update', 'importData', 'delete'].includes(k)) assert.equal(d.agente.aprovacaoHumana, true, `${c.ns}:${k}`)
        if (d.tipo === 'consulta') assert.equal(d.agente.conteudo, 'externo', `${c.ns}:${k}`)
      }
    assert.ok(CONTRATOS.every((c) => Object.values(c.canais).every((d) => !(d.agente.efeitos as readonly string[]).some((e) => e === 'ia' || e === 'rede'))), 'nenhum canal chama IA ou rede')
  })

  it('fronteira: aceita o que os clientes mandam e recusa o resto', () => {
    assert.equal(validarArgs(contratoAgents.canais.create, ['A', null, null, 's', '[]', '[]', null]).ok, true)
    assert.equal(validarArgs(contratoAgents.canais.create, ['A', null, null, 's', '[]', '[]', 3]).ok, true)
    assert.equal(validarArgs(contratoAgents.canais.create, ['A', null, null, 's', '[]', '[]', 'x']).ok, false)
    assert.equal(validarArgs(contratoSkills.canais.importData, [null]).ok, true)
    assert.equal(validarArgs(contratoSkills.canais.importData, [['lista']]).ok, false)
    assert.equal(validarArgs(contratoSkills.canais.delete, [5]).ok, false)
    assert.equal(validarArgs(contratoExecutions.canais.create, [null, '[]', 'p', 'f', null]).ok, true)
  })
})
