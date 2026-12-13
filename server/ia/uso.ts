import { conexao, gravarAgora } from '../database/sql'

/** Registro de uso de tokens da IA (tabela `ai_usage`, dona: plataforma:ia). O hub `queries.ts` só reexporta. */
export interface AiUsageInput {
  source: string
  projectId?: number | null
  model?: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  costUsd: number
  durationMs?: number | null
  numTurns?: number | null
  isError?: boolean
}
export async function recordAiUsage(u: AiUsageInput): Promise<void> {
  const db = await conexao()
  gravarAgora(
    db,
    `INSERT INTO ai_usage (createdAt, source, projectId, model, inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens, costUsd, durationMs, numTurns, isError)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      new Date().toISOString(),
      u.source || 'outro',
      u.projectId ?? null,
      u.model ?? null,
      Math.round(u.inputTokens || 0),
      Math.round(u.outputTokens || 0),
      Math.round(u.cacheReadTokens || 0),
      Math.round(u.cacheCreationTokens || 0),
      u.costUsd || 0,
      u.durationMs ?? null,
      u.numTurns ?? null,
      u.isError ? 1 : 0
    ]
  )
}
