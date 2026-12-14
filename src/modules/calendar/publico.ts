import { useCalendarStore } from './store/calendarStore'

/**
 * API pública do front do Calendário para outros módulos (Home, Jarvis, Brain Dump, Configurações e a timeline do
 * Time Tracker): o tipo do evento, o widget de próximas reuniões e a leitura dos próximos eventos com a recarga.
 * Criar e editar eventos continua na página do módulo; dados crus em `window.api.calendar`.
 */
export type { CalendarEvent } from '../../../shared/calendario'
export { UpcomingMeetings, fmtEventTime } from './components/UpcomingMeetings'

export function useProximosEventos(): { upcoming: ReturnType<typeof useCalendarStore.getState>['upcoming']; refresh: () => Promise<void> } {
  const upcoming = useCalendarStore((s) => s.upcoming)
  const refresh = useCalendarStore((s) => s.refresh)
  return { upcoming, refresh }
}
