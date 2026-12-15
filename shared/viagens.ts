/** Tipos de viagens compartilhados entre servidor e front (antes em src/types). */
export interface Trip {
  id: number
  origin: string | null
  destination: string
  startDate: string | null
  endDate: string | null
  budget: number | null
  currency: string
  status: string
}

export interface TripDocument {
  tripId: number
  item: string
  checked: number
}
