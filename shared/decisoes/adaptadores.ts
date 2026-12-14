import type { Motor, TipoDeEvento } from './modelo'

/**
 * Adaptadores de fornecedor → tipo neutro de evento (Fase 6B.4 e 6B.5). Puros e tolerantes: campo ausente ou
 * desconhecido nunca derruba; evento desconhecido vira `null` (ignorado, sem mudar estado).
 *
 * PROVENIÊNCIA: todo mapeamento abaixo é DERIVADO DA DOCUMENTAÇÃO PÚBLICA, NÃO VALIDADO com payload real. Os
 * fixtures dos testes também. A validação empírica é feita pelo usuário com `scripts/decisoes/capturar-payloads.mjs`
 * (repositório temporário, hooks de projeto, saída sanitizada); até lá, cada evento tem `validado: false`.
 */

export interface MapeamentoDeEvento {
  tipo: TipoDeEvento
  /** false = derivado da documentação; vira true só depois de conferido com payload real capturado. */
  validado: boolean
}

/**
 * Campos do payload de hook que podem sair do processo do agente. NADA de prompt, mensagem, argumento/saída de
 * ferramenta, transcrição ou caminho do transcript: o script do hook filtra por esta lista ANTES de enviar.
 */
export const CAMPOS_PERMITIDOS_DO_HOOK = ['hook_event_name', 'session_id', 'cwd', 'source', 'reason', 'notification_type', 'agent_id', 'agent_type', 'turn_id', 'stop_hook_active', 'permission_mode'] as const

/** Payload de hook já filtrado (só os campos permitidos, só escalares curtos). */
export type PayloadDeHook = Partial<Record<(typeof CAMPOS_PERMITIDOS_DO_HOOK)[number], string | number | boolean | null>>

export function filtrarPayloadDeHook(bruto: unknown): PayloadDeHook {
  const out: PayloadDeHook = {}
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return out
  for (const k of CAMPOS_PERMITIDOS_DO_HOOK) {
    const v = (bruto as Record<string, unknown>)[k]
    if (typeof v === 'string') out[k] = v.slice(0, 200)
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v
  }
  return out
}

const naoValidado = (tipo: TipoDeEvento): MapeamentoDeEvento => ({ tipo, validado: false })

/** Hooks do Claude Code (docs: hooks reference). Notification só vira "aguardando interação" quando pede permissão/entrada. */
const CLAUDE: Record<string, (p: PayloadDeHook) => MapeamentoDeEvento | null> = {
  SessionStart: () => naoValidado('sessao.inicio'),
  SessionEnd: () => naoValidado('sessao.fim'),
  UserPromptSubmit: () => naoValidado('turno.inicio'),
  Stop: () => naoValidado('turno.fim'),
  StopFailure: () => naoValidado('turno.falhou'),
  Interrupt: () => naoValidado('turno.interrompido'),
  SubagentStart: () => naoValidado('subagente.inicio'),
  SubagentStop: () => naoValidado('subagente.fim'),
  Notification: (p) => (p.notification_type === 'permission_prompt' || p.notification_type === 'elicitation_dialog' ? naoValidado('interacao.pedida') : null)
}

/** Hooks do Codex (docs: hooks; exigem revisão de confiança nativa em /hooks, que o rickOS nunca força). */
const CODEX: Record<string, (p: PayloadDeHook) => MapeamentoDeEvento | null> = {
  SessionStart: () => naoValidado('sessao.inicio'),
  SessionEnd: () => naoValidado('sessao.fim'),
  UserPromptSubmit: () => naoValidado('turno.inicio'),
  Stop: () => naoValidado('turno.fim'),
  PermissionRequest: () => naoValidado('interacao.pedida'),
  SubagentStart: () => naoValidado('subagente.inicio'),
  SubagentStop: () => naoValidado('subagente.fim')
}

export function eventoDoHook(motor: Motor, p: PayloadDeHook): MapeamentoDeEvento | null {
  const nome = typeof p.hook_event_name === 'string' ? p.hook_event_name : ''
  const f = (motor === 'claude' ? CLAUDE : CODEX)[nome]
  return f ? f(p) : null
}

/** Eventos de hook que o adaptador conhece (para o script de captura e o relatório). */
export const EVENTOS_DE_HOOK: Record<Motor, readonly string[]> = { claude: Object.keys(CLAUDE), codex: Object.keys(CODEX) }

/**
 * `codex exec --json` (execuções gerenciadas): uma linha JSONL por evento. Só o TIPO e o id da thread são lidos;
 * o JSONL bruto nunca é guardado. `item.*` (mensagens, comandos, arquivos) é ignorado de propósito.
 */
export function eventoDoCodexExec(linha: unknown): (MapeamentoDeEvento & { thread?: string }) | null {
  if (!linha || typeof linha !== 'object') return null
  const e = linha as { type?: unknown; thread_id?: unknown }
  switch (e.type) {
    case 'thread.started':
      return typeof e.thread_id === 'string' ? { ...naoValidado('sessao.inicio'), thread: e.thread_id } : naoValidado('sessao.inicio')
    case 'turn.started':
      return naoValidado('turno.inicio')
    case 'turn.completed':
      return naoValidado('turno.fim')
    case 'turn.failed':
    case 'error':
      return naoValidado('turno.falhou')
    default:
      return null
  }
}
