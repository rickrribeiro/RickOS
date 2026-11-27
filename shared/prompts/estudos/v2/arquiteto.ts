import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Architect V1.1 (derivado do V1 externo; liberado para integração opt-in). Gera uma PROPOSTA de currículo (contrato curriculum-architect.v1); o estudante aprova.
 * Template: prompt externo `curriculum-architect.v1.1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Arquiteto = definirChamada<DadosV2>({
  id: 'estudos.v2.arquiteto',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/arquiteto.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('curriculum-architect.v1.1'),
  preparar: (d) => prepararExterno('curriculum-architect.v1.1', d),
  exemplo: exemploExterno('curriculum-architect.v1.1')
})
