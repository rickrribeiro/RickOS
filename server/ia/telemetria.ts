import type { Fonte, Motor, OrigemDaSessao, MetaDoEvento } from '../../shared/telemetriaDeAgentes'

/**
 * Telemetria de execuções de agentes (Fase 6B.9): um barramento neutro, sem estado, para as fontes que o próprio
 * rickOS roda (Prompt Runner, `codex exec`, delegações) e para o hook SessionEnd já existente. Quem observa (a Central
 * de Decisões) assina; as fontes não conhecem a Central nem ganham máquina de estados própria.
 *
 * Só metadado mínimo: nunca prompt, resposta, argumento de ferramenta ou transcrição. Emitir nunca lança nem atrasa a
 * execução: um ouvinte com erro é ignorado.
 */
export interface TelemetriaDeExecucao {
  fonte: Fonte
  motor: Motor
  /** Id da sessão no fornecedor (ou da execução gerenciada). */
  sessao: string
  tipo: string
  origem: OrigemDaSessao
  /** Default: agora. */
  em?: string
  /** Default: gerado (eventos internos não se repetem). */
  id?: string
  turno?: string | null
  tarefa?: string | null
  projeto?: number | null
  workspace?: string | null
  conversaId?: string | null
  delegacaoId?: number | null
  meta?: MetaDoEvento
}

type Ouvinte = (e: TelemetriaDeExecucao) => unknown
const ouvintes = new Set<Ouvinte>()
let seq = 0

/** Assina a telemetria; devolve como cancelar. */
export function aoTelemetria(f: Ouvinte): () => void {
  ouvintes.add(f)
  return () => ouvintes.delete(f)
}

export function emitirTelemetria(e: TelemetriaDeExecucao): void {
  const ev: TelemetriaDeExecucao = { ...e, em: e.em ?? new Date().toISOString(), id: e.id ?? `int-${Date.now().toString(36)}-${(++seq).toString(36)}` }
  for (const f of ouvintes) {
    try {
      const r = f(ev)
      if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch(() => undefined)
    } catch {
      // observar nunca derruba quem executa
    }
  }
}
