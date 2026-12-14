/**
 * Tipos públicos do catálogo de agentes e skills e do histórico de execuções (módulo `agentes`). Listas (`tags`,
 * `defaultSkillIds`, `skillIds`) são arrays JSON em texto, como no banco.
 */

export interface Skill {
  id: string
  name: string
  description: string | null
  category: string | null
  tags: string // JSON array
  content: string
  isFavorite: number
  usageCount: number
  createdAt: string
  updatedAt: string
}

export interface Agent {
  id: string
  name: string
  description: string | null
  role: string | null
  systemPrompt: string
  defaultSkillIds: string // JSON array
  tags: string // JSON array
  isFavorite: number
  /** Projeto do agente; null = genérico. */
  projectId: number | null
  createdAt: string
  updatedAt: string
}

export interface PromptExecution {
  id: string
  createdAt: string
  agentId: string | null
  skillIds: string // JSON array
  userPrompt: string
  finalPrompt: string
  response: string | null
}

/** Arquivo de exportação: o cliente o transforma em download. */
export interface ArquivoExportado {
  name: string
  mime: string
  content: string
}
