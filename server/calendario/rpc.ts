import { contratoCalendar } from '../../shared/calendarioContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as repo from './repo'

/** Canais do Calendário, definidos em shared/calendarioContrato.ts (argumentos já validados na fronteira). */
export function registerCalendarioRpc(handle: Handle): void {
  registrarContrato(handle, contratoCalendar, {
    upcoming: (fromISO, limit) => repo.getUpcomingEvents(fromISO, limit),
    range: (startISO, endISO) => repo.getEventsForRange(startISO, endISO),
    create: (title, startTime, endTime, location) => repo.createCalendarEvent(title, startTime, endTime, location),
    delete: (id) => repo.deleteCalendarEvent(id)
  })
}
