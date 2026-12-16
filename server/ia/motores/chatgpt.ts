import crypto from 'crypto'
import { recordAiUsage } from '../uso'
import { tt } from '../../i18n'
import { API, http_, tokenDeAcesso } from '../chatgpt/conta'
import type { MotorExecutor } from './tipos'
import { exigirIaLigada } from '../interruptor'

/**
 * Motor ChatGPT: inferência DIRETA na Responses API (`POST https://api.openai.com/v1/responses`)
 * com o access token do "Sign in with ChatGPT" (uso do plano, sem API key e sem Codex).
 * Regras da rota (preview-limitations / models-and-inference):
 *  - sempre `store: false` e `stream: true`; `input` em array com todo o contexto;
 *  - system → `instructions` (itens role "system" são recusados);
 *  - NUNCA envia max_output_tokens, background, temperature, top_p, metadata, user, previous_response_id…;
 *  - `reasoning.effort`, `text.format` (json_schema strict) e `text.verbosity` vão só quando pedidos
 *    (aceitos pela rota nos testes de 2026-11-28; verbosity a confirmar); se o servidor recusar, o erro (código + param) sobe
 *    sem nova tentativa com o mesmo corpo;
 *  - sucesso SÓ com `response.completed`; `response.failed`/`response.incomplete`/stream cortado = erro;
 *  - erros do plano param a inferência: nada troca de cobrança nem cai numa API paga.
 * O token nunca entra em log, erro ou metadado.
 */
export class ErroChatgpt extends Error {
  constructor(
    mensagem: string,
    readonly status: number | null,
    readonly codigo: string | null,
    readonly param: string | null,
    readonly requestId: string | null
  ) {
    super(mensagem)
  }
}

const MENSAGENS: Record<string, string> = {
  subscription_sharing_user_not_eligible: 'chatgpt.erro.naoElegivel',
  subscription_sharing_usage_limit_exceeded: 'chatgpt.erro.limite',
  subscription_sharing_usage_unavailable: 'chatgpt.erro.indisponivel',
  subscription_sharing_unsupported_capability: 'chatgpt.erro.naoSuportado',
  subscription_sharing_route_not_supported: 'chatgpt.erro.rota',
  subscription_sharing_invalid_user: 'chatgpt.erro.credencial',
  subscription_sharing_user_unavailable: 'chatgpt.erro.indisponivel',
  chatpass_v2_scope_not_authorized: 'chatgpt.erro.escopo',
  chatpass_v2_invalid_authorization_context: 'chatgpt.erro.escopo'
}

export function erroDe(status: number | null, codigo: string | null, param: string | null, detalhe: string | null, requestId: string | null): ErroChatgpt {
  const chave = (codigo && MENSAGENS[codigo]) || null
  const base = chave ? tt(chave as 'chatgpt.erro.limite') : tt('chatgpt.erro.generico', { status: status ?? '—' })
  const extra = [codigo, param ? `param=${param}` : null, detalhe && !chave ? detalhe.slice(0, 300) : null].filter(Boolean).join(' · ')
  return new ErroChatgpt(extra ? `${base} (${extra})` : base, status, codigo, param, requestId)
}

/** Corpo da requisição (exportado para os testes conferirem o que vai e o que nunca vai). */
export function corpoResponses(r: { modelo: string; prompt: string; sistema?: string; effort?: string; schemaSaida?: Record<string, unknown>; verbosity?: 'low' | 'medium' | 'high' }): Record<string, unknown> {
  const text = { ...(r.schemaSaida ? { format: { type: 'json_schema', name: 'saida', schema: r.schemaSaida, strict: true } } : {}), ...(r.verbosity ? { verbosity: r.verbosity } : {}) }
  return {
    model: r.modelo,
    store: false,
    stream: true,
    ...(r.sistema ? { instructions: r.sistema } : {}),
    input: [{ role: 'user', content: r.prompt }],
    ...(r.effort ? { reasoning: { effort: r.effort } } : {}),
    ...(Object.keys(text).length ? { text } : {})
  }
}

interface EventoSse {
  type?: string
  delta?: string
  response?: { id?: string; model?: string; status?: string; error?: { code?: string; message?: string; param?: string } | null; incomplete_details?: { reason?: string } | null; usage?: Usage; output?: { type?: string; content?: { type?: string; text?: string }[] }[] }
  error?: { code?: string; message?: string; param?: string }
  code?: string
  message?: string
  param?: string
}
interface Usage {
  input_tokens?: number
  output_tokens?: number
  input_tokens_details?: { cached_tokens?: number }
  output_tokens_details?: { reasoning_tokens?: number }
}

