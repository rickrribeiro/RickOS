import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { expansoes, K, mapa, U } from './fixtures-planejamento'

/**
 * Adaptação determinística entre o Phase Designer (workshop sem conceito novo → `conceitos: []`) e o contrato
 * curricular (toda unidade com `conceitos`). Sem IA. Os seis casos abaixo reproduzem a FORMA dos seis workshops
 * da formação de Terraform que quebraram a composição: IDs e ordem de `aplica` e `retoma`, com nomes sintéticos.
 */
const projMod = async (): Promise<typeof import('../v2/planejamento/projecao')> => import('../v2/planejamento/projecao')

const SEIS: { nome: string; aplica: string[]; retoma: string[]; esperado: string[] }[] = [
  { nome: 'F02/U13', aplica: ['K08', 'K64', 'K65', 'K66', 'K09', 'K67', 'K68', 'K69', 'K11', 'K82'], retoma: ['K08', 'K64', 'K65', 'K66', 'K09', 'K67', 'K68', 'K69', 'K11'], esperado: ['K08', 'K64', 'K65', 'K66', 'K09', 'K67', 'K68', 'K69', 'K11', 'K82'] },
  { nome: 'F02/U30', aplica: ['K71', 'K72', 'K73', 'K74', 'K75', 'K76', 'K77', 'K10', 'K78'], retoma: ['K71', 'K72', 'K73', 'K74', 'K75', 'K76', 'K77', 'K10', 'K78'], esperado: ['K71', 'K72', 'K73', 'K74', 'K75', 'K76', 'K77', 'K10', 'K78'] },
  { nome: 'F02/U36', aplica: ['K09', 'K67', 'K68', 'K70', 'K10', 'K76', 'K80', 'K12', 'K81'], retoma: ['K09', 'K67', 'K68', 'K70', 'K10', 'K76', 'K80', 'K12'], esperado: ['K09', 'K67', 'K68', 'K70', 'K10', 'K76', 'K80', 'K12', 'K81'] },
  { nome: 'F02/U37', aplica: ['K81', 'K82', 'K80', 'K12', 'K70', 'K79'], retoma: ['K81', 'K82', 'K80', 'K12', 'K70', 'K79'], esperado: ['K81', 'K82', 'K80', 'K12', 'K70', 'K79'] },
  { nome: 'F12/U10', aplica: ['K47', 'K48', 'K49', 'K50', 'K51'], retoma: ['K19', 'K38', 'K44', 'K45', 'K46', 'K47', 'K48', 'K49', 'K50', 'K109'], esperado: ['K47', 'K48', 'K49', 'K50', 'K51', 'K19', 'K38', 'K44', 'K45', 'K46', 'K109'] },
  { nome: 'F12/U12', aplica: ['K47', 'K48', 'K49', 'K50', 'K51'], retoma: ['K19', 'K38', 'K44', 'K45', 'K46', 'K47', 'K48', 'K49', 'K50', 'K51', 'K109'], esperado: ['K47', 'K48', 'K49', 'K50', 'K51', 'K19', 'K38', 'K44', 'K45', 'K46', 'K109'] }
]
const inventario = [...new Set(SEIS.flatMap((c) => [...c.aplica, ...c.retoma]))].map((id) => K(id, 'FB'))
const nome = (id: string): string => `nome ${id}`

