import type { ConfigIa } from '../../definicao'
import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, type DadosV2 } from './base'

/**
 * Estudos v2 → Lesson Author V1.1, versão de PRODUÇÃO (única) das aulas geradas no app, serializada em
 * {conteudoMarkdown}: experiência de ensino (abertura, camadas, analogias) e Markdown enriquecido (código com
 * linguagem, Mermaid restrito, callouts, study-block). A V1.0-json foi aposentada (aulas antigas mantêm o rótulo).
 * Modelo/effort próprios (astra, medium por padrão; high configurável).
 * Template: prompt externo `aula-completa.v1.1-json` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts).
 */
export const PERFIL_AULA_V11 = {
  modelo: { setting: 'study_v2_aula_v11_model', padrao: 'gpt-6.2-astra' } as ConfigIa,
  effort: { setting: 'study_v2_aula_v11_effort', padrao: 'medium' } as ConfigIa
}

export const estudosV2AulaV11 = definirChamada<DadosV2>({
  id: 'estudos.v2.aulaV11',
  modulo: 'estudos',
  tipo: 'executa',
  motor: 'codex',
  modelo: PERFIL_AULA_V11.modelo,
  effort: PERFIL_AULA_V11.effort,
  // ALTERNATIVA (nunca padrão): inferência direta na Responses API com o plano ChatGPT (Sign in with ChatGPT).
  // Mesmo prompt; só muda o motor. Modelo vem da conta conectada.
  alternativas: { chatgpt: { modelo: { setting: 'study_v2_aula_v11_chatgpt_model', padrao: '' }, effort: { setting: 'study_v2_aula_v11_chatgpt_effort', padrao: '' } } },
  arquivo: 'estudos/v2/aulaV11.ts + estudos/v2/externos.gerado.ts',
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts)',
  template: corpoDoPrompt('aula-completa.v1.1-json'),
  preparar: (d) => prepararExterno('aula-completa.v1.1-json', d),
  exemplo: exemploExterno('aula-completa.v1.1-json')
})
