import { contratoDayConfig, contratoStats, contratoTags, contratoTasks } from '../../shared/timetrackerContrato'
import { definirModuloServidor } from '../manifesto'
import { MIGRACAO_MODO_IA_AUTONOMA } from './migracoes'
import { registerTimetrackerRpc } from './rpc'

/** Time Tracker no servidor: contratos `tags`, `tasks`, `stats` e `dayConfig`. Sem jobs nem rotas. */
export const manifesto = definirModuloServidor({
  id: 'timetracker',
  contratos: [contratoTags, contratoTasks, contratoStats, contratoDayConfig],
  registrarRpc: registerTimetrackerRpc,
  apiPublica: 'server/timetracker/publico.ts',
  migracoes: [MIGRACAO_MODO_IA_AUTONOMA]
})