/** Lê o stream SSE da Responses API. Exportado para os testes. */
export async function lerStream(corpo: ReadableStream<Uint8Array>, aoTexto: (t: string) => void, requestId: string | null): Promise<{ texto: string; final: NonNullable<EventoSse['response']> & Record<string, unknown>; eventos: Record<string, number> }> {
  const leitor = corpo.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let texto = ''
  let final: EventoSse['response'] | null = null
  const eventos: Record<string, number> = {}
  const evento = (bloco: string): void => {
    const dados = bloco
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n')
    if (!dados || dados === '[DONE]') return
    let ev: EventoSse
    try {
      ev = JSON.parse(dados) as EventoSse
    } catch {
      return
    }
    if (ev.type) eventos[ev.type] = (eventos[ev.type] ?? 0) + 1
    if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') {
      texto += ev.delta
      aoTexto(ev.delta)
    } else if (ev.type === 'response.completed' && ev.response) final = ev.response
    else if (ev.type === 'response.failed') {
      const e = ev.response?.error
      throw erroDe(null, e?.code ?? null, e?.param ?? null, e?.message ?? null, requestId)
    } else if (ev.type === 'response.incomplete') {
      throw new ErroChatgpt(tt('chatgpt.erro.incompleta', { motivo: ev.response?.incomplete_details?.reason ?? '—' }), null, 'incomplete', null, requestId)
    } else if (ev.type === 'error') {
      const e = ev.error ?? ev
      throw erroDe(null, e.code ?? null, e.param ?? null, e.message ?? null, requestId)
    }
  }
  for (;;) {
    const { value, done } = await leitor.read()
    if (done) break
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n')
    let i: number
    while ((i = buf.indexOf('\n\n')) >= 0) {
      evento(buf.slice(0, i))
      buf = buf.slice(i + 2)
    }
  }
  if (buf.trim()) evento(buf)
  if (!final) throw new ErroChatgpt(tt('chatgpt.erro.interrompida'), null, 'interrompida', null, requestId)
  const f = final as NonNullable<EventoSse['response']> & Record<string, unknown>
  if (!texto) texto = (f.output ?? []).flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('')
  return { texto, final: f, eventos }
}

/** Só números/booleanos/strings curtas e objetos deles (para registrar o usage original sem conteúdo). */
export function soMetricas(v: unknown, prof = 0): unknown {
  if (v === null || typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') return v.length <= 64 ? v : `[${v.length} caracteres]`
  if (Array.isArray(v)) return prof > 3 ? '[lista]' : v.slice(0, 20).map((x) => soMetricas(x, prof + 1))
  if (typeof v === 'object' && prof <= 4) return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, soMetricas(x, prof + 1)]))
  return null
}

const CAMPOS_DE_CONTEUDO = new Set(['output', 'output_text', 'instructions', 'input', 'user', 'metadata', 'prompt', 'tools'])

export const motorChatgpt: MotorExecutor = {
  id: 'chatgpt',
  async executar(req) {
    await exigirIaLigada()
    if (!req.modelo) throw new Error(tt('chatgpt.escolhaModelo'))
    const token = await tokenDeAcesso()
    const ctrl = new AbortController()
    let cancelada = false
    req.registerChild?.(() => {
      cancelada = true
      ctrl.abort()
    })
    const timeout = req.timeoutMs ?? 120_000
    const timer = timeout > 0 ? setTimeout(() => ctrl.abort(), timeout) : null
    const inicio = Date.now()
    try {
      const corpo = corpoResponses({ modelo: req.modelo, prompt: req.prompt, sistema: req.sistema, effort: req.effort, schemaSaida: req.schemaSaida, verbosity: req.verbosity })
      const hash = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
      const corpoAuditavel: Record<string, unknown> = { ...corpo, input: [{ role: 'user', content: { sha256: hash(req.prompt), caracteres: req.prompt.length } }], ...(req.sistema ? { instructions: { sha256: hash(req.sistema), caracteres: req.sistema.length } } : {}), ...(req.schemaSaida || req.verbosity ? { text: { ...(req.schemaSaida ? { format: { type: 'json_schema', name: 'saida', strict: true, schema: { sha256: hash(JSON.stringify(req.schemaSaida)) } } } : {}), ...(req.verbosity ? { verbosity: req.verbosity } : {}) } } : {}) }
      const r = await http_(`${API}/responses`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(corpo),
        signal: ctrl.signal
      })
      const requestId = r.headers.get('x-request-id')
      if (!r.ok || !r.body) {
        const j = (await r.json().catch(() => null)) as { detail?: string; error?: { code?: string; param?: string; message?: string } } | null
        throw erroDe(r.status, j?.error?.code ?? null, j?.error?.param ?? null, j?.error?.message ?? j?.detail ?? null, requestId)
      }
      const { texto, final, eventos } = await lerStream(r.body, (d) => req.onChunk?.(d), requestId)
      const u = final.usage
      // onTokens exige número: ausente vira 0 AQUI; o valor original (com null/ausente) vai em usageBruto
      const tokens = { input: u?.input_tokens ?? 0, output: u?.output_tokens ?? 0, cached: u?.input_tokens_details?.cached_tokens ?? 0, reasoning: u?.output_tokens_details?.reasoning_tokens ?? 0 }
      req.onTokens?.(tokens)
      const semConteudo = Object.fromEntries(Object.entries(final).filter(([k]) => !CAMPOS_DE_CONTEUDO.has(k)).map(([k, v]) => [k, soMetricas(v)]))
      req.onMeta?.({ modeloEfetivo: final.model ?? null, respostaId: final.id ?? null, requestId, status: final.status ?? null, usageBruto: u ? (soMetricas(u) as Record<string, unknown>) : null, respostaSemConteudo: semConteudo, corpoEnviado: corpoAuditavel, eventos })
      if (req.usage)
        recordAiUsage({ source: req.usage.source, projectId: req.usage.projectId ?? null, model: final.model ?? req.modelo, inputTokens: Math.max(0, tokens.input - tokens.cached), outputTokens: tokens.output, cacheReadTokens: tokens.cached, cacheCreationTokens: 0, costUsd: 0, durationMs: Date.now() - inicio, numTurns: 1, isError: false }).catch(() => undefined)
      return texto.trim()
    } catch (e) {
      if (cancelada) throw new ErroChatgpt(tt('chatgpt.erro.cancelada'), null, 'cancelada', null, null)
      if ((e as Error).name === 'AbortError') throw new ErroChatgpt(tt('chatgpt.erro.tempo', { s: Math.round(timeout / 1000) }), null, 'timeout', null, null)
      throw e
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}
