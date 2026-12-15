import type { Habit } from '../../../shared/habitos'
import { useHabitStore } from './store/habitStore'

/**
 * API pública do front de Hábitos e Metas para outros módulos (Home, Calendário, Jarvis). Só leitura: os hábitos,
 * se um está feito no dia em exibição e a recarga. Criar, editar e marcar continuam na página do módulo.
 * Dados crus: `window.api.habits` (contrato `shared/habitosContrato.ts`).
 */
export interface HabitosDoDia {
  habits: Habit[]
  isDone: (habitId: number) => boolean
  refresh: () => Promise<void>
}

export function useHabitosDoDia(): HabitosDoDia {
  const { habits, isDone, refresh } = useHabitStore()
  return { habits, isDone, refresh }
}