describe('planejamento · projeção no contrato curricular (workshop sem conceitos)', () => {
  for (const c of SEIS)
    it(`${c.nome}: conceitos = nomes de aplica e depois retoma, sem repetição, com os IDs na proveniência`, async () => {
      const { projetarUnidade, incompatibilidadesComCurriculo } = await projMod()
      const u = U('U01', { tipo: 'workshop', conceitos: [] }, { aplica: c.aplica, retoma: c.retoma })
      const antes = JSON.stringify(u)
      const p = projetarUnidade(u, inventario)
      assert.deepEqual(p.unidade.conceitos, c.esperado.map(nome))
      assert.deepEqual(p.derivacao, { campo: 'conceitos', regra: 'workshop-consolida-aplica-retoma', conhecimentos: c.esperado })
      assert.equal(JSON.stringify(u), antes, 'expansão original intacta')
      assert.equal(JSON.stringify(projetarUnidade(u, inventario)), JSON.stringify(p), 'determinística')
      for (const campo of ['conhecimentos', 'requisitosDeOutrasFases', 'marcos', 'pratica']) assert.ok(!(campo in p.unidade), `${campo} fica fora do currículo`)
      assert.deepEqual(incompatibilidadesComCurriculo(u, inventario, ['unidades', 0]), [])
    })

  it('lista já preenchida não é tocada; aula vazia não é derivada; sem conhecimento válido a falha continua', async () => {
    const { projetarUnidade, incompatibilidadesComCurriculo } = await projMod()
    const cheia = U('U01', { tipo: 'workshop', conceitos: ['o que o designer escreveu'] }, { aplica: ['K47'] })
    assert.deepEqual(projetarUnidade(cheia, inventario), { unidade: projetarUnidade(cheia, inventario).unidade, derivacao: null })
    assert.deepEqual(projetarUnidade(cheia, inventario).unidade.conceitos, ['o que o designer escreveu'])

    const aula = U('U01', { conceitos: [] }, { aplica: ['K47'] })
    assert.equal(projetarUnidade(aula, inventario).derivacao, null)
    assert.ok(incompatibilidadesComCurriculo(aula, inventario, ['unidades', 0]).some((x) => x.regra === 'lista-essencial-vazia' && x.caminho === '/unidades/0/conceitos'))

    const semValidos = U('U01', { tipo: 'workshop', conceitos: [] }, { aplica: ['K999'], retoma: ['K998'], apresenta: ['K47'], ensina: [] })
    assert.equal(projetarUnidade(semValidos, inventario).derivacao, null, 'IDs fora do inventário e `apresenta` não servem de base')
    assert.ok(incompatibilidadesComCurriculo(semValidos, inventario, ['unidades', 0]).some((x) => x.regra === 'lista-essencial-vazia'))

    const semNome = U('U01', { tipo: 'workshop', conceitos: [] }, { aplica: ['K47'] })
    assert.equal(projetarUnidade(semNome, [{ id: 'K47', nome: '  ' }]).derivacao, null, 'conhecimento sem nome no inventário não vira conceito')
  })

  it('deduplica por ID e por nome, ignorando IDs fora do inventário, na ordem da declaração', async () => {
    const { projetarUnidade } = await projMod()
    const inv = [K('K02', 'FB'), K('K01', 'FB'), { ...K('K03', 'FB'), nome: 'nome K01' }]
    const u = U('U01', { tipo: 'workshop', conceitos: [] }, { aplica: ['K02', 'K404', 'K01'], retoma: ['K01', 'K03', 'K02'] })
    const p = projetarUnidade(u, inv)
    assert.deepEqual(p.unidade.conceitos, ['nome K02', 'nome K01'])
    assert.deepEqual(p.derivacao?.conhecimentos, ['K02', 'K01'])
  })

  it('validação da expansão acusa a incompatibilidade antes da composição; a composição deriva e registra a proveniência', async () => {
    const { validarExpansao } = await import('../v2/planejamento/expansao')
    const { contratoDaFase, marcosDoMapa } = await import('../v2/planejamento/mapa')
    const { comporCurriculo } = await import('../v2/planejamento/compor')
    const m = mapa()
    const ex = expansoes()
    const ws = ex.FB.unidades.findIndex((u) => u.tipo === 'workshop')
    assert.ok(ws >= 0)
    ex.FB.unidades[ws].conceitos = []
    const antes = JSON.stringify(ex)
    const v = validarExpansao(ex.FB, contratoDaFase(m, 'FB'), m.inventario, marcosDoMapa(m))
    assert.ok(!v.problemas.some((p) => p.regra === 'lista-essencial-vazia'), 'workshop derivável: compatível')
    const c = comporCurriculo(m, ex)
    assert.equal(c.ok, true, JSON.stringify(c.problemas.filter((p) => p.nivel === 'erro')))
    assert.equal(JSON.stringify(ex), antes, 'expansões intactas')
    const [id, d] = Object.entries(c.manifesto.derivacoes)[0]
    const unidade = c.curriculo!.fases.flatMap((f) => f.unidades).find((u) => u.id === id)!
    const kws = ex.FB.unidades[ws].conhecimentos
    const esperado = [...new Set([...kws.aplica, ...kws.retoma])]
    assert.deepEqual(d, { campo: 'conceitos', regra: 'workshop-consolida-aplica-retoma', conhecimentos: esperado, fase: 'FB', idLocal: ex.FB.unidades[ws].id })
    assert.deepEqual(unidade.conceitos, esperado.map((k) => m.inventario.find((x) => x.id === k)!.nome))
    assert.equal(Object.keys(c.manifesto.derivacoes).length, 1, 'só o workshop vazio é derivado')
    assert.equal(JSON.stringify(comporCurriculo(m, ex)), JSON.stringify(c), 'composição determinística')

    // sem conhecimento válido: a expansão é rejeitada já na validação, e a composição também falha
    ex.FB.unidades[ws].conhecimentos = { ensina: [], retoma: [], apresenta: [], aplica: [] }
    assert.ok(validarExpansao(ex.FB, contratoDaFase(m, 'FB'), m.inventario, marcosDoMapa(m)).problemas.some((p) => p.regra === 'lista-essencial-vazia' && p.nivel === 'erro'))
    assert.equal(comporCurriculo(m, ex).ok, false)
  })
})
