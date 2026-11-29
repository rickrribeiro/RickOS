import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { agruparPropostas, resumoAprovacao } from '../../../shared/aprovacaoCurriculo'

/** O que a confirmação de aprovação mostra e qual proposta a interface destaca (sem i18n, sem banco). */
const prop = (id: number, version: number, origin: string, tipos: string[][]) => ({ id, uid: `u${id}`, version, origin, conteudo: { fases: tipos.map((ts) => ({ unidades: ts.map((tipo) => ({ tipo })) })) } })

describe('aprovação de currículo · confirmação e recomendação', () => {
  it('resumo: formação, versão exata, origem, fases e tipos de unidade, propostas descartadas e ativa substituída', () => {
    const v4 = prop(7, 4, 'planejamento', [['aula', 'workshop'], ['aula', 'aula', 'diagnostico']])
    const todas = [v4, prop(6, 3, 'planejamento', []), prop(4, 2, 'arquiteto', []), prop(2, 1, 'arquiteto', [])]
    const r = resumoAprovacao('Terraform', v4, todas, null)
    assert.deepEqual(r.confirmacao, { curriculumId: 7, uid: 'u7', versao: 4 })
    assert.deepEqual([r.formacao, r.origem, r.fases, r.unidades, r.aulas, r.workshops, r.diagnosticos], ['Terraform', 'planejamento', 2, 5, 3, 1, 1])
    assert.deepEqual(r.descartadas, [3, 2, 1])
    assert.equal(r.substitui, null)
    const v2 = resumoAprovacao('Terraform', todas[2], todas, { version: 1 })
    assert.deepEqual([v2.origem, v2.confirmacao.versao, v2.descartadas, v2.substitui], ['arquiteto', 2, [4, 3, 1], 1])
    assert.equal(resumoAprovacao('T', prop(9, 5, 'edicao', []), [], null).origem, 'outra')
  })

  it('recomendada: a proposta mais nova do planejamento por fases; sem ela, nenhuma destacada; demais por versão decrescente', () => {
    const ps = [prop(2, 1, 'arquiteto', []), prop(6, 3, 'planejamento', []), prop(7, 4, 'planejamento', []), prop(4, 2, 'arquiteto', [])]
    const g = agruparPropostas(ps)
    assert.equal(g.recomendada?.version, 4)
    assert.deepEqual(g.demais.map((p) => p.version), [3, 2, 1])
    const s = agruparPropostas([prop(2, 1, 'arquiteto', []), prop(4, 2, 'arquiteto', [])])
    assert.equal(s.recomendada, null)
    assert.deepEqual(s.demais.map((p) => p.version), [2, 1])
    // a mais nova pode ser de outra origem: a recomendada continua sendo a do planejamento
    assert.equal(agruparPropostas([prop(8, 5, 'edicao', []), prop(7, 4, 'planejamento', [])]).recomendada?.version, 4)
  })
})
