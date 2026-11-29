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
  /** Sufixo do contexto estruturado dos prompts V1 (ex.: 'r2' → cenarios/<cenário>.contexto-r2.json). */
  contexto?: string
  /** Operações em que a variante faz sentido (vazio = todas). */
  operacoes?: Operacao[]
  /** A variante exige a aula de referência congelada (--aula-referencia), igual para todos os motores. */
  exigeAulaReferencia?: boolean
  /**
   * Busca na web do motor. 'desabilitada' (padrão dos benchmarks controlados) usa o mecanismo oficial
   * por execução: Codex `-c web_search="disabled"`; Claude Code já roda com `--tools ""`. 'padrao' =
   * como o CLI vem (Codex: busca hospedada disponível), usado só para reproduzir rodadas antigas.
   */
  buscaWeb?: 'desabilitada' | 'padrao'
  /** Para que serve a variante (aparece no relatório). */
  investiga: string
}

export interface VarianteIndisponivel {
  id: string
  rotulo: string
  indisponivel: string
}

export const PROMPT_EXPERIMENTAL_ATUAL = 'v0-rascunho'
export const PROMPT_V1 = 'v1-externo'
/** Derivada do V1: só a instrução de serialização muda (aula em Markdown dentro de {conteudoMarkdown}). */
export const PROMPT_V1_JSON = 'v1-externo-json'
export const INSTRUCOES_BASE_PADRAO = 'neutra-v1'

const V = (v: Variante): Variante => v

/**
 * Rodada 2: os quatro ambientes recebem o MESMO prompt V1, o mesmo contexto estruturado (r2) e o
 * mesmo escopo. Modelo e effort explícitos (não o padrão da produção). Instruções-base custom = as
 * neutras da R1, para não trazer outra metodologia pedagógica como variável.
 */
const AMBIENTES_R2: { sufixo: string; rotulo: string; motor: Variante['motor']; modelo: string; effort: string; ambiente: Ambiente }[] = [
  { sufixo: 'codex-sol-native', rotulo: 'Codex gpt-6.2-sol/medium · ambiente native', motor: 'codex', modelo: 'gpt-6.2-sol', effort: 'medium', ambiente: 'native' },
  { sufixo: 'codex-sol-custom', rotulo: 'Codex gpt-6.2-sol/medium · ambiente custom', motor: 'codex', modelo: 'gpt-6.2-sol', effort: 'medium', ambiente: 'custom' },
  { sufixo: 'codex-astra-custom', rotulo: 'Codex gpt-6.2-astra/medium · ambiente custom', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'medium', ambiente: 'custom' },
  { sufixo: 'claude-opus-custom', rotulo: 'Claude Code opus/medium · ambiente custom (sem ferramentas)', motor: 'claude-code', modelo: 'opus', effort: 'medium', ambiente: 'custom' }
]

function variantesR2(): Record<string, Variante> {
  const out: Record<string, Variante> = {}
  for (const a of AMBIENTES_R2) {
    const base = { motor: a.motor, modelo: a.modelo, effort: a.effort, ambiente: a.ambiente, instrucoesBase: a.ambiente === 'custom' ? INSTRUCOES_BASE_PADRAO : null, prompt: PROMPT_V1, contexto: 'r2' }
    // R2A como EXECUTADA em 2026-11-27: busca do Codex no padrão do CLI (não controlada)
    out[`R2A-${a.sufixo}`] = V({ ...base, id: `R2A-${a.sufixo}`, rotulo: `${a.rotulo} · aula-completa V1 · Markdown livre`, contrato: 'markdown-livre', operacoes: ['aula'], buscaWeb: 'padrao', investiga: 'capacidade do prompt aula-completa V1 por ambiente/motor (mesmo prompt, contexto e escopo)' })
    out[`R2B-${a.sufixo}`] = V({ ...base, id: `R2B-${a.sufixo}`, rotulo: `${a.rotulo} · aula-completa V1 serializada em JSON {conteudoMarkdown} · sem busca`, prompt: PROMPT_V1_JSON, contrato: 'json-markdown', operacoes: ['aula'], buscaWeb: 'desabilitada', investiga: 'efeito da serialização em JSON mínimo sobre a mesma aula (R2A × R2B, mesma variante de ambiente; única diferença pedagógica: a instrução de serialização)' })
    out[`R2C-${a.sufixo}`] = V({ ...base, id: `R2C-${a.sufixo}`, rotulo: `${a.rotulo} · material-pratica V1 · Markdown livre · aula de referência congelada · sem busca`, contrato: 'markdown-livre', operacoes: ['pratica'], exigeAulaReferencia: true, buscaWeb: 'desabilitada', investiga: 'capacidade do prompt material-pratica V1 por motor, todos com a MESMA aula de referência' })
  }
  // Repetição controlada da única R2A que buscou na web (comparar com e sem busca); também é o B3 da R2B pareada
  const solCustom = out['R2A-codex-sol-custom']
  out['R2A-codex-sol-custom-sem-busca'] = V({ ...solCustom, id: 'R2A-codex-sol-custom-sem-busca', rotulo: `${solCustom.rotulo} · sem busca`, buscaWeb: 'desabilitada', investiga: 'a mesma R2A do Codex sol custom com a busca na web desabilitada (com busca × sem busca); par Markdown do R2B-codex-sol-custom' })
  // Par Markdown do R2B-codex-astra-custom (B1): a R2A do astra com a busca desabilitada, como na R2B
  const astraCustom = out['R2A-codex-astra-custom']
  out['R2A-codex-astra-custom-sem-busca'] = V({ ...astraCustom, id: 'R2A-codex-astra-custom-sem-busca', rotulo: `${astraCustom.rotulo} · sem busca`, buscaWeb: 'desabilitada', investiga: 'par Markdown do R2B-codex-astra-custom: mesma configuração, só a serialização muda' })
  return out
}

