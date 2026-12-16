/**
 * Telemetria de agentes: vocabulário NEUTRO de plataforma (motores, fontes, origens, tipos de evento) e o adaptador
 * do `codex exec --json`, usados pela plataforma de IA (server/ia/telemetria.ts, motores/codex.ts) e pela Central de
 * Decisões (shared/decisoes/). Sem regra de domínio. Proveniência do `codex exec --json`: thread.started, turn.started
 * e turn.completed conferidos com a saída real (Codex CLI 0.177, 2026-12-16); turn.failed/error, só pela documentação.
 */

export const MOTORES = ['claude', 'codex'] as const
export type Motor = (typeof MOTORES)[number]

/** Quem produziu o evento. */
export const FONTES = ['hook', 'exec-json', 'prompt-runner', 'delegacao'] as const
export type Fonte = (typeof FONTES)[number]

/**
 * O que o rickOS sabe e pode fazer com a sessão:
 *   externa       observada por hooks; o rickOS não inicia nem controla
 *   gerenciada    iniciada pelo rickOS (codex exec, delegação); ele pode cancelar, não conversar
 *   controlavel   Prompt Runner: o rickOS entrega mensagens e respostas pelo fluxo nativo de permissões/perguntas
 */
export const ORIGENS_DE_SESSAO = ['externa', 'gerenciada', 'controlavel'] as const
export type OrigemDaSessao = (typeof ORIGENS_DE_SESSAO)[number]

/** Tipos neutros de evento. Os adaptadores de cada fornecedor traduzem para estes; tipo desconhecido é aceito e não muda estado. */
export const TIPOS_DE_EVENTO = [
  'sessao.inicio',
  'sessao.fim',
  'turno.inicio',
  'turno.fim',
  'turno.falhou',
  'turno.interrompido',
  'interacao.pedida',
  'subagente.inicio',
  'subagente.fim'
] as const
export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number]

/** Metadado mínimo: só escalares curtos. Nunca prompt, argumento de ferramenta, resposta ou transcrição. */
export type MetaDoEvento = Record<string, string | number | boolean | null>

export interface MapeamentoDeEvento {
  tipo: TipoDeEvento
  /** false = derivado da documentação; vira true só depois de conferido com payload real capturado. */
  validado: boolean
}

const naoValidado = (tipo: TipoDeEvento): MapeamentoDeEvento => ({ tipo, validado: false })
const validado = (tipo: TipoDeEvento): MapeamentoDeEvento => ({ tipo, validado: true })

/**
 * `codex exec --json` (execuções gerenciadas): uma linha JSONL por evento. Só o TIPO e o id da thread são lidos;
 * o JSONL bruto nunca é guardado. `item.*` (mensagens, comandos, arquivos) é ignorado de propósito.
 */
export function eventoDoCodexExec(linha: unknown): (MapeamentoDeEvento & { thread?: string }) | null {
  if (!linha || typeof linha !== 'object') return null
  const e = linha as { type?: unknown; thread_id?: unknown }
  switch (e.type) {
    case 'thread.started':
      return typeof e.thread_id === 'string' ? { ...validado('sessao.inicio'), thread: e.thread_id } : validado('sessao.inicio')
    case 'turn.started':
      return validado('turno.inicio')
    case 'turn.completed':
      return validado('turno.fim')
    case 'turn.failed':
    case 'error':
      return naoValidado('turno.falhou')
    default:
      return null
  }
}
