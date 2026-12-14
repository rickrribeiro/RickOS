/**
 * Hábitos e Metas: tipos públicos (servidor, front e outros módulos). Datas são texto local `YYYY-MM-DD`
 * (mês: `YYYY-MM`), sem fuso: o dia é o do usuário, decidido no cliente. Flags 0/1 como no banco.
 */
export interface Habit {
  id: number
  name: string
  frequency: string
  target: number
  active: number
}

export interface HabitEntry {
  habitId: number
  date: string
  completed: number
  completedAt?: string | null
}

/** Conclusão com horário registrado (sobreposição na timeline). */
export interface HabitCompletion {
  habitId: number
  name: string
  completedAt: string
}

export const TIPOS_DE_META = ['free', 'project', 'study'] as const
export type TipoDeMeta = (typeof TIPOS_DE_META)[number]

export interface Goal {
  id: number
  month: string // YYYY-MM
  title: string
  kind: string // free | project | study
  refId: number | null // projectId ou study_topicId conforme kind
  target: number
  current: number
  unit: string | null
  done: number
  createdAt: string
}