export const VARIANTES: Record<string, Variante> = {
  A: V({ id: 'A', rotulo: 'Codex astra/high · prompt atual · schema atual', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: 'producao', contrato: 'schema-producao', investiga: 'linha de base da produção com o modelo/effort mais fortes' }),
  B: V({ id: 'B', rotulo: 'Codex astra/high · prompt experimental · schema atual', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'schema-producao', investiga: 'efeito do texto do prompt mantendo o schema (A × B)' }),
  C: V({ id: 'C', rotulo: 'Codex astra/high · prompt experimental · Markdown livre', motor: 'codex', modelo: 'gpt-6.2-astra', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'markdown-livre', investiga: 'efeito do schema JSON e da geração de vários artefatos numa chamada (B × C)' }),
  D: V({ id: 'D', rotulo: 'Codex sol/medium · prompt experimental · Markdown livre', motor: 'codex', modelo: 'gpt-6.2-sol', effort: 'medium', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'markdown-livre', investiga: 'modelo e reasoning effort (C × D)' }),
  E: V({ id: 'E', rotulo: 'Claude Code (modelo padrão da conta)/high · prompt experimental · Markdown livre', motor: 'claude-code', modelo: '', effort: 'high', ambiente: 'native', instrucoesBase: null, prompt: PROMPT_EXPERIMENTAL_ATUAL, contrato: 'markdown-livre', investiga: 'motor/família de modelo (C × E), com diferenças inevitáveis registradas' }),
  // Rodada 1 (complemento): só o AMBIENTE muda entre as duas variantes do Codex
  'R1-codex-native': V({ id: 'R1-codex-native', rotulo: 'Codex · ambiente native · prompt e schema atuais (modelo/effort da produção)', motor: 'codex', modelo: '', effort: '', ambiente: 'native', instrucoesBase: null, prompt: 'producao', contrato: 'schema-producao', buscaWeb: 'padrao', investiga: 'comportamento atual (linha de base do ambiente)' }),
  'R1-codex-custom': V({ id: 'R1-codex-custom', rotulo: 'Codex · ambiente custom (instruções-base neutras) · prompt e schema atuais', motor: 'codex', modelo: '', effort: '', ambiente: 'custom', instrucoesBase: INSTRUCOES_BASE_PADRAO, prompt: 'producao', contrato: 'schema-producao', buscaWeb: 'padrao', investiga: 'influência das instruções do harness do Codex (native × custom, mesmo modelo/effort)' }),
  'R1-claude-custom': V({ id: 'R1-claude-custom', rotulo: 'Claude Code · ambiente custom (instruções-base neutras, sem ferramentas) · prompt e schema atuais', motor: 'claude-code', modelo: '', effort: 'medium', ambiente: 'custom', instrucoesBase: INSTRUCOES_BASE_PADRAO, prompt: 'producao', contrato: 'schema-producao', buscaWeb: 'padrao', investiga: 'outro motor com ambiente mínimo e o mesmo prompt/contrato' }),
  ...variantesR2()
}

