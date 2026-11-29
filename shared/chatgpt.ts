/**
 * "Sign in with ChatGPT" (uso do plano ChatGPT): tipos que o front pode ver. NENHUM token aqui —
 * access/refresh/id token ficam só no servidor (server/ia/chatgpt/conta.ts).
 */
export interface EstadoChatgpt {
  conectado: boolean
  conectando: boolean
  email: string | null
  /** O escopo `chatgpt.tokens.use.direct` foi concedido (sem ele, nenhuma inferência). */
  planoAutorizado: boolean
  /** Há credenciais no formato antigo (chave no mesmo diretório): reconectar; nada é migrado em silêncio. */
  formatoAntigo: boolean
  clienteRegistrado: boolean
  acessoExpiraEm: string | null
  erro: string | null
}

export interface ModeloChatgpt {
  slug: string
  nome: string
  /** Esforços que o catálogo da conta informa (null = não informado; testar empiricamente). */
  esforcos: string[] | null
  esforcoPadrao: string | null
}

/** Metadados não sensíveis de uma execução direta (Responses API). */
export interface MetaExecucaoChatgpt {
  runId: string
  chamada: string
  status: 'running' | 'ok' | 'erro' | 'cancelada'
  modeloSolicitado: string
  modeloEfetivo: string | null
  effort: string | null
  structuredOutputs: boolean
  respostaId: string | null
  requestId: string | null
  inicio: string
  duracaoMs: number | null
  /** raciocinio: null = o provedor não informou (≠ 0 informado). */
  tokens: { entrada: number; saida: number; cache: number; raciocinio: number | null } | null
  /** `usage` original do response.completed (só números). */
  usageBruto: Record<string, unknown> | null
  caracteresSaida: number
  erro: { status: number | null; codigo: string | null; param: string | null; mensagem: string } | null
}
