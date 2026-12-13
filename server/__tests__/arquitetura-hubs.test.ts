import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { BASELINE_HUBS, exportados, medirHubs, tabelasCitadas } from '../../scripts/arquitetura/hubs'

/**
 * Hubs legados não ganham responsabilidade nova (docs/arquitetura/README.md › Ratchet): canal RPC, export ou
 * tabela nova em rpc.ts, queries.ts, createApi.ts, src/types/ ou schema.ts falha aqui. Mede por nome, não por
 * linhas: compactar código não muda nada, mover dentro do hub também não.
 */
const ROOT = path.resolve(__dirname, '..', '..')

describe('arquitetura · ratchet dos hubs legados', () => {
  const baseline = new Set<string>(JSON.parse(fs.readFileSync(path.join(ROOT, BASELINE_HUBS), 'utf8')))
  const atuais = medirHubs(ROOT)

  it('nenhuma responsabilidade nova nos hubs (canal, export, tabela)', () => {
    assert.deepEqual(atuais.filter((k) => !baseline.has(k)), [], 'vai no módulo dono: contrato + manifesto (canal), arquivo do módulo (função/tipo), migração do módulo (tabela)')
  })

  it('a baseline não tem entrada morta (saiu do hub? apague a linha: o ratchet só desce)', () => {
    const set = new Set(atuais)
    assert.deepEqual([...baseline].filter((k) => !set.has(k)), [])
  })

  it('medidas: exports e tabelas (violações plantadas)', () => {
    assert.deepEqual(exportados('x.ts', 'export function a() {}\nexport const b = 1, c = 2\nexport interface D {}\nexport type E = 1\nconst f = 1\nexport { f }\nfunction g() {}\n'), ['a', 'b', 'c', 'D', 'E', 'f'])
    assert.deepEqual(
      tabelasCitadas(['SELECT * FROM obras o JOIN "franquias" f ON f.id = o.franquiaId', 'INSERT INTO x (a) VALUES (1) ON CONFLICT(a) DO UPDATE SET a = excluded.a', 'CREATE TABLE IF NOT EXISTS y (id)', 'texto qualquer from nada']).sort(),
      ['franquias', 'obras', 'x', 'y']
    )
  })
})
