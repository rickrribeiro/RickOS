import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Planner V1 (planejamento detalhado por fases): mapa global com competências, inventário de conhecimentos (K-ids, família, tratamento, prioridade, base), fases com fronteiras, marcos práticos e cenário cumulativo. Mesmas variáveis do Architect. Só roda quando o estudante escolhe o planejamento por fases.
 * Template: prompt externo `curriculum-planner.v1` (shared/prompts/estudos/v2/externos.gerado.ts, fonte em
 * docs/studies/planejamento-hierarquico/prompts/), sem alteração. Contrato `curriculum-planner.v1`.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/planejamento/servico.ts).
 */
export const estudosV2Planner = definirChamada<DadosV2>({
  id: 'estudos.v2.planner',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/planner.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/planejamento/servico.ts)',
  template: corpoDoPrompt('curriculum-planner.v1'),
  preparar: (d) => prepararExterno('curriculum-planner.v1', d),
  exemplo: exemploExterno('curriculum-planner.v1')
})
