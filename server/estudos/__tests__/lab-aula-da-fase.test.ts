import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

/**
 * Entrada do Lesson Author a partir de uma fase expandida (laboratório, sem IA): currículo parcial no
 * contrato atual, recorte de produção + recorte do planejamento, nada presumido sobre o estudante.
 */
/* eslint-disable @typescript-eslint/consistent-type-imports */
const imp = async (): Promise<typeof import('../lab/r3/aulaDaFase')> => import('../lab/r3/aulaDaFase')

const base = {
  idioma_explicacao: 'pt-BR',
  tipo_estudo: 'engenharia' as const,
  idioma_alvo: null,
  pedido_original: 'p',
  perfil_estudante: { declarado: { conhecimentoEspecifico: 'zero', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] },
  objetivo_formacao: 'o',
  restricoes_e_preferencias: { declaradas: [], decisoesReservadas: [], preferencias: { granularidade: 'focada' } },
  fontes_disponiveis: []
}
const mapa = {
  objetivoInterpretado: 'obj',
  competencias: [{ id: 'C01', descricao: 'c1', prioridade: 'essencial' }, { id: 'C02', descricao: 'c2', prioridade: 'essencial' }],
  fases: [{ id: 'FA', titulo: 'A', resultado: 'r' }, { id: 'FB', titulo: 'B', resultado: 'r' }, { id: 'FC', titulo: 'C', resultado: 'r' }],
  inventario: [
    { id: 'K02', nome: 'ciclo', fase: 'FA', tratamento: 'aplicar' },
    { id: 'K10', nome: 'anatomia', fase: 'FB', tratamento: 'aprofundar' },
    { id: 'K11', nome: 'for', fase: 'FB', tratamento: 'aprofundar' },
    { id: 'K30', nome: 'identidade', fase: 'FC', tratamento: 'aprofundar' }
  ]
}
const contrato = {
  id: 'FB',
  titulo: 'B',
  resultado: 'r',
  recebe: [{ id: 'K02', nome: 'ciclo', tratamento: 'aplicar' as const, prioridade: 'essencial' as const }],
  entrega: [],
  reservadoParaDepois: [{ conhecimento: 'K30', fase: 'FC', motivo: 'depois' }],
  competencias: [{ id: 'C02' }]
}
const un = (id: string, pre: string[], k: { ensina: string[]; retoma: string[]; apresenta: string[] }): Record<string, unknown> => ({
  id, titulo: `T ${id}`, tipo: 'aula', prioridade: 'essencial', perguntaCentral: 'p?', objetivos: ['o'], conceitos: ['c'], relacoes: 'r', limitesEscopo: 'l', exemplo: 'e', atividade: 'a', perguntaDiagnostica: 'd?', criteriosDominio: [`crit ${id}`], competencias: ['C02'], preRequisitos: pre, preRequisitosExternos: [], conhecimentos: k, requisitosDeOutrasFases: []
})
const fase = {
  faseId: 'FB',
  unidades: [un('U01', [], { ensina: ['K10'], retoma: ['K02'], apresenta: [] }), un('U02', ['U01'], { ensina: ['K11'], retoma: ['K10'], apresenta: ['K30'] })],
  coberturaDaFase: [],
  propostasDeRevisaoDoMapa: [],
  pendencias: []
}

describe('lab · aula a partir de uma fase expandida', () => {
  it('currículo parcial válido no contrato atual, sem campos do planejamento', async () => {
    const a = await imp()
    const { validarCurriculo } = await import('../v2/contrato')
    const c = a.curriculoDaFase(fase as never, contrato as never, mapa as never, 'Título')
    assert.ok(validarCurriculo(c).ok)
    const u = c.fases[0].unidades[1] as unknown as Record<string, unknown>
    assert.ok(!('conhecimentos' in u) && !('requisitosDeOutrasFases' in u))
    assert.deepEqual(c.competencias.map((k) => k.id), ['C02'])
  })

  it('contexto: recorte de produção + planejamento; nada presumido sobre o estudante', async () => {
    const a = await imp()
    const { dados } = a.dadosAulaDaFase(base as never, fase as never, contrato as never, mapa as never, 'U02', 'Título')
    const ctx = dados.contexto_curricular as string
    assert.match(ctx, /ainda não aprovada/)
    assert.match(ctx, /fase FB, 2ª de 3/)
    assert.match(ctx, /ENSINA[^\n]*\n- K11 — for/)
    assert.match(ctx, /K10 — anatomia \(previsto em U01\)/)
    assert.match(ctx, /K30 — identidade \(reservado à fase FC: depois\)/)
    assert.match(ctx, /Estudo registrado: sem registro de estudo/)
    const est = dados.estado_aprendizagem as { criterios: { situacao: string }[] }
    assert.ok(est.criterios.length === 2 && est.criterios.every((c) => c.situacao === 'nao-avaliado'))
    assert.equal(dados.pedido_estudante, null)
    assert.match(dados.especificacao_aula as string, /^Título: T U02/)
  })
})
