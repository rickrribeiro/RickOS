/**
 * Versão de prompt escolhida pelo estudante para gerar (masterclass vNext). O padrão é sempre a de
 * produção; a candidata só vale depois de escolhida no seletor. É uma conveniência por navegador
 * (localStorage, com try/catch): o que de fato rodou fica registrado em cada execução (promptId).
 */
export type VersaoArquitetoUi = '1.1' | '1.2' | '1.3'
export type VersaoAulaUi = '1.0' | '1.1'

const chave = (tipo: 'arquiteto' | 'aula', topicId: number): string => `estudos.v2.versaoPrompt.${tipo}.${topicId}`

function ler(k: string): string | null {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}

function gravar(k: string, v: string): void {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* sem armazenamento: vale só nesta tela */
  }
}

export const versaoArquiteto = (topicId: number): VersaoArquitetoUi => {
  const v = ler(chave('arquiteto', topicId))
  return v === '1.2' || v === '1.3' ? v : '1.1'
}
export const definirVersaoArquiteto = (topicId: number, v: VersaoArquitetoUi): void => gravar(chave('arquiteto', topicId), v)
export const versaoAula = (topicId: number): VersaoAulaUi => (ler(chave('aula', topicId)) === '1.1' ? '1.1' : '1.0')
export const definirVersaoAula = (topicId: number, v: VersaoAulaUi): void => gravar(chave('aula', topicId), v)

/** Estratégia de planejamento escolhida explicitamente (direto = Architect; fases = Planner + Phase Designer). */
export type EstrategiaPlanejamento = 'direto' | 'fases'
const chaveEstrategia = (topicId: number): string => `estudos.v2.estrategia.${topicId}`
export const estrategiaPlanejamento = (topicId: number): EstrategiaPlanejamento | null => {
  const v = ler(chaveEstrategia(topicId))
  return v === 'direto' || v === 'fases' ? v : null
}
export const definirEstrategiaPlanejamento = (topicId: number, v: EstrategiaPlanejamento): void => gravar(chaveEstrategia(topicId), v)
