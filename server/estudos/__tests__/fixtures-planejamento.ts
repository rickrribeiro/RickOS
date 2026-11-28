import type { ExpansaoFase, MapaPlanner } from '../v2/planejamento/tipos'

/** Fixtures sintéticas do planejamento por fases (3 fases, aplicar com base, marco prático, entregas). */
export const K = (id: string, fase: string, tratamento: 'aprofundar' | 'aplicar' | 'apresentar' = 'aprofundar', base: string[] = [], prioridade: 'essencial' | 'recomendado' | 'opcional' = 'essencial') => ({ id, nome: `nome ${id}`, descricao: `d ${id}`, familia: '', natureza: 'mecanismo' as const, competencias: [fase === 'FA' ? 'C01' : 'C02'], fase, tratamento, prioridade, base, observacao: '' })
export const fase = (id: string, o: Partial<MapaPlanner['fases'][number]> = {}): MapaPlanner['fases'][number] => ({ id, titulo: `Fase ${id}`, resultado: `r ${id}`, escopo: 'e', dependeDe: [], competencias: [id === 'FA' ? 'C01' : 'C02'], recebe: [], reservadoParaDepois: [], marcosPraticos: [], limites: 'l', recursos: '', ...o })

export function mapa(): MapaPlanner {
  return {
    titulo: 'Formação sintética',
    objetivoInterpretado: 'obj',
    calibracao: { pontoDePartida: 'zero', conhecimentosAdjacentes: [], evidenciasUtilizadas: [], hipoteses: [], estrategia: 'e' },
    competencias: [
      { id: 'C01', descricao: 'c1', prioridade: 'essencial', evidenciaDominio: 'ev1' },
      { id: 'C02', descricao: 'c2', prioridade: 'essencial', evidenciaDominio: 'ev2' }
    ],
    cenarioCumulativo: { descricao: 'um catálogo que cresce', evolucao: [{ fase: 'FB', incremento: 'tipado' }] },
    inventario: [K('K01', 'FA'), K('K02', 'FA', 'aplicar', ['K01']), K('K10', 'FB'), K('K11', 'FB'), K('K12', 'FB', 'aplicar', ['K10', 'K11', 'K01']), K('K20', 'FC'), K('K21', 'FC', 'apresentar', [], 'opcional')],
    fases: [
      fase('FA'),
      fase('FB', { dependeDe: ['FA'], recebe: ['K01'], reservadoParaDepois: [{ conhecimento: 'K20', fase: 'FC', motivo: 'depois' }], marcosPraticos: [{ id: 'M01', descricao: 'integrar', autonomia: 'assistida', evidencia: 'execucao-real', integra: ['K10', 'K11', 'K01'], recursos: 'local' }] }),
      fase('FC', { dependeDe: ['FB'], recebe: ['K10', 'K12'] })
    ],
    entregaFinal: { descricao: 'final', criterios: ['c'], competencias: ['C01', 'C02'] },
    decisoesEmAberto: [],
    lacunasEVerificacoes: []
  }
}

export const U = (id: string, o: Record<string, unknown> = {}, k: Partial<Record<'ensina' | 'retoma' | 'apresenta' | 'aplica', string[]>> = {}): ExpansaoFase['unidades'][number] =>
  ({ id, titulo: `T ${id} ${JSON.stringify(k)}`, tipo: 'aula', prioridade: 'essencial', perguntaCentral: 'p?', objetivos: ['o'], conceitos: ['c'], relacoes: 'r', limitesEscopo: 'l', exemplo: 'e', atividade: 'a', perguntaDiagnostica: 'd?', criteriosDominio: ['k'], competencias: ['C02'], preRequisitos: [], preRequisitosExternos: [], conhecimentos: { ensina: [], retoma: [], apresenta: [], aplica: [], ...k }, requisitosDeOutrasFases: [], marcos: [], pratica: { autonomia: 'assistida', evidencia: 'execucao-real' }, ...o }) as never

export function expansoes(): Record<string, ExpansaoFase> {
  const vazio = { naoCobertos: [], propostasDeRevisaoDoMapa: [], pendencias: [] }
  return {
    FA: { faseId: 'FA', unidades: [U('U01', { competencias: ['C01'] }, { ensina: ['K01'] }), U('U02', { tipo: 'workshop', competencias: ['C01'], preRequisitos: ['U01'] }, { aplica: ['K02'], retoma: ['K01'] })], entregas: [{ conhecimento: 'K01', unidades: ['U01'], garante: 'g' }, { conhecimento: 'K02', unidades: ['U02'], garante: 'g' }], ...vazio },
    FB: {
      faseId: 'FB',
      unidades: [
        U('U01', { requisitosDeOutrasFases: ['K01'] }, { ensina: ['K10'], retoma: ['K01'] }),
        U('U02', { preRequisitos: ['U01'] }, { ensina: ['K10', 'K11'], apresenta: ['K20'] }),
        // K12 (aplicar): primeira aplicação sem ensino isolado da capacidade; base K10, K11 (fase) e K01 (recebido) já previstas
        U('U03', { tipo: 'workshop', preRequisitos: ['U02'], marcos: ['M01'] }, { aplica: ['K12'], retoma: ['K10', 'K11'] })
      ],
      entregas: [
        { conhecimento: 'K10', unidades: ['U01', 'U02'], garante: 'g' },
        { conhecimento: 'K11', unidades: ['U02'], garante: 'g' },
        { conhecimento: 'K12', unidades: ['U03'], garante: 'g' }
      ],
      ...vazio
    },
    FC: { faseId: 'FC', unidades: [U('U01', { requisitosDeOutrasFases: ['K10'] }, { ensina: ['K20'], retoma: ['K10'], apresenta: ['K21'] }), U('U02', { tipo: 'workshop', preRequisitos: ['U01'], requisitosDeOutrasFases: ['K12'] }, { aplica: ['K12', 'K20'] })], entregas: [{ conhecimento: 'K20', unidades: ['U01'], garante: 'g' }], ...vazio }
  }
}

