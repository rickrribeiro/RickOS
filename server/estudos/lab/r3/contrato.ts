import { lerDoPacote } from './pacote'
import type { SchemaJson } from '../../v2/contrato'

export * from '../../v2/contrato'

/**
 * Contratos JSON da R3 (curriculum-architect.v1 e curriculum-reviewer.v1), lidos do pacote externo
 * sem alteração, e as validações DETERMINÍSTICAS: estrutural (schema) e semântica (IDs,
 * referências, grafo de dependências, cobertura estrutural; no revisor, JSON Pointer, trechos
 * literais e coerência do veredito). Nada disso mede qualidade pedagógica: cobertura estrutural não
 * é cobertura ensinada, e um ponteiro inválido do revisor pode ser erro de localização, não
 * ausência do problema.
 */
export type OperacaoR3 = 'curriculum-architect' | 'curriculum-reviewer'
export const OPERACOES_R3: OperacaoR3[] = ['curriculum-architect', 'curriculum-reviewer']

export const ARQUIVO_SCHEMA: Record<OperacaoR3, string> = {
  'curriculum-architect': 'contratos/curriculum-architect.v1.schema.json',
  'curriculum-reviewer': 'contratos/curriculum-reviewer.v1.schema.json'
}

export function carregarSchema(op: OperacaoR3): { schema: SchemaJson; texto: string; sha256: string; arquivo: string } {
  const { texto, sha256 } = lerDoPacote(ARQUIVO_SCHEMA[op])
  return { schema: JSON.parse(texto) as SchemaJson, texto, sha256, arquivo: ARQUIVO_SCHEMA[op] }
}
