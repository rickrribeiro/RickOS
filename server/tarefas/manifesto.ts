import { contratoTodos } from '../../shared/tarefasContrato'
import { definirModuloServidor } from '../manifesto'
import { registerTarefasRpc } from './rpc'

/** TODO e Inbox no servidor: contrato `todos:*`. Sem jobs, rotas nem migrações (schema atual). */
export const manifesto = definirModuloServidor({
  id: 'tarefas',
  contratos: [contratoTodos],
  registrarRpc: registerTarefasRpc,
  apiPublica: 'server/tarefas/publico.ts',
  migracoes: []
})
