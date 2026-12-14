/** Tipos do calendário compartilhados entre servidor e front (antes em src/types). */
export interface CalendarEvent {
  id: number
  title: string
  startTime: string
  endTime: string | null
  location: string | null
  source: string // manual | google
}
