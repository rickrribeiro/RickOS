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
      const a = await gw.montarChamada('estudos.v2.arquitetoV13', rec.dadosArquiteto(perfil(antes), estado) as never)
      const b = await gw.montarChamada('estudos.v2.arquitetoV13', rec.dadosArquiteto(perfil(variante as never), estado) as never)
      assert.equal(b.prompt, a.prompt)
    }
  })

  it('focada: a orientação chega ao Architect (e Reviewer/calibração pela mesma variável); o Lesson Author não a vê', async () => {
    const { g, rec, gw, fluxo, sql } = await imp()
    const r = { declaradas: [], decisoesReservadas: [], preferencias: { granularidade: 'focada' as const, descricao: 'um mecanismo por aula' } }
    const arq = await gw.montarChamada('estudos.v2.arquitetoV13', rec.dadosArquiteto(perfil(r), estado) as never)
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

  it('continuidade: pré-requisitos diretos compactos, separando previsto, estudado e demonstrado; aprofundamentos depois; referências inválidas marcadas', async () => {
    const { rec, fluxo, sql } = await imp()
    const topicId = await fluxo.criarTopico({ nome: `gc${Math.random()}`, perfil: perfil({ declaradas: [], decisoesReservadas: [] }) })
    const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
    await fluxo.aprovar(topicId, v.id, null, true)
    const repo = (await import('../v2/repo')) as typeof import('../v2/repo')
    const mapa = await sql.read((db) => repo.mapaDaVersao(db, v.id))
    const c = JSON.parse(B)
    const u03 = mapa.find((e) => e.tipo === 'unidade' && e.localId === 'U02')!.uid
    await fluxo.concluirUnidade(topicId, u03, true)
    const proj = await sql.read((db) => fluxo.projecaoDoTopico(db, topicId))
    const t = rec.continuidadeDosPreRequisitos(c, 'U04', mapa, proj)
    assert.match(t, /- U02 \(aula\)/)
    assert.match(t, /- U03 \(aula\)/)
    assert.match(t, /Previsto no currículo \(especificação, não prova de ensino\)/)
    assert.match(t, /U02[\s\S]*marcada como concluída pelo estudante \(não comprova domínio\)/)
    assert.match(t, /U03[\s\S]*sem registro de estudo/)
    assert.match(t, /Evidência de domínio: ver os critérios U02\/c\*/)
    assert.ok(!t.includes('U01'), 'só os diretos; diagnóstico não é aprofundamento')
    assert.match(t, /Aprofundamentos previstos depois[\s\S]*U05 \(workshop\)/)
    // referência inválida não é inventada
    const ruim = JSON.parse(B)
    ruim.fases.flatMap((f: { unidades: { id: string; preRequisitos: string[] }[] }) => f.unidades).find((u: { id: string }) => u.id === 'U03').preRequisitos = ['U99', 'U04']
    const r = rec.continuidadeDosPreRequisitos(ruim, 'U03', mapa, proj)
    assert.match(r, /U99: \[referência inválida: unidade inexistente/)
    assert.match(r, /U04: \[referência inválida: não é anterior a U03\]/)
    // vai para o Lesson Author e para o workshop; Architect (planejamento) não muda
    const aula = rec.dadosAula(perfil({ declaradas: [], decisoesReservadas: [] }), c, 'U04', mapa, proj, { numero: 1, aprovadaEm: null }, null)
    assert.ok(String(aula.contexto_curricular).includes('Pré-requisitos diretos'))
    const ws = rec.dadosExecucaoUnidade(perfil({ declaradas: [], decisoesReservadas: [] }), c, 'U05', mapa, proj, { numero: 1, aprovadaEm: null }, [], null)
    assert.ok(String(ws.dados.contexto_curricular).includes('Pré-requisitos diretos'))
    const diag = rec.dadosExecucaoUnidade(perfil({ declaradas: [], decisoesReservadas: [] }), c, 'U01', mapa, proj, { numero: 1, aprovadaEm: null }, [], null)
    assert.ok(!String(diag.dados.contexto_curricular).includes('Pré-requisitos diretos'))
    assert.ok(t.length < 3000, 'compacto: nada de aulas integrais')
  })

  it('revisão: cartões por unidade (ativos × sugeridos) e SRS filtrado pelos nós das unidades, sem criar nem reagendar', async () => {
    const { fluxo, sql } = await imp()
    const repoV1 = await import('../repo')
    const { cartoesPorUnidade } = await import('../v2/revisao')
    const topicId = await fluxo.criarTopico({ nome: `gr${Math.random()}`, perfil: perfil({ declaradas: [], decisoesReservadas: [] }) })
    const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
    await fluxo.aprovar(topicId, v.id, null, true)
    const no = async (local: string): Promise<{ uid: string; id: number }> =>
      sql.read((db) => {
        const repo = require('../v2/repo') as typeof import('../v2/repo')
        const uid = repo.mapaDaVersao(db, v.id).find((e) => e.tipo === 'unidade' && e.localId === local)!.uid
        return { uid, id: sql.one<{ id: number }>(db, 'SELECT id FROM study_nodes WHERE topicId = ? AND v2EntityUid = ?', [topicId, uid])!.id }
      })
    const u2 = await no('U02')
    const u3 = await no('U03')
    await sql.tx((db) => {
      repoV1.insertCard(db, { topicId, nodeId: u2.id, front: 'A2', back: 'x' } as never)
      repoV1.insertCard(db, { topicId, nodeId: u2.id, front: 'B2', back: 'x', status: 'suggested' } as never)
      repoV1.insertCard(db, { topicId, nodeId: u3.id, front: 'A3', back: 'x' } as never)
    })
    const cs = await cartoesPorUnidade(topicId)
    const c2 = cs.find((c) => c.unidadeUid === u2.uid)!
    assert.deepEqual({ a: c2.ativos, s: c2.sugeridos, n: c2.novos }, { a: 1, s: 1, n: 1 })
    assert.equal(cs.find((c) => c.unidadeUid === u3.uid)!.ativos, 1)
    const estados = async (): Promise<number> => sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_card_states')!.n)
    const antes = await estados()
    const so2 = await repoV1.getReviewQueue({ topicIds: [topicId], nodeIds: [u2.id] })
    assert.deepEqual([...new Set(so2.items.map((i) => i.card.front))], ['A2'], 'só os cartões aprovados da unidade escolhida')
    const fase = await repoV1.getReviewQueue({ topicIds: [topicId], nodeIds: [u2.id, u3.id] })
    assert.deepEqual([...new Set(fase.items.map((i) => i.card.front))].sort(), ['A2', 'A3'])
    assert.equal((await repoV1.getReviewQueue({ topicIds: [topicId], nodeIds: [] })).items.length, 0, 'escopo vazio = nenhum cartão, nunca todos')
    assert.equal(await estados(), antes, 'montar a fila filtrada não cria estado nem reagenda')
  })
})
