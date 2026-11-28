import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Granularidade (proposta aprovada): preferência estruturada no perfil, sem migração nem mudança
 * de schema/prompt. Sem preferência, a entrada das chamadas é byte a byte a mesma; com ela, a
 * orientação chega ao Architect/Reviewer/calibração e NUNCA ao Lesson Author.
 */
isolateDb('estudos-v2-granularidade')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'
const RAIZ = path.resolve(__dirname, '../../..')
const B = fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8')

/* eslint-disable @typescript-eslint/consistent-type-imports */
const imp = async () => ({
  g: await import('../../../shared/granularidade'),
  rec: await import('../v2/recortes'),
  gw: await import('../../ia/gateway'),
  fluxo: await import('../v2/fluxo'),
  sql: await import('../sql')
})

type PerfilV2 = import('../v2/recortes').PerfilV2
const perfil = (restricoes: PerfilV2['restricoes']): PerfilV2 => ({
  idiomaExplicacao: 'pt-BR',
  tipoEstudo: 'engenharia',
  idiomaAlvo: null,
  pedidoOriginal: 'Terraform do zero até nível sênior',
  objetivoFormacao: 'Construir infraestrutura AWS com Terraform',
  perfil: { declarado: { conhecimentoEspecifico: 'nunca usei', conhecimentosAdjacentes: ['AWS'] }, evidencias: [], hipoteses: [] },
  restricoes,
  fontes: []
})
const estado = { competenciasDemonstradas: [], unidadesConcluidas: [], duvidas: [] } as never

describe('granularidade · preferência estruturada', () => {
  it('sem preferência (ausente, null ou vazia): restricoes e o prompt do Architect ficam idênticos aos de antes', async () => {
    const { g, rec, gw } = await imp()
    const antes = { declaradas: ['sem custo'], decisoesReservadas: ['backend de estado'] }
    for (const variante of [antes, { ...antes, preferencias: null }, { ...antes, preferencias: {} }, { ...antes, preferencias: { granularidade: null, descricao: '  ' } }]) {
      assert.deepEqual(g.restricoesParaIA(variante as never), antes)
      const a = await gw.montarChamada('estudos.v2.arquitetoV12', rec.dadosArquiteto(perfil(antes), estado) as never)
      const b = await gw.montarChamada('estudos.v2.arquitetoV12', rec.dadosArquiteto(perfil(variante as never), estado) as never)
      assert.equal(b.prompt, a.prompt)
    }
  })

  it('focada: a orientação chega ao Architect (e Reviewer/calibração pela mesma variável); o Lesson Author não a vê', async () => {
    const { g, rec, gw, fluxo, sql } = await imp()
    const r = { declaradas: [], decisoesReservadas: [], preferencias: { granularidade: 'focada' as const, descricao: 'um mecanismo por aula' } }
    const arq = await gw.montarChamada('estudos.v2.arquitetoV12', rec.dadosArquiteto(perfil(r), estado) as never)
    assert.ok(arq.prompt.includes('"granularidade": "focada"'))
    assert.ok(arq.prompt.includes('índice de um excelente livro técnico'))
    assert.ok(arq.prompt.includes('um mecanismo por aula'))
    assert.ok(!g.ORIENTACAO_GRANULARIDADE.focada.match(/\b\d+\s*(aulas|unidades)\b/), 'sem quota de unidades')
    // Lesson Author: mesma especificação, sem preferência
    const topicId = await fluxo.criarTopico({ nome: `g${Math.random()}`, perfil: perfil(r) })
    const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
    await fluxo.aprovar(topicId, v.id, null, true)
    const c = JSON.parse(B)
    const mapa = await sql.read((db) => (require('../v2/repo') as typeof import('../v2/repo')).mapaDaVersao(db, v.id))
    const aula = c.fases.flatMap((f: { unidades: { id: string; tipo: string }[] }) => f.unidades).find((u: { tipo: string }) => u.tipo === 'aula')
    const dados = rec.dadosAula(perfil(r), c, aula.id, mapa, null, { numero: 1, aprovadaEm: null }, null)
    const la = await gw.montarChamada('estudos.v2.aulaV11', dados as never)
    assert.ok(!la.prompt.includes('focada') && !la.prompt.includes('livro técnico') && !la.prompt.includes('um mecanismo por aula'))
  })

  it('perfil: a preferência é gravada só quando informada; editar sem mudar não cria versão nova', async () => {
    const { fluxo, sql } = await imp()
    const r = { declaradas: [], decisoesReservadas: [], preferencias: { granularidade: 'focada' as const } }
    const topicId = await fluxo.criarTopico({ nome: `gp${Math.random()}`, perfil: perfil(r) })
    const conteudo = await sql.read((db) => sql.one<{ content: string }>(db, 'SELECT content FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC', [topicId])!.content)
    assert.equal(JSON.parse(conteudo).restricoes.preferencias.granularidade, 'focada')
    const nome = await sql.read((db) => sql.one<{ name: string }>(db, 'SELECT name FROM study_topics WHERE id = ?', [topicId])!.name)
    assert.equal((await fluxo.atualizarTopico(topicId, { nome, perfil: perfil(r), arquitetoPerfil: 'sol' })).perfilMudou, false)
    assert.equal((await fluxo.atualizarTopico(topicId, { nome, perfil: perfil({ ...r, preferencias: { granularidade: 'equilibrada' } }), arquitetoPerfil: 'sol' })).perfilMudou, true)
  })

  it('entrevista (contrato proposto, preferencias: string[]): mapeamento determinístico só sugere; ambíguo não decide', async () => {
    const { g } = await imp()
    assert.equal(g.granularidadeSugerida(['Prefiro aulas focadas e práticas']), 'focada')
    assert.equal(g.granularidadeSugerida(['sessões de 30-60 min']), 'equilibrada')
    assert.equal(g.granularidadeSugerida(['gosto de imersão']), 'extensa')
    assert.equal(g.granularidadeSugerida(['aulas focadas', 'imersão aos sábados']), null, 'ambíguo')
    assert.equal(g.granularidadeSugerida(['exemplos práticos']), null)
    assert.deepEqual(g.preferenciasNormalizadas({ granularidade: 'xyz' as never, descricao: '' }), null)
  })
})
