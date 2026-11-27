import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import type { PainelV2 } from '../../../shared/estudosV2'
import { isolateDb } from './helpers'

/**
 * Editar uma formação guiada: nova versão do perfil só quando o declarado muda, evidências e
 * hipóteses preservadas, metadados do tópico e perfil do Architect atualizados, nada gerado.
 */
isolateDb('estudos-v2-editar-topico')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let sql: typeof import('../sql')

const perfil = (o: Partial<{ pedido: string; jaSei: string; adj: string[] }> = {}): import('../v2/recortes').PerfilV2 => ({
  idiomaExplicacao: 'pt-BR',
  tipoEstudo: 'engenharia',
  idiomaAlvo: null,
  pedidoOriginal: o.pedido ?? 'Quero aprender Terraform',
  objetivoFormacao: 'Revisar planos com segurança',
  perfil: { declarado: { conhecimentoEspecifico: o.jaSei ?? '', conhecimentosAdjacentes: o.adj ?? [] }, evidencias: [], hipoteses: [] },
  restricoes: { declaradas: [], decisoesReservadas: [] },
  fontes: []
})

describe('v2 · editar tópico', () => {
  let topicId = 0
  before(async () => {
    fluxo = await import('../v2/fluxo')
    sql = await import('../sql')
    topicId = await fluxo.criarTopico({ nome: 'Terraform', perfil: perfil(), arquitetoPerfil: 'sol' })
    // evidência e hipótese registradas pelo sistema na versão 1 (não vêm do formulário)
    await sql.tx((db) => {
      const r = sql.one<{ content: string }>(db, 'SELECT content FROM study_v2_profiles WHERE topicId = ?', [topicId])!
      const c = JSON.parse(r.content)
      c.perfil.evidencias = ['E1 demonstrada']
      c.perfil.hipoteses = ['H1']
      c.fontes = ['doc oficial']
      sql.exec(db, 'UPDATE study_v2_profiles SET content = ? WHERE topicId = ?', [JSON.stringify(c), topicId])
    })
  })

  it('salvar sem mudança no declarado não cria versão; nome e Architect mudam', async () => {
    const r = await fluxo.atualizarTopico(topicId, { nome: 'Terraform avançado', perfil: perfil(), arquitetoPerfil: 'astra' })
    assert.equal(r.perfilMudou, false)
    const p = (await fluxo.painel(topicId)) as PainelV2
    assert.equal(p.topico.nome, 'Terraform avançado')
    assert.equal(p.arquitetoPerfil, 'astra')
    const n = await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT count(*) n FROM study_v2_profiles WHERE topicId = ?', [topicId])!.n)
    assert.equal(n, 1)
  })

  it('mudança no declarado cria versão 2 preservando evidências, hipóteses e fontes', async () => {
    const r = await fluxo.atualizarTopico(topicId, { nome: 'Terraform avançado', perfil: perfil({ jaSei: 'uso count', adj: ['git'] }), arquitetoPerfil: 'astra' })
    assert.equal(r.perfilMudou, true)
    const v = await sql.read((db) => sql.all<{ version: number; origin: string; content: string }>(db, 'SELECT version, origin, content FROM study_v2_profiles WHERE topicId = ? ORDER BY version', [topicId]))
    assert.deepEqual(v.map((x) => [x.version, x.origin]), [[1, 'criacao'], [2, 'atualizacao']])
    const c = JSON.parse(v[1].content)
    assert.equal(c.perfil.declarado.conhecimentoEspecifico, 'uso count')
    assert.deepEqual(c.perfil.declarado.conhecimentosAdjacentes, ['git'])
    assert.deepEqual(c.perfil.evidencias, ['E1 demonstrada'])
    assert.deepEqual(c.perfil.hipoteses, ['H1'])
    assert.deepEqual(c.fontes, ['doc oficial'])
    const t = await sql.read((db) => sql.one<{ startMode: string | null; startText: string | null }>(db, 'SELECT startMode, startText FROM study_topics WHERE id = ?', [topicId])!)
    assert.deepEqual([t.startMode, t.startText], ['text', 'uso count'])
    const runs = await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT count(*) n FROM study_v2_runs WHERE topicId = ?', [topicId])!.n)
    assert.equal(runs, 0, 'editar não dispara geração')
  })

  it('pedido ou objetivo vazio é recusado sem gravar', async () => {
    await assert.rejects(() => fluxo.atualizarTopico(topicId, { nome: 'X', perfil: perfil({ pedido: ' ' }), arquitetoPerfil: 'sol' }))
    const p = (await fluxo.painel(topicId)) as PainelV2
    assert.equal(p.topico.nome, 'Terraform avançado')
  })
})
