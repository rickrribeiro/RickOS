import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { expansoes, mapa, U } from './fixtures-planejamento'
import type { EmendaFase } from '../v2/planejamento/tipos'

/**
 * Emenda versionada de fase (sem IA) e referências narrativas resolvidas na composição (A08).
 * Fixtures sintéticas: FA (2 unidades), FB (3), FC (2).
 */
const emendaFB = (o: Partial<EmendaFase> = {}): EmendaFase => ({
  id: 'A99-FB',
  faseId: 'FB',
  base: { parteUid: 'pp_base', conteudoSha: 'a'.repeat(64) },
  achados: ['A99'],
  motivo: 'prática antes da integração',
  insercoes: [{ depoisDe: 'U02', antesDe: ['U03'], unidade: U('U09', { tipo: 'workshop', preRequisitos: ['U02'], relacoes: 'U01 e U02 fornecem a base; prepara U03.' }, { aplica: ['K10'], retoma: ['K10', 'K11'] }) }],
  vinculos: [],
  lacunas: [],
  ...o
})

describe('planejamento · emenda versionada de fase', () => {
  it('insere o workshop na posição declarada, valida pelas regras da fase, registra a emenda e não muda a base', async () => {
    const { aplicarEmenda } = await import('../v2/planejamento/emenda')
    const m = mapa()
    const base = expansoes().FB
    const antes = JSON.stringify(base)
    const r = aplicarEmenda(m, base, emendaFB())
    assert.ok(r.expansao, JSON.stringify(r.problemas))
    assert.deepEqual(r.expansao.unidades.map((u) => u.id), ['U01', 'U02', 'U09', 'U03'])
    assert.equal(r.expansao.emendas?.[0].id, 'A99-FB')
    assert.deepEqual(r.expansao.entregas, base.entregas, 'entregas intactas')
    assert.equal(JSON.stringify(base), antes, 'expansão-base imutável')
    assert.equal(JSON.stringify(aplicarEmenda(m, base, emendaFB())), JSON.stringify(r), 'determinística')
  })

  it('recusa: não workshop, ensino novo, ID repetido, posição incoerente, emenda já aplicada, conhecimento não disponível', async () => {
    const { aplicarEmenda } = await import('../v2/planejamento/emenda')
    const m = mapa()
    const base = expansoes().FB
    const regras = (e: EmendaFase, b = base): string[] => aplicarEmenda(m, b, e).problemas.filter((p) => p.nivel === 'erro').map((p) => p.regra)
    const ins = (u: ReturnType<typeof U>, o: Partial<EmendaFase['insercoes'][number]> = {}): Partial<EmendaFase> => ({ insercoes: [{ depoisDe: 'U02', antesDe: ['U03'], unidade: u, ...o }] })
    assert.ok(regras(emendaFB(ins(U('U09', { preRequisitos: ['U02'] }, { aplica: ['K10'] })))).includes('insercao-nao-workshop'))
    assert.ok(regras(emendaFB(ins(U('U09', { tipo: 'workshop' }, { ensina: ['K10'] })))).includes('insercao-ensina'))
    assert.ok(regras(emendaFB(ins(U('U02', { tipo: 'workshop' }, { aplica: ['K10'] })))).includes('id-local-repetido'))
    assert.ok(regras(emendaFB(ins(U('U09', { tipo: 'workshop' }, { aplica: ['K10'] }), { depoisDe: 'U03', antesDe: ['U02'] }))).includes('posicao-incoerente'))
    const aplicada = aplicarEmenda(m, base, emendaFB()).expansao!
    assert.ok(regras(emendaFB(), aplicada).includes('emenda-ja-aplicada'), 'a mesma emenda nunca entra duas vezes')
    // K20 é de FC (posterior): a validação da fase acusa o problema novo e a emenda é recusada
    assert.ok(aplicarEmenda(m, base, emendaFB(ins(U('U09', { tipo: 'workshop', preRequisitos: ['U02'] }, { aplica: ['K20'] })))).expansao === null)
    assert.ok(regras(emendaFB({ vinculos: [{ unidade: 'U01', requer: { fase: 'FC', unidade: 'U01' }, motivo: 'm' }] })).includes('vinculo-nao-anterior'))
  })

  it('composição: manifesto registra inserção, vínculo, lacuna e achados; vínculo vira pré-requisito formal; IDs globais deslocados', async () => {
    const { aplicarEmenda } = await import('../v2/planejamento/emenda')
    const { comporCurriculo } = await import('../v2/planejamento/compor')
    const m = mapa()
    const ex = expansoes()
    ex.FB = aplicarEmenda(m, ex.FB, emendaFB()).expansao!
    ex.FC = aplicarEmenda(m, ex.FC, { ...emendaFB({ id: 'A98-FC', faseId: 'FC', insercoes: [], lacunas: ['FC/U02 depende de FA/U01 sem o contrato declarar'] }), vinculos: [{ unidade: 'U02', requer: { fase: 'FA', unidade: 'U01' }, motivo: 'retomada explícita antes da atividade' }] }).expansao!
    const c = comporCurriculo(m, ex)
    assert.equal(c.ok, true, JSON.stringify(c.problemas.filter((p) => p.nivel === 'erro')))
    const us = c.curriculo!.fases.flatMap((f) => f.unidades)
    assert.equal(us.length, 8)
    assert.deepEqual(c.manifesto.emendas.map((e) => [e.id, e.fase, e.insercoes.map((x) => x.unidade), e.vinculos.map((v) => [v.unidade, v.requer])]), [['A99-FB', 'FB', ['U005'], []], ['A98-FC', 'FC', [], [['U008', 'U001']]]])
    assert.equal(c.manifesto.unidades.U005.emenda, 'A99-FB')
    assert.equal(c.manifesto.unidades.U006.idLocal, 'U03', 'identidade (fase, idLocal) preservada com ID global novo')
    assert.ok(us.find((u) => u.id === 'U008')!.preRequisitos.includes('U001'), 'vínculo declarado vira pré-requisito')
    assert.deepEqual(c.manifesto.lacunasConhecidas, [{ fase: 'FC', emenda: 'A98-FC', texto: 'FC/U02 depende de FA/U01 sem o contrato declarar' }])
    // essencial não pode depender de opcional pelo vínculo
    const ex2 = expansoes()
    ex2.FA.unidades.push(U('U03', { prioridade: 'opcional', competencias: ['C01'], preRequisitos: ['U01'] }, { retoma: ['K01'], aplica: ['K01'] }))
    ex2.FC = aplicarEmenda(m, ex2.FC, { ...emendaFB({ id: 'X', faseId: 'FC', insercoes: [] }), vinculos: [{ unidade: 'U02', requer: { fase: 'FA', unidade: 'U03' }, motivo: 'm' }] }).expansao!
    assert.ok(comporCurriculo(m, ex2).problemas.some((p) => p.regra === 'vinculo-essencial-opcional'))
  })
})

