import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Technical Reviewer V1 externo: revisão factual, técnica e pedagógica de uma versão exata de aula ou prática (com a aula de referência). Sob demanda; nenhuma correção automática.
 * Template: prompt externo `technical-reviewer.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxoF8.ts).
 */
export const estudosV2RevisaoTecnica = definirChamada<DadosV2>({
  id: 'estudos.v2.revisaoTecnica',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/revisaoTecnica.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxoF8.ts)',
  template: corpoDoPrompt('technical-reviewer.v1'),
  preparar: (d) => prepararExterno('technical-reviewer.v1', d),
  exemplo: exemploExterno('technical-reviewer.v1')
})
