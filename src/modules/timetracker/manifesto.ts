import { definirModuloFront } from '../../modulos/tipos'
import { criarDayConfigApi, criarStatsApi, criarTagsApi, criarTasksApi } from './api'

/** Time Tracker no front: `window.api.tags`, `tasks`, `stats` e `dayConfig`. */
export const manifesto = definirModuloFront({
  id: 'timetracker',
  paginas: [],
  apis: [
    { nome: 'tags', criar: criarTagsApi },
    { nome: 'tasks', criar: criarTasksApi },
    { nome: 'stats', criar: criarStatsApi },
    { nome: 'dayConfig', criar: criarDayConfigApi }
  ]
})
