import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoTripDocs, contratoTrips } from '../../../shared/viagensContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.trips/tripDocs`: clientes derivados de shared/viagensContrato.ts. */
export type TripsApi = ClienteDe<typeof contratoTrips.canais>
export type TripDocsApi = ClienteDe<typeof contratoTripDocs.canais>
export const criarTripsApi = (): TripsApi => clienteDe(contratoTrips)
export const criarTripDocsApi = (): TripDocsApi => clienteDe(contratoTripDocs)
