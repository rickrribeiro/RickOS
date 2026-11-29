import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Architect V1.3, versão de PRODUÇÃO do planejamento direto (única): contrato
 * curriculum-architect.v1; dimensionamento pelo conteúdo, teste de separação pedagógica, entrada na formação, prática
 * progressiva, continuidade e ecossistema. As versões V1.1 e V1.2 foram aposentadas (ver fontes/PROVENIENCIA.json).
 * Template: prompt derivado `curriculum-architect.v1.3` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2ArquitetoV13 = definirChamada<DadosV2>({
  id: 'estudos.v2.arquitetoV13',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/arquitetoV13.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('curriculum-architect.v1.3'),
  preparar: (d) => prepararExterno('curriculum-architect.v1.3', d),
  exemplo: exemploExterno('curriculum-architect.v1.3')
})
