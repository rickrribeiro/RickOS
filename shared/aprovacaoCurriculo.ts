/**
 * Aprovação de um currículo do Estudo guiado: o que a pessoa está aprovando, mostrado ANTES de confirmar,
 * e a recomendação entre as propostas abertas. Puro (sem i18n): usado pela interface e pelos testes.
 */
export interface PropostaParaAprovar {
  id: number
  uid: string
  version: number
  origin: string
  conteudo: { fases: { unidades: { tipo: string }[] }[] }
}

export interface ResumoAprovacao {
  /** a confirmação fica presa a ESTA versão exata (o servidor confere id, uid e versão) */
  confirmacao: { curriculumId: number; uid: string; versao: number }
  formacao: string
  origem: 'planejamento' | 'arquiteto' | 'outra'
  origemBruta: string
  fases: number
  unidades: number
  aulas: number
  workshops: number
  diagnosticos: number
  /** versões das outras propostas abertas, que a aprovação descarta */
  descartadas: number[]
  /** versão ativa que passa a substituída, se houver */
  substitui: number | null
}

export function resumoAprovacao(formacao: string, p: PropostaParaAprovar, propostas: { id: number; version: number }[], ativa: { version: number } | null): ResumoAprovacao {
  const us = p.conteudo.fases.flatMap((f) => f.unidades)
  const conta = (tipo: string): number => us.filter((u) => u.tipo === tipo).length
  return {
    confirmacao: { curriculumId: p.id, uid: p.uid, versao: p.version },
    formacao,
    origem: p.origin === 'planejamento' ? 'planejamento' : p.origin === 'arquiteto' ? 'arquiteto' : 'outra',
    origemBruta: p.origin,
    fases: p.conteudo.fases.length,
    unidades: us.length,
    aulas: conta('aula'),
    workshops: conta('workshop'),
    diagnosticos: conta('diagnostico'),
    descartadas: propostas.filter((x) => x.id !== p.id).map((x) => x.version).sort((a, b) => b - a),
    substitui: ativa?.version ?? null
  }
}

/**
 * Proposta recomendada: a mais nova composta pelo planejamento por fases, quando existir. As demais continuam
 * acessíveis, agrupadas à parte. Sem proposta do planejamento, nenhuma é destacada (lista como antes).
 */
export function agruparPropostas<T extends { version: number; origin: string }>(ps: readonly T[]): { recomendada: T | null; demais: T[] } {
  const ordenadas = [...ps].sort((a, b) => b.version - a.version)
  const recomendada = ordenadas.find((p) => p.origin === 'planejamento') ?? null
  return { recomendada, demais: ordenadas.filter((p) => p !== recomendada) }
}
