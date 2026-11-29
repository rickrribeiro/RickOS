import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_ASTRA, type DadosV2 } from './base'

/**
 * Estudos v2 → Interactive Tutor V1 externo: dúvidas e explicações por unidade e versão da aula, com o trecho selecionado; em exercício só o visível, solução apenas após revelação registrada.
 * Template: prompt externo `interactive-tutor.v1` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxoF8.ts).
 */
export const estudosV2Tutor = definirChamada<DadosV2>({
  id: 'estudos.v2.tutor',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_ASTRA.modelo,
  effort: PERFIL_V2_ASTRA.effort,
  arquivo: 'estudos/v2/tutor.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxoF8.ts)',
  template: corpoDoPrompt('interactive-tutor.v1'),
  preparar: (d) => prepararExterno('interactive-tutor.v1', d),
  exemplo: exemploExterno('interactive-tutor.v1')
})
