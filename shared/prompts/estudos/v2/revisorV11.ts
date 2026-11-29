import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → Curriculum Reviewer V1.1, versão de PRODUÇÃO (única) de toda nova revisão, inclusive de propostas
 * antigas: contrato curriculum-reviewer.v1; auditoria de viabilidade pedagógica e granularidade. O V1 foi aposentado
 * (revisões antigas continuam registradas com o promptId que as produziu).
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
