import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Workshop Designer V1 externo: tarefas de aplicação da unidade de workshop (contrato unit-execution.v1), liberadas em sequência pelo servidor.
 * Template: prompt externo `workshop-designer.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Workshop = definirChamada<DadosV2>({
  id: 'estudos.v2.workshop',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/workshop.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('workshop-designer.v1'),
  preparar: (d) => prepararExterno('workshop-designer.v1', d),
  exemplo: exemploExterno('workshop-designer.v1')
})
