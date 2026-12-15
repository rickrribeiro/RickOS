import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoHabits } from '../../../shared/habitosContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.habits`: cliente derivado do contrato `shared/habitosContrato.ts` (canais `habits:*`). */
export type HabitsApi = ClienteDe<typeof contratoHabits.canais>
export const criarHabitsApi = (): HabitsApi => clienteDe(contratoHabits)
