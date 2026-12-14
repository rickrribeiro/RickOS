import { contratoGoals, contratoHabits } from '../../shared/habitosContrato'
import { definirModuloServidor } from '../manifesto'
import { registerHabitosRpc } from './rpc'

/** Hábitos e Metas no servidor: contratos `habits:*` e `goals:*`. Sem jobs, rotas nem migrações (schema atual). */
export const manifesto = definirModuloServidor({
  id: 'habitos',
  contratos: [contratoHabits, contratoGoals],
  registrarRpc: registerHabitosRpc,
  migracoes: []
})
