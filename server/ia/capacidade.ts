import fs from 'fs'
import os from 'os'
import path from 'path'
import type { MotorIa } from '../../shared/prompts/definicao'

/**
 * Capacidade EFETIVA de contexto do modelo em uso, para decidir ANTES de chamar se uma entrada integral cabe
 * (nunca truncar em silêncio). Codex: lida do cache de modelos do próprio Codex CLI (`~/.codex/models_cache.json`:
 * `context_window` × `effective_context_window_percent`). Outros motores ou modelo ausente do cache:
 * desconhecida (null) — quem chama decide não seguir sem ela.
 */
export interface Capacidade {
  tokens: number
  fonte: string
}

export function capacidadeDoModelo(motor: MotorIa, modelo: string): Capacidade | null {
  if (motor !== 'codex') return null
  try {
    const arq = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'models_cache.json')
    const d = JSON.parse(fs.readFileSync(arq, 'utf8')) as { models?: { slug?: string; context_window?: number; effective_context_window_percent?: number }[] }
    const m = d.models?.find((x) => x.slug === modelo)
    if (!m?.context_window) return null
    const pct = m.effective_context_window_percent ?? 100
    return { tokens: Math.floor((m.context_window * pct) / 100), fonte: `models_cache.json do Codex: ${modelo} context_window ${m.context_window} × ${pct}%` }
  } catch {
    return null
  }
}

/**
 * Estimativa CONSERVADORA de tokens de um texto (sem tokenizador local): 1 token a cada 3 caracteres. Texto
 * em português e JSON costuma ficar em 3,5–4 caracteres por token, então isto superestima.
 */
export const estimarTokens = (texto: string): number => Math.ceil(texto.length / 3)

export interface VerificacaoCapacidade {
  cabe: boolean
  entradaTokens: number
  reservaTokens: number
  capacidade: Capacidade | null
  motivo: string | null
}

/**
 * A entrada integral (instruções do sistema + prompt montado) mais a reserva (resposta + raciocínio +
 * instruções do próprio motor) precisa caber na capacidade efetiva. Capacidade desconhecida → não cabe.
 */
export function verificarCapacidade(motor: MotorIa, modelo: string, entrada: string, reservaTokens: number): VerificacaoCapacidade {
  const capacidade = capacidadeDoModelo(motor, modelo)
  const entradaTokens = estimarTokens(entrada)
  if (!capacidade) return { cabe: false, entradaTokens, reservaTokens, capacidade, motivo: `capacidade de contexto desconhecida para ${motor}/${modelo}` }
  const cabe = entradaTokens + reservaTokens <= capacidade.tokens
  return { cabe, entradaTokens, reservaTokens, capacidade, motivo: cabe ? null : `entrada ~${entradaTokens} tokens + reserva ${reservaTokens} > capacidade efetiva ${capacidade.tokens} (${capacidade.fonte})` }
}
