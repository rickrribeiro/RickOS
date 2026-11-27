import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Reviewer V1 externo: revisa a versão proposta exata (contrato curriculum-reviewer.v1). Achados viram pendências; aceitar não aprova nada.
 * Template: prompt externo `curriculum-reviewer.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Revisor = definirChamada<DadosV2>({
  id: 'estudos.v2.revisor',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/revisor.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('curriculum-reviewer.v1'),
  preparar: (d) => prepararExterno('curriculum-reviewer.v1', d),
  exemplo: exemploExterno('curriculum-reviewer.v1')
})
