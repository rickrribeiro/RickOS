import type { MapeamentoDeEvento, Motor, TipoDeEvento } from '../telemetriaDeAgentes'

export { eventoDoCodexExec, type MapeamentoDeEvento } from '../telemetriaDeAgentes'

/**
 * Adaptadores de fornecedor → tipo neutro de evento (Fase 6B.4 e 6B.5). Puros e tolerantes: campo ausente ou
 * desconhecido nunca derruba; evento desconhecido vira `null` (ignorado, sem mudar estado).
 *
 * PROVENIÊNCIA: `validado: true` = evento conferido com payload REAL capturado por `scripts/decisoes/capturar-payloads.mjs`
 * (repositório temporário sintético, hooks de projeto, saída sanitizada; Claude Code 2.x interativo e `-p`, Codex CLI
 * 0.177 `exec`, 2026-12-15/16). `validado: false` = derivado da documentação pública, ainda não observado: StopFailure
 * no Claude; PermissionRequest e subagentes no Codex. As chaves reais de cada evento estão no teste
 * server/decisoes/__tests__/payloadsReais.test.ts.
 */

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
const validado = (tipo: TipoDeEvento): MapeamentoDeEvento => ({ tipo, validado: true })

/** Hooks do Claude Code (docs: hooks reference). Notification só vira "aguardando interação" quando pede permissão/entrada. */
const CLAUDE: Record<string, (p: PayloadDeHook) => MapeamentoDeEvento | null> = {
  SessionStart: () => validado('sessao.inicio'),
  SessionEnd: () => validado('sessao.fim'),
  UserPromptSubmit: () => validado('turno.inicio'),
  Stop: () => validado('turno.fim'),
  StopFailure: () => naoValidado('turno.falhou'),
  Interrupt: () => validado('turno.interrompido'),
  SubagentStart: () => validado('subagente.inicio'),
  SubagentStop: () => validado('subagente.fim'),
  // permission_prompt visto em payload real; elicitation_dialog, só pela documentação
  Notification: (p) => (p.notification_type === 'permission_prompt' ? validado('interacao.pedida') : p.notification_type === 'elicitation_dialog' ? naoValidado('interacao.pedida') : null)
}

/** Hooks do Codex (docs: hooks; exigem revisão de confiança nativa em /hooks, que o rickOS nunca força). */
const CODEX: Record<string, (p: PayloadDeHook) => MapeamentoDeEvento | null> = {
  SessionStart: () => validado('sessao.inicio'),
  SessionEnd: () => validado('sessao.fim'),
  UserPromptSubmit: () => validado('turno.inicio'),
  Stop: () => validado('turno.fim'),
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
