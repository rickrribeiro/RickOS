import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Reviewer V1.1 CANDIDATO: mesmo contrato curriculum-reviewer.v1 do V1; acrescenta a
 * auditoria de viabilidade pedagógica e granularidade (densidade, uniformidade de preenchimento, aplicação
 * progressiva). Roda na revisão automática de propostas do Architect V1.3 ou quando escolhido ao revisar;
 * o V1 segue padrão.
 * Template: prompt derivado `curriculum-reviewer.v1.1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2RevisorV11 = definirChamada<DadosV2>({
  id: 'estudos.v2.revisorV11',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/revisorV11.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('curriculum-reviewer.v1.1'),
  preparar: (d) => prepararExterno('curriculum-reviewer.v1.1', d),
  exemplo: exemploExterno('curriculum-reviewer.v1.1')
})
