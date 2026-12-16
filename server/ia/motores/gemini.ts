/**
 * Transporte do Gemini com Grounding with Google Search (@google/genai, generateContent v1beta).
 * Uma chamada, sem retry nem troca de modelo. Devolve o texto, o uso de tokens
 * (inclusive raciocínio e o prompt das ferramentas), as pesquisas feitas e a evidência de grounding
 * DEVOLVIDA PELO PROVEDOR (chunks + supports): links escritos pelo modelo no texto nunca contam
 * como fonte. O prompt vem do gateway (montarChamada); este arquivo só transporta.
 *
 * Termos (docs/entretenimento.md): o grounding deve ser exibido com as "Search Suggestions"
 * (searchEntryPoint.renderedContent) a quem fez a consulta; o app guarda só fatos extraídos e as
 * referências das fontes (ressalva contratual documentada e aceita pelo usuário).
 */
import { ApiError, GoogleGenAI } from '@google/genai'
import { exigirIaLigada } from '../interruptor'

export interface FonteGrounding {
  uri: string
  titulo: string
}
export interface ApoioGrounding {
  /** Trecho do texto da resposta (índices em bytes UTF-8 no provedor; usamos o `texto`). */
  texto: string
  inicio: number
  fim: number
  fontes: number[]
}
export interface ResultadoGemini {
  texto: string
  /** Modelo efetivamente usado (modelVersion), quando o provedor informa. */
  modelo: string
  motivoFim: string | null
  duracaoMs: number
  uso: { entrada: number; saida: number; raciocinio: number; ferramentas: number; total: number } | null
  busca: { consultas: string[]; fontes: FonteGrounding[]; apoios: ApoioGrounding[]; sugestoesHtml: string | null } | null
  /** true quando o JSON foi pedido só pelo prompt (modelos sem schema + busca). */
  semSchema: boolean
}

export type CodigoErroGemini = 'sem_chave' | 'chave_invalida' | 'sem_busca' | 'modelo_indisponivel' | 'limite' | 'tempo' | 'bloqueado' | 'provedor'
export class ErroGemini extends Error {
  constructor(
    readonly codigo: CodigoErroGemini,
    message: string
  ) {
    super(message)
  }
}

/** Cliente mínimo (permite mock nos testes, sem rede). */
export interface ClienteGemini {
  generateContent(req: Record<string, unknown>): Promise<unknown>
}
export function clienteGemini(chave: string): ClienteGemini {
  const ai = new GoogleGenAI({ apiKey: chave, apiVersion: 'v1beta' })
  return { generateContent: (req) => ai.models.generateContent(req as never) }
}

function classificar(e: unknown): ErroGemini {
  if (e instanceof ErroGemini) return e
  const status = e instanceof ApiError ? e.status : Number((e as { status?: number })?.status)
  const msg = e instanceof Error ? e.message : String(e)
  if ((e as Error)?.name === 'AbortError' || /aborted|timeout/i.test(msg)) return new ErroGemini('tempo', msg)
  // o modelo (ou o plano gratuito) não tem a busca na web: cota zero, recurso não suportado ou exige faturamento
  if (/limit:\s*0\b|grounding|google[_ ]?search|search tool|billing|FAILED_PRECONDITION/i.test(msg)) return new ErroGemini('sem_busca', msg)
  if (status === 404 || /NOT_FOUND|is not found|not supported for generateContent|deprecated|retired/i.test(msg)) return new ErroGemini('modelo_indisponivel', msg)
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(msg)) return new ErroGemini('limite', msg)
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) return new ErroGemini('chave_invalida', msg)
  return new ErroGemini('provedor', msg)
}

interface Resposta {
  text?: string
  modelVersion?: string
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number; totalTokenCount?: number }
  candidates?: {
    finishReason?: string
    content?: { parts?: { text?: string; thought?: boolean }[] }
    groundingMetadata?: {
      webSearchQueries?: string[]
      groundingChunks?: { web?: { uri?: string; title?: string } }[]
      groundingSupports?: { segment?: { startIndex?: number; endIndex?: number; text?: string }; groundingChunkIndices?: number[] }[]
      searchEntryPoint?: { renderedContent?: string }
    }
  }[]
  promptFeedback?: { blockReason?: string }
}

/** Extrai o resultado de uma resposta crua do SDK (exportado para os testes). */
export function lerResposta(r: Resposta, modeloPedido: string, duracaoMs: number, semSchema: boolean): ResultadoGemini {
  if (r.promptFeedback?.blockReason) throw new ErroGemini('bloqueado', r.promptFeedback.blockReason)
  const c = r.candidates?.[0]
  // só as partes de resposta (as de raciocínio, quando vêm, ficam de fora)
  const texto = r.text ?? (c?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
  const g = c?.groundingMetadata
  const fontes = (g?.groundingChunks ?? []).map((ch) => ({ uri: String(ch.web?.uri ?? ''), titulo: String(ch.web?.title ?? '') }))
  const u = r.usageMetadata
  return {
    texto,
    modelo: r.modelVersion || modeloPedido,
    motivoFim: c?.finishReason ?? null,
    duracaoMs,
    uso: u
      ? { entrada: u.promptTokenCount ?? 0, saida: u.candidatesTokenCount ?? 0, raciocinio: u.thoughtsTokenCount ?? 0, ferramentas: u.toolUsePromptTokenCount ?? 0, total: u.totalTokenCount ?? 0 }
      : null,
    busca: g
      ? {
          consultas: (g.webSearchQueries ?? []).filter(Boolean),
          fontes,
          apoios: (g.groundingSupports ?? []).map((s) => ({
            texto: String(s.segment?.text ?? ''),
            inicio: Number(s.segment?.startIndex ?? 0),
            fim: Number(s.segment?.endIndex ?? 0),
            fontes: (s.groundingChunkIndices ?? []).filter((i) => Number.isInteger(i) && i >= 0 && i < fontes.length)
          })),
          sugestoesHtml: g.searchEntryPoint?.renderedContent ?? null
        }
      : null,
    semSchema
  }
}

/**
 * Uma geração com busca. Com `schema`, pede JSON com schema (Gemini 3+); sem, o JSON vem do prompt.
 * Nenhum retry, nenhuma troca de modelo: falhou, devolve o erro classificado com a mensagem original.
 */
export async function gerarComBusca(
  opts: { chave: string | null; modelo: string; prompt: string; schema?: unknown; maxSaida?: number; timeoutMs?: number },
  cliente?: ClienteGemini
): Promise<ResultadoGemini> {
  if (!cliente) await exigirIaLigada()
  if (!cliente && !opts.chave) throw new ErroGemini('sem_chave', 'sem chave')
  const c = cliente ?? clienteGemini(opts.chave!)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 180_000)
  const inicio = Date.now()
  try {
    const r = (await c.generateContent({
      model: opts.modelo,
      contents: opts.prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.2,
        maxOutputTokens: opts.maxSaida ?? 8192,
        abortSignal: ctrl.signal,
        ...(opts.schema ? { responseMimeType: 'application/json', responseJsonSchema: opts.schema } : {})
      }
    })) as Resposta
    return lerResposta(r, opts.modelo, Date.now() - inicio, !opts.schema)
  } catch (e) {
    throw classificar(e)
  } finally {
    clearTimeout(timer)
  }
}
