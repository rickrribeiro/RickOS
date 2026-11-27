import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Learning Assessor V1 externo: avalia UMA tentativa imutável contra os critérios pedidos (contrato learning-assessor.v1). Não promove domínio sozinho; o servidor decide condição e proveniência.
 * Template: prompt externo `learning-assessor.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Avaliacao = definirChamada<DadosV2>({
  id: 'estudos.v2.avaliacao',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/avaliacao.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('learning-assessor.v1'),
  preparar: (d) => prepararExterno('learning-assessor.v1', d),
  exemplo: exemploExterno('learning-assessor.v1')
})
