import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Diagnostic Designer V1 externo: tarefas da unidade de diagnóstico, com parte visível e guia privado separados (contrato unit-execution.v1). Não avalia nem altera estado.
 * Template: prompt externo `diagnostic-designer.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Diagnostico = definirChamada<DadosV2>({
  id: 'estudos.v2.diagnostico',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/diagnostico.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('diagnostic-designer.v1'),
  preparar: (d) => prepararExterno('diagnostic-designer.v1', d),
  exemplo: exemploExterno('diagnostic-designer.v1')
})
