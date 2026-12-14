import { contratoTripDocs, contratoTrips } from '../../shared/viagensContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as repo from './repo'

/** Canais de Viagens, definidos em shared/viagensContrato.ts (argumentos já validados na fronteira). */
export function registerViagensRpc(handle: Handle): void {
  registrarContrato(handle, contratoTrips, {
    getAll: () => repo.getTrips(),
    create: (origin, destination, startDate, endDate, budget, currency, status) => repo.createTrip(origin, destination, startDate, endDate, budget, currency, status),
    update: (id, origin, destination, startDate, endDate, budget, currency, status) => repo.updateTrip(id, origin, destination, startDate, endDate, budget, currency, status),
    delete: (id) => repo.deleteTrip(id)
  })
  registrarContrato(handle, contratoTripDocs, {
    get: (tripId) => repo.getTripDocuments(tripId),
    set: (tripId, item, checked) => repo.setTripDocument(tripId, item, checked)
  })
}
