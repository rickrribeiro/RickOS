import { definirModuloFront } from '../../modulos/tipos'
import { criarGoalsApi } from '../goals/api'
import { criarHabitsApi } from './api'

/** Hábitos e Metas no front: `window.api.habits` e `window.api.goals`. */
export const manifesto = definirModuloFront({
  id: 'habitos',
  paginas: [],
  traducoes: [
    { arquivo: 'habits', prefixo: 'habits.' },
    { arquivo: 'goals', prefixo: 'goals.' }
  ],
  icones: ['habits', 'goals'],
  apis: [
    { nome: 'habits', criar: criarHabitsApi },
    { nome: 'goals', criar: criarGoalsApi }
  ]
})
