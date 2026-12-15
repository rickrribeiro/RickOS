import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoTodos } from '../../../shared/tarefasContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.todos`: cliente derivado do contrato `shared/tarefasContrato.ts` (canais `todos:*`). */
export type TodosApi = ClienteDe<typeof contratoTodos.canais>
export const criarTodosApi = (): TodosApi => clienteDe(contratoTodos)
