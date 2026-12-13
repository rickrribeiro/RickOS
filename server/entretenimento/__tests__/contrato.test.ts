import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { contratoEnt } from '../../../shared/entretenimentoContrato'

/**
 * Contrato `ent:*` (módulo de referência, Fase 3): consultas não gravam. Canal novo do tipo consulta entra aqui
 * sozinho; só precisa de exemplo de argumentos (abaixo) se tiver argumento obrigatório.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-contrato-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown

describe('entretenimento · contrato', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    const { registerEntretenimentoRpc } = await import('../rpc')
    handlers = new Map()
    registerEntretenimentoRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('consultas não gravam: cada uma roda sobre um banco com dados e o conteúdo não muda', async () => {
    const repo = await import('../repo')
    const { ler } = await import('../../database/sql')
    const f = await repo.criarFranquia({ titulo: 'Franquia sintética' })
    const o = await repo.criarObra({ titulo: 'Obra sintética', tipo: 'serie', franquiaId: f.id, status: 'andamento' })
    await repo.avancarProgresso(o.id, 'episodio')
    const exemplos: Record<string, unknown[]> = {
      obter: [o.id],
      historico: [{}],
      paginaHistorico: [{}],
      estatisticas: [{}],
      radarPlano: [{ tipo: 'todas' }],
      importarPrevia: ['titulo,tipo\nOutra obra,filme\n']
    }
    const consultas = Object.entries(contratoEnt.canais).filter(([, d]) => d.tipo === 'consulta')
    const semExemplo = consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k)
    assert.deepEqual(semExemplo, [], 'consulta nova com argumento obrigatório: dê um exemplo de argumentos aqui')
    const foto = () =>
      ler((c) =>
        c
          .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
          .map((t) => `${t.name}:${JSON.stringify(c.all(`SELECT * FROM "${t.name}"`))}`)
          .join('\n')
      )
    const antes = await foto()
    for (const [k] of consultas) await handlers.get(`ent:${k}`)!(null, ...(exemplos[k] ?? []))
    assert.equal(await foto(), antes)
  })
})
