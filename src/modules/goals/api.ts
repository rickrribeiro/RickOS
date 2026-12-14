import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoGoals } from '../../../shared/habitosContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.goals`: cliente derivado do contrato `shared/habitosContrato.ts` (canais `goals:*`). */
export type GoalsApi = ClienteDe<typeof contratoGoals.canais>
export const criarGoalsApi = (): GoalsApi => clienteDe(contratoGoals)
