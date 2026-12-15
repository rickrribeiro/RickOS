import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoCalendar } from '../../../shared/calendarioContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.calendar`: cliente derivado de shared/calendarioContrato.ts. */
export type CalendarApi = ClienteDe<typeof contratoCalendar.canais>
export const criarCalendarApi = (): CalendarApi => clienteDe(contratoCalendar)
