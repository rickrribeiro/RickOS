import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Architect V1.2 CANDIDATO (pacote masterclass vNext): mesmas variáveis e mesmo contrato
 * curriculum-architect.v1 da V1.1; acrescenta "percurso como experiência de ensino" (entrada acessível, profundidade
 * distribuída, diagnóstico só quando justificado). Só roda quando o estudante escolhe a V1.2 ao gerar; a V1.1 segue padrão.
 * Template: prompt externo `curriculum-architect.v1.2` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2ArquitetoV12 = definirChamada<DadosV2>({
  id: 'estudos.v2.arquitetoV12',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/arquitetoV12.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('curriculum-architect.v1.2'),
  preparar: (d) => prepararExterno('curriculum-architect.v1.2', d),
  exemplo: exemploExterno('curriculum-architect.v1.2')
})