export const INDISPONIVEIS: Record<string, VarianteIndisponivel> = {
  F: {
    id: 'F',
    rotulo: 'Provedor de chat via API',
    indisponivel:
      'Não executado nesta fase. A única integração de API de chat existente é o Gemini das Notícias (SDK em server/services/news.ts, fora da factory de motores e com schema próprio); usá-lo aqui exigiria um motor novo e gasto na chave do usuário. O laboratório já aceita o resultado de qualquer provedor pela importação (G).'
  },
  G: { id: 'G', rotulo: 'Resultado importado (ex.: ChatGPT)', indisponivel: 'Não é executado pelo laboratório: use `npm run estudos:lab -- importar …`.' },
  'R2A-G-chatgpt': {
    id: 'R2A-G-chatgpt',
    rotulo: 'R2A · ChatGPT (importação manual)',
    indisponivel:
      'Reservada para importação: cole o prompt.md de qualquer execução R2A (o texto é idêntico) numa conversa NOVA do ChatGPT e importe com `npm run estudos:lab -- importar --rodada <r2a> --cenario terraform --operacao aula --arquivo <resposta.md> --fonte ChatGPT --modelo "<como aparecia, ou desconhecido>" --prompt <prompt.md>`. Nada além do informado é registrado (modelo, data); latência, tokens e uso de ferramentas ficam desconhecidos, e o registro lista as diferenças de ambiente conhecidas.'
  }
}

/** Conjuntos prontos de execuções. */
export const PLANOS: Record<string, { descricao: string; cenarios: string[]; operacoes: Operacao[]; variantes: string[] }> = {
  'r1-ambiente': {
    descricao: 'Rodada 1: Codex native × Codex custom × Claude Code custom, com o prompt, o contexto e o schema ATUAIS da produção, no módulo de referência fixo (aula e material).',
    cenarios: ['terraform'],
    operacoes: ['aula', 'pratica'],
    variantes: ['R1-codex-native', 'R1-codex-custom', 'R1-claude-custom']
  },
  'r2a-aula': {
    descricao: 'Rodada 2A: aula-completa V1, Markdown livre, contexto r2 (Terraform, módulo de referência da R1) em Codex sol native, sol custom, astra custom e Claude opus custom. O ChatGPT entra por importação (R2A-G-chatgpt).',
    cenarios: ['terraform'],
    operacoes: ['aula'],
    variantes: ['R2A-codex-sol-native', 'R2A-codex-sol-custom', 'R2A-codex-astra-custom', 'R2A-claude-opus-custom']
  },
  'r2b-contrato': {
    descricao: 'Rodada 2B (PREPARADA, rodar só depois de avaliar a R2A): a aula V1 derivada (v1-externo-json) que pede o Markdown dentro de {conteudoMarkdown}, com busca desabilitada. Compare com a R2A da mesma variante de ambiente; escolha com --variante quais rodar.',
    cenarios: ['terraform'],
    operacoes: ['aula'],
    variantes: ['R2B-codex-sol-native', 'R2B-codex-sol-custom', 'R2B-codex-astra-custom', 'R2B-claude-opus-custom']
  },
  'r2b-pareada': {
    descricao: 'Rodada 2B pareada: efeito da serialização da aula. B1 astra custom Markdown, B2 astra custom JSON {conteudoMarkdown}, B3 sol custom Markdown (também a repetição sem busca do sol custom), B4 sol custom JSON. Tudo medium, busca desabilitada, contexto r2 e escopo da R2A; dentro de cada par só a instrução de serialização muda.',
    cenarios: ['terraform'],
    operacoes: ['aula'],
    variantes: ['R2A-codex-astra-custom-sem-busca', 'R2B-codex-astra-custom', 'R2A-codex-sol-custom-sem-busca', 'R2B-codex-sol-custom']
  },
  'r2c-material': {
    descricao: 'Rodada 2C (PREPARADA, exige --aula-referencia): material-pratica V1 nos quatro ambientes, todos com a MESMA aula de referência congelada e o mesmo perfil.',
    cenarios: ['terraform'],
    operacoes: ['pratica'],
    variantes: ['R2C-codex-sol-native', 'R2C-codex-sol-custom', 'R2C-codex-astra-custom', 'R2C-claude-opus-custom']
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

/** A variante vale para a operação? (variantes R2 são de uma operação só) */
export function conferirOperacao(v: Variante, op: Operacao): void {
  if (v.operacoes?.length && !v.operacoes.includes(op)) throw new Error(`A variante ${v.id} é da operação ${v.operacoes.join('/')}, não de ${op}.`)
}
