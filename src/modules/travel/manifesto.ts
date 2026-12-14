import { definirModuloFront } from '../../modulos/tipos'
import { criarTripDocsApi, criarTripsApi } from './api'

/** Viagens no front: `window.api.trips` e `window.api.tripDocs`. */
export const manifesto = definirModuloFront({
  id: 'viagens',
  paginas: [],
  apis: [{ nome: 'trips', criar: criarTripsApi }, { nome: 'tripDocs', criar: criarTripDocsApi }]
})
