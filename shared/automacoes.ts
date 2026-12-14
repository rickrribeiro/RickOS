/** Tipos públicos do módulo `automacoes` (regras e agentes agendados). */

export interface Rule {
  id: number
  type: string
  enabled: number
  params: string
  lastFiredAt: string | null
  createdAt: string
}

export interface ScheduledJob {
  id: number
  name: string
  prompt: string
  hour: number
  enabled: number
  lastRunAt: string | null
  createdAt: string
}
