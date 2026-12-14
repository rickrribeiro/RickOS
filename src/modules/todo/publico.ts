import { useTodoStore } from './store/todoStore'

/** API pública das Tarefas (TODO) para outros módulos: prioridades, a lista com a recarga (só leitura). */
export { priorityDef } from './constants'

export function useTodos(): { todos: ReturnType<typeof useTodoStore.getState>['todos']; refresh: () => Promise<void> } {
  const todos = useTodoStore((s) => s.todos)
  const refresh = useTodoStore((s) => s.refresh)
  return { todos, refresh }
}
