/** Tipos da plataforma de IA que a UI recebe (configuração das chamadas e uso de tokens). */
import type { MotorIa } from './prompts/definicao'
/** Configuração salva de uma chamada de IA (null = padrão). */
export interface AiChamadaConfig {
  id: string
  template: string | null
  sistema: string | null
  /** Motor escolhido (null = padrão da chamada). */
  motor: MotorIa | null
  /** Modelo/effort escolhidos para o motor em uso (null = padrão). */
  modelo: string | null
  effort: string | null
  updatedAt: string
  /** false = o prompt personalizado não foi salvo neste computador e é ignorado (vale o padrão). */
  promptConfirmado?: boolean
}

export interface AiUsage {
  id: number
  createdAt: string
  source: string
  projectId: number | null
  projectName: string | null
  projectColor: string | null
  model: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  costUsd: number
  durationMs: number | null
  numTurns: number | null
  isError: number
}
