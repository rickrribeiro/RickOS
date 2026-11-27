import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, PERFIL_V2_ASTRA, type DadosV2 } from './base'

/**
 * Estudos v2 → Lesson Author: aula-completa V1 externa serializada em {conteudoMarkdown} (variante da R2B). Só unidades do tipo aula.
 * Template: prompt externo `aula-completa.v1-json` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const estudosV2Aula = definirChamada<DadosV2>({
  id: 'estudos.v2.aula',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_V2_ASTRA.modelo,
  effort: PERFIL_V2_ASTRA.effort,
  arquivo: 'estudos/v2/aula.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('aula-completa.v1-json'),
  preparar: (d) => prepararExterno('aula-completa.v1-json', d),
  exemplo: exemploExterno('aula-completa.v1-json')
})
