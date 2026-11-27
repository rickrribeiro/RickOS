import type { ConfigIa } from '../../definicao'
import { CONTRATOS_EXTERNOS, PROMPTS_EXTERNOS, type PromptExterno } from './externos.gerado'

/**
 * Montagem dos prompts EXTERNOS do Learning Engine v2 com as MESMAS regras do laboratório que
 * validou cada um (server/estudos/lab/r3/montar.ts e lab/prompts.ts):
 *  - o frontmatter não é enviado; o corpo vai com `trim()` + "\n";
 *  - texto vai literal; null → "nulo"; lista vazia → "[ausente: nenhum item fornecido]";
 *    objeto/lista → JSON com chaves em ordem alfabética, indentação 2;
 *  - dados que imitam a abertura/fechamento de um bloco delimitado do template (`<nome>`) são
 *    escapados (`&lt;nome>`), para que dados nunca fechem um bloco;
 *  - variável vazia é erro (a ausência é explícita, nunca branco).
 * O teste de v2 compara o prompt montado aqui com o do laboratório, byte a byte.
 */
export type IdPromptV2 = keyof typeof PROMPTS_EXTERNOS
export type IdContratoV2 = keyof typeof CONTRATOS_EXTERNOS

/** Dados de uma chamada v2: variável do template → valor (texto, objeto, lista ou null). */
export type DadosV2 = Record<string, unknown>

export function canonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonico)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico((v as Record<string, unknown>)[k])]))
  return v
}

export function serializarVariavel(v: unknown): string {
  if (v === null || v === undefined) return 'nulo'
  if (typeof v === 'string') return v
  if (Array.isArray(v) && !v.length) return '[ausente: nenhum item fornecido]'
  return JSON.stringify(canonico(v), null, 2)
}

export function escaparDados(valor: string, blocos: string[]): string {
  if (!blocos.length) return valor
  const re = new RegExp(`<(\\s*\\/?\\s*(?:${blocos.join('|')})\\b)`, 'gi')
  return valor.replace(re, (_m, resto: string) => `&lt;${resto}`)
}

export function promptExterno(id: IdPromptV2): PromptExterno {
  return PROMPTS_EXTERNOS[id]
}

/** Corpo do template (sem frontmatter), como o laboratório envia. */
export function corpoDoPrompt(id: IdPromptV2): string {
  const t = PROMPTS_EXTERNOS[id].texto
  const m = t.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) throw new Error(`${id}: prompt externo sem frontmatter`)
  return t.slice(m[0].length).trim() + '\n'
}

/** Variáveis declaradas → valores serializados e escapados. Falta ou vazio = erro. */
export function prepararExterno(id: IdPromptV2, dados: DadosV2): Record<string, string> {
  const p = PROMPTS_EXTERNOS[id]
  const out: Record<string, string> = {}
  for (const v of Object.keys(p.variaveis)) {
    if (!(v in dados)) throw new Error(`${id}: falta a variável ${v}`)
    const s = serializarVariavel(dados[v])
    if (!s.trim()) throw new Error(`${id}: variável vazia ${v} (represente a ausência explicitamente)`)
    out[v] = escaparDados(s, p.blocos)
  }
  return out
}

/** Contrato JSON (JSON Schema) de saída. `$comment` não vai ao motor (como no laboratório). */
export function contratoExterno(id: IdContratoV2): Record<string, unknown> {
  const s = JSON.parse(CONTRATOS_EXTERNOS[id].texto) as Record<string, unknown>
  delete s.$comment
  return s
}

/** Exemplo de dados para Configurações → IA: cada variável declarada com um marcador. */
export function exemploExterno(id: IdPromptV2): DadosV2 {
  return Object.fromEntries(Object.entries(PROMPTS_EXTERNOS[id].variaveis).map(([k, d]) => [k, `«${d}»`]))
}

/**
 * Perfis experimentais v2 (candidatos provisórios da R3, não configuração definitiva): sol para
 * Architect/Reviewer/correção/diagnóstico, astra para o Lesson Author. Configuráveis por chamada em
 * Configurações → IA e pelas chaves `study_v2_*`.
 */
export const PERFIL_V2_SOL = {
  modelo: { setting: 'study_v2_sol_model', padrao: 'gpt-6.2-sol' } as ConfigIa,
  effort: { setting: 'study_v2_sol_effort', padrao: 'medium' } as ConfigIa
}
export const PERFIL_V2_ASTRA = {
  modelo: { setting: 'study_v2_astra_model', padrao: 'gpt-6.2-astra' } as ConfigIa,
  effort: { setting: 'study_v2_astra_effort', padrao: 'medium' } as ConfigIa
}
