import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Phase Designer V1 (planejamento detalhado por fases): expande UMA fase do mapa aprovado em unidades no contrato atual + vínculos (ensina/retoma/apresenta/aplica), requisitos de outras fases, marcos e prática; entregas e não cobertos. Variáveis do Architect + mapa_global + contrato_fase.
 * Template: prompt externo `phase-designer.v1` (shared/prompts/estudos/v2/externos.gerado.ts, fonte em
 * docs/studies/planejamento-hierarquico/prompts/), sem alteração. Contrato `phase-designer.v1`.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/planejamento/servico.ts).
 */
export const estudosV2PhaseDesigner = definirChamada<DadosV2>({
  id: 'estudos.v2.phaseDesigner',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/phaseDesigner.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/planejamento/servico.ts)',
  template: corpoDoPrompt('phase-designer.v1'),
  preparar: (d) => prepararExterno('phase-designer.v1', d),
  exemplo: exemploExterno('phase-designer.v1')
})
