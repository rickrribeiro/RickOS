import type { MotorIa } from '../../../shared/prompts/catalogo'
import type { CliUsage } from '../../services/claude'

/**
 * Contrato de um motor de IA (strategy). Cada motor sabe executar um prompt já montado
 * no seu CLI/SDK; quem decide QUAL motor, modelo e effort usar é o gateway (../gateway.ts).
 */
export interface ExecucaoIa {
  prompt: string
  /** System prompt (Claude: --append-system-prompt; Codex: vai antes do prompt). */
  sistema?: string
  /** '' = padrão do CLI/conta. */
  modelo?: string
  /** '' = padrão do CLI/conta. */
  effort?: string
  cwd?: string
  /** 0 = sem timeout. Padrão: 120 s. */
  timeoutMs?: number
  /**
   * O que o agente pode fazer:
   *  - 'nenhuma': só texto (Claude: --tools ""; Codex: sandbox read-only);
   *  - 'padrao': ferramentas liberadas pelo app (Claude: extraArgs; Codex: read-only);
   *  - 'agentic': executa ferramentas de verdade (Claude: agentic; Codex: workspace-write).
   */
  ferramentas?: 'nenhuma' | 'padrao' | 'agentic'
  /** Só Claude Code: flags extras controladas pelo app (ex.: --allowedTools). */
  claudeArgs?: string[]
  /** Só Claude Code: comando/alias do CLI (conta do projeto). */
  claudeCommand?: string
  /** Só Claude Code: CLAUDE_CONFIG_DIR desta execução (outra conta). */
  claudeConfigDir?: string
  /** Só Claude Code: recebe o uso de tokens (quem registra é o chamador; não use junto com `usage`). */
  onUsage?: (u: CliUsage) => void
  /** Só Claude Code: modo de permissão no agentic. */
  permissionMode?: 'default' | 'acceptEdits'
  /** Texto ao vivo. */
  onChunk?: (texto: string) => void
  registerChild?: (kill: () => void) => void
  /** Contabilidade de tokens (ai_usage). */
  usage?: { source: string; projectId?: number | null }
  /**
   * Só Codex: flags extras controladas pelo app, antes do `-` final (ex.: `-c model_instructions_file=…`,
   * `--disable <feature>`). Só o laboratório de Estudos usa; a produção nunca passa.
   */
  codexArgs?: string[]
  /** Só Codex: JSON Schema da resposta final (`--output-schema`). */
  schemaSaida?: Record<string, unknown>
  /** Só Codex: tokens reportados pelo CLI no fim do turno. */
  onTokens?: (t: { input: number; output: number; cached: number; reasoning: number }) => void
  /** Só ChatGPT (Responses API): `text.verbosity` desta execução (ausente = não envia; padrão do servidor). */
  verbosity?: 'low' | 'medium' | 'high'
  /** Só ChatGPT (Responses API): modelo efetivo, ids e status da resposta final (sem conteúdo nem token). */
  onMeta?: (m: {
    modeloEfetivo: string | null
    respostaId: string | null
    requestId: string | null
    status: string | null
    /** `usage` como veio no response.completed (só números; null = o provedor não mandou). */
    usageBruto: Record<string, unknown> | null
    /** Objeto final da resposta SEM conteúdo (output/instructions/input removidos): reasoning, service_tier, text, etc. */
    respostaSemConteudo: Record<string, unknown> | null
    /** Corpo enviado com o prompt trocado por hash e tamanho (sem credenciais). */
    corpoEnviado: Record<string, unknown>
    /** Quantos eventos de cada tipo chegaram no stream. */
    eventos: Record<string, number>
  }) => void
}

export interface MotorExecutor {
  readonly id: MotorIa
  executar(req: ExecucaoIa): Promise<string>
}
