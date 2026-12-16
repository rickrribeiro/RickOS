import fs from 'fs'
import { recordAiUsage } from '../ia/uso'
import { tt } from '../i18n'
import { ambienteDoAgente, pastaDeConfigDoClaude, resolverCli } from '../ia/cliDoAgente'
import { exigirIaLigada } from '../ia/interruptor'
import { FalhaDePrograma, iniciarPrograma } from '../processos'

const TIMEOUT_MS = 120_000

export { buildPath } from '../ia/cliDoAgente'

interface SpawnErr extends Error {
  code?: string
}

export interface RunOptions {
  onChunk?: (text: string) => void
  model?: string
  /** Extra CLI flags before `-p` (controlled by the app, e.g. ['--allowedTools', 'Bash(gh:*)']). */
  extraArgs?: string[]
  /** Receives a kill fn once the child spawns, so the run can be cancelled. */
  registerChild?: (kill: () => void) => void
  /** Max run time in ms; 0 disables the timeout (long tasks). Default 120s. */
  timeoutMs?: number
  /** Use `--output-format stream-json` to stream tokens, thinking and tool use live. */
  streamJson?: boolean
  /** Working directory to run the CLI in (e.g. a project's local path). */
  cwd?: string
  /** CLAUDE_CONFIG_DIR para esta execução (outra conta do Claude Code). `~/` é expandido. */
  configDir?: string
  /**
   * Agentic mode: bidirectional stream-json (stdin open) with `--permission-mode default`,
   * so the CLI actually EXECUTES tools (Bash/Edit/…) and completes the task, streaming
   * tool_use / tool_result progress. Prompt is sent as a JSON message on stdin.
   */
  agentic?: boolean
  /** Agentic only: `default` (pergunta → nega) ou `acceptEdits` (edita arquivos sozinho — ex.: worktree isolado). */
  permissionMode?: 'default' | 'acceptEdits'
  /**
   * Token accounting: when set, the run's usage (tokens/custo reported by the CLI in its
   * `result` event) is saved to `ai_usage`, tagged with the source module/project.
   */
  usage?: { source: string; projectId?: number | null }
  /** Internal: receives the usage parsed from the CLI's `result` event. */
  onUsage?: (u: CliUsage) => void
}

/** Usage numbers from the CLI's final `result` event (stream-json or json output). */
export interface CliUsage {
  model: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  costUsd: number
  durationMs: number | null
  numTurns: number | null
  isError: boolean
}

export interface ResultEvent {
  type?: string
  result?: unknown
  is_error?: boolean
  total_cost_usd?: number
  duration_ms?: number
  num_turns?: number
  usage?: {
    input_tokens?: number
    output_tokens?: number
    cache_read_input_tokens?: number
    cache_creation_input_tokens?: number
  }
  modelUsage?: Record<
    string,
    { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number }
  >
}

export function usageFromResult(evt: ResultEvent): CliUsage | null {
  if (!evt.usage && evt.total_cost_usd == null) return null
  const entries = Object.entries(evt.modelUsage ?? {}).sort((a, b) => (b[1]?.outputTokens ?? 0) - (a[1]?.outputTokens ?? 0))
  // modelUsage is the session-wide total per model (all turns + helper models); prefer it.
  const sum = (k: 'inputTokens' | 'outputTokens' | 'cacheReadInputTokens' | 'cacheCreationInputTokens'): number =>
    entries.reduce((t, [, m]) => t + (m?.[k] ?? 0), 0)
  const u = evt.usage ?? {}
  const byModel = entries.length > 0
  return {
    model: byModel ? entries.map(([m]) => m).join(', ') : null,
    inputTokens: byModel ? sum('inputTokens') : u.input_tokens ?? 0,
    outputTokens: byModel ? sum('outputTokens') : u.output_tokens ?? 0,
    cacheReadTokens: byModel ? sum('cacheReadInputTokens') : u.cache_read_input_tokens ?? 0,
    cacheCreationTokens: byModel ? sum('cacheCreationInputTokens') : u.cache_creation_input_tokens ?? 0,
    costUsd: evt.total_cost_usd ?? 0,
    durationMs: evt.duration_ms ?? null,
    numTurns: evt.num_turns ?? null,
    isError: !!evt.is_error
  }
}

/**
 * Uma execução do CLI: programa + argumentos (o prompt vai como argumento ou pelo stdin, nunca por shell), ambiente
 * mínimo do fornecedor e grupo de processos próprio (`iniciarPrograma`). `opts.onChunk` recebe a saída em fluxo.
 */
