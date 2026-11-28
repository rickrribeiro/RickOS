import type { ConfigIa } from '../../definicao'
import { definirChamada } from '../../definicao'
import { corpoDoPrompt, exemploExterno, prepararExterno, type DadosV2 } from './base'

/**
 * Estudos v2 → Lesson Author V1.1 CANDIDATO (pacote masterclass vNext), serializado em {conteudoMarkdown} pela mesma
 * regra da V1.0-json: experiência de ensino (abertura, camadas, analogias) e Markdown enriquecido (código com
 * linguagem, Mermaid restrito, callouts, study-block). Só roda quando o estudante escolhe a V1.1 ao gerar a aula.
 * Modelo/effort próprios (astra, medium por padrão; high configurável) para não mexer na V1.0 nem em outras chamadas.
 * Template: prompt externo `aula-completa.v1.1-json` (shared/prompts/estudos/v2/externos.gerado.ts), sem alteração.
 * Usado em: server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts), server/estudos/v2/testeEsforco.ts,
 * server/estudos/v2/testeChatgpt.ts e server/estudos/lab/r3/gerarAulaDaFase.ts (laboratório).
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
  usadoEm: 'server/estudos/v2/executor.ts (pedidos de server/estudos/v2/fluxo.ts), server/estudos/v2/testeEsforco.ts, server/estudos/v2/testeChatgpt.ts e server/estudos/lab/r3/gerarAulaDaFase.ts (laboratório: aula de uma unidade expandida pelo Phase Designer)',
  template: corpoDoPrompt('aula-completa.v1.1-json'),
  preparar: (d) => prepararExterno('aula-completa.v1.1-json', d),
  exemplo: exemploExterno('aula-completa.v1.1-json')
})
