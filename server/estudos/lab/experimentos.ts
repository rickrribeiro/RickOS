import type { Ambiente } from './ambientes'
import type { Operacao } from './cenarios'
import type { Contrato } from './prompts'

/**
 * Matriz experimental. Cada VARIANTE fixa motor, modelo, effort, ambiente, instruções-base, prompt
 * e contrato; o CLI aplica a variante a um cenário e a uma operação. Modelos: os identificadores
 * reais desta instalação (perfis de Estudos: gpt-6.2-astra / gpt-6.2-sol; Claude: '' = o padrão da
 * conta, e o modelo EFETIVO é lido da resposta do CLI). '' em modelo/effort com prompt de produção
 * = o que a produção resolveria para aquela operação.
 */
export interface Variante {
  id: string
  rotulo: string
  motor: 'codex' | 'claude-code'
  modelo: string
  effort: string
  ambiente: Ambiente
  /** Nome em ./instrucoes-base (só no ambiente custom). */
  instrucoesBase: string | null
  /** 'producao' = prompt capturado do fluxo real; senão, a versão em ./prompts/<versao>. */
  prompt: 'producao' | string
  contrato: Contrato
  /** Para que serve a variante (aparece no relatório). */
  investiga: string
}

export interface VarianteIndisponivel {
  id: string
  rotulo: string
  indisponivel: string
}

export const PROMPT_EXPERIMENTAL_ATUAL = 'v0-rascunho'
export const INSTRUCOES_BASE_PADRAO = 'neutra-v1'

const V = (v: Variante): Variante => v

export const VARIANTES: Record<string, Variante> = {
  A: V({ id: 'A', rotulo: 'Codex astra/high · prompt atual · schema atual', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: 'producao', contrato: 'schema-producao', investiga: 'linha de base da produção com o modelo/effort mais fortes' }),
  B: V({ id: 'B', rotulo: 'Codex astra/high · prompt experimental · schema atual', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'schema-producao', investiga: 'efeito do texto do prompt mantendo o schema (A × B)' }),
  C: V({ id: 'C', rotulo: 'Codex astra/high · prompt experimental · Markdown livre', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'markdown-livre', investiga: 'efeito do schema JSON e da geração de vários artefatos numa chamada (B × C)' }),
  D: V({ id: 'D', rotulo: 'Codex sol/medium · prompt experimental · Markdown livre', motor: 'codex', modelo: 'gpt-6.2-sol', effort: 'medium', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'markdown-livre', investiga: 'modelo e reasoning effort (C × D)' }),
  E: V({ id: 'E', rotulo: 'Claude Code (modelo padrão da conta)/high · prompt experimental · Markdown livre', motor: 'claude-code', modelo: '', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'markdown-livre', investiga: 'motor/família de modelo (C × E), com diferenças inevitáveis registradas' }),
  // Rodada 1 (complemento): só o AMBIENTE muda entre as duas variantes do Codex
  'R1-codex-native': V({ id: 'R1-codex-native', rotulo: 'Codex · ambiente native · prompt e schema atuais (modelo/effort da produção)', motor: 'codex', modelo: '', effort: '', ambiente: 'native', instrucoesBase: null, prompt: 'producao', contrato: 'schema-producao', investiga: 'comportamento atual (linha de base do ambiente)' }),
  'R1-codex-custom': V({ id: 'R1-codex-custom', rotulo: 'Codex · ambiente custom (instruções-base neutras) · prompt e schema atuais', motor: 'codex', modelo: '', effort: '', ambiente: 'custom', instrucoesBase: INSTRUCOES_BASE_PADRAO, prompt: 'producao', contrato: 'schema-producao', investiga: 'influência das instruções do harness do Codex (native × custom, mesmo modelo/effort)' }),
  'R1-claude-custom': V({ id: 'R1-claude-custom', rotulo: 'Claude Code · ambiente custom (instruções-base neutras, sem ferramentas) · prompt e schema atuais', motor: 'claude-code', modelo: '', effort: 'medium', ambiente: 'custom', instrucoesBase: INSTRUCOES_BASE_PADRAO, prompt: 'producao', contrato: 'schema-producao', investiga: 'outro motor com ambiente mínimo e o mesmo prompt/contrato' })
}

export const INDISPONIVEIS: Record<string, VarianteIndisponivel> = {
  F: {
    id: 'F',
    rotulo: 'Provedor de chat via API',
    indisponivel:
      'Não executado nesta fase. A única integração de API de chat existente é o Gemini das Notícias (SDK em server/services/news.ts, fora da factory de motores e com schema próprio); usá-lo aqui exigiria um motor novo e gasto na chave do usuário. O laboratório já aceita o resultado de qualquer provedor pela importação (G).'
  },
  G: { id: 'G', rotulo: 'Resultado importado (ex.: ChatGPT)', indisponivel: 'Não é executado pelo laboratório: use `npm run estudos:lab -- importar …`.' }
}

/** Conjuntos prontos de execuções. */
export const PLANOS: Record<string, { descricao: string; cenarios: string[]; operacoes: Operacao[]; variantes: string[] }> = {
  'r1-ambiente': {
    descricao: 'Rodada 1: Codex native × Codex custom × Claude Code custom, com o prompt, o contexto e o schema ATUAIS da produção, no módulo de referência fixo (aula e material).',
    cenarios: ['terraform'],
    operacoes: ['aula', 'pratica'],
    variantes: ['R1-codex-native', 'R1-codex-custom', 'R1-claude-custom']
  },
  'matriz-aula': {
    descricao: 'Matriz A–E para a aula do módulo de referência (G entra por importação).',
    cenarios: ['terraform', 'backend-jogos', 'mandarim', 'sistemas-distribuidos'],
    operacoes: ['aula'],
    variantes: ['A', 'B', 'C', 'D', 'E']
  },
  'matriz-curriculo': {
    descricao: 'Matriz A–E para o currículo.',
    cenarios: ['terraform', 'backend-jogos', 'mandarim', 'sistemas-distribuidos'],
    operacoes: ['curriculo'],
    variantes: ['A', 'B', 'C', 'D', 'E']
  }
}

export function variante(id: string, sobrescrever: Partial<Pick<Variante, 'modelo' | 'effort' | 'ambiente' | 'instrucoesBase' | 'prompt' | 'contrato'>> = {}): Variante {
  if (INDISPONIVEIS[id]) throw new Error(`${id}: ${INDISPONIVEIS[id].indisponivel}`)
  const v = VARIANTES[id]
  if (!v) throw new Error(`Variante desconhecida: ${id}. Disponíveis: ${Object.keys(VARIANTES).join(', ')}`)
  const out = { ...v, ...Object.fromEntries(Object.entries(sobrescrever).filter(([, x]) => x !== undefined)) } as Variante
  if (out.ambiente === 'custom' && !out.instrucoesBase) out.instrucoesBase = INSTRUCOES_BASE_PADRAO
  if (out.ambiente === 'native') out.instrucoesBase = null
  if (Object.keys(sobrescrever).some((k) => sobrescrever[k as keyof typeof sobrescrever] !== undefined)) {
    out.id = `${v.id}+${Object.entries(sobrescrever).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}=${x}`).join(',')}`
  }
  if (out.prompt === 'producao' && out.contrato !== 'schema-producao') throw new Error('O prompt de produção já traz o próprio contrato: use contrato schema-producao.')
  return out
}
