import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_SOL, type DadosV2 } from './base'

/**
 * Estudos v2 → curriculum-revision V1 externo: com os achados ACEITOS, devolve uma proposta de nova versão completa, mudanças rastreadas e mapeamento (contrato curriculum-revision.v1). Não aplica nada.
 * Template: prompt externo `curriculum-revision.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Correcao = definirChamada<DadosV2>({
  id: 'estudos.v2.correcao',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_SOL.modelo,
  effort: PERFIL_V2_SOL.effort,
  arquivo: 'estudos/v2/correcao.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('curriculum-revision.v1'),
  preparar: (d) => prepararExterno('curriculum-revision.v1', d),
  exemplo: exemploExterno('curriculum-revision.v1')
})