async function attempt(prog: { programa: string; env: Record<string, string> }, prompt: string, opts: RunOptions = {}): Promise<string> {
  // RICKOS_CLAUDE_RUN marca execuções do próprio rickOS: o hook SessionEnd ignora essas sessões (senão o resumo do
  // "onde parei" dispararia outro resumo, em loop). A conta (CLAUDE_CONFIG_DIR) vem da opção ou do alias resolvido.
  const config = pastaDeConfigDoClaude(opts.configDir) ?? prog.env.CLAUDE_CONFIG_DIR
  const env = ambienteDoAgente('claude', config ? { ...prog.env, CLAUDE_CONFIG_DIR: config } : prog.env)
  const model = opts.model?.trim()
  const extra = opts.extraArgs ?? []
  const agentic = !!opts.agentic
  const streamJson = !!opts.streamJson
  const useStreamParse = streamJson || agentic
  // plain one-shot runs (no live streaming) use `--output-format json`, which carries the
  // final text plus token usage; runs streaming plain text keep the raw output.
  const oneShotJson = !useStreamParse && !opts.onChunk
  // agentic: bidirectional stream-json (stdin open, prompt via JSON message, tools execute)
  const permissionMode = opts.permissionMode ?? 'default'
  const agenticArgs = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-mode', permissionMode]
  const jsonArgs = agentic
    ? agenticArgs
    : streamJson
      ? ['--output-format', 'stream-json', '--verbose', '--include-partial-messages']
      : oneShotJson
        ? ['--output-format', 'json']
        : []
  // run inside the project's directory when provided (and it exists)
  const cwd = opts.cwd && fs.existsSync(opts.cwd) ? opts.cwd : undefined
  const args = agentic ? [...extra, ...(model ? ['--model', model] : []), ...agenticArgs] : [...extra, ...(model ? ['--model', model] : []), ...jsonArgs, '-p', prompt]
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS
  let esgotado = false
  // stdin: agentic keeps it OPEN (to send the user message); otherwise 'ignore' so `claude -p` doesn't wait for stdin.
  const proc = await iniciarPrograma(prog.programa, args, { cwd, env, stdin: agentic ? 'pipe' : 'ignore', timeoutMs, aoEsgotar: () => (esgotado = true) })
  const child = proc.child
  return new Promise((resolve, reject) => {
    // agentic: send the initial user message on stdin and keep the pipe open
    if (agentic && child.stdin) {
      const userMsg = { type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } }
      try {
        child.stdin.write(JSON.stringify(userMsg) + '\n')
      } catch {
        // pipe not ready — the run will error out normally
      }
    }

    // expose a kill handle so callers (IPC) can cancel this run: ends the whole process group
    opts.registerChild?.(() => proc.encerrar())

    let stdout = ''
    let stderr = ''
    let settled = false
    let lineBuf = ''
    let assistantText = ''
    let finalText: string | null = null
    let usageReported = false
    const reportUsage = (evt: ResultEvent): void => {
      if (usageReported || !opts.onUsage) return
      const u = usageFromResult(evt)
      if (!u) return
      usageReported = true
      try {
        opts.onUsage(u)
      } catch {
        // accounting is best-effort
      }
    }

    // stream-json: parse each JSON line into live text / thinking / tool-use progress
    const processLine = (line: string): void => {
      const trimmed = line.trim()
      if (!trimmed) return
      let evt: {
        type?: string
        result?: unknown
        event?: { type?: string; delta?: { type?: string; text?: string; thinking?: string }; content_block?: { type?: string; name?: string } }
        message?: { content?: Array<{ type?: string; text?: string; thinking?: string; name?: string; input?: unknown; content?: unknown }> }
      }
      try {
        evt = JSON.parse(trimmed)
      } catch {
        return
      }
      if (evt.type === 'result') reportUsage(evt as ResultEvent)
      // agentic: full assistant/user messages (tool_use + tool_result) instead of partial deltas
      if (agentic && evt.type === 'assistant' && evt.message?.content) {
        for (const c of evt.message.content) {
          if (c.type === 'text' && c.text) {
            assistantText += c.text
            opts.onChunk?.('\n' + c.text)
          } else if (c.type === 'thinking' && c.thinking) {
            opts.onChunk?.('\n💭 ' + c.thinking)
          } else if (c.type === 'tool_use') {
            const brief = c.input ? ' ' + JSON.stringify(c.input).slice(0, 160) : ''
            opts.onChunk?.(`\n🔧 ${c.name || 'tool'}${brief}`)
          }
        }
        return
      }
      if (agentic && evt.type === 'user' && evt.message?.content) {
        for (const c of evt.message.content) {
          if (c.type === 'tool_result') {
            const raw = typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? (c.content as Array<{ text?: string }>).map((x) => x?.text || '').join('') : ''
            if (raw.trim()) opts.onChunk?.('\n↳ ' + raw.trim().slice(0, 500))
          }
        }
        return
      }
      if (evt.type === 'stream_event' && evt.event) {
        const ev = evt.event
        if (ev.type === 'content_block_start' && ev.content_block) {
          if (ev.content_block.type === 'thinking') opts.onChunk?.('\n💭 ')
          else if (ev.content_block.type === 'tool_use') opts.onChunk?.(`\n🔧 ${ev.content_block.name || 'tool'} `)
        } else if (ev.type === 'content_block_delta' && ev.delta) {
          if (ev.delta.type === 'text_delta' && ev.delta.text) {
            assistantText += ev.delta.text
            opts.onChunk?.(ev.delta.text)
          } else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) {
            opts.onChunk?.(ev.delta.thinking)
          }
        }
      } else if (evt.type === 'result') {
        if (typeof evt.result === 'string') finalText = evt.result
        // agentic: a tarefa terminou → fecha o stdin para o CLI sair (senão espera outra mensagem para sempre)
        if (agentic) {
          try {
            child.stdin?.end()
          } catch {
            // já fechado
          }
        }
      }
    }

    if (!child.stdout || !child.stderr) {
      reject(new Error(tt('services.falhaAoAbrirOsFluxos')))
      return
    }
    child.stdout.on('data', (d) => {
      const text = d.toString()
      stdout += text
      if (useStreamParse) {
        lineBuf += text
        let idx: number
        while ((idx = lineBuf.indexOf('\n')) >= 0) {
          processLine(lineBuf.slice(0, idx))
          lineBuf = lineBuf.slice(idx + 1)
        }
      } else {
        opts.onChunk?.(text)
      }
    })
    child.stderr.on('data', (d) => (stderr += d.toString()))

    child.on('error', (err: SpawnErr) => {
      if (settled) return
      settled = true
      reject(err) // preserve .code so the caller can decide to fall back
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      if (esgotado) {
        reject(new Error(tt('services.tempoEsgotadoSExecutandoO', { p0: Math.round(timeoutMs / 1000) })))
        return
      }
      if (useStreamParse && lineBuf.trim()) processLine(lineBuf)
      if (oneShotJson) {
        // `--output-format json`: a single result object (fall back to raw text if not JSON)
        let parsed: ResultEvent | null = null
        try {
          parsed = JSON.parse(stdout.trim()) as ResultEvent
        } catch {
          parsed = null
        }
        if (parsed && parsed.type === 'result') {
          reportUsage(parsed)
          if (typeof parsed.result === 'string') finalText = parsed.result
        }
      }
      const parsedMode = useStreamParse || oneShotJson
      if (code === 0) {
        resolve(parsedMode ? finalText ?? (assistantText.trim() || stdout.trim()) : stdout.trim())
      } else {
        reject(new Error(stderr.trim() || (parsedMode ? finalText ?? '' : '') || tt('services.claudeCliSaiuComCodigo', { code })))
      }
    })
  })
}

/**
 * Run the local Claude Code CLI headlessly: `<command> -p "<prompt>"`. `command` is the configured CLI (default
 * "claude"), resolved by `resolverCli`: an executable on the extended PATH or an absolute path, or the
 * `claude-<account>` convention mapped to `CLAUDE_CONFIG_DIR=~/.claude-<account>`; never through a shell.
 */
export async function runClaude(prompt: string, command = 'claude', opts: RunOptions = {}): Promise<string> {
  if (!prompt.trim()) throw new Error('Prompt vazio.')
  await exigirIaLigada()
  const prog = await resolverCli('claude', command)

  if (opts.usage && !opts.onUsage) {
    const meta = opts.usage
    opts = {
      ...opts,
      onUsage: (u) => {
        recordAiUsage({ ...u, source: meta.source, projectId: meta.projectId ?? null, model: u.model || opts.model || null }).catch(() => {
          // accounting is best-effort
        })
      }
    }
  }
  try {
    return await attempt(prog, prompt, opts)
  } catch (e) {
    if (e instanceof FalhaDePrograma && e.tipo === 'nao-encontrado') throw new Error(tt('services.comandoNaoEncontrado', { comando: command }))
    throw e
  }
}