describe('planejamento · referências narrativas (A08)', () => {
  const ctx = (fase: string, ids: Record<string, string>, outras: Record<string, Record<string, string>> = {}) => ({
    fase,
    ids: new Map(Object.entries(ids)),
    idsDe: (f: string) => (outras[f] ? new Map(Object.entries(outras[f])) : undefined),
    conhecimentos: new Map([
      ['K22', { nome: 'Renomeação preservando identidade', ensino: ['U079', 'U080'] }],
      ['K43', { nome: 'Fatia AWS', ensino: [] }]
    ]),
    marcos: new Map([['M05', { fase: 'F05', descricao: 'Adotar um objeto e registrar a saída dele.' }]])
  })

  it('ID local resolve pela fase de origem: o mesmo U05 em fases diferentes aponta para unidades diferentes', async () => {
    const { resolverTexto } = await import('../v2/planejamento/referencias')
    assert.equal(resolverTexto('U05 fornece a entrega.', ctx('F03', { U05: 'U051' }), 'relacoes').texto, 'U051 (U05 da F03) fornece a entrega.')
    assert.equal(resolverTexto('U05 fornece a entrega.', ctx('F15', { U05: 'U215' }), 'relacoes').texto, 'U215 (U05 da F15) fornece a entrega.')
    // fase citada explicitamente: resolve naquela fase; fase desconhecida: ambígua e intacta
    assert.equal(resolverTexto('como em U05 da F03.', ctx('F15', { U05: 'U215' }, { F03: { U05: 'U051' } }), 'r').texto, 'como em U051 (U05 da F03).')
    assert.equal(resolverTexto('como em U05 da F09.', ctx('F15', { U05: 'U215' }), 'r').referencias[0].tipo, 'ambigua')
  })

  it('faixas contíguas e não contíguas; conhecimento distribuído lista todas as unidades de ensino; marco', async () => {
    const { resolverTexto } = await import('../v2/planejamento/referencias')
    const c = ctx('F01', { U01: 'U001', U02: 'U002', U03: 'U004', U04: 'U005' })
    assert.equal(resolverTexto('de U01–U02 e U02-U03', c, 'r').texto, 'de U001–U002 (U01–U02 da F01) e U002 e U004 (U02-U03 da F01)')
    assert.equal(resolverTexto('fica em K22; ver K43.', c, 'r').texto, 'fica em «Renomeação preservando identidade» (K22, ensinado em U079 e U080); ver «Fatia AWS» (K43).')
    assert.equal(resolverTexto('registre M05 como análise', c, 'r').texto, 'registre M05 (marco prático da F05: «Adotar um objeto e registrar a saída dele») como análise')
  })

  it('inexistente, ambíguo, literal técnico e fase ficam intactos; inexistente e ambíguo são registrados', async () => {
    const { resolverTexto } = await import('../v2/planejamento/referencias')
    const c = ctx('F01', { U01: 'U001' })
    const t = 'U99 e K404 e M77; U5 e U215 e U03–U01; `U01` em código, arquivo U01.tf, caminho /x/U01, id_U01, F02 recebida.'
    const r = resolverTexto(t, c, 'r')
    assert.equal(r.texto, t)
    assert.deepEqual(r.referencias.map((x) => [x.original, x.tipo]), [['U99', 'inexistente'], ['K404', 'inexistente'], ['M77', 'inexistente'], ['U5', 'ambigua'], ['U215', 'ambigua'], ['U03–U01', 'ambigua']])
    assert.equal(resolverTexto('U01–U03', ctx('F01', { U01: 'U001', U02: 'U002' }), 'r').referencias[0].tipo, 'inexistente', 'faixa com ponta inexistente')
  })

  it('composição: resolve do texto ORIGINAL depois da emenda, não toca pré-requisitos nem campo derivado, avisa o que não resolve', async () => {
    const { aplicarEmenda } = await import('../v2/planejamento/emenda')
    const { comporCurriculo } = await import('../v2/planejamento/compor')
    const m = mapa()
    const ex = expansoes()
    ex.FB.unidades[2].relacoes = 'U01 e U02 fornecem a base; ver K10 e U77.'
    ex.FC.unidades[0].relacoes = 'U01 desta fase não é o U01 de FB.'
    ex.FB = aplicarEmenda(m, ex.FB, emendaFB()).expansao!
    const antes = JSON.stringify(ex)
    const c = comporCurriculo(m, ex)
    assert.equal(c.ok, true, JSON.stringify(c.problemas.filter((p) => p.nivel === 'erro')))
    assert.equal(JSON.stringify(ex), antes, 'expansões intactas')
    const u = (id: string) => c.curriculo!.fases.flatMap((f) => f.unidades).find((x) => x.id === id)!
    // FB: U01→U003, U02→U004, U09 (emenda)→U005, U03→U006; FC: U01→U007
    assert.equal(u('U005').relacoes, 'U003 (U01 da FB) e U004 (U02 da FB) fornecem a base; prepara U006 (U03 da FB).')
    assert.equal(u('U006').relacoes, 'U003 (U01 da FB) e U004 (U02 da FB) fornecem a base; ver «nome K10» (K10, ensinado em U003 e U004) e U77.')
    assert.equal(u('U007').relacoes, 'U007 (U01 da FC) desta fase não é o U003 (U01 de FB).', 'cada ID local resolvido pela sua fase')
    assert.deepEqual(u('U006').preRequisitos, ['U004'], 'narrativa não vira pré-requisito')
    assert.ok(c.problemas.some((p) => p.regra === 'referencia-inexistente' && p.mensagem.includes('U77')))
    assert.deepEqual(c.manifesto.referencias.U006.filter((r) => r.campo === 'relacoes').map((r) => [r.original, r.tipo]), [['U01', 'unidade-local'], ['U02', 'unidade-local'], ['K10', 'conhecimento'], ['U77', 'inexistente']])
    assert.equal(JSON.stringify(comporCurriculo(m, ex)), JSON.stringify(c), 'determinística')
  })
})
