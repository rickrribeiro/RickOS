import { contratoTodos } from '../../shared/tarefasContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as repo from './repo'

/** Canais `todos:*`, definidos em shared/tarefasContrato.ts (argumentos já validados na fronteira). */
export function registerTarefasRpc(handle: Handle): void {
  registrarContrato(handle, contratoTodos, {
    getAll: (status) => repo.getTodos(status),
    list: (filters) => repo.listTodos(filters ?? {}),
    create: (title, notes, status, source, priority, dueDate, projectId, aiGenerated, recurrence, type) =>
      repo.createTodo(title, notes, status, source, priority, dueDate ?? undefined, projectId ?? undefined, aiGenerated, recurrence ?? undefined, type),
    update: (id, title, notes, status, priority, dueDate, projectId, recurrence, type) =>
      repo.updateTodo(id, title, notes, status, priority, dueDate, projectId, recurrence, type),
    delete: (id) => repo.deleteTodo(id)
  })
}
