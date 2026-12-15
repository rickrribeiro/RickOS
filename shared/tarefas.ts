/**
 * Tipos públicos de TODO e Inbox (módulo `tarefas`; tabela `todos`, status 'inbox' = Inbox). Movidos de
 * src/types/index.ts e de server/database/queries.ts (Fase 5): front, servidor e outros módulos usam os mesmos.
 */
export interface Todo {
  id: number
  title: string
  notes: string | null
  status: string // inbox | todo | doing | done
  priority: number
  dueDate: string | null
  projectId: number | null
  source: string // manual | quick-capture | github
  aiGenerated: number // 0 | 1 — created by AI
  recurrence: string | null // JSON: { type, n?, day? } | null
  type: string // projeto | compra | urgente | lembrete
  createdAt: string
  milestoneId?: number | null
  doneAt?: string | null
}

/** Status que a interface grava (o Inbox é `inbox`). */
export const STATUS_DE_TAREFA = ['inbox', 'todo', 'doing', 'done'] as const
export type StatusDeTarefa = (typeof STATUS_DE_TAREFA)[number]

/** Filtros da página TODO, aplicados no servidor (`todos:list`). */
export interface TodoListFilters {
  search?: string
  /** 'all' | 'todo' | 'doing' | 'done' */
  status?: string
  projectId?: number | null
  type?: string
  /** 'all' | 'yes' (só recorrentes) | 'no' (sem recorrência) */
  recurring?: string
  /** Mostra as recorrentes em aberto cuja data ainda não chegou (padrão: esconde). */
  showUpcomingRecurring?: boolean
  /** Data local do cliente (YYYY-MM-DD), referência para "ainda não chegou". */
  today?: string
  /** Quantas concluídas devolver (paginação "ver mais"). */
  doneLimit?: number
}

export interface TodoListResult {
  open: Todo[]
  done: Todo[]
  /** Total de concluídas que batem com os filtros (para o "ver mais"). */
  doneTotal: number
  /** Quantas das concluídas são recorrentes (vêm primeiro em `done`). */
  doneRecurring: number
  /** Recorrentes em aberto com data futura que ficaram fora de `open`. */
  upcomingRecurring: number
}
