/**
 * Preferências de geração por navegador (localStorage, com try/catch). Não há escolha de versão de prompt:
 * cada agente tem uma versão de produção (o que de fato rodou fica registrado em cada execução).
 */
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

/** Estratégia de planejamento escolhida explicitamente (direto = Architect; fases = Planner + Phase Designer). */
export type EstrategiaPlanejamento = 'direto' | 'fases'
const chaveEstrategia = (topicId: number): string => `estudos.v2.estrategia.${topicId}`
export const estrategiaPlanejamento = (topicId: number): EstrategiaPlanejamento | null => {
  const v = ler(chaveEstrategia(topicId))
  return v === 'direto' || v === 'fases' ? v : null
}
export const definirEstrategiaPlanejamento = (topicId: number, v: EstrategiaPlanejamento): void => gravar(chaveEstrategia(topicId), v)
