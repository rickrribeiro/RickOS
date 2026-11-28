import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Architect V1.3 CANDIDATO (granularidade pedagógica): mesmas variáveis e mesmo contrato
 * curriculum-architect.v1 da V1.2; acrescenta dimensionamento pelo conteúdo, teste de separação pedagógica, entrada
 * na formação, prática progressiva, continuidade e ecossistema. Só roda quando o estudante escolhe a V1.3 ao gerar
 * (a revisão automática dessa proposta usa o Reviewer V1.1); a V1.1 segue padrão.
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
