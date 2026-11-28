import crypto from 'crypto'
import { broadcast } from '../../events'
import { executarChamada } from '../gateway'
import { ErroChatgpt } from '../motores/chatgpt'
import type { MetaExecucaoChatgpt } from '../../../shared/chatgpt'

/**
 * Execuções da prova de conceito (`ia.chatgptPoc`, motor chatgpt). Guarda SÓ metadados não
 * sensíveis (modelo pedido/efetivo, effort, ids, duração, uso, erro) e o texto da última resposta em
 * memória para a tela; nada vai ao banco além do registro de uso de tokens (ai_usage).
 * SSE: `chatgpt:delta` (texto ao vivo) e `chatgpt:run` (metadados).
 */
const runs = new Map<string, MetaExecucaoChatgpt & { texto: string }>()
const kills = new Map<string, () => void>()
const MAX = 20

const publico = (r: MetaExecucaoChatgpt & { texto: string }): MetaExecucaoChatgpt & { texto: string } => ({ ...r })

export function execucoes(): (MetaExecucaoChatgpt & { texto: string })[] {
  return [...runs.values()].reverse().map(publico)
}

export function testar(d: { modelo: string; effort: string | null; prompt: string; verbosity?: 'low' | 'medium' | 'high' | null }): { runId: string } {
  const runId = crypto.randomUUID()
  const t0 = Date.now()
  const r: MetaExecucaoChatgpt & { texto: string } = {
    runId,
    chamada: 'ia.chatgptPoc',
    status: 'running',
    modeloSolicitado: d.modelo,
    modeloEfetivo: null,
    effort: d.effort,
    structuredOutputs: false,
    respostaId: null,
    requestId: null,
    inicio: new Date().toISOString(),
    duracaoMs: null,
    tokens: null,
    usageBruto: null,
    caracteresSaida: 0,
    erro: null,
    texto: ''
  }
  runs.set(runId, r)
  while (runs.size > MAX) runs.delete(runs.keys().next().value as string)
  broadcast('chatgpt:run', publico(r))
  void executarChamada('ia.chatgptPoc', { prompt: d.prompt }, {
    motor: 'chatgpt',
    modelo: d.modelo,
    effort: d.effort ?? '',
    ...(d.verbosity ? { verbosity: d.verbosity } : {}),
    timeoutMs: 15 * 60_000,
    usage: { source: 'ia.chatgptPoc' },
    registerChild: (kill) => kills.set(runId, kill),
    onChunk: (texto) => {
      r.texto += texto
      broadcast('chatgpt:delta', { runId, texto })
    },
    onTokens: (u) => (r.tokens = { entrada: u.input, saida: u.output, cache: u.cached, raciocinio: u.reasoning }),
    onMeta: (m) => {
      r.usageBruto = m.usageBruto
      const det = (m.usageBruto?.output_tokens_details ?? null) as Record<string, unknown> | null
      if (r.tokens) r.tokens.raciocinio = typeof det?.reasoning_tokens === 'number' ? det.reasoning_tokens : null
      r.modeloEfetivo = m.modeloEfetivo
      r.respostaId = m.respostaId
      r.requestId = m.requestId
    }
  })
    .then((texto) => {
      r.texto = texto
      r.status = 'ok'
    })
    .catch((e: unknown) => {
      const ec = e instanceof ErroChatgpt ? e : null
      r.status = ec?.codigo === 'cancelada' ? 'cancelada' : 'erro'
      r.requestId = ec?.requestId ?? r.requestId
      r.erro = { status: ec?.status ?? null, codigo: ec?.codigo ?? null, param: ec?.param ?? null, mensagem: e instanceof Error ? e.message : String(e) }
    })
    .finally(() => {
      kills.delete(runId)
      r.duracaoMs = Date.now() - t0
      r.caracteresSaida = r.texto.length
      broadcast('chatgpt:run', publico(r))
    })
  return { runId }
}

export function cancelar(runId: string): void {
  kills.get(runId)?.()
}
