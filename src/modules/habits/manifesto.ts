import { definirModuloFront } from '../../modulos/tipos'
import { criarGoalsApi } from '../goals/api'
import { criarHabitsApi } from './api'

/** Hábitos e Metas no front: páginas `habits` e `goals` em Organização, `window.api.habits` e `window.api.goals`. */
export const manifesto = definirModuloFront({
  id: 'habitos',
  paginas: [
    { id: 'goals', carregar: () => import('../goals/pages/GoalsPage').then((m) => m.GoalsPage) },
    { id: 'habits', carregar: () => import('./pages/HabitsPage').then((m) => m.HabitsPage) }
  ],
  navegacao: [
    { grupo: 'Organização', pagina: 'goals', labelKey: 'nav.page.goals', icon: 'goals', depoisDe: 'braindump' },
    { grupo: 'Organização', pagina: 'habits', labelKey: 'nav.page.habits', icon: 'habits', depoisDe: 'goals' }
  ],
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
