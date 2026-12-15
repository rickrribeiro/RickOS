import { contratoDayConfig, contratoStats, contratoTags, contratoTasks } from '../../shared/timetrackerContrato'
import { definirModuloServidor } from '../manifesto'
import { registerTimetrackerRpc } from './rpc'

/** Time Tracker no servidor: contratos `tags`, `tasks`, `stats` e `dayConfig`. Sem jobs, rotas nem migrações. */
export const manifesto = definirModuloServidor({
  id: 'timetracker',
  contratos: [contratoTags, contratoTasks, contratoStats, contratoDayConfig],
  registrarRpc: registerTimetrackerRpc,
  apiPublica: 'server/timetracker/publico.ts',
  migracoes: []
})
