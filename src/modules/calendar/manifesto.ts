import { definirModuloFront } from '../../modulos/tipos'
import { criarCalendarApi } from './api'

/** Calendário no front: `window.api.calendar`. */
export const manifesto = definirModuloFront({
  id: 'calendario',
  paginas: [],
  apis: [{ nome: 'calendar', criar: criarCalendarApi }]
})
