import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Practice Designer V1 externo (Markdown): exercícios, gabarito comentado e cartões sugeridos a partir da versão exata da aula aberta. O parser estrito do servidor valida antes de publicar.
 * Template: prompt externo `material-pratica.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Pratica = definirChamada<DadosV2>({
  id: 'estudos.v2.pratica',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/pratica.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('material-pratica.v1'),
  preparar: (d) => prepararExterno('material-pratica.v1', d),
  exemplo: exemploExterno('material-pratica.v1')
})
