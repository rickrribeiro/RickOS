import { useTripStore } from './store/tripStore'

/** API pública de Viagens no front: as viagens com a recarga (só leitura) e os dias até uma data. */
export { daysUntil } from './store/tripStore'
export type { Trip } from '../../../shared/viagens'

export function useViagens(): { trips: ReturnType<typeof useTripStore.getState>['trips']; refresh: () => Promise<void> } {
  const trips = useTripStore((s) => s.trips)
  const refresh = useTripStore((s) => s.refresh)
  return { trips, refresh }
}
